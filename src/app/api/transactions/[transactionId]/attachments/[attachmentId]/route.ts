import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ transactionId: string; attachmentId: string }>;
};

export async function DELETE(_request: Request, context: RouteParams) {
  const { transactionId, attachmentId } = await context.params;

  const attachment = await prisma.transactionAttachment.findFirst({
    where: {
      id: attachmentId,
      transactionId,
    },
    select: {
      id: true,
    },
  });
  if (!attachment) {
    return NextResponse.json({ error: "Anexo nao encontrado." }, { status: 404 });
  }

  await prisma.transactionAttachment.delete({
    where: { id: attachment.id },
  });

  return NextResponse.json({ deleted: true });
}
