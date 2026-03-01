"use client";

import type { PaymentMethod, StatementStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

type StatementStatusActionsProps = {
  statementId: string;
  status: StatementStatus;
  totalAmountCents: number;
};

const PAYMENT_METHODS: PaymentMethod[] = [
  "PIX",
  "DEBIT_ACCOUNT",
  "BANK_SLIP",
  "CASH",
  "OTHER",
];

function toBrl(valueInCents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(valueInCents / 100);
}

export function StatementStatusActions({
  statementId,
  status,
  totalAmountCents,
}: StatementStatusActionsProps) {
  const router = useRouter();
  const [amount, setAmount] = useState((totalAmountCents / 100).toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>("PIX");
  const [loadingClose, setLoadingClose] = useState(false);
  const [loadingPay, setLoadingPay] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canPay = useMemo(() => {
    const parsed = Number(amount);
    return Number.isFinite(parsed) && parsed > 0;
  }, [amount]);

  async function handleClose() {
    setLoadingClose(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/statements/${statementId}/close`, {
        method: "POST",
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao fechar fatura.");
      }

      setMessage("Fatura fechada.");
      router.refresh();
    } catch (closeError) {
      setError(closeError instanceof Error ? closeError.message : "Falha ao fechar fatura.");
    } finally {
      setLoadingClose(false);
    }
  }

  async function handlePay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoadingPay(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch(`/api/statements/${statementId}/pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: Number(amount),
          method,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao registrar pagamento.");
      }

      setMessage("Pagamento registrado.");
      router.refresh();
    } catch (payError) {
      setError(
        payError instanceof Error ? payError.message : "Falha ao registrar pagamento.",
      );
    } finally {
      setLoadingPay(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
      <p className="text-sm text-zinc-700">Total da fatura: {toBrl(totalAmountCents)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleClose}
          disabled={loadingClose || status !== "OPEN"}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loadingClose ? "Fechando..." : "Fechar fatura"}
        </button>
      </div>

      <form onSubmit={handlePay} className="mt-3 grid gap-2 sm:grid-cols-3">
        <label className="text-xs text-zinc-700">
          Valor (R$)
          <input
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            type="number"
            step="0.01"
            min={0}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs"
          />
        </label>
        <label className="text-xs text-zinc-700">
          Metodo
          <select
            value={method}
            onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs"
          >
            {PAYMENT_METHODS.map((paymentMethod) => (
              <option key={paymentMethod} value={paymentMethod}>
                {paymentMethod}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loadingPay || !canPay}
            className="w-full rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loadingPay ? "Registrando..." : "Registrar pagamento"}
          </button>
        </div>
      </form>

      {message ? <p className="mt-2 text-xs text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
