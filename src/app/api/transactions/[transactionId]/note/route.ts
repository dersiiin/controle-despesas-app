import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ transactionId: string }>;
};

type NoteBody = {
  note?: string | null;
};

export async function PATCH(request: Request, context: RouteParams) {
  const { transactionId } = await context.params;

  let body: NoteBody;
  try {
    body = (await request.json()) as NoteBody;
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

  const note = body.note?.trim() || null;
  const updated = await prisma.transaction.update({
    where: { id: transaction.id },
    data: { note },
    select: {
      id: true,
      note: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ transaction: updated });
}
