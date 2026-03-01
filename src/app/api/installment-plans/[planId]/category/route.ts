import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type RouteParams = {
  params: Promise<{ planId: string }>;
};

type UpdateCategoryBody = {
  categoryId?: string | null;
};

export async function PATCH(request: Request, context: RouteParams) {
  const { planId } = await context.params;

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

  const plan = await prisma.installmentPlan.findUnique({
    where: { id: planId },
    select: { id: true, categoryId: true },
  });
  if (!plan) {
    return NextResponse.json(
      { error: "Plano de parcelamento nao encontrado." },
      { status: 404 },
    );
  }

  const previousCategoryId = plan.categoryId;

  const [updatedTransactions, updatedPlan] = await prisma.$transaction([
    prisma.transaction.updateMany({
      where: {
        installment: {
          planId,
        },
        OR: [{ categoryId: null }, { categoryId: previousCategoryId }],
      },
      data: {
        categoryId,
      },
    }),
    prisma.installmentPlan.update({
      where: { id: planId },
      data: {
        categoryId,
      },
      include: {
        category: true,
      },
    }),
  ]);

  return NextResponse.json({
    plan: updatedPlan,
    updatedTransactions: updatedTransactions.count,
  });
}
