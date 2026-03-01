import { NextResponse } from "next/server";
import { getReferenceFromDate } from "@/lib/billing-cycle";
import { prisma } from "@/lib/prisma";
import { ensureStatementForReference } from "@/lib/statement-engine";

type CreateCardBody = {
  name?: string;
  issuer?: string | null;
  closeDay?: number;
  dueDay?: number;
  paymentDay?: number;
  creditLimitCents?: number | null;
};

function isValidDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 31;
}

export async function GET() {
  const cards = await prisma.card.findMany({
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ cards });
}

export async function POST(request: Request) {
  let body: CreateCardBody;

  try {
    body = (await request.json()) as CreateCardBody;
  } catch {
    return NextResponse.json(
      { error: "Payload invalido. Envie JSON valido." },
      { status: 400 },
    );
  }

  const name = body.name?.trim();
  if (!name) {
    return NextResponse.json({ error: "Campo 'name' e obrigatorio." }, { status: 400 });
  }

  const closeDay = Number(body.closeDay);
  const dueDay = Number(body.dueDay);
  const paymentDay = Number(body.paymentDay);

  if (!isValidDay(closeDay) || !isValidDay(dueDay) || !isValidDay(paymentDay)) {
    return NextResponse.json(
      { error: "closeDay, dueDay e paymentDay precisam estar entre 1 e 31." },
      { status: 400 },
    );
  }

  const card = await prisma.card.create({
    data: {
      name,
      issuer: body.issuer?.trim() || null,
      closeDay,
      dueDay,
      paymentDay,
      creditLimitCents:
        body.creditLimitCents != null ? Number(body.creditLimitCents) : null,
    },
  });

  const currentReference = getReferenceFromDate(new Date(), card.closeDay);
  await ensureStatementForReference(card, currentReference);

  return NextResponse.json({ card }, { status: 201 });
}
