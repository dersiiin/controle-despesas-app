import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ transactionId: string }>;
};

type ReviewBody = {
  reviewed?: boolean;
};

export async function PATCH(request: Request, context: RouteParams) {
  const { transactionId } = await context.params;

  let body: ReviewBody;
  try {
    body = (await request.json()) as ReviewBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const transaction = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: { id: true },
  });
  if (!transaction) {
    return NextResponse.json({ error: "Transacao nao encontrada." }, { status: 404 });
  }

  const reviewed = body.reviewed !== undefined ? Boolean(body.reviewed) : true;
  const updated = await prisma.transaction.update({
    where: { id: transaction.id },
    data: {
      reviewedAt: reviewed ? new Date() : null,
    },
    select: {
      id: true,
      reviewedAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ transaction: updated });
}
