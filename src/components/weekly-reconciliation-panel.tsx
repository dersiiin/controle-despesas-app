"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type PendingTransaction = {
  id: string;
  description: string;
  merchant: string | null;
  amountCents: number;
  occurredAt: string;
  card: {
    id: string;
    name: string;
  };
  category: {
    id: string;
    name: string;
  } | null;
};

type WeeklyResponse = {
  period: {
    start: string;
    endExclusive: string;
  };
  pendingCount: number;
  reviewedCount: number;
  overdueUnreviewedCount: number;
  pending: PendingTransaction[];
  error?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR").format(new Date(value));
}

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

export function WeeklyReconciliationPanel() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WeeklyResponse | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/reconciliation/weekly", {
        cache: "no-store",
      });
      const result = (await response.json()) as WeeklyResponse;
      if (!response.ok) {
        throw new Error(result.error ?? "Falha ao carregar conciliacao semanal.");
      }
      setData(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar conciliacao semanal.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function markReviewed(transactionId: string, reviewed = true) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/transactions/${transactionId}/review`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reviewed }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Falha ao atualizar revisao.");
      }
      await loadData();
      router.refresh();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Falha ao atualizar revisao.");
    } finally {
      setSubmitting(false);
    }
  }

  async function markAllReviewed() {
    if (!data || data.pending.length === 0) {
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      for (const transaction of data.pending) {
        const response = await fetch(`/api/transactions/${transaction.id}/review`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ reviewed: true }),
        });
        const result = (await response.json()) as { error?: string };
        if (!response.ok) {
          throw new Error(result.error ?? "Falha ao atualizar revisao em lote.");
        }
      }
      await loadData();
      router.refresh();
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : "Falha ao atualizar revisao em lote.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900">Conciliacao semanal</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Marque lancamentos revisados para reduzir risco de erro no fechamento.
          </p>
        </div>
        <button
          type="button"
          onClick={markAllReviewed}
          disabled={submitting || !data || data.pending.length === 0}
          className="rounded border border-zinc-300 px-3 py-2 text-sm text-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Revisar todos da semana
        </button>
      </div>

      {loading ? (
        <p className="mt-3 text-sm text-zinc-600">Carregando conciliacao...</p>
      ) : data ? (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Pendentes na semana</p>
            <p className="text-lg font-semibold text-zinc-900">{data.pendingCount}</p>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Revisados na semana</p>
            <p className="text-lg font-semibold text-zinc-900">{data.reviewedCount}</p>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Pendentes antigos</p>
            <p className="text-lg font-semibold text-zinc-900">{data.overdueUnreviewedCount}</p>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}

      <div className="mt-3 rounded-lg border border-zinc-200">
        {loading ? null : !data || data.pending.length === 0 ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Nenhum lancamento pendente nesta semana.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Descricao</th>
                  <th className="px-3 py-2">Cartao</th>
                  <th className="px-3 py-2">Categoria</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-right">Acao</th>
                </tr>
              </thead>
              <tbody>
                {data.pending.map((transaction) => (
                  <tr key={transaction.id} className="border-t border-zinc-100">
                    <td className="px-3 py-2">{formatDate(transaction.occurredAt)}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium text-zinc-900">{transaction.description}</p>
                      {transaction.merchant ? (
                        <p className="text-xs text-zinc-500">{transaction.merchant}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-zinc-700">{transaction.card.name}</td>
                    <td className="px-3 py-2 text-zinc-700">
                      {transaction.category?.name ?? "Sem categoria"}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-zinc-900">
                      {formatCents(transaction.amountCents)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => markReviewed(transaction.id, true)}
                        disabled={submitting}
                        className="rounded border border-emerald-300 px-2 py-1 text-xs text-emerald-700 disabled:opacity-60"
                      >
                        Revisado
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
