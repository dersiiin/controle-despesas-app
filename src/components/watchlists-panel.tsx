"use client";

import type { Category, CategoryType } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type WatchlistMetric = {
  watchlistId: string;
  spentCents: number;
  limitCents: number;
  remainingCents: number;
  progressPercent: number;
  projectedCents: number;
};

type WatchlistItem = {
  id: string;
  name: string;
  monthlyLimitCents: number;
  isActive: boolean;
  categories: Array<{
    categoryId: string;
    category: {
      id: string;
      name: string;
      type: CategoryType;
      color: string | null;
    };
  }>;
  metric: WatchlistMetric | null;
};

type WatchlistsResponse = {
  watchlists: WatchlistItem[];
  error?: string;
};

type CategoriesResponse = {
  categories: Array<Pick<Category, "id" | "name" | "type">>;
  error?: string;
};

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

export function WatchlistsPanel() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [categories, setCategories] = useState<Array<Pick<Category, "id" | "name" | "type">>>([]);
  const [watchlists, setWatchlists] = useState<WatchlistItem[]>([]);

  const [name, setName] = useState("");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);

  async function loadCategories() {
    const response = await fetch("/api/categories", { cache: "no-store" });
    const data = (await response.json()) as CategoriesResponse;
    if (!response.ok) {
      throw new Error(data.error ?? "Falha ao carregar categorias.");
    }
    setCategories(data.categories.filter((category) => category.type === "EXPENSE"));
  }

  async function loadWatchlists() {
    const response = await fetch("/api/watchlists", { cache: "no-store" });
    const data = (await response.json()) as WatchlistsResponse;
    if (!response.ok) {
      throw new Error(data.error ?? "Falha ao carregar watchlists.");
    }
    setWatchlists(data.watchlists ?? []);
  }

  async function refreshData() {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadCategories(), loadWatchlists()]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar watchlists.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeWatchlists = useMemo(
    () => watchlists.filter((watchlist) => watchlist.isActive),
    [watchlists],
  );

  function toggleCategory(categoryId: string) {
    setSelectedCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((value) => value !== categoryId)
        : [...current, categoryId],
    );
  }

  async function handleCreateWatchlist(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/watchlists", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name,
          monthlyLimit,
          categoryIds: selectedCategoryIds,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar watchlist.");
      }
      setName("");
      setMonthlyLimit("");
      setSelectedCategoryIds([]);
      await loadWatchlists();
      router.refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Falha ao criar watchlist.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleWatchlist(watchlist: WatchlistItem) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/watchlists/${watchlist.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          isActive: !watchlist.isActive,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao atualizar watchlist.");
      }
      await loadWatchlists();
      router.refresh();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Falha ao atualizar watchlist.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteWatchlist(watchlistId: string) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/watchlists/${watchlistId}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao remover watchlist.");
      }
      await loadWatchlists();
      router.refresh();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Falha ao remover watchlist.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-900">Watchlists de gasto</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Monitore grupos de categorias com limite mensal, progresso e projecao.
      </p>

      <form onSubmit={handleCreateWatchlist} className="mt-4 grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-zinc-700">
            Nome
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Casa e mercado"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            />
          </label>
          <label className="text-sm text-zinc-700">
            Limite mensal (R$)
            <input
              value={monthlyLimit}
              onChange={(event) => setMonthlyLimit(event.target.value)}
              placeholder="Ex.: 1500,00"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            />
          </label>
        </div>

        <div>
          <p className="text-sm text-zinc-700">Categorias monitoradas</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {categories.map((category) => {
              const checked = selectedCategoryIds.includes(category.id);
              return (
                <label key={category.id} className="flex items-center gap-2 rounded border border-zinc-200 bg-white px-2 py-2 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(category.id)}
                  />
                  {category.name}
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Salvando..." : "Criar watchlist"}
          </button>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      </form>

      <div className="mt-4 rounded-xl border border-zinc-200">
        <div className="border-b border-zinc-200 bg-zinc-50 px-3 py-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Watchlists ativas ({activeWatchlists.length}) / Total ({watchlists.length})
          </h3>
        </div>
        {loading ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Carregando watchlists...</p>
        ) : watchlists.length === 0 ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Nenhuma watchlist cadastrada.</p>
        ) : (
          <div className="space-y-3 px-3 py-3">
            {watchlists.map((watchlist) => {
              const metric = watchlist.metric;
              const percent = Math.max(0, Math.min(metric?.progressPercent ?? 0, 100));
              const exceeds = metric ? metric.spentCents > metric.limitCents : false;
              const barClass = exceeds ? "bg-red-600" : percent > 80 ? "bg-amber-500" : "bg-emerald-600";
              return (
                <article key={watchlist.id} className="rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-zinc-900">{watchlist.name}</p>
                    <p className="text-xs text-zinc-500">
                      {watchlist.isActive ? "Ativa" : "Inativa"} | Categorias: {watchlist.categories.length}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    {watchlist.categories.map((item) => item.category.name).join(", ") || "Sem categorias"}
                  </p>
                  <div className="mt-2 h-2 rounded-full bg-zinc-100">
                    <div className={`h-2 rounded-full ${barClass}`} style={{ width: `${percent}%` }} />
                  </div>
                  {metric ? (
                    <div className="mt-2 grid gap-1 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-4">
                      <p>Gasto: {formatCents(metric.spentCents)}</p>
                      <p>Limite: {formatCents(metric.limitCents)}</p>
                      <p>Restante: {formatCents(metric.remainingCents)}</p>
                      <p>Projecao: {formatCents(metric.projectedCents)}</p>
                    </div>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleWatchlist(watchlist)}
                      className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
                    >
                      {watchlist.isActive ? "Desativar" : "Ativar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteWatchlist(watchlist.id)}
                      className="rounded border border-red-300 px-2 py-1 text-xs text-red-700"
                    >
                      Excluir
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
