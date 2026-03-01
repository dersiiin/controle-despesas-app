import { NextResponse } from "next/server";
import { type BillingReference } from "@/lib/billing-cycle";
import { prisma } from "@/lib/prisma";
import {
  ensureStatementForReference,
  findCardBillingConfig,
  recalculateStatementTotal,
} from "@/lib/statement-engine";

type RouteParams = {
  params: Promise<{ cardId: string }>;
};

type CreateCycleBody = {
  year?: number;
  month?: number;
};

function parseReference(input: CreateCycleBody): BillingReference | null {
  const year = Number(input.year);
  const month = Number(input.month);
  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    return null;
  }
  if (month < 1 || month > 12 || year < 2000 || year > 2100) {
    return null;
  }

  return { year, month };
}

export async function GET(request: Request, context: RouteParams) {
  const { cardId } = await context.params;
  const url = new URL(request.url);
  const yearParam = url.searchParams.get("year");
  const monthParam = url.searchParams.get("month");

  const where =
    yearParam && monthParam
      ? {
          cardId,
          referenceYear: Number(yearParam),
          referenceMonth: Number(monthParam),
        }
      : {
          cardId,
        };

  const statements = await prisma.statement.findMany({
    where,
    orderBy: [{ referenceYear: "desc" }, { referenceMonth: "desc" }],
    include: {
      _count: {
        select: {
          transactions: true,
          installments: true,
          payments: true,
        },
      },
    },
  });

  return NextResponse.json({ statements });
}

export async function POST(request: Request, context: RouteParams) {
  const { cardId } = await context.params;
  const card = await findCardBillingConfig(cardId);
  if (!card) {
    return NextResponse.json({ error: "Cartao nao encontrado." }, { status: 404 });
  }

  let body: CreateCycleBody;
  try {
    body = (await request.json()) as CreateCycleBody;
  } catch {
    return NextResponse.json(
      { error: "Payload invalido. Envie JSON com { year, month }." },
      { status: 400 },
    );
  }

  const reference = parseReference(body);
  if (!reference) {
    return NextResponse.json(
      { error: "year/month invalidos. Exemplo: { \"year\": 2026, \"month\": 3 }" },
      { status: 400 },
    );
  }

  const statement = await ensureStatementForReference(card, reference);
  const refreshed = await recalculateStatementTotal(statement.id);

  return NextResponse.json({
    statement: refreshed,
    reference,
  });
}
