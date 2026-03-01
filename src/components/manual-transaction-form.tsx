"use client";

import type { Category } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type ManualTransactionFormProps = {
  cardId: string;
  categories: Array<Pick<Category, "id" | "name" | "type">>;
};

type CreateTransactionResult = {
  transaction: {
    id: string;
  };
  statement: {
    id: string;
    referenceYear: number;
    referenceMonth: number;
    totalAmountCents: number;
  };
  touchedStatements: Array<{
    id: string;
    referenceYear: number;
    referenceMonth: number;
    totalAmountCents: number;
  }>;
  installment: {
    sequence: number;
    total: number;
  } | null;
  error?: string;
};

type EntryType = "EXPENSE" | "REFUND";

function toInputDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatCents(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value / 100);
}

export function ManualTransactionForm({
  cardId,
  categories,
}: ManualTransactionFormProps) {
  const router = useRouter();
  const [occurredAt, setOccurredAt] = useState(() => toInputDate(new Date()));
  const [description, setDescription] = useState("");
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [entryType, setEntryType] = useState<EntryType>("EXPENSE");
  const [categoryId, setCategoryId] = useState("");
  const [hasInstallments, setHasInstallments] = useState(false);
  const [totalInstallments, setTotalInstallments] = useState("2");
  const [installmentSequence, setInstallmentSequence] = useState("1");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateTransactionResult | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);

    const trimmedDescription = description.trim();
    const trimmedAmount = amount.trim();
    if (!trimmedDescription) {
      setError("Descricao e obrigatoria.");
      return;
    }

    if (!trimmedAmount) {
      setError("Informe o valor do lancamento.");
      return;
    }

    if (hasInstallments && entryType === "REFUND") {
      setError("Estorno nao pode ser parcelado.");
      return;
    }

    const normalizedAmount =
      entryType === "REFUND"
        ? `-${trimmedAmount.replace(/^-+/, "")}`
        : trimmedAmount.replace(/^-+/, "");

    const payload: Record<string, unknown> = {
      occurredAt,
      description: trimmedDescription,
      merchant: merchant.trim() || null,
      amount: normalizedAmount,
      categoryId: categoryId || null,
    };

    if (hasInstallments) {
      payload.totalInstallments = Number(totalInstallments);
      payload.installmentSequence = Number(installmentSequence);
    }

    setLoading(true);

    try {
      const response = await fetch(`/api/cards/${cardId}/transactions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as CreateTransactionResult;
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar lancamento manual.");
      }

      setResult(data);
      setDescription("");
      setMerchant("");
      setAmount("");
      setCategoryId("");
      setHasInstallments(false);
      setTotalInstallments("2");
      setInstallmentSequence("1");
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Falha ao criar lancamento manual.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-900">Lancamento manual</h2>
      <p className="mt-2 text-sm text-zinc-600">
        Cadastre gastos e estornos sem depender de importacao.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-zinc-700">
            Data
            <input
              type="date"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm text-zinc-700">
            Tipo
            <select
              value={entryType}
              onChange={(event) => setEntryType(event.target.value as EntryType)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="EXPENSE">Gasto</option>
              <option value="REFUND">Estorno</option>
            </select>
          </label>
        </div>

        <label className="text-sm text-zinc-700">
          Descricao
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ex.: Mercado, Uber, Farmacia"
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-zinc-700">
            Estabelecimento (opcional)
            <input
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
              placeholder="Ex.: Assai"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm text-zinc-700">
            Valor (R$)
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Ex.: 189,90"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>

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
                {category.name} ({category.type})
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input
            type="checkbox"
            checked={hasInstallments}
            onChange={(event) => setHasInstallments(event.target.checked)}
          />
          Lancamento parcelado
        </label>

        {hasInstallments ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-zinc-700">
              Total de parcelas
              <input
                type="number"
                min={2}
                max={120}
                value={totalInstallments}
                onChange={(event) => {
                  const nextTotal = event.target.value;
                  setTotalInstallments(nextTotal);
                  const nextTotalNumber = Number(nextTotal);
                  const currentSequence = Number(installmentSequence);
                  if (
                    Number.isInteger(nextTotalNumber) &&
                    Number.isInteger(currentSequence) &&
                    currentSequence > nextTotalNumber
                  ) {
                    setInstallmentSequence(String(nextTotalNumber));
                  }
                }}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm text-zinc-700">
              Parcela atual
              <input
                type="number"
                min={1}
                max={120}
                value={installmentSequence}
                onChange={(event) => setInstallmentSequence(event.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </label>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Salvando..." : "Salvar lancamento"}
          </button>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      </form>

      {result ? (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <p className="text-sm text-zinc-700">
            Lancamento criado na fatura {result.statement.referenceMonth}/
            {result.statement.referenceYear}.
            {result.installment
              ? ` Parcela ${result.installment.sequence}/${result.installment.total}.`
              : ""}
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {result.touchedStatements.map((statement) => (
              <div key={statement.id} className="rounded-lg bg-white px-3 py-2">
                <p className="text-xs text-zinc-500">
                  {statement.referenceMonth}/{statement.referenceYear}
                </p>
                <p className="text-sm font-semibold text-zinc-900">
                  {formatCents(statement.totalAmountCents)}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
