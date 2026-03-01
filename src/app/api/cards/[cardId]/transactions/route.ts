import { NextResponse } from "next/server";
import { createManualTransaction } from "@/lib/manual-transaction";

type RouteParams = {
  params: Promise<{ cardId: string }>;
};

type CreateTransactionBody = {
  occurredAt?: string;
  description?: string;
  merchant?: string | null;
  amount?: number | string;
  amountCents?: number;
  categoryId?: string | null;
  totalInstallments?: number;
  installmentSequence?: number;
};

function parseAmountToCents(value: number | string | undefined): number | null {
  if (value == null) {
    return null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) {
      return null;
    }
    return Math.round(value * 100);
  }

  const cleaned = value
    .trim()
    .replace(/[R$\s]/gi, "")
    .replace(/[^\d,.\-]/g, "");

  if (!cleaned) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (lastComma > -1) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed === 0) {
    return null;
  }

  return Math.round(parsed * 100);
}

function parseDateInput(value: string | undefined): Date | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  const isoMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const date = new Date(year, month - 1, day);

    if (
      date.getFullYear() !== year ||
      date.getMonth() + 1 !== month ||
      date.getDate() !== day
    ) {
      return null;
    }

    return date;
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function parseOptionalInteger(value: number | undefined): number | undefined {
  if (value == null) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    return Number.NaN;
  }

  return parsed;
}

export async function POST(request: Request, context: RouteParams) {
  const { cardId } = await context.params;

  let body: CreateTransactionBody;
  try {
    body = (await request.json()) as CreateTransactionBody;
  } catch {
    return NextResponse.json(
      { error: "Payload invalido. Envie JSON valido." },
      { status: 400 },
    );
  }

  const occurredAt = parseDateInput(body.occurredAt);
  if (!occurredAt) {
    return NextResponse.json(
      { error: "Campo 'occurredAt' invalido. Use YYYY-MM-DD." },
      { status: 400 },
    );
  }

  const amountCents =
    Number.isInteger(body.amountCents) && body.amountCents !== 0
      ? body.amountCents
      : parseAmountToCents(body.amount);
  if (!amountCents) {
    return NextResponse.json(
      { error: "Informe 'amount' ou 'amountCents' com valor valido." },
      { status: 400 },
    );
  }

  const totalInstallments = parseOptionalInteger(body.totalInstallments);
  const installmentSequence = parseOptionalInteger(body.installmentSequence);
  if (Number.isNaN(totalInstallments) || Number.isNaN(installmentSequence)) {
    return NextResponse.json(
      { error: "Campos de parcela devem ser inteiros." },
      { status: 400 },
    );
  }

  try {
    const result = await createManualTransaction({
      cardId,
      occurredAt,
      description: body.description?.trim() ?? "",
      merchant: body.merchant?.trim() || null,
      amountCents,
      categoryId: body.categoryId?.trim() || null,
      totalInstallments,
      installmentSequence,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao criar lancamento manual.",
      },
      { status: 400 },
    );
  }
}
