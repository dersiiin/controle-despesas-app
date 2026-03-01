import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ transactionId: string }>;
};

type UpdateCategoryBody = {
  categoryId?: string | null;
};

export async function PATCH(request: Request, context: RouteParams) {
  const { transactionId } = await context.params;

  let body: UpdateCategoryBody;
  try {
    body = (await request.json()) as UpdateCategoryBody;
  } catch {
    return NextResponse.json(
      { error: "Payload invalido. Envie JSON valido." },
      { status: 400 },
    );
  }

  const categoryId = body.categoryId?.trim() || null;
  if (categoryId) {
    const categoryExists = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!categoryExists) {
      return NextResponse.json({ error: "Categoria nao encontrada." }, { status: 404 });
    }
  }

  try {
    const transaction = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        categoryId,
      },
      include: {
        category: true,
      },
    });

    return NextResponse.json({ transaction });
  } catch {
    return NextResponse.json(
      { error: "Transacao nao encontrada." },
      { status: 404 },
    );
  }
}
