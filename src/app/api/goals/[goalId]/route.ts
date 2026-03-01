import { GoalFundingStyle, GoalPeriod, type Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { computeGoalMetrics } from "@/lib/goals";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ goalId: string }>;
};

type GoalUpdateBody = {
  categoryId?: string | null;
  name?: string | null;
  period?: string;
  fundingStyle?: string;
  amount?: string | number;
  amountCents?: number;
  startDate?: string | null;
  targetDate?: string | null;
  isActive?: boolean;
};

function parseAmountToCents(value: string | number | undefined): number | null {
  if (value == null) {
    return null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return Math.round(value * 100);
  }

  const cleaned = value
    .trim()
    .replace(/[R$\s]/gi, "")
    .replace(/[^\d,.\-]/g, "");
  if (!cleaned) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (lastComma > -1) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.round(parsed * 100);
}

function parseDateInput(value: string | undefined | null): Date | null {
  if (!value || typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function parsePeriod(value: string | undefined): GoalPeriod | null {
  if (!value) {
    return null;
  }
  if (!Object.values(GoalPeriod).includes(value as GoalPeriod)) {
    throw new Error("Periodo invalido.");
  }
  return value as GoalPeriod;
}

function parseFundingStyle(value: string | undefined): GoalFundingStyle | null {
  if (!value) {
    return null;
  }
  if (!Object.values(GoalFundingStyle).includes(value as GoalFundingStyle)) {
    throw new Error("Modo de meta invalido.");
  }
  return value as GoalFundingStyle;
}

export async function PATCH(request: Request, context: RouteParams) {
  const { goalId } = await context.params;

  let body: GoalUpdateBody;
  try {
    body = (await request.json()) as GoalUpdateBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const goal = await prisma.categoryGoal.findUnique({
    where: { id: goalId },
  });
  if (!goal) {
    return NextResponse.json({ error: "Meta nao encontrada." }, { status: 404 });
  }

  try {
    const data: Prisma.CategoryGoalUpdateInput = {};

    if (body.categoryId !== undefined) {
      const categoryId = body.categoryId?.trim() || null;
      if (!categoryId) {
        throw new Error("Categoria e obrigatoria.");
      }
      const category = await prisma.category.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });
      if (!category) {
        throw new Error("Categoria nao encontrada.");
      }

      data.category = {
        connect: {
          id: category.id,
        },
      };
    }

    if (body.name !== undefined) {
      data.name = body.name?.trim() || null;
    }

    if (body.amountCents !== undefined || body.amount !== undefined) {
      const amountCents =
        Number.isInteger(body.amountCents) && Number(body.amountCents) > 0
          ? Number(body.amountCents)
          : parseAmountToCents(body.amount);
      if (!amountCents) {
        throw new Error("Valor da meta invalido.");
      }
      data.amountCents = amountCents;
    }

    const period = parsePeriod(body.period);
    if (period) {
      data.period = period;
    }

    const fundingStyle = parseFundingStyle(body.fundingStyle);
    if (fundingStyle) {
      data.fundingStyle = fundingStyle;
    }

    if (body.startDate !== undefined) {
      data.startDate = parseDateInput(body.startDate ?? undefined);
    }

    if (body.targetDate !== undefined) {
      data.targetDate = parseDateInput(body.targetDate ?? undefined);
    }

    if (body.isActive !== undefined) {
      data.isActive = Boolean(body.isActive);
    }

    const nextPeriod = period ?? goal.period;
    const nextTargetDate =
      body.targetDate !== undefined ? parseDateInput(body.targetDate ?? undefined) : goal.targetDate;
    if (nextPeriod === GoalPeriod.TARGET_DATE && !nextTargetDate) {
      throw new Error("Meta por data precisa de targetDate.");
    }

    const updated = await prisma.categoryGoal.update({
      where: { id: goal.id },
      data,
      include: {
        category: {
          select: {
            id: true,
            name: true,
            type: true,
            color: true,
          },
        },
      },
    });

    const metrics = await computeGoalMetrics([updated]);
    return NextResponse.json({
      goal: {
        ...updated,
        metric: metrics.get(updated.id) ?? null,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao atualizar meta.",
      },
      { status: 400 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteParams) {
  const { goalId } = await context.params;

  const goal = await prisma.categoryGoal.findUnique({
    where: { id: goalId },
    select: { id: true },
  });
  if (!goal) {
    return NextResponse.json({ error: "Meta nao encontrada." }, { status: 404 });
  }

  await prisma.categoryGoal.delete({
    where: { id: goal.id },
  });

  return NextResponse.json({ deleted: true });
}
