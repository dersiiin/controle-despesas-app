import {
  RecurrenceFrequency,
  RecurrenceWeekendPolicy,
  type Prisma,
} from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncRecurringForCard } from "@/lib/recurrence";

type RouteParams = {
  params: Promise<{ cardId: string; ruleId: string }>;
};

type UpdateBody = {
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

function parseFrequency(value: string | undefined): RecurrenceFrequency | null {
  if (!value) {
    return null;
  }

  if (!Object.values(RecurrenceFrequency).includes(value as RecurrenceFrequency)) {
    throw new Error("Frequencia invalida.");
  }

  return value as RecurrenceFrequency;
}

function parseWeekendPolicy(value: string | undefined): RecurrenceWeekendPolicy | null {
  if (!value) {
    return null;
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

export async function PATCH(request: Request, context: RouteParams) {
  const { cardId, ruleId } = await context.params;

  let body: UpdateBody;
  try {
    body = (await request.json()) as UpdateBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const rule = await prisma.recurringRule.findFirst({
    where: {
      id: ruleId,
      cardId,
    },
  });
  if (!rule) {
    return NextResponse.json({ error: "Recorrencia nao encontrada." }, { status: 404 });
  }

  try {
    const data: Prisma.RecurringRuleUpdateInput = {};

    if (typeof body.description === "string") {
      const description = body.description.trim();
      if (!description) {
        throw new Error("Descricao nao pode ser vazia.");
      }
      data.description = description;
    }

    if (body.merchant !== undefined) {
      data.merchant = body.merchant?.trim() || null;
    }

    if (body.amountCents !== undefined || body.amount !== undefined) {
      const amountCents =
        Number.isInteger(body.amountCents) && Number(body.amountCents) > 0
          ? Number(body.amountCents)
          : parseAmountToCents(body.amount);
      if (!amountCents) {
        throw new Error("Valor invalido.");
      }
      data.amountCents = amountCents;
    }

    if (body.categoryId !== undefined) {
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
      data.category = categoryId
        ? {
            connect: {
              id: categoryId,
            },
          }
        : {
            disconnect: true,
          };
    }

    const nextFrequency = parseFrequency(body.frequency) ?? rule.frequency;
    if (body.frequency !== undefined) {
      data.frequency = nextFrequency;
    }

    if (body.intervalCount !== undefined) {
      const intervalCount = Number(body.intervalCount);
      if (!Number.isInteger(intervalCount) || intervalCount < 1 || intervalCount > 60) {
        throw new Error("Intervalo invalido.");
      }
      data.intervalCount = intervalCount;
    }

    if (body.dayOfMonth !== undefined) {
      const dayOfMonth = parseOptionalInteger(body.dayOfMonth);
      if (dayOfMonth != null && (dayOfMonth < 1 || dayOfMonth > 31)) {
        throw new Error("Dia do mes deve ser entre 1 e 31.");
      }
      data.dayOfMonth = dayOfMonth;
    }

    if (body.weekday !== undefined) {
      const weekday = parseOptionalInteger(body.weekday);
      if (weekday != null && (weekday < 0 || weekday > 6)) {
        throw new Error("Dia da semana deve ser entre 0 e 6.");
      }
      data.weekday = weekday;
    }

    if (body.startDate !== undefined) {
      const startDate = parseDateInput(body.startDate);
      if (!startDate) {
        throw new Error("Data inicial invalida.");
      }
      data.startDate = startDate;
    }

    if (body.endDate !== undefined) {
      data.endDate = parseDateInput(body.endDate ?? undefined);
    }

    if (body.weekendPolicy !== undefined) {
      data.weekendPolicy = parseWeekendPolicy(body.weekendPolicy) ?? rule.weekendPolicy;
    }

    if (body.notes !== undefined) {
      data.notes = body.notes?.trim() || null;
    }

    if (typeof body.isActive === "boolean") {
      data.isActive = body.isActive;
    }

    if (nextFrequency === RecurrenceFrequency.MONTHLY && body.weekday !== undefined) {
      data.weekday = null;
    }
    if (nextFrequency === RecurrenceFrequency.WEEKLY && body.dayOfMonth !== undefined) {
      data.dayOfMonth = null;
    }

    const updated = await prisma.recurringRule.update({
      where: { id: rule.id },
      data,
    });

    const sync = await syncRecurringForCard(cardId);
    return NextResponse.json({ rule: updated, sync });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao atualizar recorrencia.",
      },
      { status: 400 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteParams) {
  const { cardId, ruleId } = await context.params;

  const rule = await prisma.recurringRule.findFirst({
    where: {
      id: ruleId,
      cardId,
    },
    select: {
      id: true,
    },
  });
  if (!rule) {
    return NextResponse.json({ error: "Recorrencia nao encontrada." }, { status: 404 });
  }

  await prisma.recurringRule.delete({
    where: { id: rule.id },
  });

  return NextResponse.json({ deleted: true });
}
