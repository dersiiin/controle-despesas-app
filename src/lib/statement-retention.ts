import { StatementStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type PurgeOldPaidStatementsInput = {
  cardId?: string;
  runAt?: Date;
  keepMonths?: number;
  dryRun?: boolean;
};

type PurgeTarget = {
  id: string;
  cardId: string;
  referenceYear: number;
  referenceMonth: number;
  dueDate: Date;
};

type PurgeCounts = {
  statements: number;
  transactions: number;
  payments: number;
  installments: number;
  installmentPlans: number;
};

export type PurgeOldPaidStatementsResult = {
  executedAt: string;
  cardId: string | null;
  keepMonths: number;
  cutoffDate: string;
  dryRun: boolean;
  targets: PurgeTarget[];
  counts: PurgeCounts;
};

function toStartOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
}

function subtractMonths(value: Date, months: number): Date {
  const date = new Date(value);
  date.setMonth(date.getMonth() - months);
  return date;
}

function normalizeKeepMonths(value: number | undefined): number {
  const keepMonths = value ?? 12;
  if (!Number.isInteger(keepMonths) || keepMonths < 1 || keepMonths > 120) {
    throw new Error("keepMonths precisa ser um inteiro entre 1 e 120.");
  }

  return keepMonths;
}

export async function purgeOldPaidStatements(
  input: PurgeOldPaidStatementsInput,
): Promise<PurgeOldPaidStatementsResult> {
  const runAt = input.runAt ?? new Date();
  if (Number.isNaN(runAt.getTime())) {
    throw new Error("Data de execucao invalida.");
  }

  const keepMonths = normalizeKeepMonths(input.keepMonths);
  const cutoffDate = toStartOfDay(subtractMonths(runAt, keepMonths));
  const dryRun = Boolean(input.dryRun);

  const paidStatements = await prisma.statement.findMany({
    where: {
      status: StatementStatus.PAID,
      cardId: input.cardId,
    },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    select: {
      id: true,
      cardId: true,
      referenceYear: true,
      referenceMonth: true,
      dueDate: true,
    },
  });

  const targets = paidStatements.filter(
    (statement) => statement.dueDate.getTime() < cutoffDate.getTime(),
  );

  const statementIds = targets.map((statement) => statement.id);
  if (statementIds.length === 0) {
    return {
      executedAt: new Date().toISOString(),
      cardId: input.cardId ?? null,
      keepMonths,
      cutoffDate: cutoffDate.toISOString(),
      dryRun,
      targets,
      counts: {
        statements: 0,
        transactions: 0,
        payments: 0,
        installments: 0,
        installmentPlans: 0,
      },
    };
  }

  const impactedPlanIds = await prisma.installment.findMany({
    where: {
      statementId: {
        in: statementIds,
      },
    },
    distinct: ["planId"],
    select: {
      planId: true,
    },
  });
  const planIds = impactedPlanIds.map((item) => item.planId);

  if (dryRun) {
    const [transactions, payments, installments, orphanPlans] = await Promise.all([
      prisma.transaction.count({
        where: {
          statementId: {
            in: statementIds,
          },
        },
      }),
      prisma.payment.count({
        where: {
          statementId: {
            in: statementIds,
          },
        },
      }),
      prisma.installment.count({
        where: {
          statementId: {
            in: statementIds,
          },
        },
      }),
      planIds.length > 0
        ? prisma.installmentPlan.count({
            where: {
              id: {
                in: planIds,
              },
              installments: {
                some: {},
                every: {
                  statementId: {
                    in: statementIds,
                  },
                },
              },
            },
          })
        : Promise.resolve(0),
    ]);

    return {
      executedAt: new Date().toISOString(),
      cardId: input.cardId ?? null,
      keepMonths,
      cutoffDate: cutoffDate.toISOString(),
      dryRun: true,
      targets,
      counts: {
        statements: statementIds.length,
        transactions,
        payments,
        installments,
        installmentPlans: orphanPlans,
      },
    };
  }

  const counts = await prisma.$transaction(async (tx) => {
    const deletedPayments = await tx.payment.deleteMany({
      where: {
        statementId: {
          in: statementIds,
        },
      },
    });
    const deletedTransactions = await tx.transaction.deleteMany({
      where: {
        statementId: {
          in: statementIds,
        },
      },
    });
    const deletedInstallments = await tx.installment.deleteMany({
      where: {
        statementId: {
          in: statementIds,
        },
      },
    });
    const deletedStatements = await tx.statement.deleteMany({
      where: {
        id: {
          in: statementIds,
        },
      },
    });

    let deletedInstallmentPlans = 0;
    if (planIds.length > 0) {
      const orphanPlans = await tx.installmentPlan.findMany({
        where: {
          id: {
            in: planIds,
          },
          installments: {
            none: {},
          },
        },
        select: {
          id: true,
        },
      });

      if (orphanPlans.length > 0) {
        const planDeleteResult = await tx.installmentPlan.deleteMany({
          where: {
            id: {
              in: orphanPlans.map((plan) => plan.id),
            },
          },
        });
        deletedInstallmentPlans = planDeleteResult.count;
      }
    }

    return {
      statements: deletedStatements.count,
      transactions: deletedTransactions.count,
      payments: deletedPayments.count,
      installments: deletedInstallments.count,
      installmentPlans: deletedInstallmentPlans,
    };
  });

  return {
    executedAt: new Date().toISOString(),
    cardId: input.cardId ?? null,
    keepMonths,
    cutoffDate: cutoffDate.toISOString(),
    dryRun: false,
    targets,
    counts,
  };
}
