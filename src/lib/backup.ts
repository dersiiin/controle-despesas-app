import { promises as fs } from "node:fs";
import path from "node:path";
import {
  GoalFundingStyle,
  GoalPeriod,
  CategoryType,
  PaymentMethod,
  RecurrenceFrequency,
  RecurrenceStatus,
  RecurrenceWeekendPolicy,
  StatementStatus,
  TransactionKind,
  type CategoryGoal,
  type Card,
  type Category,
  type Installment,
  type InstallmentPlan,
  type Payment,
  type Prisma,
  type RecurringOccurrence,
  type RecurringRule,
  type Statement,
  type Transaction,
  type TransactionAttachment,
  type Watchlist,
  type WatchlistCategory,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";

const BACKUP_VERSION = 2;

export const BACKUP_DATASETS = [
  "cards",
  "categories",
  "statements",
  "installmentPlans",
  "installments",
  "transactions",
  "payments",
  "recurringRules",
  "recurringOccurrences",
  "categoryGoals",
  "watchlists",
  "watchlistCategories",
  "transactionAttachments",
] as const;

export type BackupDataset = (typeof BACKUP_DATASETS)[number];

type BackupData = {
  cards: Card[];
  categories: Category[];
  statements: Statement[];
  installmentPlans: InstallmentPlan[];
  installments: Installment[];
  transactions: Transaction[];
  payments: Payment[];
  recurringRules: RecurringRule[];
  recurringOccurrences: RecurringOccurrence[];
  categoryGoals: CategoryGoal[];
  watchlists: Watchlist[];
  watchlistCategories: WatchlistCategory[];
  transactionAttachments: TransactionAttachment[];
};

export type BackupPayload = {
  version: number;
  exportedAt: string;
  app: string;
  data: BackupData;
};

export type RestoreSummary = {
  restoredAt: string;
  counts: Record<BackupDataset, number>;
};

export type DatabaseSnapshotSummary = {
  createdAt: string;
  filename: string;
  fullPath: string;
  sizeBytes: number;
};

function toCsvValue(value: unknown): string {
  if (value == null) {
    return "";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "string") {
    const escaped = value.replace(/"/g, "\"\"");
    return /[",\n\r]/.test(value) ? `"${escaped}"` : escaped;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  const json = JSON.stringify(value);
  const escaped = json.replace(/"/g, "\"\"");
  return /[",\n\r]/.test(json) ? `"${escaped}"` : escaped;
}

function rowsToCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) {
    return "";
  }

  const firstKeys = Object.keys(rows[0]);
  const extraKeys = Array.from(
    new Set(rows.flatMap((row) => Object.keys(row).filter((key) => !firstKeys.includes(key)))),
  ).sort((a, b) => a.localeCompare(b));
  const columns = [...firstKeys, ...extraKeys];

  const lines = [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => toCsvValue(row[column])).join(",")),
  ];

  return lines.join("\n");
}

function ensureRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Campo '${fieldName}' invalido no backup.`);
  }

  return value as Record<string, unknown>;
}

function ensureString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Campo '${fieldName}' invalido no backup.`);
  }

  return value;
}

function ensureInteger(value: unknown, fieldName: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`Campo '${fieldName}' invalido no backup.`);
  }

  return parsed;
}

function ensureNullableInteger(value: unknown, fieldName: string): number | null {
  if (value == null) {
    return null;
  }

  return ensureInteger(value, fieldName);
}

function ensureNullableString(value: unknown): string | null {
  if (value == null) {
    return null;
  }

  if (typeof value !== "string") {
    return null;
  }

  return value;
}

function ensureDate(value: unknown, fieldName: string): Date {
  const parsed = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Campo '${fieldName}' invalido no backup.`);
  }

  return parsed;
}

function ensureNullableDate(value: unknown, fieldName: string): Date | null {
  if (value == null) {
    return null;
  }

  return ensureDate(value, fieldName);
}

function ensureEnum<T extends string>(
  value: unknown,
  fieldName: string,
  allowed: readonly T[],
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new Error(`Campo '${fieldName}' invalido no backup.`);
  }

  return value as T;
}

function getArrayField(payloadData: Record<string, unknown>, fieldName: BackupDataset): unknown[] {
  const value = payloadData[fieldName];
  if (!Array.isArray(value)) {
    throw new Error(`Campo '${fieldName}' ausente ou invalido no backup.`);
  }

  return value;
}

function normalizeBackupPayload(input: unknown): BackupPayload {
  const payload = ensureRecord(input, "backup");
  const dataCandidate = payload.data ?? payload;
  const data = ensureRecord(dataCandidate, "data");

  const cards = getArrayField(data, "cards");
  const categories = getArrayField(data, "categories");
  const statements = getArrayField(data, "statements");
  const installmentPlans = getArrayField(data, "installmentPlans");
  const installments = getArrayField(data, "installments");
  const transactions = getArrayField(data, "transactions");
  const payments = getArrayField(data, "payments");
  const recurringRules = getArrayField(data, "recurringRules");
  const recurringOccurrences = getArrayField(data, "recurringOccurrences");
  const categoryGoals = getArrayField(data, "categoryGoals");
  const watchlists = getArrayField(data, "watchlists");
  const watchlistCategories = getArrayField(data, "watchlistCategories");
  const transactionAttachments = getArrayField(data, "transactionAttachments");

  return {
    version: Number(payload.version) || BACKUP_VERSION,
    exportedAt:
      typeof payload.exportedAt === "string" ? payload.exportedAt : new Date().toISOString(),
    app: typeof payload.app === "string" ? payload.app : "controle-despesas-app",
    data: {
      cards: cards as Card[],
      categories: categories as Category[],
      statements: statements as Statement[],
      installmentPlans: installmentPlans as InstallmentPlan[],
      installments: installments as Installment[],
      transactions: transactions as Transaction[],
      payments: payments as Payment[],
      recurringRules: recurringRules as RecurringRule[],
      recurringOccurrences: recurringOccurrences as RecurringOccurrence[],
      categoryGoals: categoryGoals as CategoryGoal[],
      watchlists: watchlists as Watchlist[],
      watchlistCategories: watchlistCategories as WatchlistCategory[],
      transactionAttachments: transactionAttachments as TransactionAttachment[],
    },
  };
}

async function createManyInChunks<T>(
  rows: T[],
  create: (chunk: T[]) => Promise<{ count: number }>,
  chunkSize = 500,
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  let count = 0;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const created = await create(chunk);
    count += created.count;
  }

  return count;
}

function toCardCreateManyInput(rows: Card[]): Prisma.CardCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `cards[${index}]`);
    return {
      id: ensureString(item.id, `cards[${index}].id`),
      name: ensureString(item.name, `cards[${index}].name`),
      issuer: ensureNullableString(item.issuer),
      closeDay: ensureInteger(item.closeDay, `cards[${index}].closeDay`),
      dueDay: ensureInteger(item.dueDay, `cards[${index}].dueDay`),
      paymentDay: ensureInteger(item.paymentDay, `cards[${index}].paymentDay`),
      creditLimitCents: ensureNullableInteger(
        item.creditLimitCents,
        `cards[${index}].creditLimitCents`,
      ),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `cards[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `cards[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toCategoryCreateManyInput(rows: Category[]): Prisma.CategoryCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `categories[${index}]`);
    return {
      id: ensureString(item.id, `categories[${index}].id`),
      name: ensureString(item.name, `categories[${index}].name`),
      type: ensureEnum(item.type, `categories[${index}].type`, [
        CategoryType.EXPENSE,
        CategoryType.INCOME,
        CategoryType.TRANSFER,
      ]),
      color: ensureNullableString(item.color),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `categories[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `categories[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toStatementCreateManyInput(rows: Statement[]): Prisma.StatementCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `statements[${index}]`);
    return {
      id: ensureString(item.id, `statements[${index}].id`),
      cardId: ensureString(item.cardId, `statements[${index}].cardId`),
      referenceYear: ensureInteger(item.referenceYear, `statements[${index}].referenceYear`),
      referenceMonth: ensureInteger(item.referenceMonth, `statements[${index}].referenceMonth`),
      closeDate: ensureDate(item.closeDate, `statements[${index}].closeDate`),
      dueDate: ensureDate(item.dueDate, `statements[${index}].dueDate`),
      plannedPaymentDate: ensureNullableDate(
        item.plannedPaymentDate,
        `statements[${index}].plannedPaymentDate`,
      ),
      paidAt: ensureNullableDate(item.paidAt, `statements[${index}].paidAt`),
      status: ensureEnum(item.status, `statements[${index}].status`, [
        StatementStatus.OPEN,
        StatementStatus.CLOSED,
        StatementStatus.PAID,
      ]),
      totalAmountCents: ensureInteger(item.totalAmountCents, `statements[${index}].totalAmountCents`),
      minimumAmountCents: ensureNullableInteger(
        item.minimumAmountCents,
        `statements[${index}].minimumAmountCents`,
      ),
      notes: ensureNullableString(item.notes),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `statements[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `statements[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toInstallmentPlanCreateManyInput(
  rows: InstallmentPlan[],
): Prisma.InstallmentPlanCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `installmentPlans[${index}]`);
    return {
      id: ensureString(item.id, `installmentPlans[${index}].id`),
      cardId: ensureString(item.cardId, `installmentPlans[${index}].cardId`),
      categoryId: ensureNullableString(item.categoryId),
      description: ensureString(item.description, `installmentPlans[${index}].description`),
      merchant: ensureNullableString(item.merchant),
      purchaseDate: ensureDate(item.purchaseDate, `installmentPlans[${index}].purchaseDate`),
      totalInstallments: ensureInteger(
        item.totalInstallments,
        `installmentPlans[${index}].totalInstallments`,
      ),
      totalAmountCents: ensureInteger(
        item.totalAmountCents,
        `installmentPlans[${index}].totalAmountCents`,
      ),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `installmentPlans[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `installmentPlans[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toInstallmentCreateManyInput(rows: Installment[]): Prisma.InstallmentCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `installments[${index}]`);
    return {
      id: ensureString(item.id, `installments[${index}].id`),
      planId: ensureString(item.planId, `installments[${index}].planId`),
      statementId: ensureNullableString(item.statementId),
      sequence: ensureInteger(item.sequence, `installments[${index}].sequence`),
      amountCents: ensureInteger(item.amountCents, `installments[${index}].amountCents`),
      dueDate: ensureDate(item.dueDate, `installments[${index}].dueDate`),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `installments[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `installments[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toTransactionCreateManyInput(rows: Transaction[]): Prisma.TransactionCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `transactions[${index}]`);
    return {
      id: ensureString(item.id, `transactions[${index}].id`),
      cardId: ensureString(item.cardId, `transactions[${index}].cardId`),
      statementId: ensureNullableString(item.statementId),
      categoryId: ensureNullableString(item.categoryId),
      kind: ensureEnum(item.kind, `transactions[${index}].kind`, [
        TransactionKind.PURCHASE,
        TransactionKind.INSTALLMENT,
        TransactionKind.PURCHASE_REFUND,
        TransactionKind.FEE,
        TransactionKind.INTEREST,
        TransactionKind.ADJUSTMENT,
      ]),
      description: ensureString(item.description, `transactions[${index}].description`),
      merchant: ensureNullableString(item.merchant),
      occurredAt: ensureDate(item.occurredAt, `transactions[${index}].occurredAt`),
      postedAt: ensureNullableDate(item.postedAt, `transactions[${index}].postedAt`),
      amountCents: ensureInteger(item.amountCents, `transactions[${index}].amountCents`),
      sourceFile: ensureNullableString(item.sourceFile),
      externalId: ensureNullableString(item.externalId),
      installmentId: ensureNullableString(item.installmentId),
      note: ensureNullableString(item.note),
      reviewedAt: ensureNullableDate(item.reviewedAt, `transactions[${index}].reviewedAt`),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `transactions[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `transactions[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toRecurringRuleCreateManyInput(
  rows: RecurringRule[],
): Prisma.RecurringRuleCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `recurringRules[${index}]`);
    return {
      id: ensureString(item.id, `recurringRules[${index}].id`),
      cardId: ensureString(item.cardId, `recurringRules[${index}].cardId`),
      categoryId: ensureNullableString(item.categoryId),
      description: ensureString(item.description, `recurringRules[${index}].description`),
      merchant: ensureNullableString(item.merchant),
      amountCents: ensureInteger(item.amountCents, `recurringRules[${index}].amountCents`),
      frequency: ensureEnum(item.frequency, `recurringRules[${index}].frequency`, [
        RecurrenceFrequency.MONTHLY,
        RecurrenceFrequency.WEEKLY,
      ]),
      intervalCount: ensureInteger(item.intervalCount, `recurringRules[${index}].intervalCount`),
      dayOfMonth: ensureNullableInteger(item.dayOfMonth, `recurringRules[${index}].dayOfMonth`),
      weekday: ensureNullableInteger(item.weekday, `recurringRules[${index}].weekday`),
      startDate: ensureDate(item.startDate, `recurringRules[${index}].startDate`),
      endDate: ensureNullableDate(item.endDate, `recurringRules[${index}].endDate`),
      weekendPolicy: ensureEnum(item.weekendPolicy, `recurringRules[${index}].weekendPolicy`, [
        RecurrenceWeekendPolicy.KEEP,
        RecurrenceWeekendPolicy.NEXT_BUSINESS,
        RecurrenceWeekendPolicy.PREVIOUS_BUSINESS,
      ]),
      isActive: Boolean(item.isActive),
      notes: ensureNullableString(item.notes),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `recurringRules[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `recurringRules[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toRecurringOccurrenceCreateManyInput(
  rows: RecurringOccurrence[],
): Prisma.RecurringOccurrenceCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `recurringOccurrences[${index}]`);
    return {
      id: ensureString(item.id, `recurringOccurrences[${index}].id`),
      ruleId: ensureString(item.ruleId, `recurringOccurrences[${index}].ruleId`),
      cardId: ensureString(item.cardId, `recurringOccurrences[${index}].cardId`),
      dueDate: ensureDate(item.dueDate, `recurringOccurrences[${index}].dueDate`),
      amountCents: ensureInteger(item.amountCents, `recurringOccurrences[${index}].amountCents`),
      status: ensureEnum(item.status, `recurringOccurrences[${index}].status`, [
        RecurrenceStatus.PLANNED,
        RecurrenceStatus.COMPLETED,
        RecurrenceStatus.SKIPPED,
      ]),
      transactionId: ensureNullableString(item.transactionId),
      completedAt: ensureNullableDate(item.completedAt, `recurringOccurrences[${index}].completedAt`),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `recurringOccurrences[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `recurringOccurrences[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toCategoryGoalCreateManyInput(rows: CategoryGoal[]): Prisma.CategoryGoalCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `categoryGoals[${index}]`);
    return {
      id: ensureString(item.id, `categoryGoals[${index}].id`),
      categoryId: ensureString(item.categoryId, `categoryGoals[${index}].categoryId`),
      name: ensureNullableString(item.name),
      period: ensureEnum(item.period, `categoryGoals[${index}].period`, [
        GoalPeriod.MONTHLY,
        GoalPeriod.ANNUAL,
        GoalPeriod.TARGET_DATE,
      ]),
      fundingStyle: ensureEnum(item.fundingStyle, `categoryGoals[${index}].fundingStyle`, [
        GoalFundingStyle.FULL,
        GoalFundingStyle.TOP_UP,
      ]),
      amountCents: ensureInteger(item.amountCents, `categoryGoals[${index}].amountCents`),
      startDate: ensureNullableDate(item.startDate, `categoryGoals[${index}].startDate`),
      targetDate: ensureNullableDate(item.targetDate, `categoryGoals[${index}].targetDate`),
      isActive: Boolean(item.isActive),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `categoryGoals[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `categoryGoals[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toWatchlistCreateManyInput(rows: Watchlist[]): Prisma.WatchlistCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `watchlists[${index}]`);
    return {
      id: ensureString(item.id, `watchlists[${index}].id`),
      name: ensureString(item.name, `watchlists[${index}].name`),
      monthlyLimitCents: ensureInteger(
        item.monthlyLimitCents,
        `watchlists[${index}].monthlyLimitCents`,
      ),
      isActive: Boolean(item.isActive),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `watchlists[${index}].createdAt`)
          : new Date(),
      updatedAt:
        item.updatedAt != null
          ? ensureDate(item.updatedAt, `watchlists[${index}].updatedAt`)
          : new Date(),
    };
  });
}

function toWatchlistCategoryCreateManyInput(
  rows: WatchlistCategory[],
): Prisma.WatchlistCategoryCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `watchlistCategories[${index}]`);
    return {
      watchlistId: ensureString(item.watchlistId, `watchlistCategories[${index}].watchlistId`),
      categoryId: ensureString(item.categoryId, `watchlistCategories[${index}].categoryId`),
    };
  });
}

function toTransactionAttachmentCreateManyInput(
  rows: TransactionAttachment[],
): Prisma.TransactionAttachmentCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `transactionAttachments[${index}]`);
    return {
      id: ensureString(item.id, `transactionAttachments[${index}].id`),
      transactionId: ensureString(
        item.transactionId,
        `transactionAttachments[${index}].transactionId`,
      ),
      label: ensureString(item.label, `transactionAttachments[${index}].label`),
      filePath: ensureString(item.filePath, `transactionAttachments[${index}].filePath`),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `transactionAttachments[${index}].createdAt`)
          : new Date(),
    };
  });
}

function toPaymentCreateManyInput(rows: Payment[]): Prisma.PaymentCreateManyInput[] {
  return rows.map((row, index) => {
    const item = ensureRecord(row, `payments[${index}]`);
    return {
      id: ensureString(item.id, `payments[${index}].id`),
      cardId: ensureString(item.cardId, `payments[${index}].cardId`),
      statementId: ensureNullableString(item.statementId),
      paidAt: ensureDate(item.paidAt, `payments[${index}].paidAt`),
      amountCents: ensureInteger(item.amountCents, `payments[${index}].amountCents`),
      method: ensureEnum(item.method, `payments[${index}].method`, [
        PaymentMethod.PIX,
        PaymentMethod.DEBIT_ACCOUNT,
        PaymentMethod.BANK_SLIP,
        PaymentMethod.CASH,
        PaymentMethod.OTHER,
      ]),
      notes: ensureNullableString(item.notes),
      createdAt:
        item.createdAt != null
          ? ensureDate(item.createdAt, `payments[${index}].createdAt`)
          : new Date(),
    };
  });
}

function resolveDatabasePath(): string {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !databaseUrl.startsWith("file:")) {
    throw new Error("DATABASE_URL deve ser SQLite no formato file:.");
  }

  const rawPath = databaseUrl.slice("file:".length);
  if (!rawPath) {
    throw new Error("DATABASE_URL invalida.");
  }

  return path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
}

export async function buildBackupPayload(): Promise<BackupPayload> {
  const [
    cards,
    categories,
    statements,
    installmentPlans,
    installments,
    transactions,
    payments,
    recurringRules,
    recurringOccurrences,
    categoryGoals,
    watchlists,
    watchlistCategories,
    transactionAttachments,
  ] =
    await Promise.all([
      prisma.card.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      prisma.category.findMany({ orderBy: [{ type: "asc" }, { name: "asc" }] }),
      prisma.statement.findMany({
        orderBy: [{ referenceYear: "asc" }, { referenceMonth: "asc" }, { id: "asc" }],
      }),
      prisma.installmentPlan.findMany({
        orderBy: [{ purchaseDate: "asc" }, { id: "asc" }],
      }),
      prisma.installment.findMany({
        orderBy: [{ planId: "asc" }, { sequence: "asc" }, { id: "asc" }],
      }),
      prisma.transaction.findMany({
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      }),
      prisma.payment.findMany({
        orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      }),
      prisma.recurringRule.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      prisma.recurringOccurrence.findMany({
        orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      }),
      prisma.categoryGoal.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      prisma.watchlist.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      prisma.watchlistCategory.findMany({
        orderBy: [{ watchlistId: "asc" }, { categoryId: "asc" }],
      }),
      prisma.transactionAttachment.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);

  return {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: "controle-despesas-app",
    data: {
      cards,
      categories,
      statements,
      installmentPlans,
      installments,
      transactions,
      payments,
      recurringRules,
      recurringOccurrences,
      categoryGoals,
      watchlists,
      watchlistCategories,
      transactionAttachments,
    },
  };
}

export async function exportDatasetCsv(dataset: BackupDataset): Promise<string> {
  const backup = await buildBackupPayload();
  const rows = backup.data[dataset] as Array<Record<string, unknown>>;
  return rowsToCsv(rows);
}

export async function restoreFromBackup(input: unknown): Promise<RestoreSummary> {
  const backup = normalizeBackupPayload(input);

  const cards = toCardCreateManyInput(backup.data.cards);
  const categories = toCategoryCreateManyInput(backup.data.categories);
  const statements = toStatementCreateManyInput(backup.data.statements);
  const installmentPlans = toInstallmentPlanCreateManyInput(backup.data.installmentPlans);
  const installments = toInstallmentCreateManyInput(backup.data.installments);
  const transactions = toTransactionCreateManyInput(backup.data.transactions);
  const payments = toPaymentCreateManyInput(backup.data.payments);
  const recurringRules = toRecurringRuleCreateManyInput(backup.data.recurringRules);
  const recurringOccurrences = toRecurringOccurrenceCreateManyInput(
    backup.data.recurringOccurrences,
  );
  const categoryGoals = toCategoryGoalCreateManyInput(backup.data.categoryGoals);
  const watchlists = toWatchlistCreateManyInput(backup.data.watchlists);
  const watchlistCategories = toWatchlistCategoryCreateManyInput(
    backup.data.watchlistCategories,
  );
  const transactionAttachments = toTransactionAttachmentCreateManyInput(
    backup.data.transactionAttachments,
  );

  const counts = await prisma.$transaction(async (tx) => {
    await tx.recurringOccurrence.deleteMany();
    await tx.transactionAttachment.deleteMany();
    await tx.watchlistCategory.deleteMany();
    await tx.categoryGoal.deleteMany();
    await tx.watchlist.deleteMany();
    await tx.recurringRule.deleteMany();
    await tx.payment.deleteMany();
    await tx.transaction.deleteMany();
    await tx.installment.deleteMany();
    await tx.installmentPlan.deleteMany();
    await tx.statement.deleteMany();
    await tx.category.deleteMany();
    await tx.card.deleteMany();

    const restoredCards = await createManyInChunks(cards, (chunk) =>
      tx.card.createMany({ data: chunk }),
    );
    const restoredCategories = await createManyInChunks(categories, (chunk) =>
      tx.category.createMany({ data: chunk }),
    );
    const restoredStatements = await createManyInChunks(statements, (chunk) =>
      tx.statement.createMany({ data: chunk }),
    );
    const restoredInstallmentPlans = await createManyInChunks(installmentPlans, (chunk) =>
      tx.installmentPlan.createMany({ data: chunk }),
    );
    const restoredInstallments = await createManyInChunks(installments, (chunk) =>
      tx.installment.createMany({ data: chunk }),
    );
    const restoredTransactions = await createManyInChunks(transactions, (chunk) =>
      tx.transaction.createMany({ data: chunk }),
    );
    const restoredPayments = await createManyInChunks(payments, (chunk) =>
      tx.payment.createMany({ data: chunk }),
    );
    const restoredRecurringRules = await createManyInChunks(recurringRules, (chunk) =>
      tx.recurringRule.createMany({ data: chunk }),
    );
    const restoredRecurringOccurrences = await createManyInChunks(
      recurringOccurrences,
      (chunk) => tx.recurringOccurrence.createMany({ data: chunk }),
    );
    const restoredCategoryGoals = await createManyInChunks(categoryGoals, (chunk) =>
      tx.categoryGoal.createMany({ data: chunk }),
    );
    const restoredWatchlists = await createManyInChunks(watchlists, (chunk) =>
      tx.watchlist.createMany({ data: chunk }),
    );
    const restoredWatchlistCategories = await createManyInChunks(
      watchlistCategories,
      (chunk) => tx.watchlistCategory.createMany({ data: chunk }),
    );
    const restoredTransactionAttachments = await createManyInChunks(
      transactionAttachments,
      (chunk) => tx.transactionAttachment.createMany({ data: chunk }),
    );

    return {
      cards: restoredCards,
      categories: restoredCategories,
      statements: restoredStatements,
      installmentPlans: restoredInstallmentPlans,
      installments: restoredInstallments,
      transactions: restoredTransactions,
      payments: restoredPayments,
      recurringRules: restoredRecurringRules,
      recurringOccurrences: restoredRecurringOccurrences,
      categoryGoals: restoredCategoryGoals,
      watchlists: restoredWatchlists,
      watchlistCategories: restoredWatchlistCategories,
      transactionAttachments: restoredTransactionAttachments,
    };
  });

  return {
    restoredAt: new Date().toISOString(),
    counts,
  };
}

export async function createDatabaseSnapshot(): Promise<DatabaseSnapshotSummary> {
  const sourcePath = resolveDatabasePath();
  const sourceStat = await fs.stat(sourcePath).catch(() => null);
  if (!sourceStat) {
    throw new Error(`Banco SQLite nao encontrado em ${sourcePath}`);
  }

  const backupsDir = path.resolve(process.cwd(), "backups");
  await fs.mkdir(backupsDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `db-snapshot-${timestamp}.db`;
  const targetPath = path.join(backupsDir, filename);

  await fs.copyFile(sourcePath, targetPath);
  const targetStat = await fs.stat(targetPath);

  return {
    createdAt: new Date().toISOString(),
    filename,
    fullPath: targetPath,
    sizeBytes: targetStat.size,
  };
}
