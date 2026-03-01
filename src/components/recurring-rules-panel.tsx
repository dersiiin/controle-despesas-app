"use client";

import { RecurrenceFrequency, RecurrenceStatus, RecurrenceWeekendPolicy, type Category } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type RecurringRulesPanelProps = {
  cardId: string;
  categories: Array<Pick<Category, "id" | "name" | "type">>;
};

type ApiOccurrence = {
  id: string;
  dueDate: string;
  amountCents: number;
  status: RecurrenceStatus;
  transactionId: string | null;
  transaction: {
    id: string;
    occurredAt: string;
    description: string;
    amountCents: number;
  } | null;
};

type ApiRule = {
  id: string;
  categoryId: string | null;
  description: string;
  merchant: string | null;
  amountCents: number;
  frequency: RecurrenceFrequency;
  intervalCount: number;
  dayOfMonth: number | null;
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  weekendPolicy: RecurrenceWeekendPolicy;
  isActive: boolean;
  notes: string | null;
  occurrences: ApiOccurrence[];
};

type RulesResponse = {
  rules: ApiRule[];
  error?: string;
};

function formatDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("pt-BR").format(date);
}

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

function toInputDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toStatusLabel(status: RecurrenceStatus, dueDate: string): string {
  if (status === RecurrenceStatus.COMPLETED) {
    return "CONCLUIDA";
  }
  if (status === RecurrenceStatus.SKIPPED) {
    return "PULADA";
  }

  const now = new Date();
  const due = new Date(dueDate);
  const dueStart = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const nowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return dueStart.getTime() < nowStart.getTime() ? "ATRASADA" : "PLANEJADA";
}

export function RecurringRulesPanel({ cardId, categories }: RecurringRulesPanelProps) {
  const router = useRouter();
  const [rules, setRules] = useState<ApiRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [description, setDescription] = useState("");
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [frequency, setFrequency] = useState<RecurrenceFrequency>("MONTHLY");
  const [intervalCount, setIntervalCount] = useState("1");
  const [dayOfMonth, setDayOfMonth] = useState(String(new Date().getDate()));
  const [weekday, setWeekday] = useState(String(new Date().getDay()));
  const [startDate, setStartDate] = useState(toInputDate(new Date()));
  const [endDate, setEndDate] = useState("");
  const [weekendPolicy, setWeekendPolicy] = useState<RecurrenceWeekendPolicy>("KEEP");

  async function loadRules() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/cards/${cardId}/recurring-rules`, {
        cache: "no-store",
      });
      const data = (await response.json()) as RulesResponse;
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao carregar recorrencias.");
      }
      setRules(data.rules ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar recorrencias.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  const mergedOccurrences = useMemo(() => {
    return rules
      .flatMap((rule) =>
        rule.occurrences.map((occurrence) => ({
          occurrence,
          rule,
        })),
      )
      .sort(
        (left, right) =>
          new Date(left.occurrence.dueDate).getTime() - new Date(right.occurrence.dueDate).getTime(),
      );
  }, [rules]);

  const nextOccurrences = mergedOccurrences.slice(0, 20);

  const calendarRows = useMemo(() => {
    const rows = new Map<
      string,
      {
        date: string;
        planned: number;
        completed: number;
        skipped: number;
        totalCents: number;
      }
    >();

    for (const item of mergedOccurrences) {
      const date = item.occurrence.dueDate.slice(0, 10);
      const existing = rows.get(date) ?? {
        date,
        planned: 0,
        completed: 0,
        skipped: 0,
        totalCents: 0,
      };

      if (item.occurrence.status === RecurrenceStatus.COMPLETED) {
        existing.completed += 1;
      } else if (item.occurrence.status === RecurrenceStatus.SKIPPED) {
        existing.skipped += 1;
      } else {
        existing.planned += 1;
      }
      existing.totalCents += item.occurrence.amountCents;
      rows.set(date, existing);
    }

    return Array.from(rows.values()).slice(0, 30);
  }, [mergedOccurrences]);

  async function handleCreateRule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch(`/api/cards/${cardId}/recurring-rules`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description,
          merchant: merchant || null,
          amount,
          categoryId: categoryId || null,
          frequency,
          intervalCount: Number(intervalCount),
          dayOfMonth: frequency === "MONTHLY" ? Number(dayOfMonth) : null,
          weekday: frequency === "WEEKLY" ? Number(weekday) : null,
          startDate,
          endDate: endDate || null,
          weekendPolicy,
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar recorrencia.");
      }

      setDescription("");
      setMerchant("");
      setAmount("");
      setCategoryId("");
      setFrequency("MONTHLY");
      setIntervalCount("1");
      setDayOfMonth(String(new Date().getDate()));
      setWeekday(String(new Date().getDay()));
      setStartDate(toInputDate(new Date()));
      setEndDate("");
      setWeekendPolicy("KEEP");
      await loadRules();
      router.refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Falha ao criar recorrencia.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSync() {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/cards/${cardId}/recurring-rules/sync`, {
        method: "POST",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao sincronizar recorrencias.");
      }
      await loadRules();
      router.refresh();
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Falha ao sincronizar recorrencias.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateOccurrenceStatus(occurrenceId: string, status: RecurrenceStatus) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/recurring-occurrences/${occurrenceId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao atualizar ocorrencia.");
      }
      await loadRules();
      router.refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Falha ao atualizar ocorrencia.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleRule(rule: ApiRule) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/cards/${cardId}/recurring-rules/${rule.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao atualizar recorrencia.");
      }
      await loadRules();
      router.refresh();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Falha ao atualizar recorrencia.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/cards/${cardId}/recurring-rules/${ruleId}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao remover recorrencia.");
      }
      await loadRules();
      router.refresh();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Falha ao remover recorrencia.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900">Lancamentos recorrentes</h2>
          <p className="mt-1 text-sm text-zinc-600">
            Controle assinaturas, contas fixas e lembretes com calendario e status.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSync}
          disabled={submitting}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Sincronizar
        </button>
      </div>

      <form onSubmit={handleCreateRule} className="mt-4 grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-zinc-700">
            Descricao
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Ex.: Internet residencial"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            />
          </label>
          <label className="text-sm text-zinc-700">
            Valor (R$)
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Ex.: 129,90"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              required
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-zinc-700">
            Estabelecimento
            <input
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
              placeholder="Opcional"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm text-zinc-700">
            Categoria
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Sem categoria</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-zinc-700">
            Frequencia
            <select
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as RecurrenceFrequency)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="MONTHLY">Mensal</option>
              <option value="WEEKLY">Semanal</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-zinc-700">
            Intervalo
            <input
              type="number"
              min={1}
              max={60}
              value={intervalCount}
              onChange={(event) => setIntervalCount(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          {frequency === "MONTHLY" ? (
            <label className="text-sm text-zinc-700">
              Dia do mes
              <input
                type="number"
                min={1}
                max={31}
                value={dayOfMonth}
                onChange={(event) => setDayOfMonth(event.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </label>
          ) : (
            <label className="text-sm text-zinc-700">
              Dia da semana
              <select
                value={weekday}
                onChange={(event) => setWeekday(event.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="0">Domingo</option>
                <option value="1">Segunda</option>
                <option value="2">Terca</option>
                <option value="3">Quarta</option>
                <option value="4">Quinta</option>
                <option value="5">Sexta</option>
                <option value="6">Sabado</option>
              </select>
            </label>
          )}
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
            Fim (opcional)
            <input
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="text-sm text-zinc-700">
            Politica no fim de semana
            <select
              value={weekendPolicy}
              onChange={(event) => setWeekendPolicy(event.target.value as RecurrenceWeekendPolicy)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="KEEP">Manter dia</option>
              <option value="NEXT_BUSINESS">Mover para proximo dia util</option>
              <option value="PREVIOUS_BUSINESS">Mover para dia util anterior</option>
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Salvando..." : "Adicionar recorrencia"}
            </button>
          </div>
        </div>

        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </form>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <article className="rounded-xl border border-zinc-200">
          <div className="border-b border-zinc-200 bg-zinc-50 px-3 py-2">
            <h3 className="text-sm font-semibold text-zinc-900">Proximas ocorrencias</h3>
          </div>
          {loading ? (
            <p className="px-3 py-3 text-sm text-zinc-600">Carregando...</p>
          ) : nextOccurrences.length === 0 ? (
            <p className="px-3 py-3 text-sm text-zinc-600">Sem recorrencias registradas.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Descricao</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {nextOccurrences.map((item) => (
                    <tr key={item.occurrence.id} className="border-t border-zinc-100">
                      <td className="px-3 py-2">{formatDate(item.occurrence.dueDate)}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-zinc-900">{item.rule.description}</p>
                        <p className="text-xs text-zinc-500">
                          {item.rule.isActive ? "Ativa" : "Inativa"} | {item.rule.frequency}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium text-zinc-700">
                            {toStatusLabel(item.occurrence.status, item.occurrence.dueDate)}
                          </span>
                          {item.occurrence.status !== "COMPLETED" ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateOccurrenceStatus(item.occurrence.id, RecurrenceStatus.COMPLETED)
                              }
                              className="rounded border border-emerald-300 px-2 py-1 text-[11px] text-emerald-700"
                            >
                              Concluir
                            </button>
                          ) : null}
                          {item.occurrence.status !== "SKIPPED" ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateOccurrenceStatus(item.occurrence.id, RecurrenceStatus.SKIPPED)
                              }
                              className="rounded border border-amber-300 px-2 py-1 text-[11px] text-amber-700"
                            >
                              Pular
                            </button>
                          ) : null}
                          {item.occurrence.status !== "PLANNED" ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateOccurrenceStatus(item.occurrence.id, RecurrenceStatus.PLANNED)
                              }
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700"
                            >
                              Reabrir
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-zinc-900">
                        {formatCents(item.occurrence.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <article className="rounded-xl border border-zinc-200">
          <div className="border-b border-zinc-200 bg-zinc-50 px-3 py-2">
            <h3 className="text-sm font-semibold text-zinc-900">Calendario rapido (30 dias)</h3>
          </div>
          {loading ? (
            <p className="px-3 py-3 text-sm text-zinc-600">Carregando...</p>
          ) : calendarRows.length === 0 ? (
            <p className="px-3 py-3 text-sm text-zinc-600">Sem eventos recorrentes no periodo.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2 text-right">Planejadas</th>
                    <th className="px-3 py-2 text-right">Concluidas</th>
                    <th className="px-3 py-2 text-right">Puladas</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {calendarRows.map((row) => (
                    <tr key={row.date} className="border-t border-zinc-100">
                      <td className="px-3 py-2">{formatDate(row.date)}</td>
                      <td className="px-3 py-2 text-right">{row.planned}</td>
                      <td className="px-3 py-2 text-right text-emerald-700">{row.completed}</td>
                      <td className="px-3 py-2 text-right text-amber-700">{row.skipped}</td>
                      <td className="px-3 py-2 text-right font-medium text-zinc-900">
                        {formatCents(row.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </div>

      <div className="mt-5 rounded-xl border border-zinc-200">
        <div className="border-b border-zinc-200 bg-zinc-50 px-3 py-2">
          <h3 className="text-sm font-semibold text-zinc-900">Regras recorrentes</h3>
        </div>
        {loading ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Carregando...</p>
        ) : rules.length === 0 ? (
          <p className="px-3 py-3 text-sm text-zinc-600">Nenhuma regra criada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-50 text-zinc-600">
                <tr>
                  <th className="px-3 py-2">Descricao</th>
                  <th className="px-3 py-2">Frequencia</th>
                  <th className="px-3 py-2">Categoria</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-right">Acoes</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className="border-t border-zinc-100">
                    <td className="px-3 py-2">
                      <p className="font-medium text-zinc-900">{rule.description}</p>
                      <p className="text-xs text-zinc-500">
                        Inicio: {formatDate(rule.startDate)}
                        {rule.endDate ? ` | Fim: ${formatDate(rule.endDate)}` : ""}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-700">
                      {rule.frequency === "MONTHLY"
                        ? `Mensal a cada ${rule.intervalCount} mes(es), dia ${rule.dayOfMonth ?? "-"}`
                        : `Semanal a cada ${rule.intervalCount} semana(s), dia ${rule.weekday ?? "-"}`}
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-700">
                      {categories.find((category) => category.id === rule.categoryId)?.name ??
                        "Sem categoria"}
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-zinc-900">
                      {formatCents(rule.amountCents)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule)}
                          className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
                        >
                          {rule.isActive ? "Desativar" : "Ativar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          className="rounded border border-red-300 px-2 py-1 text-xs text-red-700"
                        >
                          Excluir
                        </button>
                      </div>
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
