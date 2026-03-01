import type { Card, Statement } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  type BillingReference,
  buildBillingCycleDates,
  getReferenceFromDate,
  getReferenceKey,
} from "@/lib/billing-cycle";

type CardBillingConfig = Pick<Card, "id" | "closeDay" | "dueDay" | "paymentDay">;

type StatementCache = Map<string, Statement>;

function buildStatementCacheKey(cardId: string, reference: BillingReference): string {
  return `${cardId}:${getReferenceKey(reference)}`;
}

export async function findCardBillingConfig(cardId: string): Promise<CardBillingConfig | null> {
  return prisma.card.findUnique({
    where: { id: cardId },
    select: {
      id: true,
      closeDay: true,
      dueDay: true,
      paymentDay: true,
    },
  });
}

export async function ensureStatementForReference(
  card: CardBillingConfig,
  reference: BillingReference,
  cache?: StatementCache,
): Promise<Statement> {
  const cacheKey = buildStatementCacheKey(card.id, reference);
  const cachedStatement = cache?.get(cacheKey);
  if (cachedStatement) {
    return cachedStatement;
  }

  const dates = buildBillingCycleDates({
    closeDay: card.closeDay,
    dueDay: card.dueDay,
    paymentDay: card.paymentDay,
    referenceYear: reference.year,
    referenceMonth: reference.month,
  });

  const statement = await prisma.statement.upsert({
    where: {
      card_cycle_unique: {
        cardId: card.id,
        referenceYear: reference.year,
        referenceMonth: reference.month,
      },
    },
    create: {
      cardId: card.id,
      referenceYear: reference.year,
      referenceMonth: reference.month,
      closeDate: dates.closeDate,
      dueDate: dates.dueDate,
      plannedPaymentDate: dates.paymentDate,
    },
    update: {
      closeDate: dates.closeDate,
      dueDate: dates.dueDate,
      plannedPaymentDate: dates.paymentDate,
    },
  });

  cache?.set(cacheKey, statement);
  return statement;
}

export async function ensureStatementForDate(
  card: CardBillingConfig,
  occurredAt: Date,
  cache?: StatementCache,
): Promise<{ statement: Statement; reference: BillingReference }> {
  const reference = getReferenceFromDate(occurredAt, card.closeDay);
  const statement = await ensureStatementForReference(card, reference, cache);

  return { statement, reference };
}

export async function recalculateStatementTotal(statementId: string): Promise<Statement> {
  const [transactionSum, projectedInstallmentSum] = await Promise.all([
    prisma.transaction.aggregate({
      where: { statementId },
      _sum: { amountCents: true },
    }),
    prisma.installment.aggregate({
      where: {
        statementId,
        transaction: {
          is: null,
        },
      },
      _sum: { amountCents: true },
    }),
  ]);

  const nextTotalCents =
    (transactionSum._sum.amountCents ?? 0) + (projectedInstallmentSum._sum.amountCents ?? 0);

  return prisma.statement.update({
    where: { id: statementId },
    data: { totalAmountCents: nextTotalCents },
  });
}

export async function recalculateStatementsForCard(cardId: string): Promise<void> {
  const statements = await prisma.statement.findMany({
    where: { cardId },
    select: { id: true },
  });

  for (const statement of statements) {
    await recalculateStatementTotal(statement.id);
  }
}

export function createStatementCache(): StatementCache {
  return new Map<string, Statement>();
}
