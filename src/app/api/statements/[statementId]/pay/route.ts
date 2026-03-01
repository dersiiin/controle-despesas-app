import { PaymentMethod } from "@prisma/client";
import { NextResponse } from "next/server";
import { payStatement } from "@/lib/statement-actions";

type RouteParams = {
  params: Promise<{ statementId: string }>;
};

type PayBody = {
  amount?: number;
  paidAt?: string;
  method?: string;
  notes?: string;
};

function parseMethod(value: string | undefined): PaymentMethod | null {
  if (!value) {
    return PaymentMethod.PIX;
  }

  if (Object.values(PaymentMethod).includes(value as PaymentMethod)) {
    return value as PaymentMethod;
  }

  return null;
}

export async function POST(request: Request, context: RouteParams) {
  const { statementId } = await context.params;

  let body: PayBody;
  try {
    body = (await request.json()) as PayBody;
  } catch {
    return NextResponse.json(
      { error: "Payload invalido. Envie JSON valido." },
      { status: 400 },
    );
  }

  const method = parseMethod(body.method);
  if (!method) {
    return NextResponse.json(
      { error: "Metodo de pagamento invalido." },
      { status: 400 },
    );
  }

  const parsedAmount = body.amount != null ? Number(body.amount) : undefined;
  if (parsedAmount != null && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
    return NextResponse.json({ error: "Valor de pagamento invalido." }, { status: 400 });
  }

  const paidAt =
    body.paidAt && body.paidAt.trim().length > 0 ? new Date(body.paidAt) : undefined;
  if (paidAt && Number.isNaN(paidAt.getTime())) {
    return NextResponse.json({ error: "Data de pagamento invalida." }, { status: 400 });
  }

  try {
    const result = await payStatement(statementId, {
      amountCents: parsedAmount != null ? Math.round(parsedAmount * 100) : undefined,
      paidAt,
      method,
      notes: body.notes?.trim() || null,
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao registrar pagamento.",
      },
      { status: 400 },
    );
  }
}
