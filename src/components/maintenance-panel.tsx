"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type RestoreResponse = {
  restoredAt: string;
  counts: Record<string, number>;
  error?: string;
};

type SnapshotResponse = {
  createdAt: string;
  filename: string;
  fullPath: string;
  sizeBytes: number;
  error?: string;
};

export function MaintenancePanel() {
  const router = useRouter();
  const [dataset, setDataset] = useState("transactions");
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [runningSnapshot, setRunningSnapshot] = useState(false);
  const [runningRestore, setRunningRestore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshotMessage, setSnapshotMessage] = useState<string | null>(null);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);

  async function handleSnapshot() {
    setError(null);
    setSnapshotMessage(null);
    setRunningSnapshot(true);

    try {
      const response = await fetch("/api/maintenance/snapshot-db", { method: "POST" });
      const data = (await response.json()) as SnapshotResponse;
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao gerar snapshot.");
      }

      setSnapshotMessage(`Snapshot criado: ${data.filename}`);
    } catch (snapshotError) {
      setError(
        snapshotError instanceof Error ? snapshotError.message : "Falha ao gerar snapshot.",
      );
    } finally {
      setRunningSnapshot(false);
    }
  }

  async function handleRestore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setRestoreMessage(null);

    if (!restoreFile) {
      setError("Selecione um arquivo JSON de backup.");
      return;
    }

    if (confirmation.trim().toUpperCase() !== "RESTORE") {
      setError("Digite RESTORE para confirmar a restauracao.");
      return;
    }

    setRunningRestore(true);

    try {
      const text = await restoreFile.text();
      const parsed = JSON.parse(text) as unknown;

      const response = await fetch("/api/maintenance/restore", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ backup: parsed }),
      });

      const data = (await response.json()) as RestoreResponse;
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao restaurar backup.");
      }

      setRestoreMessage(
        `Restaurado com sucesso. Cartoes: ${data.counts.cards}, Faturas: ${data.counts.statements}, Transacoes: ${data.counts.transactions}`,
      );
      setConfirmation("");
      setRestoreFile(null);
      router.refresh();
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "Falha ao restaurar backup.",
      );
    } finally {
      setRunningRestore(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold text-zinc-900">Manutencao e backup</h2>
      <p className="mt-2 text-sm text-zinc-600">
        Exporte dados para JSON/CSV, gere snapshot do SQLite e restaure backups locais.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-[auto_auto_1fr]">
        <a
          href="/api/maintenance/export?format=json"
          className="rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-900"
        >
          Exportar backup JSON
        </a>
        <button
          type="button"
          onClick={() =>
            window.open(
              `/api/maintenance/export?format=csv&dataset=${encodeURIComponent(dataset)}`,
              "_blank",
            )
          }
          className="rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-900"
        >
          Exportar CSV
        </button>
        <select
          value={dataset}
          onChange={(event) => setDataset(event.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
        >
          <option value="transactions">transactions</option>
          <option value="statements">statements</option>
          <option value="payments">payments</option>
          <option value="cards">cards</option>
          <option value="categories">categories</option>
          <option value="installmentPlans">installmentPlans</option>
          <option value="installments">installments</option>
          <option value="recurringRules">recurringRules</option>
          <option value="recurringOccurrences">recurringOccurrences</option>
          <option value="categoryGoals">categoryGoals</option>
          <option value="watchlists">watchlists</option>
          <option value="watchlistCategories">watchlistCategories</option>
          <option value="transactionAttachments">transactionAttachments</option>
        </select>
      </div>

      <div className="mt-4">
        <button
          type="button"
          onClick={handleSnapshot}
          disabled={runningSnapshot}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {runningSnapshot ? "Gerando snapshot..." : "Gerar snapshot do banco (.db)"}
        </button>
        {snapshotMessage ? <p className="mt-2 text-sm text-emerald-700">{snapshotMessage}</p> : null}
      </div>

      <form onSubmit={handleRestore} className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4">
        <h3 className="text-sm font-semibold text-red-900">Restaurar backup JSON</h3>
        <p className="mt-1 text-xs text-red-800">
          Esta acao substitui todos os dados atuais do sistema.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-red-900">
            Arquivo JSON
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => setRestoreFile(event.target.files?.[0] ?? null)}
              className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-zinc-900"
            />
          </label>
          <label className="text-xs text-red-900">
            Confirmacao (digite RESTORE)
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-zinc-900"
              placeholder="RESTORE"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={runningRestore}
          className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {runningRestore ? "Restaurando..." : "Restaurar backup"}
        </button>
      </form>

      {restoreMessage ? <p className="mt-3 text-sm text-emerald-700">{restoreMessage}</p> : null}
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
