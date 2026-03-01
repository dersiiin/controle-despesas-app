import {
  RecurrenceFrequency,
  RecurrenceStatus,
  RecurrenceWeekendPolicy,
  type Prisma,
  type RecurringOccurrence,
  type RecurringRule,
  type Transaction,
} from "@prisma/client";
import { addMonthsToDate, clampDayToMonth } from "@/lib/billing-cycle";
import { prisma } from "@/lib/prisma";

const DAY_IN_MS = 24 * 60 * 60 * 1000;

type RuleForGeneration = Pick<
  RecurringRule,
  | "id"
  | "cardId"
  | "amountCents"
  | "frequency"
  | "intervalCount"
  | "dayOfMonth"
  | "weekday"
  | "startDate"
  | "endDate"
  | "weekendPolicy"
  | "isActive"
>;

type SyncRecurringInput = {
  pastDays?: number;
  futureDays?: number;
};

type SyncRecurringResult = {
  rangeStart: Date;
  rangeEnd: Date;
  rulesProcessed: number;
  createdOccurrences: number;
  updatedOccurrences: number;
};

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, amount: number): Date {
  return new Date(date.getTime() + amount * DAY_IN_MS);
}

function buildDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function applyWeekendPolicy(date: Date, policy: RecurrenceWeekendPolicy): Date {
  const weekday = date.getDay();
  if (weekday !== 0 && weekday !== 6) {
    return date;
  }

  if (policy === RecurrenceWeekendPolicy.KEEP) {
    return date;
  }

  if (policy === RecurrenceWeekendPolicy.NEXT_BUSINESS) {
    return weekday === 6 ? addDays(date, 2) : addDays(date, 1);
  }

  return weekday === 6 ? addDays(date, -1) : addDays(date, -2);
}

function resolveMonthlyDueDate(rule: RuleForGeneration, referenceDate: Date): Date {
  const anchorDay = rule.dayOfMonth ?? rule.startDate.getDate();
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + 1;
  const day = clampDayToMonth(year, month, anchorDay);
  const rawDueDate = new Date(year, month - 1, day);

  return applyWeekendPolicy(rawDueDate, rule.weekendPolicy);
}

function resolveWeeklyStartDate(rule: RuleForGeneration): Date {
  const weekday = Number.isInteger(rule.weekday) ? Number(rule.weekday) : rule.startDate.getDay();
  const normalizedWeekday = ((weekday % 7) + 7) % 7;
  let dueDate = startOfDay(rule.startDate);

  while (dueDate.getDay() !== normalizedWeekday) {
    dueDate = addDays(dueDate, 1);
  }

  return applyWeekendPolicy(dueDate, rule.weekendPolicy);
}

function buildDueDates(rule: RuleForGeneration, rangeStart: Date, rangeEnd: Date): Date[] {
  if (!rule.isActive) {
    return [];
  }

  const safeRangeStart = startOfDay(rangeStart);
  const safeRangeEnd = startOfDay(rangeEnd);
  if (safeRangeEnd.getTime() < safeRangeStart.getTime()) {
    return [];
  }

  const intervalCount = Math.max(1, rule.intervalCount);
  const dueDates: Date[] = [];

  if (rule.frequency === RecurrenceFrequency.WEEKLY) {
    const intervalDays = intervalCount * 7;
    let dueDate = resolveWeeklyStartDate(rule);

    while (dueDate.getTime() < safeRangeStart.getTime()) {
      dueDate = addDays(dueDate, intervalDays);
    }

    while (dueDate.getTime() <= safeRangeEnd.getTime()) {
      if (dueDate.getTime() >= startOfDay(rule.startDate).getTime()) {
        if (!rule.endDate || dueDate.getTime() <= startOfDay(rule.endDate).getTime()) {
          dueDates.push(startOfDay(dueDate));
        }
      }

      dueDate = addDays(dueDate, intervalDays);
    }

    return dueDates;
  }

  const guardDate = addMonthsToDate(safeRangeEnd, intervalCount + 1);
  let monthOffset = 0;
  while (true) {
    const referenceDate = addMonthsToDate(rule.startDate, monthOffset);
    if (referenceDate.getTime() > guardDate.getTime()) {
      break;
    }

    const dueDate = resolveMonthlyDueDate(rule, referenceDate);
    const normalizedDueDate = startOfDay(dueDate);
    const isWithinRulePeriod =
      normalizedDueDate.getTime() >= startOfDay(rule.startDate).getTime() &&
      (!rule.endDate || normalizedDueDate.getTime() <= startOfDay(rule.endDate).getTime());
    const isWithinTargetRange =
      normalizedDueDate.getTime() >= safeRangeStart.getTime() &&
      normalizedDueDate.getTime() <= safeRangeEnd.getTime();

    if (isWithinRulePeriod && isWithinTargetRange) {
      dueDates.push(normalizedDueDate);
    }

    monthOffset += intervalCount;
  }

  return dueDates;
}

type GenerateRuleResult = {
  created: number;
  updated: number;
};

export async function generateOccurrencesForRule(
  rule: RuleForGeneration,
  rangeStart: Date,
  rangeEnd: Date,
): Promise<GenerateRuleResult> {
  const dueDates = buildDueDates(rule, rangeStart, rangeEnd);
  if (dueDates.length === 0) {
    return { created: 0, updated: 0 };
  }

  const existing = await prisma.recurringOccurrence.findMany({
    where: {
      ruleId: rule.id,
      dueDate: {
        gte: startOfDay(rangeStart),
        lte: startOfDay(rangeEnd),
      },
    },
    select: {
      id: true,
      dueDate: true,
      amountCents: true,
      status: true,
      transactionId: true,
    },
  });

  const existingByKey = new Map(existing.map((row) => [buildDateKey(row.dueDate), row]));
  const rowsToCreate: Prisma.RecurringOccurrenceCreateManyInput[] = [];
  const rowsToUpdate = [] as Array<{ id: string; amountCents: number }>;

  for (const dueDate of dueDates) {
    const key = buildDateKey(dueDate);
    const existingRow = existingByKey.get(key);
    if (!existingRow) {
      rowsToCreate.push({
        ruleId: rule.id,
        cardId: rule.cardId,
        dueDate,
        amountCents: rule.amountCents,
        status: RecurrenceStatus.PLANNED,
      });
      continue;
    }

    const canUpdateAmount =
      existingRow.status === RecurrenceStatus.PLANNED && !existingRow.transactionId;
    if (canUpdateAmount && existingRow.amountCents !== rule.amountCents) {
      rowsToUpdate.push({
        id: existingRow.id,
        amountCents: rule.amountCents,
      });
    }
  }

  if (rowsToCreate.length > 0) {
    await prisma.recurringOccurrence.createMany({
      data: rowsToCreate,
    });
  }

  for (const item of rowsToUpdate) {
    await prisma.recurringOccurrence.update({
      where: { id: item.id },
      data: { amountCents: item.amountCents },
    });
  }

  return {
    created: rowsToCreate.length,
    updated: rowsToUpdate.length,
  };
}

export async function syncRecurringForCard(
  cardId: string,
  input: SyncRecurringInput = {},
): Promise<SyncRecurringResult> {
  const today = startOfDay(new Date());
  const rangeStart = addDays(today, -(input.pastDays ?? 45));
  const rangeEnd = addDays(today, input.futureDays ?? 120);

  const rules = await prisma.recurringRule.findMany({
    where: {
      cardId,
      isActive: true,
    },
    select: {
      id: true,
      cardId: true,
      amountCents: true,
      frequency: true,
      intervalCount: true,
      dayOfMonth: true,
      weekday: true,
      startDate: true,
      endDate: true,
      weekendPolicy: true,
      isActive: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  let createdOccurrences = 0;
  let updatedOccurrences = 0;
  for (const rule of rules) {
    const generated = await generateOccurrencesForRule(rule, rangeStart, rangeEnd);
    createdOccurrences += generated.created;
    updatedOccurrences += generated.updated;
  }

  return {
    rangeStart,
    rangeEnd,
    rulesProcessed: rules.length,
    createdOccurrences,
    updatedOccurrences,
  };
}

type LinkableTransaction = Pick<
  Transaction,
  "id" | "cardId" | "description" | "merchant" | "occurredAt" | "amountCents" | "installmentId"
>;

function scoreOccurrenceMatch(
  occurrence: {
    dueDate: Date;
    rule: { description: string; merchant: string | null };
  },
  transaction: LinkableTransaction,
): number {
  const txDescription = normalizeText(transaction.description);
  const ruleDescription = normalizeText(occurrence.rule.description);
  const txMerchant = normalizeText(transaction.merchant);
  const ruleMerchant = normalizeText(occurrence.rule.merchant);

  let score = 0;
  if (txDescription && ruleDescription && txDescription === ruleDescription) {
    score += 100;
  } else if (txDescription && ruleDescription && txDescription.includes(ruleDescription)) {
    score += 70;
  } else if (txDescription && ruleDescription && ruleDescription.includes(txDescription)) {
    score += 70;
  }

  if (txMerchant && ruleMerchant && txMerchant === ruleMerchant) {
    score += 35;
  }

  const dueDate = startOfDay(occurrence.dueDate);
  const txDate = startOfDay(transaction.occurredAt);
  const dateDistance = Math.round(Math.abs(dueDate.getTime() - txDate.getTime()) / DAY_IN_MS);
  score += Math.max(0, 15 - dateDistance);

  return score;
}

export async function tryLinkRecurringOccurrenceToTransaction(
  transaction: LinkableTransaction,
): Promise<RecurringOccurrence | null> {
  if (transaction.amountCents <= 0 || transaction.installmentId) {
    return null;
  }

  const txDate = startOfDay(transaction.occurredAt);
  const windowStart = addDays(txDate, -7);
  const windowEnd = addDays(txDate, 7);

  const candidates = await prisma.recurringOccurrence.findMany({
    where: {
      cardId: transaction.cardId,
      amountCents: transaction.amountCents,
      status: RecurrenceStatus.PLANNED,
      transactionId: null,
      dueDate: {
        gte: windowStart,
        lte: windowEnd,
      },
      rule: {
        isActive: true,
      },
    },
    include: {
      rule: {
        select: {
          description: true,
          merchant: true,
        },
      },
    },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
  });

  if (candidates.length === 0) {
    return null;
  }

  const scored = candidates
    .map((candidate) => ({
      candidate,
      score: scoreOccurrenceMatch(candidate, transaction),
    }))
    .sort((left, right) => right.score - left.score);

  const best = scored[0];
  if (!best || best.score < 60) {
    return null;
  }

  return prisma.recurringOccurrence.update({
    where: { id: best.candidate.id },
    data: {
      transactionId: transaction.id,
      status: RecurrenceStatus.COMPLETED,
      completedAt: txDate,
    },
  });
}
