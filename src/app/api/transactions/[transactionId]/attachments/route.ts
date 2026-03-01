import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ transactionId: string }>;
};

type AttachmentBody = {
  label?: string;
  filePath?: string;
};

export async function GET(_request: Request, context: RouteParams) {
  const { transactionId } = await context.params;

  const transaction = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: { id: true },
  });
  if (!transaction) {
    return NextResponse.json({ error: "Transacao nao encontrada." }, { status: 404 });
  }

  const attachments = await prisma.transactionAttachment.findMany({
    where: {
      transactionId: transaction.id,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return NextResponse.json({ attachments });
}

export async function POST(request: Request, context: RouteParams) {
  const { transactionId } = await context.params;

  let body: AttachmentBody;
  try {
    body = (await request.json()) as AttachmentBody;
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

  const label = body.label?.trim() ?? "";
  const filePath = body.filePath?.trim() ?? "";
  if (!label) {
    return NextResponse.json({ error: "Label do anexo e obrigatorio." }, { status: 400 });
  }
  if (!filePath) {
    return NextResponse.json({ error: "Caminho do arquivo e obrigatorio." }, { status: 400 });
  }

  const attachment = await prisma.transactionAttachment.create({
    data: {
      transactionId: transaction.id,
      label,
      filePath,
    },
  });

  return NextResponse.json({ attachment }, { status: 201 });
}
