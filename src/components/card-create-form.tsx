"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

type FormState = {
  name: string;
  issuer: string;
  closeDay: string;
  dueDay: string;
  paymentDay: string;
  creditLimit: string;
};

const INITIAL_STATE: FormState = {
  name: "",
  issuer: "",
  closeDay: "30",
  dueDay: "30",
  paymentDay: "5",
  creditLimit: "",
};

export function CardCreateForm() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(INITIAL_STATE);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = useMemo(
    () =>
      form.name.trim().length > 0 &&
      Number(form.closeDay) >= 1 &&
      Number(form.closeDay) <= 31 &&
      Number(form.dueDay) >= 1 &&
      Number(form.dueDay) <= 31 &&
      Number(form.paymentDay) >= 1 &&
      Number(form.paymentDay) <= 31,
    [form],
  );

  function updateField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({
      ...prev,
      [field]: value,
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);

    if (!canSubmit) {
      setError("Preencha os campos obrigatorios.");
      return;
    }

    setLoading(true);

    try {
      const payload = {
        name: form.name.trim(),
        issuer: form.issuer.trim() || null,
        closeDay: Number(form.closeDay),
        dueDay: Number(form.dueDay),
        paymentDay: Number(form.paymentDay),
        creditLimitCents:
          form.creditLimit.trim().length > 0
            ? Math.round(Number(form.creditLimit) * 100)
            : null,
      };

      const response = await fetch("/api/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar cartao.");
      }

      setMessage("Cartao criado com sucesso.");
      setForm(INITIAL_STATE);
      router.push(`/cards/${data.card.id}`);
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Falha ao criar cartao.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
      <h3 className="text-base font-semibold text-zinc-900">Novo cartao</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-zinc-700">
          Nome
          <input
            value={form.name}
            onChange={(event) => updateField("name", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            placeholder="Ex.: Nubank"
            required
          />
        </label>
        <label className="text-sm text-zinc-700">
          Emissor
          <input
            value={form.issuer}
            onChange={(event) => updateField("issuer", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            placeholder="Ex.: Nubank"
          />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-sm text-zinc-700">
          Fech.
          <input
            type="number"
            min={1}
            max={31}
            value={form.closeDay}
            onChange={(event) => updateField("closeDay", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            required
          />
        </label>
        <label className="text-sm text-zinc-700">
          Venc.
          <input
            type="number"
            min={1}
            max={31}
            value={form.dueDay}
            onChange={(event) => updateField("dueDay", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            required
          />
        </label>
        <label className="text-sm text-zinc-700">
          Pagto.
          <input
            type="number"
            min={1}
            max={31}
            value={form.paymentDay}
            onChange={(event) => updateField("paymentDay", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            required
          />
        </label>
        <label className="text-sm text-zinc-700">
          Limite (R$)
          <input
            type="number"
            step="0.01"
            min={0}
            value={form.creditLimit}
            onChange={(event) => updateField("creditLimit", event.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            placeholder="0,00"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={loading || !canSubmit}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Criando..." : "Criar cartao"}
        </button>
        {message ? <p className="text-sm text-emerald-700">{message}</p> : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
      </div>
    </form>
  );
}
