import { GoalFundingStyle, GoalPeriod, type Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { computeGoalMetrics } from "@/lib/goals";
import { prisma } from "@/lib/prisma";

type GoalCreateBody = {
  categoryId?: string;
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

function parsePeriod(value: string | undefined): GoalPeriod {
  if (!value) {
    return GoalPeriod.MONTHLY;
  }
  if (!Object.values(GoalPeriod).includes(value as GoalPeriod)) {
    throw new Error("Periodo invalido.");
  }
  return value as GoalPeriod;
}

function parseFundingStyle(value: string | undefined): GoalFundingStyle {
  if (!value) {
    return GoalFundingStyle.FULL;
  }
  if (!Object.values(GoalFundingStyle).includes(value as GoalFundingStyle)) {
    throw new Error("Modo de meta invalido.");
  }
  return value as GoalFundingStyle;
}

export async function GET() {
  const goals = await prisma.categoryGoal.findMany({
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
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });

  const metrics = await computeGoalMetrics(goals);

  return NextResponse.json({
    goals: goals.map((goal) => ({
      ...goal,
      metric: metrics.get(goal.id) ?? null,
    })),
  });
}

export async function POST(request: Request) {
  let body: GoalCreateBody;
  try {
    body = (await request.json()) as GoalCreateBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  try {
    const categoryId = body.categoryId?.trim() || "";
    if (!categoryId) {
      throw new Error("Categoria e obrigatoria.");
    }

    const category = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true, type: true },
    });
    if (!category) {
      throw new Error("Categoria nao encontrada.");
    }

    const amountCents =
      Number.isInteger(body.amountCents) && Number(body.amountCents) > 0
        ? Number(body.amountCents)
        : parseAmountToCents(body.amount);
    if (!amountCents) {
      throw new Error("Valor da meta invalido.");
    }

    const period = parsePeriod(body.period);
    const fundingStyle = parseFundingStyle(body.fundingStyle);
    const startDate = parseDateInput(body.startDate ?? undefined);
    const targetDate = parseDateInput(body.targetDate ?? undefined);

    if (period === GoalPeriod.TARGET_DATE && !targetDate) {
      throw new Error("Meta por data precisa de targetDate.");
    }

    if (targetDate && startDate && targetDate.getTime() < startDate.getTime()) {
      throw new Error("targetDate nao pode ser menor que startDate.");
    }

    const createData: Prisma.CategoryGoalCreateInput = {
      category: {
        connect: {
          id: category.id,
        },
      },
      name: body.name?.trim() || null,
      period,
      fundingStyle,
      amountCents,
      startDate,
      targetDate,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    };

    const goal = await prisma.categoryGoal.create({
      data: createData,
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

    const metrics = await computeGoalMetrics([goal]);
    return NextResponse.json(
      {
        goal: {
          ...goal,
          metric: metrics.get(goal.id) ?? null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao criar meta.",
      },
      { status: 400 },
    );
  }
}
