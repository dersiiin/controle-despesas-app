import { GoalPeriod, type CategoryGoal } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type GoalForMetrics = Pick<
  CategoryGoal,
  "id" | "categoryId" | "period" | "amountCents" | "fundingStyle" | "startDate" | "targetDate" | "isActive"
>;

export type GoalMetric = {
  goalId: string;
  periodStart: Date;
  periodEndExclusive: Date;
  spentCents: number;
  targetCents: number;
  remainingCents: number;
  progressPercent: number;
  projectedCents: number;
};

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 0, 1);
}

function resolveGoalRange(goal: GoalForMetrics, now: Date): { start: Date; endExclusive: Date } {
  if (goal.period === GoalPeriod.ANNUAL) {
    const start = startOfYear(now);
    const endExclusive = new Date(now.getFullYear() + 1, 0, 1);
    return { start, endExclusive };
  }

  if (goal.period === GoalPeriod.TARGET_DATE) {
    const start = goal.startDate ? startOfDay(goal.startDate) : startOfMonth(now);
    const targetDate = goal.targetDate ? startOfDay(goal.targetDate) : addDays(now, 30);
    const endExclusive = addDays(targetDate, 1);
    return { start, endExclusive };
  }

  const start = startOfMonth(now);
  const endExclusive = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start, endExclusive };
}

function buildProjection(
  goal: GoalForMetrics,
  spentCents: number,
  now: Date,
  rangeStart: Date,
  rangeEndExclusive: Date,
): number {
  if (goal.period === GoalPeriod.MONTHLY) {
    const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const elapsedDays = Math.max(1, now.getDate());
    return Math.round((spentCents / elapsedDays) * totalDays);
  }

  if (goal.period === GoalPeriod.ANNUAL) {
    const yearStart = startOfYear(now);
    const elapsedDays = Math.max(
      1,
      Math.floor((startOfDay(now).getTime() - yearStart.getTime()) / (24 * 60 * 60 * 1000)) + 1,
    );
    const yearEndExclusive = new Date(now.getFullYear() + 1, 0, 1);
    const totalDays = Math.max(
      1,
      Math.floor((yearEndExclusive.getTime() - yearStart.getTime()) / (24 * 60 * 60 * 1000)),
    );
    return Math.round((spentCents / elapsedDays) * totalDays);
  }

  const totalDays = Math.max(
    1,
    Math.floor((rangeEndExclusive.getTime() - rangeStart.getTime()) / (24 * 60 * 60 * 1000)),
  );
  const elapsedDays = Math.min(
    totalDays,
    Math.max(
      1,
      Math.floor((startOfDay(now).getTime() - rangeStart.getTime()) / (24 * 60 * 60 * 1000)) + 1,
    ),
  );
  return Math.round((spentCents / elapsedDays) * totalDays);
}

export async function computeGoalMetric(goal: GoalForMetrics, now = new Date()): Promise<GoalMetric> {
  const { start, endExclusive } = resolveGoalRange(goal, now);

  const [transactionSum, projectedInstallmentSum] = await Promise.all([
    prisma.transaction.aggregate({
      where: {
        amountCents: {
          gt: 0,
        },
        occurredAt: {
          gte: start,
          lt: endExclusive,
        },
        OR: [
          {
            categoryId: goal.categoryId,
          },
          {
            installment: {
              is: {
                plan: {
                  categoryId: goal.categoryId,
                },
              },
            },
          },
        ],
      },
      _sum: {
        amountCents: true,
      },
    }),
    prisma.installment.aggregate({
      where: {
        amountCents: {
          gt: 0,
        },
        dueDate: {
          gte: start,
          lt: endExclusive,
        },
        transaction: {
          is: null,
        },
        plan: {
          categoryId: goal.categoryId,
        },
      },
      _sum: {
        amountCents: true,
      },
    }),
  ]);

  const spentCents =
    (transactionSum._sum.amountCents ?? 0) + (projectedInstallmentSum._sum.amountCents ?? 0);
  const targetCents = goal.amountCents;
  const remainingCents = Math.max(targetCents - spentCents, 0);
  const progressPercent = targetCents > 0 ? Math.min(Math.round((spentCents / targetCents) * 100), 999) : 0;
  const projectedCents = buildProjection(goal, spentCents, now, start, endExclusive);

  return {
    goalId: goal.id,
    periodStart: start,
    periodEndExclusive: endExclusive,
    spentCents,
    targetCents,
    remainingCents,
    progressPercent,
    projectedCents,
  };
}

export async function computeGoalMetrics(
  goals: GoalForMetrics[],
  now = new Date(),
): Promise<Map<string, GoalMetric>> {
  const metrics = await Promise.all(goals.map((goal) => computeGoalMetric(goal, now)));
  return new Map(metrics.map((metric) => [metric.goalId, metric]));
}
