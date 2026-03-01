"use client";

import { CategoryType } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CategoryCreateForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [type, setType] = useState<CategoryType>(CategoryType.EXPENSE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (!name.trim()) {
      setError("Informe o nome da categoria.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/categories", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: name.trim(),
          type,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao criar categoria.");
      }

      setName("");
      setMessage("Categoria criada.");
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Falha ao criar categoria.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
      <p className="text-sm font-semibold text-zinc-900">Nova categoria</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Supermercado"
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
        />
        <select
          value={type}
          onChange={(event) => setType(event.target.value as CategoryType)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
        >
          <option value={CategoryType.EXPENSE}>EXPENSE</option>
          <option value={CategoryType.INCOME}>INCOME</option>
          <option value={CategoryType.TRANSFER}>TRANSFER</option>
        </select>
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Criando..." : "Criar"}
        </button>
      </div>
      {message ? <p className="mt-2 text-xs text-emerald-700">{message}</p> : null}
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </form>
  );
}
