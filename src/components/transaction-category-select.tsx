"use client";

import type { Category } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type TransactionCategorySelectProps = {
  transactionId: string;
  currentCategoryId: string | null;
  categories: Array<Pick<Category, "id" | "name" | "type">>;
};

export function TransactionCategorySelect({
  transactionId,
  currentCategoryId,
  categories,
}: TransactionCategorySelectProps) {
  const router = useRouter();
  const [value, setValue] = useState(currentCategoryId ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleChange(nextValue: string) {
    setValue(nextValue);
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/transactions/${transactionId}/category`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          categoryId: nextValue || null,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao atualizar categoria.");
      }

      router.refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Falha ao atualizar categoria.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <select
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        disabled={loading}
        className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs"
      >
        <option value="">Sem categoria</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name} ({category.type})
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-[11px] text-red-700">{error}</p> : null}
    </div>
  );
}
