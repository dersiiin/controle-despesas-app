export type BillingCycleInput = {
  closeDay: number;
  dueDay: number;
  paymentDay: number;
  referenceYear: number;
  referenceMonth: number;
};

export type BillingCycleDates = {
  closeDate: Date;
  dueDate: Date;
  paymentDate: Date;
};

export type BillingReference = {
  year: number;
  month: number;
};

function buildDate(year: number, month: number, day: number): Date {
  return new Date(year, month - 1, clampDayToMonth(year, month, day));
}

export function normalizeReference(year: number, month: number): BillingReference {
  const adjustedYear = year + Math.floor((month - 1) / 12);
  const adjustedMonth = ((month - 1) % 12 + 12) % 12 + 1;

  return {
    year: adjustedYear,
    month: adjustedMonth,
  };
}

export function addMonthsToReference(reference: BillingReference, months: number): BillingReference {
  return normalizeReference(reference.year, reference.month + months);
}

function nextMonth(year: number, month: number): BillingReference {
  return addMonthsToReference({ year, month }, 1);
}

function resolveDateAfter(baseDate: Date, day: number): Date {
  const baseYear = baseDate.getFullYear();
  const baseMonth = baseDate.getMonth() + 1;
  const sameMonthCandidate = buildDate(baseYear, baseMonth, day);

  if (sameMonthCandidate > baseDate) {
    return sameMonthCandidate;
  }

  const { year, month } = nextMonth(baseYear, baseMonth);
  return buildDate(year, month, day);
}

export function clampDayToMonth(year: number, month: number, day: number): number {
  const daysInMonth = new Date(year, month, 0).getDate();
  return Math.min(Math.max(day, 1), daysInMonth);
}

export function buildBillingCycleDates(input: BillingCycleInput): BillingCycleDates {
  const closeDate = buildDate(input.referenceYear, input.referenceMonth, input.closeDay);
  const dueDate = resolveDateAfter(closeDate, input.dueDay);
  const paymentDate = resolveDateAfter(closeDate, input.paymentDay);

  return {
    closeDate,
    dueDate,
    paymentDate,
  };
}

export function getReferenceFromDate(date: Date, closeDay: number): BillingReference {
  const currentReference = {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
  };
  const currentMonthCloseDay = clampDayToMonth(
    currentReference.year,
    currentReference.month,
    closeDay,
  );

  if (date.getDate() <= currentMonthCloseDay) {
    return currentReference;
  }

  return addMonthsToReference(currentReference, 1);
}

export function addMonthsToDate(date: Date, months: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const nextReference = normalizeReference(year, month + months);

  return new Date(
    nextReference.year,
    nextReference.month - 1,
    clampDayToMonth(nextReference.year, nextReference.month, day),
  );
}

export function getReferenceKey(reference: BillingReference): string {
  return `${reference.year}-${String(reference.month).padStart(2, "0")}`;
}
