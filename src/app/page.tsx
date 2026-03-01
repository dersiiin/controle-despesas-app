import Link from "next/link";
import { RecurrenceStatus, StatementStatus } from "@prisma/client";
import { CardCreateForm } from "@/components/card-create-form";
import { GoalsPanel } from "@/components/goals-panel";
import { MaintenancePanel } from "@/components/maintenance-panel";
import { WatchlistsPanel } from "@/components/watchlists-panel";
import { WeeklyReconciliationPanel } from "@/components/weekly-reconciliation-panel";
import { prisma } from "@/lib/prisma";

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR").format(value);
}

function formatReference(month: number, year: number): string {
  return `${String(month).padStart(2, "0")}/${year}`;
}

function buildMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function addMonths(base: Date, amount: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + amount, 1);
}

export default async function Home() {
  const now = new Date();
  const trendStart = new Date(now.getFullYear(), now.getMonth() - 10, 1);
  const trendEndExclusive = new Date(now.getFullYear(), now.getMonth() + 2, 1);
  const dueSoonLimit = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 15,
    23,
    59,
    59,
    999,
  );
  const projectionStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const projectionEnd = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 60,
    23,
    59,
    59,
    999,
  );

  const [pendingStatements, trendStatements, cards, recurringProjectionOccurrences] = await Promise.all([
    prisma.statement.findMany({
      where: {
        status: {
          in: [StatementStatus.OPEN, StatementStatus.CLOSED],
        },
      },
      select: {
        id: true,
        dueDate: true,
        referenceMonth: true,
        referenceYear: true,
        status: true,
        totalAmountCents: true,
        card: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    }),
    prisma.statement.findMany({
      where: {
        dueDate: {
          gte: trendStart,
          lt: trendEndExclusive,
        },
      },
      select: {
        dueDate: true,
        totalAmountCents: true,
      },
    }),
    prisma.card.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        statements: {
          where: {
            status: {
              in: [StatementStatus.OPEN, StatementStatus.CLOSED],
            },
          },
          orderBy: [{ dueDate: "asc" }],
          take: 1,
          select: {
            id: true,
            dueDate: true,
            referenceMonth: true,
            referenceYear: true,
            status: true,
            totalAmountCents: true,
          },
        },
        _count: {
          select: {
            transactions: true,
            installmentPlans: true,
          },
        },
      },
    }),
    prisma.recurringOccurrence.findMany({
      where: {
        status: RecurrenceStatus.PLANNED,
        dueDate: {
          gte: projectionStart,
          lte: projectionEnd,
        },
      },
      select: {
        id: true,
        dueDate: true,
        amountCents: true,
        rule: {
          select: {
            description: true,
          },
        },
        card: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    }),
  ]);

  const pendingStatementIds = pendingStatements.map((statement) => statement.id);
  const paymentByStatementId = new Map<string, number>();
  if (pendingStatementIds.length > 0) {
    const groupedPayments = await prisma.payment.groupBy({
      by: ["statementId"],
      where: {
        statementId: {
          in: pendingStatementIds,
        },
      },
      _sum: {
        amountCents: true,
      },
    });

    for (const item of groupedPayments) {
      if (!item.statementId) {
        continue;
      }

      paymentByStatementId.set(item.statementId, item._sum.amountCents ?? 0);
    }
  }

  const pendingWithOutstanding = pendingStatements.map((statement) => {
    const paidAmountCents = paymentByStatementId.get(statement.id) ?? 0;
    const outstandingCents = Math.max(statement.totalAmountCents - paidAmountCents, 0);

    return {
      ...statement,
      paidAmountCents,
      outstandingCents,
    };
  });

  const totalOutstandingCents = pendingWithOutstanding.reduce(
    (sum, statement) => sum + statement.outstandingCents,
    0,
  );

  const dueSoonStatements = pendingWithOutstanding.filter(
    (statement) => statement.dueDate.getTime() <= dueSoonLimit.getTime(),
  );
  const dueSoonCents = dueSoonStatements.reduce(
    (sum, statement) => sum + statement.outstandingCents,
    0,
  );

  const statementProjectionEvents = pendingWithOutstanding
    .filter(
      (statement) =>
        statement.outstandingCents > 0 &&
        statement.dueDate.getTime() >= projectionStart.getTime() &&
        statement.dueDate.getTime() <= projectionEnd.getTime(),
    )
    .map((statement) => ({
      id: `statement:${statement.id}`,
      date: statement.dueDate,
      type: "FATURA",
      label: `${statement.card.name} ${formatReference(statement.referenceMonth, statement.referenceYear)}`,
      amountCents: statement.outstandingCents,
    }));

  const recurringProjectionEvents = recurringProjectionOccurrences.map((occurrence) => ({
    id: `recurring:${occurrence.id}`,
    date: occurrence.dueDate,
    type: "RECORRENCIA",
    label: `${occurrence.card.name} - ${occurrence.rule.description}`,
    amountCents: occurrence.amountCents,
  }));

  const projectionEvents = [...statementProjectionEvents, ...recurringProjectionEvents].sort(
    (left, right) => left.date.getTime() - right.date.getTime(),
  );
  const projectionTotals = projectionEvents.reduce(
    (accumulator, item) => {
      const totalOutflowCents = accumulator.totalOutflowCents + item.amountCents;
      const nextCumulative = accumulator.cumulativeOutflowCents + item.amountCents;
      return {
        totalOutflowCents,
        cumulativeOutflowCents: nextCumulative,
      };
    },
    {
      totalOutflowCents: 0,
      cumulativeOutflowCents: 0,
    },
  );
  const projectionRows = projectionEvents.reduce<
    Array<
      (typeof projectionEvents)[number] & {
        cumulativeOutflowCents: number;
      }
    >
  >((rows, item) => {
    const previousCumulative = rows.length > 0 ? rows[rows.length - 1].cumulativeOutflowCents : 0;
    rows.push({
      ...item,
      cumulativeOutflowCents: previousCumulative + item.amountCents,
    });
    return rows;
  }, []);
  const projectionTopRows = projectionRows.slice(0, 20);

  const upcomingByReferenceMap = new Map<
    string,
    {
      referenceMonth: number;
      referenceYear: number;
      totalOutstandingCents: number;
      statementCount: number;
      minDueDate: Date;
      maxDueDate: Date;
    }
  >();
  for (const statement of pendingWithOutstanding) {
    const key = `${statement.referenceYear}-${String(statement.referenceMonth).padStart(2, "0")}`;
    const existing = upcomingByReferenceMap.get(key);

    if (!existing) {
      upcomingByReferenceMap.set(key, {
        referenceMonth: statement.referenceMonth,
        referenceYear: statement.referenceYear,
        totalOutstandingCents: statement.outstandingCents,
        statementCount: 1,
        minDueDate: statement.dueDate,
        maxDueDate: statement.dueDate,
      });
      continue;
    }

    existing.totalOutstandingCents += statement.outstandingCents;
    existing.statementCount += 1;
    if (statement.dueDate.getTime() < existing.minDueDate.getTime()) {
      existing.minDueDate = statement.dueDate;
    }
    if (statement.dueDate.getTime() > existing.maxDueDate.getTime()) {
      existing.maxDueDate = statement.dueDate;
    }
  }
  const upcomingMonthlyTotals = Array.from(upcomingByReferenceMap.values()).sort(
    (left, right) => left.minDueDate.getTime() - right.minDueDate.getTime(),
  );

  const nextStatementByCard = new Map<string, (typeof pendingWithOutstanding)[number]>();
  for (const statement of pendingWithOutstanding) {
    if (!nextStatementByCard.has(statement.card.id)) {
      nextStatementByCard.set(statement.card.id, statement);
    }
  }
  const nextStatementsPerCard = Array.from(nextStatementByCard.values());
  const nextStatementIds = nextStatementsPerCard.map((statement) => statement.id);
  const totalNextPaymentCents = nextStatementsPerCard.reduce(
    (sum, statement) => sum + statement.outstandingCents,
    0,
  );

  const [nextCycleRegularTransactions, nextCycleInstallments] =
    nextStatementIds.length > 0
      ? await Promise.all([
          prisma.transaction.findMany({
            where: {
              statementId: {
                in: nextStatementIds,
              },
              amountCents: {
                gt: 0,
              },
              installmentId: null,
            },
            select: {
              amountCents: true,
              category: {
                select: {
                  name: true,
                },
              },
            },
          }),
          prisma.installment.findMany({
            where: {
              statementId: {
                in: nextStatementIds,
              },
              amountCents: {
                gt: 0,
              },
            },
            select: {
              amountCents: true,
              plan: {
                select: {
                  category: {
                    select: {
                      name: true,
                    },
                  },
                },
              },
              transaction: {
                select: {
                  category: {
                    select: {
                      name: true,
                    },
                  },
                },
              },
            },
          }),
        ])
      : [[], []];

  const nextCycleCategoryEntries = [
    ...nextCycleRegularTransactions.map((transaction) => ({
      amountCents: transaction.amountCents,
      categoryName: transaction.category?.name ?? "Sem categoria",
    })),
    ...nextCycleInstallments.map((installment) => ({
      amountCents: installment.amountCents,
      categoryName:
        installment.transaction?.category?.name ??
        installment.plan.category?.name ??
        "Sem categoria",
    })),
  ];

  const totalCycleSpendingCents = nextCycleCategoryEntries.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  const nextDueStatement = pendingWithOutstanding[0] ?? null;

  const trendBuckets = Array.from({ length: 12 }, (_, index) => {
    const date = addMonths(trendStart, index);
    return {
      key: buildMonthKey(date),
      label: `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getFullYear()).slice(-2)}`,
      totalAmountCents: 0,
    };
  });
  const trendTotals = new Map<string, number>();
  for (const statement of trendStatements) {
    const key = buildMonthKey(statement.dueDate);
    trendTotals.set(key, (trendTotals.get(key) ?? 0) + statement.totalAmountCents);
  }
  for (const bucket of trendBuckets) {
    bucket.totalAmountCents = trendTotals.get(bucket.key) ?? 0;
  }
  const maxTrendAmountCents = Math.max(
    1,
    ...trendBuckets.map((bucket) => bucket.totalAmountCents),
  );
  const trendBucketsNewestFirst = [...trendBuckets].reverse();
  const pendingByDueMonth = new Map<string, number>();
  for (const statement of pendingWithOutstanding) {
    if (statement.outstandingCents <= 0) {
      continue;
    }

    const key = buildMonthKey(statement.dueDate);
    pendingByDueMonth.set(key, (pendingByDueMonth.get(key) ?? 0) + statement.outstandingCents);
  }
  const firstPendingWithOutstanding = pendingWithOutstanding.find(
    (statement) => statement.outstandingCents > 0,
  );
  const currentOpenTrendKey = firstPendingWithOutstanding
    ? buildMonthKey(firstPendingWithOutstanding.dueDate)
    : null;

  const categoryTotalsMap = new Map<string, number>();
  for (const entry of nextCycleCategoryEntries) {
    categoryTotalsMap.set(
      entry.categoryName,
      (categoryTotalsMap.get(entry.categoryName) ?? 0) + entry.amountCents,
    );
  }
  const categoryTotals = Array.from(categoryTotalsMap.entries())
    .map(([name, amountCents]) => ({ name, amountCents }))
    .sort((left, right) => right.amountCents - left.amountCents);
  const topCategoryTotals = categoryTotals.slice(0, 8);
  if (categoryTotals.length > 8) {
    const othersAmount = categoryTotals
      .slice(8)
      .reduce((sum, item) => sum + item.amountCents, 0);
    topCategoryTotals.push({
      name: "Outras",
      amountCents: othersAmount,
    });
  }
  const maxCategoryAmountCents = Math.max(
    1,
    ...topCategoryTotals.map((item) => item.amountCents),
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-8 px-6 py-10">
      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-3xl font-semibold text-zinc-900">Dashboard financeiro</h1>
        <p className="mt-3 text-zinc-700">
          Visao rapida para decidir o que pagar, quanto gastou no mes e como suas faturas estao evoluindo.
        </p>
        <p className="mt-2 text-xs text-zinc-500">Atualizado em {formatDate(now)}</p>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Total em aberto</p>
          <p className="mt-2 text-2xl font-semibold text-zinc-900">
            {formatCents(totalOutstandingCents)}
          </p>
          {nextDueStatement ? (
            <p className="mt-2 text-xs text-zinc-600">
              Proximo: {nextDueStatement.card.name} em {formatDate(nextDueStatement.dueDate)}
            </p>
          ) : (
            <p className="mt-2 text-xs text-zinc-600">Sem faturas pendentes.</p>
          )}
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Vence em 15 dias</p>
          <p className="mt-2 text-2xl font-semibold text-zinc-900">{formatCents(dueSoonCents)}</p>
          <p className="mt-2 text-xs text-zinc-600">{dueSoonStatements.length} fatura(s) no periodo.</p>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Gastos do proximo ciclo
          </p>
          <p className="mt-2 text-2xl font-semibold text-zinc-900">
            {formatCents(totalCycleSpendingCents)}
          </p>
          <p className="mt-2 text-xs text-zinc-600">
            Lancamentos e parcelas da proxima fatura de cada cartao.
          </p>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Proximo pagamento (soma dos cartoes)
          </p>
          <p className="mt-2 text-2xl font-semibold text-zinc-900">
            {formatCents(totalNextPaymentCents)}
          </p>
          <p className="mt-2 text-xs text-zinc-600">
            Considera pagamentos ja abatidos no saldo em aberto.
          </p>
        </article>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-zinc-900">Proximos vencimentos</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Soma por mes de fatura (agregando todos os cartoes).
          </p>
          {upcomingMonthlyTotals.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-600">Nenhuma fatura pendente.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2">Mes da fatura</th>
                    <th className="px-3 py-2">Janela de vencimento</th>
                    <th className="px-3 py-2 text-right">Cartoes</th>
                    <th className="px-3 py-2 text-right">Total somado</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingMonthlyTotals.map((item) => (
                    <tr
                      key={`${item.referenceYear}-${item.referenceMonth}`}
                      className="border-t border-zinc-100"
                    >
                      <td className="px-3 py-2">
                        {formatReference(item.referenceMonth, item.referenceYear)}
                      </td>
                      <td className="px-3 py-2 text-xs text-zinc-600">
                        {item.minDueDate.getTime() === item.maxDueDate.getTime()
                          ? formatDate(item.minDueDate)
                          : `${formatDate(item.minDueDate)} - ${formatDate(item.maxDueDate)}`}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-700">{item.statementCount}</td>
                      <td className="px-3 py-2 text-right font-semibold text-zinc-900">
                        {formatCents(item.totalOutstandingCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-zinc-900">Tendencia 12 meses</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Total das faturas por mes de vencimento (inclui o proximo mes).
          </p>
          <div className="mt-4 space-y-3">
            {trendBucketsNewestFirst.map((bucket) => {
              const width = Math.round((bucket.totalAmountCents / maxTrendAmountCents) * 100);
              const pendingCents = pendingByDueMonth.get(bucket.key) ?? 0;
              const isCurrentOpenMonth = currentOpenTrendKey === bucket.key;
              const isPaidMonth = bucket.totalAmountCents > 0 && pendingCents === 0;
              const barClassName = isCurrentOpenMonth
                ? "bg-sky-600"
                : pendingCents > 0
                  ? "bg-amber-500"
                  : isPaidMonth
                    ? "bg-emerald-600"
                    : "bg-zinc-300";

              return (
                <div key={bucket.key} className="grid grid-cols-[52px_1fr_auto] items-center gap-2">
                  <p className={`text-xs ${isCurrentOpenMonth ? "font-semibold text-sky-700" : "text-zinc-500"}`}>
                    {bucket.label}
                  </p>
                  <div className="h-2 rounded-full bg-zinc-100">
                    <div
                      className={`h-2 rounded-full ${barClassName}`}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                  <p className="text-xs font-medium text-zinc-700">
                    {formatCents(bucket.totalAmountCents)}
                    {isCurrentOpenMonth
                      ? " (Atual)"
                      : pendingCents > 0
                        ? " (Aberto)"
                        : isPaidMonth
                          ? " (Pago)"
                          : ""}
                  </p>
                </div>
              );
            })}
          </div>
        </article>
      </section>

      <section>
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-zinc-900">Projecao de caixa (60 dias)</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Vencimentos de faturas e recorrencias planejadas no horizonte.
          </p>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Eventos</p>
              <p className="text-lg font-semibold text-zinc-900">{projectionEvents.length}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Saida total projetada</p>
              <p className="text-lg font-semibold text-zinc-900">
                {formatCents(projectionTotals.totalOutflowCents)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Maior acumulado no periodo</p>
              <p className="text-lg font-semibold text-zinc-900">
                {formatCents(projectionTotals.cumulativeOutflowCents)}
              </p>
            </div>
          </div>
          {projectionTopRows.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-600">Nenhum compromisso previsto para os proximos 60 dias.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Descricao</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                    <th className="px-3 py-2 text-right">Acumulado</th>
                  </tr>
                </thead>
                <tbody>
                  {projectionTopRows.map((row) => (
                    <tr key={row.id} className="border-t border-zinc-100">
                      <td className="px-3 py-2">{formatDate(row.date)}</td>
                      <td className="px-3 py-2 text-xs">
                        <span
                          className={`rounded px-2 py-1 font-medium ${
                            row.type === "FATURA"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-sky-100 text-sky-700"
                          }`}
                        >
                          {row.type}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-zinc-700">{row.label}</td>
                      <td className="px-3 py-2 text-right font-medium text-zinc-900">
                        {formatCents(row.amountCents)}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-700">
                        {formatCents(row.cumulativeOutflowCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </section>

      <section className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <article className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-zinc-900">Categorias do proximo ciclo</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Distribuicao dos gastos da proxima fatura de cada cartao.
          </p>
          {topCategoryTotals.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-600">Sem gastos no proximo ciclo.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {topCategoryTotals.map((item) => {
                const width = Math.round((item.amountCents / maxCategoryAmountCents) * 100);
                const percentage =
                  totalCycleSpendingCents > 0
                    ? Math.round((item.amountCents / totalCycleSpendingCents) * 100)
                    : 0;
                return (
                  <div key={item.name}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <p className="font-medium text-zinc-700">{item.name}</p>
                      <p className="text-zinc-500">
                        {formatCents(item.amountCents)} ({percentage}%)
                      </p>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100">
                      <div
                        className="h-2 rounded-full bg-zinc-800"
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-zinc-900">Cartoes cadastrados</h2>
          <div className="mt-4">
            <CardCreateForm />
          </div>
          {cards.length === 0 ? (
            <p className="mt-3 text-zinc-600">
              Nenhum cartao cadastrado. Use <code>POST /api/cards</code> para criar o primeiro.
            </p>
          ) : (
            <div className="mt-4 grid gap-3">
              {cards.map((card) => {
                const nextStatement = card.statements[0] ?? null;
                const nextOutstanding = nextStatement
                  ? Math.max(
                      nextStatement.totalAmountCents - (paymentByStatementId.get(nextStatement.id) ?? 0),
                      0,
                    )
                  : 0;

                return (
                  <article key={card.id} className="rounded-xl border border-zinc-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-zinc-900">
                        <Link href={`/cards/${card.id}`} className="underline">
                          {card.name}
                        </Link>
                      </h3>
                      <p className="text-xs text-zinc-600">
                        Fecha {card.closeDay} | Vence {card.dueDay} | Paga {card.paymentDay}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-zinc-600">
                      Transacoes: {card._count.transactions} | Planos parcelados:{" "}
                      {card._count.installmentPlans}
                    </p>
                    {nextStatement ? (
                      <div className="mt-2 rounded-lg bg-zinc-50 px-3 py-2">
                        <p className="text-xs text-zinc-500">
                          Proxima fatura:{" "}
                          {formatReference(nextStatement.referenceMonth, nextStatement.referenceYear)} (
                          {nextStatement.status})
                        </p>
                        <p className="text-sm font-semibold text-zinc-900">
                          Em aberto: {formatCents(nextOutstanding)}
                        </p>
                        <p className="text-xs text-zinc-500">
                          Vencimento: {formatDate(nextStatement.dueDate)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-zinc-500">Sem fatura pendente neste cartao.</p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </article>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <GoalsPanel />
        <WatchlistsPanel />
      </section>

      <WeeklyReconciliationPanel />

      <MaintenancePanel />
    </main>
  );
}
