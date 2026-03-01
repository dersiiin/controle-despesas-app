import { PaymentMethod, StatementStatus, type Payment, type Statement } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recalculateStatementTotal } from "@/lib/statement-engine";

type PayStatementInput = {
  amountCents?: number;
  paidAt?: Date;
  method?: PaymentMethod;
  notes?: string | null;
};

type StatementBalance = {
  totalAmountCents: number;
  totalPaidCents: number;
  outstandingCents: number;
};

type PayStatementResult = {
  statement: Statement;
  payment: Payment;
  isFullyPaid: boolean;
  balance: StatementBalance;
};

async function getStatementBalance(statementId: string): Promise<StatementBalance> {
  const statement = await recalculateStatementTotal(statementId);
  const paidAggregate = await prisma.payment.aggregate({
    where: { statementId },
    _sum: { amountCents: true },
  });

  const totalPaidCents = paidAggregate._sum.amountCents ?? 0;
  const outstandingCents = Math.max(statement.totalAmountCents - totalPaidCents, 0);

  return {
    totalAmountCents: statement.totalAmountCents,
    totalPaidCents,
    outstandingCents,
  };
}

export async function closeStatement(statementId: string): Promise<Statement> {
  const statement = await recalculateStatementTotal(statementId);

  if (statement.status !== StatementStatus.OPEN) {
    return statement;
  }

  return prisma.statement.update({
    where: { id: statement.id },
    data: { status: StatementStatus.CLOSED },
  });
}

export async function payStatement(
  statementId: string,
  input: PayStatementInput,
): Promise<PayStatementResult> {
  const statement = await prisma.statement.findUnique({
    where: { id: statementId },
  });
  if (!statement) {
    throw new Error("Fatura nao encontrada.");
  }

  const initialBalance = await getStatementBalance(statementId);
  if (initialBalance.outstandingCents <= 0) {
    throw new Error("Fatura ja esta paga.");
  }

  const amountCents = input.amountCents ?? initialBalance.outstandingCents;

  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error("Valor de pagamento invalido.");
  }

  const paidAt = input.paidAt ?? new Date();
  if (Number.isNaN(paidAt.getTime())) {
    throw new Error("Data de pagamento invalida.");
  }

  const method = input.method ?? PaymentMethod.PIX;
  const projectedPaidCents = initialBalance.totalPaidCents + amountCents;
  const isFullyPaid = projectedPaidCents >= initialBalance.totalAmountCents;
  const nextStatus = isFullyPaid ? StatementStatus.PAID : StatementStatus.CLOSED;

  const [payment, updatedStatement] = await prisma.$transaction([
    prisma.payment.create({
      data: {
        cardId: statement.cardId,
        statementId: statement.id,
        paidAt,
        amountCents,
        method,
        notes: input.notes ?? null,
      },
    }),
    prisma.statement.update({
      where: { id: statement.id },
      data: {
        status: nextStatus,
        paidAt: isFullyPaid ? paidAt : statement.paidAt,
      },
    }),
  ]);

  const balance = await getStatementBalance(statementId);

  return {
    statement: updatedStatement,
    payment,
    isFullyPaid,
    balance,
  };
}
