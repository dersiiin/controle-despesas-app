import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryCreateForm } from "@/components/category-create-form";
import { InstallmentPlanCategorySelect } from "@/components/installment-plan-category-select";
import { ManualTransactionForm } from "@/components/manual-transaction-form";
import { RecurringRulesPanel } from "@/components/recurring-rules-panel";
import { StatementStatusActions } from "@/components/statement-status-actions";
import { TransactionNotesEditor } from "@/components/transaction-notes-editor";
import { TransactionCategorySelect } from "@/components/transaction-category-select";
import { prisma } from "@/lib/prisma";
import { syncRecurringForCard } from "@/lib/recurrence";

type PageProps = {
  params: Promise<{ cardId: string }>;
  searchParams: Promise<{ statementId?: string; showAllPaid?: string }>;
};

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR").format(value);
}

function addMonthsKeepingDay(base: Date, amount: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + amount, base.getDate());
}

export default async function CardPage({ params, searchParams }: PageProps) {
  const { cardId } = await params;
  const { statementId, showAllPaid } = await searchParams;
  const now = new Date();

  const card = await prisma.card.findUnique({
    where: { id: cardId },
    include: {
      statements: {
        orderBy: [{ referenceYear: "desc" }, { referenceMonth: "desc" }],
        take: 24,
        include: {
          _count: {
            select: {
              transactions: true,
              installments: true,
              payments: true,
            },
          },
        },
      },
    },
  });

  if (!card) {
    notFound();
  }

  const categories = await prisma.category.findMany({
    orderBy: [{ type: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      type: true,
    },
  });

  await syncRecurringForCard(card.id);

  const statementIds = card.statements.map((statement) => statement.id);
  const installmentsWithoutTransactionByStatementId = new Map<string, number>();
  if (statementIds.length > 0) {
    const groupedInstallmentsWithoutTransaction = await prisma.installment.groupBy({
      by: ["statementId"],
      where: {
        statementId: {
          in: statementIds,
        },
        transaction: {
          is: null,
        },
      },
      _count: {
        _all: true,
      },
    });

    for (const row of groupedInstallmentsWithoutTransaction) {
      if (!row.statementId) {
        continue;
      }

      installmentsWithoutTransactionByStatementId.set(row.statementId, row._count._all);
    }
  }

  const getStatementLaunchCount = (
    statement: (typeof card.statements)[number],
  ): number => {
    return (
      statement._count.transactions +
      (installmentsWithoutTransactionByStatementId.get(statement.id) ?? 0)
    );
  };

  const statementsByDueDateAsc = [...card.statements].sort(
    (left, right) => left.dueDate.getTime() - right.dueDate.getTime(),
  );

  const pendingStatements = statementsByDueDateAsc.filter(
    (statement) => statement.status !== "PAID",
  );
  const paidStatements = [...statementsByDueDateAsc]
    .filter((statement) => statement.status === "PAID")
    .sort((left, right) => right.dueDate.getTime() - left.dueDate.getTime());
  const activeStatement =
    card.statements.find((statement) => statement.id === statementId) ??
    pendingStatements[0] ??
    paidStatements[0] ??
    null;
  const showAllPaidStatements = showAllPaid === "1";
  const paidHistoryCutoff = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const filteredPaidStatements = showAllPaidStatements
    ? paidStatements
    : paidStatements.filter((statement) => statement.dueDate.getTime() >= paidHistoryCutoff.getTime());
  const visiblePaidStatements = (() => {
    if (
      activeStatement &&
      activeStatement.status === "PAID" &&
      !showAllPaidStatements &&
      !filteredPaidStatements.some((statement) => statement.id === activeStatement.id)
    ) {
      return [activeStatement, ...filteredPaidStatements];
    }

    return filteredPaidStatements;
  })();
  const hiddenPaidCount = Math.max(paidStatements.length - filteredPaidStatements.length, 0);
  const paidToggleParams = new URLSearchParams();
  if (activeStatement) {
    paidToggleParams.set("statementId", activeStatement.id);
  }
  paidToggleParams.set("showAllPaid", showAllPaidStatements ? "0" : "1");
  const paidToggleHref = `/cards/${card.id}?${paidToggleParams.toString()}`;
  const currentPendingStatement = pendingStatements[0] ?? null;
  const remainingPendingStatements = pendingStatements.slice(1);

  const [transactions, installmentRows, payments] = activeStatement
    ? await Promise.all([
        prisma.transaction.findMany({
          where: { statementId: activeStatement.id },
          orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }],
          include: {
            installment: {
              select: {
                sequence: true,
                plan: {
                  select: {
                    totalInstallments: true,
                  },
                },
              },
            },
            attachments: {
              select: {
                id: true,
                label: true,
                filePath: true,
                createdAt: true,
              },
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
          },
        }),
        prisma.installment.findMany({
          where: {
            statementId: activeStatement.id,
          },
          include: {
            plan: true,
            transaction: {
              select: {
                id: true,
                description: true,
                merchant: true,
                occurredAt: true,
                categoryId: true,
                note: true,
                attachments: {
                  select: {
                    id: true,
                    label: true,
                    filePath: true,
                    createdAt: true,
                  },
                  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                },
              },
            },
          },
          orderBy: [{ dueDate: "asc" }, { sequence: "asc" }, { id: "asc" }],
        }),
        prisma.payment.findMany({
          where: { statementId: activeStatement.id },
          orderBy: [{ paidAt: "desc" }],
        }),
      ])
    : [[], [], []];

  const regularTransactions = transactions.filter(
    (transaction) => transaction.kind !== "INSTALLMENT" && !transaction.installmentId,
  );
  const orderedInstallmentRows = [...installmentRows].sort((left, right) => {
    const leftDisplayDate = (
      left.transaction?.occurredAt ??
      addMonthsKeepingDay(left.plan.purchaseDate, left.sequence - 1)
    ).getTime();
    const rightDisplayDate = (
      right.transaction?.occurredAt ??
      addMonthsKeepingDay(right.plan.purchaseDate, right.sequence - 1)
    ).getTime();

    if (leftDisplayDate !== rightDisplayDate) {
      return leftDisplayDate - rightDisplayDate;
    }

    if (left.sequence !== right.sequence) {
      return left.sequence - right.sequence;
    }

    return left.id.localeCompare(right.id);
  });
  const hasInstallmentRows = orderedInstallmentRows.length > 0;
  const isActiveInRemainingPending = Boolean(
    activeStatement &&
      activeStatement.status !== "PAID" &&
      currentPendingStatement &&
      activeStatement.id !== currentPendingStatement.id,
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-6 py-10">
      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-zinc-500">
              <Link href="/" className="underline">
                Dashboard
              </Link>{" "}
              / {card.name}
            </p>
            <h1 className="mt-2 text-2xl font-semibold text-zinc-900">{card.name}</h1>
            <p className="mt-2 text-sm text-zinc-600">
              Fechamento {card.closeDay} | Vencimento {card.dueDay} | Pagamento planejado {card.paymentDay}
            </p>
          </div>
          <div className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-700">
            {card.statements.length} faturas registradas
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <ManualTransactionForm cardId={card.id} categories={categories} />
        <RecurringRulesPanel cardId={card.id} categories={categories} />
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-zinc-900">Faturas</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Pendentes: {pendingStatements.length} | Pagas: {paidStatements.length}
          </p>

          {card.statements.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-600">Nenhuma fatura registrada para este cartao.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {currentPendingStatement ? (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Fatura atual
                  </p>
                  <ul className="space-y-2">
                    <li key={currentPendingStatement.id}>
                      <Link
                        href={`/cards/${card.id}?statementId=${currentPendingStatement.id}`}
                        className={`block rounded-lg border px-3 py-2 ${
                          activeStatement?.id === currentPendingStatement.id
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-200 bg-zinc-50 text-zinc-900"
                        }`}
                      >
                        <p className="text-xs opacity-80">
                          {currentPendingStatement.referenceMonth}/{currentPendingStatement.referenceYear} -{" "}
                          {currentPendingStatement.status}
                        </p>
                        <p className="text-sm font-semibold">
                          {formatCents(currentPendingStatement.totalAmountCents)}
                        </p>
                        <p className="text-xs opacity-80">
                          Lanc.: {getStatementLaunchCount(currentPendingStatement)} | Parcelas:{" "}
                          {currentPendingStatement._count.installments} | Pgto:{" "}
                          {currentPendingStatement._count.payments}
                        </p>
                      </Link>
                    </li>
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-zinc-600">Nenhuma fatura pendente para pagar.</p>
              )}

              {remainingPendingStatements.length > 0 ? (
                <details open={isActiveInRemainingPending}>
                  <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-wide text-zinc-500">
                    Outras faturas abertas ({remainingPendingStatements.length})
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {remainingPendingStatements.map((statement) => {
                      const selected = activeStatement?.id === statement.id;
                      const href = `/cards/${card.id}?statementId=${statement.id}`;
                      return (
                        <li key={statement.id}>
                          <Link
                            href={href}
                            className={`block rounded-lg border px-3 py-2 ${
                              selected
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-900"
                            }`}
                          >
                            <p className="text-xs opacity-80">
                              {statement.referenceMonth}/{statement.referenceYear} - {statement.status}
                            </p>
                            <p className="text-sm font-semibold">
                              {formatCents(statement.totalAmountCents)}
                            </p>
                            <p className="text-xs opacity-80">
                              Lanc.: {getStatementLaunchCount(statement)} | Parcelas:{" "}
                              {statement._count.installments} |
                              Pgto: {statement._count.payments}
                            </p>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ) : null}
            </div>
          )}

          {paidStatements.length > 0 ? (
            <details
              className="mt-4 border-t border-zinc-200 pt-4"
              open={activeStatement?.status === "PAID"}
            >
              <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Faturas pagas ({visiblePaidStatements.length}/{paidStatements.length})
              </summary>
              {hiddenPaidCount > 0 ? (
                <div className="mt-2">
                  <Link href={paidToggleHref} className="text-xs text-zinc-600 underline">
                    {showAllPaidStatements
                      ? "Mostrar somente ultimos 12 meses"
                      : `Mostrar todas (${hiddenPaidCount} ocultas)`}
                  </Link>
                </div>
              ) : null}
              <ul className="mt-2 space-y-2">
                {visiblePaidStatements.map((statement) => {
                const selected = activeStatement?.id === statement.id;
                const href = `/cards/${card.id}?statementId=${statement.id}`;
                return (
                  <li key={statement.id}>
                    <Link
                      href={href}
                      className={`block rounded-lg border px-3 py-2 ${
                        selected
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-200 bg-zinc-50 text-zinc-900"
                      }`}
                    >
                      <p className="text-xs opacity-80">
                        {statement.referenceMonth}/{statement.referenceYear} - {statement.status}
                      </p>
                      <p className="text-sm font-semibold">
                        {formatCents(statement.totalAmountCents)}
                      </p>
                      <p className="text-xs opacity-80">
                        Lanc.: {getStatementLaunchCount(statement)} | Parcelas:{" "}
                        {statement._count.installments} | Pgto: {statement._count.payments}
                      </p>
                    </Link>
                  </li>
                );
                })}
              </ul>
            </details>
          ) : null}
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          {!activeStatement ? (
            <p className="text-sm text-zinc-600">Nenhuma fatura encontrada para este cartao.</p>
          ) : (
            <div className="space-y-5">
              <header className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-zinc-900">
                      Fatura {activeStatement.referenceMonth}/{activeStatement.referenceYear}
                    </h3>
                    <p className="mt-1 text-sm text-zinc-600">
                      Fechamento: {formatDate(activeStatement.closeDate)} | Vencimento:{" "}
                      {formatDate(activeStatement.dueDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-zinc-500">Total</p>
                    <p className="text-lg font-semibold text-zinc-900">
                      {formatCents(activeStatement.totalAmountCents)}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <StatementStatusActions
                    statementId={activeStatement.id}
                    status={activeStatement.status}
                    totalAmountCents={activeStatement.totalAmountCents}
                  />
                </div>
              </header>

              <section>
                <CategoryCreateForm />
              </section>

              <section>
                <h4 className="text-sm font-semibold text-zinc-900">Lancamentos</h4>
                {regularTransactions.length === 0 ? (
                  <p className="mt-2 text-sm text-zinc-600">Nenhum lancamento nesta fatura.</p>
                ) : (
                  <div className="mt-2 overflow-x-auto rounded-lg border border-zinc-200">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-zinc-50 text-zinc-600">
                        <tr>
                          <th className="px-3 py-2">Data</th>
                          <th className="px-3 py-2">Descricao</th>
                          <th className="px-3 py-2">Categoria</th>
                          <th className="px-3 py-2">Tipo</th>
                          <th className="px-3 py-2">Obs/Anexos</th>
                          <th className="px-3 py-2 text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {regularTransactions.map((transaction) => (
                          <tr key={transaction.id} className="border-t border-zinc-100">
                            <td className="px-3 py-2">{formatDate(transaction.occurredAt)}</td>
                            <td className="px-3 py-2">
                              <p className="font-medium text-zinc-900">{transaction.description}</p>
                              {transaction.merchant ? (
                                <p className="text-xs text-zinc-500">{transaction.merchant}</p>
                              ) : null}
                            </td>
                            <td className="px-3 py-2">
                              <TransactionCategorySelect
                                transactionId={transaction.id}
                                currentCategoryId={transaction.categoryId}
                                categories={categories}
                              />
                            </td>
                            <td className="px-3 py-2 text-xs text-zinc-600">{transaction.kind}</td>
                            <td className="px-3 py-2">
                              <TransactionNotesEditor
                                transactionId={transaction.id}
                                initialNote={transaction.note}
                                initialAttachments={transaction.attachments}
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-medium text-zinc-900">
                              {formatCents(transaction.amountCents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section>
                <h4 className="text-sm font-semibold text-zinc-900">Lancamentos parcelados</h4>
                {!hasInstallmentRows ? (
                  <p className="mt-2 text-sm text-zinc-600">Nenhum lancamento parcelado nesta fatura.</p>
                ) : (
                  <div className="mt-2 overflow-x-auto rounded-lg border border-zinc-200">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-zinc-50 text-zinc-600">
                        <tr>
                          <th className="px-3 py-2">Data</th>
                          <th className="px-3 py-2">Descricao</th>
                          <th className="px-3 py-2">Parcela</th>
                          <th className="px-3 py-2">Categoria</th>
                          <th className="px-3 py-2">Obs/Anexos</th>
                          <th className="px-3 py-2 text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderedInstallmentRows.map((installment) => {
                          const displayOccurredAt =
                            installment.transaction?.occurredAt ??
                            addMonthsKeepingDay(installment.plan.purchaseDate, installment.sequence - 1);

                          return (
                            <tr key={installment.id} className="border-t border-zinc-100">
                              <td className="px-3 py-2">{formatDate(displayOccurredAt)}</td>
                              <td className="px-3 py-2">
                                <p className="font-medium text-zinc-900">
                                  {installment.transaction?.description ?? installment.plan.description}
                                </p>
                                {installment.transaction?.merchant ?? installment.plan.merchant ? (
                                  <p className="text-xs text-zinc-500">
                                    {installment.transaction?.merchant ?? installment.plan.merchant}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-xs text-zinc-600">
                                {installment.sequence}/{installment.plan.totalInstallments}
                              </td>
                              <td className="px-3 py-2">
                                {installment.transaction ? (
                                  <TransactionCategorySelect
                                    transactionId={installment.transaction.id}
                                    currentCategoryId={installment.transaction.categoryId}
                                    categories={categories}
                                  />
                                ) : (
                                  <InstallmentPlanCategorySelect
                                    planId={installment.plan.id}
                                    currentCategoryId={installment.plan.categoryId}
                                    categories={categories}
                                  />
                              )}
                            </td>
                              <td className="px-3 py-2">
                                {installment.transaction ? (
                                  <TransactionNotesEditor
                                    transactionId={installment.transaction.id}
                                    initialNote={installment.transaction.note}
                                    initialAttachments={installment.transaction.attachments}
                                  />
                                ) : (
                                  <span className="text-xs text-zinc-500">-</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-medium text-zinc-900">
                                {formatCents(installment.amountCents)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section>
                <h4 className="text-sm font-semibold text-zinc-900">Pagamentos da fatura</h4>
                {payments.length === 0 ? (
                  <p className="mt-2 text-sm text-zinc-600">Nenhum pagamento registrado.</p>
                ) : (
                  <div className="mt-2 overflow-x-auto rounded-lg border border-zinc-200">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-zinc-50 text-zinc-600">
                        <tr>
                          <th className="px-3 py-2">Data</th>
                          <th className="px-3 py-2">Metodo</th>
                          <th className="px-3 py-2 text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((payment) => (
                          <tr key={payment.id} className="border-t border-zinc-100">
                            <td className="px-3 py-2">{formatDate(payment.paidAt)}</td>
                            <td className="px-3 py-2 text-xs text-zinc-600">{payment.method}</td>
                            <td className="px-3 py-2 text-right font-medium text-zinc-900">
                              {formatCents(payment.amountCents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </article>
      </section>
    </main>
  );
}
