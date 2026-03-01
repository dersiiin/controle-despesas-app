import {
  RecurrenceFrequency,
  RecurrenceWeekendPolicy,
  type Prisma,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncRecurringForCard } from "@/lib/recurrence";

type RouteParams = {
  params: Promise<{ cardId: string }>;
};

type RecurringRuleBody = {
  description?: string;
  merchant?: string | null;
  amount?: string | number;
  amountCents?: number;
  categoryId?: string | null;
  frequency?: string;
  intervalCount?: number;
  dayOfMonth?: number | null;
  weekday?: number | null;
  startDate?: string;
  endDate?: string | null;
  weekendPolicy?: string;
  notes?: string | null;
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

function parseFrequency(value: string | undefined): RecurrenceFrequency {
  if (!value) {
    return RecurrenceFrequency.MONTHLY;
  }

  if (!Object.values(RecurrenceFrequency).includes(value as RecurrenceFrequency)) {
    throw new Error("Frequencia invalida.");
  }

  return value as RecurrenceFrequency;
}

function parseWeekendPolicy(value: string | undefined): RecurrenceWeekendPolicy {
  if (!value) {
    return RecurrenceWeekendPolicy.KEEP;
  }

  if (!Object.values(RecurrenceWeekendPolicy).includes(value as RecurrenceWeekendPolicy)) {
    throw new Error("Politica de fim de semana invalida.");
  }

  return value as RecurrenceWeekendPolicy;
}

function parseOptionalInteger(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error("Campo inteiro invalido.");
  }

  return parsed;
}

export async function GET(_request: Request, context: RouteParams) {
  const { cardId } = await context.params;

  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: { id: true },
  });
  if (!card) {
    return NextResponse.json({ error: "Cartao nao encontrado." }, { status: 404 });
  }

  const sync = await syncRecurringForCard(cardId);
  const now = new Date();
  const rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 45);
  const rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 120);

  const rules = await prisma.recurringRule.findMany({
    where: { cardId },
    include: {
      category: {
        select: {
          id: true,
          name: true,
          type: true,
        },
      },
      occurrences: {
        where: {
          dueDate: {
            gte: rangeStart,
            lte: rangeEnd,
          },
        },
        include: {
          transaction: {
            select: {
              id: true,
              occurredAt: true,
              description: true,
              amountCents: true,
            },
          },
        },
        orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });

  return NextResponse.json({
    sync,
    rules,
    range: {
      start: rangeStart,
      end: rangeEnd,
    },
  });
}

export async function POST(request: Request, context: RouteParams) {
  const { cardId } = await context.params;

  let body: RecurringRuleBody;
  try {
    body = (await request.json()) as RecurringRuleBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: { id: true },
  });
  if (!card) {
    return NextResponse.json({ error: "Cartao nao encontrado." }, { status: 404 });
  }

  try {
    const description = body.description?.trim() ?? "";
    if (!description) {
      throw new Error("Descricao e obrigatoria.");
    }

    const amountCents =
      Number.isInteger(body.amountCents) && Number(body.amountCents) > 0
        ? Number(body.amountCents)
        : parseAmountToCents(body.amount);
    if (!amountCents) {
      throw new Error("Valor invalido.");
    }

    const frequency = parseFrequency(body.frequency);
    const weekendPolicy = parseWeekendPolicy(body.weekendPolicy);
    const intervalCount = Math.max(1, Number(body.intervalCount ?? 1));
    if (!Number.isInteger(intervalCount) || intervalCount > 60) {
      throw new Error("Intervalo invalido.");
    }

    const startDate = parseDateInput(body.startDate) ?? new Date();
    const endDate = parseDateInput(body.endDate ?? undefined);
    if (endDate && endDate.getTime() < startDate.getTime()) {
      throw new Error("Data final nao pode ser menor que a data inicial.");
    }

    const dayOfMonth = parseOptionalInteger(body.dayOfMonth);
    const weekday = parseOptionalInteger(body.weekday);
    if (frequency === RecurrenceFrequency.MONTHLY) {
      if (dayOfMonth != null && (dayOfMonth < 1 || dayOfMonth > 31)) {
        throw new Error("Dia do mes deve ser entre 1 e 31.");
      }
    }

    if (frequency === RecurrenceFrequency.WEEKLY) {
      const safeWeekday = weekday ?? startDate.getDay();
      if (safeWeekday < 0 || safeWeekday > 6) {
        throw new Error("Dia da semana deve ser entre 0 e 6.");
      }
    }

    const categoryId = body.categoryId?.trim() || null;
    if (categoryId) {
      const category = await prisma.category.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });
      if (!category) {
        throw new Error("Categoria nao encontrada.");
      }
    }

    const createData: Prisma.RecurringRuleCreateInput = {
      card: {
        connect: {
          id: cardId,
        },
      },
      category: categoryId
        ? {
            connect: {
              id: categoryId,
            },
          }
        : undefined,
      description,
      merchant: body.merchant?.trim() || null,
      amountCents,
      frequency,
      intervalCount,
      dayOfMonth: frequency === RecurrenceFrequency.MONTHLY ? dayOfMonth : null,
      weekday:
        frequency === RecurrenceFrequency.WEEKLY
          ? (weekday ?? startDate.getDay())
          : null,
      startDate,
      endDate,
      weekendPolicy,
      notes: body.notes?.trim() || null,
    };

    const rule = await prisma.recurringRule.create({
      data: createData,
    });

    const sync = await syncRecurringForCard(cardId);
    return NextResponse.json({ rule, sync }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao criar recorrencia.",
      },
      { status: 400 },
    );
  }
}
