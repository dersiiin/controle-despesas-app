import { TransactionKind, type Category, type Transaction } from "@prisma/client";
import { ensureInstallment } from "@/lib/installment-engine";
import { prisma } from "@/lib/prisma";
import { tryLinkRecurringOccurrenceToTransaction } from "@/lib/recurrence";
import {
  ensureStatementForDate,
  findCardBillingConfig,
  recalculateStatementTotal,
} from "@/lib/statement-engine";

type CreateManualTransactionInput = {
  cardId: string;
  occurredAt: Date;
  description: string;
  merchant?: string | null;
  amountCents: number;
  categoryId?: string | null;
  totalInstallments?: number;
  installmentSequence?: number;
};

type TransactionSummary = {
  id: string;
  referenceYear: number;
  referenceMonth: number;
  totalAmountCents: number;
};

export type CreateManualTransactionResult = {
  transaction: Transaction;
  statement: TransactionSummary;
  touchedStatements: TransactionSummary[];
  installment: {
    sequence: number;
    total: number;
  } | null;
};

function classifyTransactionKind(
  amountCents: number,
  hasInstallments: boolean,
): TransactionKind {
  if (hasInstallments && amountCents > 0) {
    return TransactionKind.INSTALLMENT;
  }

  if (amountCents < 0) {
    return TransactionKind.PURCHASE_REFUND;
  }

  return TransactionKind.PURCHASE;
}

async function findCategory(categoryId: string | null | undefined): Promise<Category | null> {
  if (!categoryId) {
    return null;
  }

  return prisma.category.findUnique({
    where: { id: categoryId },
  });
}

function normalizeInstallmentInput(
  totalInstallments: number | undefined,
  installmentSequence: number | undefined,
): { total: number; sequence: number } {
  const total = totalInstallments ?? 1;
  const sequence = installmentSequence ?? 1;

  if (!Number.isInteger(total) || total < 1 || total > 120) {
    throw new Error("Quantidade de parcelas invalida.");
  }

  if (!Number.isInteger(sequence) || sequence < 1 || sequence > total) {
    throw new Error("Numero da parcela atual invalido.");
  }

  return {
    total,
    sequence,
  };
}

export async function createManualTransaction(
  input: CreateManualTransactionInput,
): Promise<CreateManualTransactionResult> {
  const card = await findCardBillingConfig(input.cardId);
  if (!card) {
    throw new Error("Cartao nao encontrado.");
  }

  const occurredAt = input.occurredAt;
  if (Number.isNaN(occurredAt.getTime())) {
    throw new Error("Data do gasto invalida.");
  }

  const description = input.description.trim();
  if (!description) {
    throw new Error("Descricao do gasto e obrigatoria.");
  }

  if (!Number.isInteger(input.amountCents) || input.amountCents === 0) {
    throw new Error("Valor do gasto invalido.");
  }

  const merchant = input.merchant?.trim() || null;
  const categoryId = input.categoryId?.trim() || null;
  const category = await findCategory(categoryId);
  if (categoryId && !category) {
    throw new Error("Categoria nao encontrada.");
  }

  const installmentInput = normalizeInstallmentInput(
    input.totalInstallments,
    input.installmentSequence,
  );
  const hasInstallments = installmentInput.total > 1;
  if (hasInstallments && input.amountCents < 0) {
    throw new Error("Lancamento parcelado nao pode ter valor negativo.");
  }

  const touchedStatementIds = new Set<string>();
  const { statement, reference } = await ensureStatementForDate(card, occurredAt);
  touchedStatementIds.add(statement.id);

  let installmentId: string | null = null;
  let generatedPlanCategoryId: string | null = null;
  if (hasInstallments) {
    const generated = await ensureInstallment({
      card,
      description,
      merchant,
      categoryId: category?.id ?? null,
      occurredAt,
      amountCents: input.amountCents,
      reference,
      installment: {
        total: installmentInput.total,
        sequence: installmentInput.sequence,
      },
    });
    installmentId = generated.installment.id;
    generatedPlanCategoryId = generated.plan.categoryId;
    for (const statementId of generated.statementIds) {
      touchedStatementIds.add(statementId);
    }
  }

  const kind = classifyTransactionKind(input.amountCents, hasInstallments);
  const transaction = await prisma.transaction.create({
    data: {
      cardId: card.id,
      statementId: statement.id,
      categoryId: category?.id ?? generatedPlanCategoryId ?? null,
      kind,
      description,
      merchant,
      occurredAt,
      postedAt: occurredAt,
      amountCents: input.amountCents,
      sourceFile: "MANUAL_ENTRY",
      externalId: null,
      installmentId,
    },
  });

  touchedStatementIds.add(transaction.statementId ?? statement.id);

  await tryLinkRecurringOccurrenceToTransaction({
    id: transaction.id,
    cardId: transaction.cardId,
    description: transaction.description,
    merchant: transaction.merchant,
    occurredAt: transaction.occurredAt,
    amountCents: transaction.amountCents,
    installmentId: transaction.installmentId,
  });

  for (const statementId of touchedStatementIds) {
    await recalculateStatementTotal(statementId);
  }

  const touchedStatements = await prisma.statement.findMany({
    where: { id: { in: Array.from(touchedStatementIds) } },
    orderBy: [{ referenceYear: "asc" }, { referenceMonth: "asc" }],
    select: {
      id: true,
      referenceYear: true,
      referenceMonth: true,
      totalAmountCents: true,
    },
  });

  const selectedStatement =
    touchedStatements.find((item) => item.id === statement.id) ?? {
      id: statement.id,
      referenceYear: statement.referenceYear,
      referenceMonth: statement.referenceMonth,
      totalAmountCents: statement.totalAmountCents,
    };

  return {
    transaction,
    statement: selectedStatement,
    touchedStatements,
    installment: hasInstallments
      ? {
          sequence: installmentInput.sequence,
          total: installmentInput.total,
        }
      : null,
  };
}
