import type { Card, Installment, InstallmentPlan } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  addMonthsToDate,
  addMonthsToReference,
  type BillingReference,
} from "@/lib/billing-cycle";
import { ensureStatementForReference } from "@/lib/statement-engine";

type CardBillingConfig = Pick<Card, "id" | "closeDay" | "dueDay" | "paymentDay">;

export type InstallmentInfo = {
  sequence: number;
  total: number;
};

type EnsureInstallmentInput = {
  card: CardBillingConfig;
  description: string;
  merchant: string | null;
  categoryId?: string | null;
  occurredAt: Date;
  amountCents: number;
  reference: BillingReference;
  installment: InstallmentInfo;
};

type EnsureInstallmentResult = {
  plan: InstallmentPlan;
  installment: Installment;
  statementIds: string[];
};

function normalizeDescription(description: string): string {
  return description.trim().replace(/\s+/g, " ").toUpperCase();
}

export function parseInstallmentToken(value: string | null | undefined): InstallmentInfo | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().replace(/\s+/g, "");
  if (!normalized) {
    return null;
  }

  const sequenceMatch = normalized.match(/^(\d{1,3})\/(\d{1,3})$/);
  if (!sequenceMatch) {
    return null;
  }

  const sequence = Number(sequenceMatch[1]);
  const total = Number(sequenceMatch[2]);
  if (!Number.isInteger(sequence) || !Number.isInteger(total)) {
    return null;
  }
  if (sequence < 1 || total < 2 || sequence > total) {
    return null;
  }

  return { sequence, total };
}

async function findExistingPlan(input: EnsureInstallmentInput): Promise<InstallmentPlan | null> {
  const purchaseDate = addMonthsToDate(input.occurredAt, -(input.installment.sequence - 1));
  const totalAmountCents = input.amountCents * input.installment.total;

  return prisma.installmentPlan.findFirst({
    where: {
      cardId: input.card.id,
      description: normalizeDescription(input.description),
      merchant: input.merchant,
      totalInstallments: input.installment.total,
      totalAmountCents,
      purchaseDate: {
        gte: new Date(purchaseDate.getFullYear(), purchaseDate.getMonth(), purchaseDate.getDate(), 0, 0, 0),
        lt: new Date(
          purchaseDate.getFullYear(),
          purchaseDate.getMonth(),
          purchaseDate.getDate() + 1,
          0,
          0,
          0,
        ),
      },
    },
  });
}

async function createPlan(input: EnsureInstallmentInput): Promise<InstallmentPlan> {
  const purchaseDate = addMonthsToDate(input.occurredAt, -(input.installment.sequence - 1));

  return prisma.installmentPlan.create({
    data: {
      cardId: input.card.id,
      categoryId: input.categoryId ?? null,
      description: normalizeDescription(input.description),
      merchant: input.merchant,
      purchaseDate,
      totalInstallments: input.installment.total,
      totalAmountCents: input.amountCents * input.installment.total,
    },
  });
}

export async function ensureInstallment(
  input: EnsureInstallmentInput,
): Promise<EnsureInstallmentResult> {
  let plan = (await findExistingPlan(input)) ?? (await createPlan(input));
  if (!plan.categoryId && input.categoryId) {
    plan = await prisma.installmentPlan.update({
      where: { id: plan.id },
      data: { categoryId: input.categoryId },
    });
  }

  const firstReference = addMonthsToReference(input.reference, -(input.installment.sequence - 1));
  let targetInstallment: Installment | null = null;
  const statementIds = new Set<string>();

  for (let sequence = 1; sequence <= input.installment.total; sequence += 1) {
    const installmentReference = addMonthsToReference(firstReference, sequence - 1);
    const statement = await ensureStatementForReference(input.card, installmentReference);
    statementIds.add(statement.id);
    const installment = await prisma.installment.upsert({
      where: {
        plan_sequence_unique: {
          planId: plan.id,
          sequence,
        },
      },
      create: {
        planId: plan.id,
        sequence,
        amountCents: input.amountCents,
        dueDate: statement.dueDate,
        statementId: statement.id,
      },
      update: {
        amountCents: input.amountCents,
        dueDate: statement.dueDate,
        statementId: statement.id,
      },
    });

    if (sequence === input.installment.sequence) {
      targetInstallment = installment;
    }
  }

  if (!targetInstallment) {
    throw new Error("Falha ao localizar a parcela gerada para a transacao.");
  }

  return {
    plan,
    installment: targetInstallment,
    statementIds: Array.from(statementIds),
  };
}
