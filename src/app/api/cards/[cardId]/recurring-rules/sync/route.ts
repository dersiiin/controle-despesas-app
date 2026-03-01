import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncRecurringForCard } from "@/lib/recurrence";

type RouteParams = {
  params: Promise<{ cardId: string }>;
};

export async function POST(_request: Request, context: RouteParams) {
  const { cardId } = await context.params;

  const card = await prisma.card.findUnique({
    where: { id: cardId },
    select: { id: true },
  });
  if (!card) {
    return NextResponse.json({ error: "Cartao nao encontrado." }, { status: 404 });
  }

  const sync = await syncRecurringForCard(cardId);
  return NextResponse.json({ sync });
}
