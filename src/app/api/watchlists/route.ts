import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { computeWatchlistMetrics } from "@/lib/watchlists";

type WatchlistBody = {
  name?: string;
  monthlyLimit?: string | number;
  monthlyLimitCents?: number;
  isActive?: boolean;
  categoryIds?: string[];
};

function parseAmountToCents(value: string | number | undefined): number | null {
  if (value == null) {
    return null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return Math.round(value * 100);
  }

  const cleaned = value
    .trim()
    .replace(/[R$\s]/gi, "")
    .replace(/[^\d,.\-]/g, "");
  if (!cleaned) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (lastComma > -1) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.round(parsed * 100);
}

async function ensureCategoriesExist(categoryIds: string[]): Promise<void> {
  if (categoryIds.length === 0) {
    return;
  }

  const categories = await prisma.category.findMany({
    where: {
      id: {
        in: categoryIds,
      },
    },
    select: {
      id: true,
    },
  });

  if (categories.length !== categoryIds.length) {
    throw new Error("Uma ou mais categorias nao foram encontradas.");
  }
}

export async function GET() {
  const watchlists = await prisma.watchlist.findMany({
    include: {
      categories: {
        include: {
          category: {
            select: {
              id: true,
              name: true,
              type: true,
              color: true,
            },
          },
        },
      },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });

  const metrics = await computeWatchlistMetrics(watchlists);
  return NextResponse.json({
    watchlists: watchlists.map((watchlist) => ({
      ...watchlist,
      metric: metrics.get(watchlist.id) ?? null,
    })),
  });
}

export async function POST(request: Request) {
  let body: WatchlistBody;
  try {
    body = (await request.json()) as WatchlistBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  try {
    const name = body.name?.trim() ?? "";
    if (!name) {
      throw new Error("Nome da watchlist e obrigatorio.");
    }

    const monthlyLimitCents =
      Number.isInteger(body.monthlyLimitCents) && Number(body.monthlyLimitCents) > 0
        ? Number(body.monthlyLimitCents)
        : parseAmountToCents(body.monthlyLimit);
    if (!monthlyLimitCents) {
      throw new Error("Limite mensal invalido.");
    }

    const categoryIds = Array.from(
      new Set(
        (body.categoryIds ?? [])
          .map((value) => value.trim())
          .filter((value) => value.length > 0),
      ),
    );
    await ensureCategoriesExist(categoryIds);

    const createData: Prisma.WatchlistCreateInput = {
      name,
      monthlyLimitCents,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
      categories: {
        create: categoryIds.map((categoryId) => ({
          category: {
            connect: {
              id: categoryId,
            },
          },
        })),
      },
    };

    const watchlist = await prisma.watchlist.create({
      data: createData,
      include: {
        categories: {
          include: {
            category: {
              select: {
                id: true,
                name: true,
                type: true,
                color: true,
              },
            },
          },
        },
      },
    });

    const metrics = await computeWatchlistMetrics([watchlist]);
    return NextResponse.json(
      {
        watchlist: {
          ...watchlist,
          metric: metrics.get(watchlist.id) ?? null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao criar watchlist.",
      },
      { status: 400 },
    );
  }
}
