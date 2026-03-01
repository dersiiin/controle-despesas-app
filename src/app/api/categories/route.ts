import { CategoryType } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type CreateCategoryBody = {
  name?: string;
  type?: CategoryType;
  color?: string | null;
};

function parseType(value: unknown): CategoryType | null {
  if (typeof value !== "string") {
    return CategoryType.EXPENSE;
  }

  if (Object.values(CategoryType).includes(value as CategoryType)) {
    return value as CategoryType;
  }

  return null;
}

export async function GET() {
  const categories = await prisma.category.findMany({
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  return NextResponse.json({ categories });
}

export async function POST(request: Request) {
  let body: CreateCategoryBody;

  try {
    body = (await request.json()) as CreateCategoryBody;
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

  const type = parseType(body.type);
  if (!type) {
    return NextResponse.json({ error: "Tipo de categoria invalido." }, { status: 400 });
  }

  try {
    const category = await prisma.category.create({
      data: {
        name,
        type,
        color: body.color?.trim() || null,
      },
    });

    return NextResponse.json({ category }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Nao foi possivel criar categoria (talvez ja exista)." },
      { status: 400 },
    );
  }
}
