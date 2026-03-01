import { RecurrenceStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ occurrenceId: string }>;
};

type OccurrencePatchBody = {
  status?: string;
  transactionId?: string | null;
};

export async function PATCH(request: Request, context: RouteParams) {
  const { occurrenceId } = await context.params;

  let body: OccurrencePatchBody;
  try {
    body = (await request.json()) as OccurrencePatchBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const occurrence = await prisma.recurringOccurrence.findUnique({
    where: { id: occurrenceId },
    select: {
      id: true,
      status: true,
      transactionId: true,
      cardId: true,
    },
  });
  if (!occurrence) {
    return NextResponse.json({ error: "Ocorrencia nao encontrada." }, { status: 404 });
  }

  const rawStatus = body.status?.trim();
  if (!rawStatus || !Object.values(RecurrenceStatus).includes(rawStatus as RecurrenceStatus)) {
    return NextResponse.json({ error: "Status invalido." }, { status: 400 });
  }

  const status = rawStatus as RecurrenceStatus;
  const transactionId = body.transactionId?.trim() || null;
  if (transactionId) {
    const transaction = await prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        cardId: true,
      },
    });
    if (!transaction) {
      return NextResponse.json({ error: "Transacao nao encontrada." }, { status: 400 });
    }
    if (transaction.cardId !== occurrence.cardId) {
      return NextResponse.json(
        { error: "Transacao deve pertencer ao mesmo cartao da ocorrencia." },
        { status: 400 },
      );
    }
  }

  const updated = await prisma.recurringOccurrence.update({
    where: { id: occurrence.id },
    data: {
      status,
      transactionId: transactionId ?? (status === RecurrenceStatus.PLANNED ? null : occurrence.transactionId),
      completedAt:
        status === RecurrenceStatus.COMPLETED
          ? new Date()
          : status === RecurrenceStatus.PLANNED
            ? null
            : occurrence.transactionId
              ? new Date()
              : null,
    },
    include: {
      rule: {
        select: {
          id: true,
          description: true,
        },
      },
      transaction: {
        select: {
          id: true,
          description: true,
        },
      },
    },
  });

  return NextResponse.json({ occurrence: updated });
}
