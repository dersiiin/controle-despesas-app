"use client";

import { GoalFundingStyle, GoalPeriod, type Category, type CategoryType } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type GoalMetric = {
  goalId: string;
  periodStart: string;
  periodEndExclusive: string;
  spentCents: number;
  targetCents: number;
  remainingCents: number;
  progressPercent: number;
  projectedCents: number;
};

type GoalItem = {
  id: string;
  categoryId: string;
  name: string | null;
  period: GoalPeriod;
  fundingStyle: GoalFundingStyle;
  amountCents: number;
  startDate: string | null;
  targetDate: string | null;
  isActive: boolean;
  category: {
    id: string;
    name: string;
    type: CategoryType;
    color: string | null;
  };
  metric: GoalMetric | null;
};

type GoalsResponse = {
  goals: GoalItem[];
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

function formatDate(value: string | null): string {
  if (!value) {
    return "-";
  }
  return new Intl.DateTimeFormat("pt-BR").format(new Date(value));
}

function toInputDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function periodLabel(period: GoalPeriod): string {
  if (period === GoalPeriod.ANNUAL) {
    return "Anual";
  }
  if (period === GoalPeriod.TARGET_DATE) {
    return "Data alvo";
  }
  return "Mensal";
}

function fundingLabel(style: GoalFundingStyle): string {
  return style === GoalFundingStyle.TOP_UP ? "Top-up" : "Cheio";
}

export function GoalsPanel() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [categories, setCategories] = useState<Array<Pick<Category, "id" | "name" | "type">>>([]);
  const [goals, setGoals] = useState<GoalItem[]>([]);

  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [period, setPeriod] = useState<GoalPeriod>("MONTHLY");
  const [fundingStyle, setFundingStyle] = useState<GoalFundingStyle>("FULL");
  const [amount, setAmount] = useState("");
  const [startDate, setStartDate] = useState(toInputDate(new Date()));
  const [targetDate, setTargetDate] = useState("");

  async function loadCategories() {
    const response = await fetch("/api/categories", { cache: "no-store" });
    const data = (await response.json()) as CategoriesResponse;
    if (!response.ok) {
      throw new Error(data.error ?? "Falha ao carregar categorias.");
    }
    const expenseCategories = data.categories.filter((category) => category.type === "EXPENSE");
    setCategories(expenseCategories);
    if (!categoryId && expenseCategories.length > 0) {
      setCategoryId(expenseCategories[0].id);
    }
  }

  async function loadGoals() {
    const response = await fetch("/api/goals", { cache: "no-store" });
    const data = (await response.json()) as GoalsResponse;
    if (!response.ok) {
      throw new Error(data.error ?? "Falha ao carregar metas.");
    }
    setGoals(data.goals ?? []);
  }

  async function refreshData() {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadCategories(), loadGoals()]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar metas.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeGoals = useMemo(() => goals.filter((goal) => goal.isActive), [goals]);

  async function handleCreateGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/goals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          categoryId,
          name: name || null,
          period,
          fundingStyle,
          amount,
          startDate: startDate || null,
          targetDate: period === "TARGET_DATE" ? targetDate || null : null,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar meta.");
      }
      setName("");
      setAmount("");
      setPeriod("MONTHLY");
      setFundingStyle("FULL");
      setStartDate(toInputDate(new Date()));
      setTargetDate("");
      await loadGoals();
      router.refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Falha ao criar meta.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleGoal(goal: GoalItem) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/goals/${goal.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          isActive: !goal.isActive,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao atualizar meta.");
      }
      await loadGoals();
      router.refresh();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Falha ao atualizar meta.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteGoal(goalId: string) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/goals/${goalId}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao remover meta.");
      }
      await loadGoals();
      router.refresh();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Falha ao remover meta.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-900">Metas por categoria</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Configure metas mensais, anuais ou por data alvo com modos Cheio e Top-up.
      </p>

      <form onSubmit={handleCreateGoal} className="mt-4 grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-zinc-700">
            Categoria
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-zinc-700">
            Nome (opcional)
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Limite delivery"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm text-zinc-700">
            Valor-alvo (R$)
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Ex.: 500,00"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-zinc-700">
            Periodo
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value as GoalPeriod)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="MONTHLY">Mensal</option>
              <option value="ANNUAL">Anual</option>
              <option value="TARGET_DATE">Data alvo</option>
            </select>
          </label>
          <label className="text-sm text-zinc-700">
            Modo
            <select
              value={fundingStyle}
              onChange={(event) => setFundingStyle(event.target.value as GoalFundingStyle)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="FULL">Cheio (reinicia)</option>
              <option value="TOP_UP">Top-up (completa)</option>
            </select>
          </label>
          <label className="text-sm text-zinc-700">
            Inicio
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm text-zinc-700">
            Data alvo
            <input
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
              disabled={period !== "TARGET_DATE"}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm disabled:opacity-60"
            />
          </label>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={submitting || categories.length === 0}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Salvando..." : "Criar meta"}
          </button>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      </form>

      <div className="mt-4 rounded-xl border border-zinc-200">
        <div className="border-b border-zinc-200 bg-zinc-50 px-3 py-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Metas ativas ({activeGoals.length}) / Total ({goals.length})
          </h3>
        </div>
        {loading ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Carregando metas...</p>
        ) : goals.length === 0 ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Nenhuma meta cadastrada.</p>
        ) : (
          <div className="space-y-3 px-3 py-3">
            {goals.map((goal) => {
              const metric = goal.metric;
              const percent = Math.max(0, Math.min(metric?.progressPercent ?? 0, 100));
              const exceeds = metric ? metric.spentCents > metric.targetCents : false;
              const barClass = exceeds ? "bg-red-600" : percent > 80 ? "bg-amber-500" : "bg-emerald-600";
              return (
                <article key={goal.id} className="rounded-lg border border-zinc-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-zinc-900">
                      {goal.name || goal.category.name}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {periodLabel(goal.period)} | {fundingLabel(goal.fundingStyle)} |{" "}
                      {goal.isActive ? "Ativa" : "Inativa"}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    Inicio: {formatDate(goal.startDate)} | Alvo final: {formatDate(goal.targetDate)}
                  </p>
                  <div className="mt-2 h-2 rounded-full bg-zinc-100">
                    <div className={`h-2 rounded-full ${barClass}`} style={{ width: `${percent}%` }} />
                  </div>
                  {metric ? (
                    <div className="mt-2 grid gap-1 text-xs text-zinc-600 sm:grid-cols-2 lg:grid-cols-4">
                      <p>Gasto: {formatCents(metric.spentCents)}</p>
                      <p>Meta: {formatCents(metric.targetCents)}</p>
                      <p>Restante: {formatCents(metric.remainingCents)}</p>
                      <p>Projecao: {formatCents(metric.projectedCents)}</p>
                    </div>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleGoal(goal)}
                      className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
                    >
                      {goal.isActive ? "Desativar" : "Ativar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGoal(goal.id)}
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
