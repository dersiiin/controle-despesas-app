import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { computeWatchlistMetrics } from "@/lib/watchlists";

type RouteParams = {
  params: Promise<{ watchlistId: string }>;
};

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

export async function PATCH(request: Request, context: RouteParams) {
  const { watchlistId } = await context.params;

  let body: WatchlistBody;
  try {
    body = (await request.json()) as WatchlistBody;
  } catch {
    return NextResponse.json({ error: "Payload invalido." }, { status: 400 });
  }

  const watchlist = await prisma.watchlist.findUnique({
    where: { id: watchlistId },
    select: { id: true },
  });
  if (!watchlist) {
    return NextResponse.json({ error: "Watchlist nao encontrada." }, { status: 404 });
  }

  try {
    const data: Prisma.WatchlistUpdateInput = {};

    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) {
        throw new Error("Nome invalido.");
      }
      data.name = name;
    }

    if (body.monthlyLimit !== undefined || body.monthlyLimitCents !== undefined) {
      const monthlyLimitCents =
        Number.isInteger(body.monthlyLimitCents) && Number(body.monthlyLimitCents) > 0
          ? Number(body.monthlyLimitCents)
          : parseAmountToCents(body.monthlyLimit);
      if (!monthlyLimitCents) {
        throw new Error("Limite mensal invalido.");
      }
      data.monthlyLimitCents = monthlyLimitCents;
    }

    if (body.isActive !== undefined) {
      data.isActive = Boolean(body.isActive);
    }

    if (body.categoryIds !== undefined) {
      const categoryIds = Array.from(
        new Set(
          body.categoryIds
            .map((value) => value.trim())
            .filter((value) => value.length > 0),
        ),
      );
      await ensureCategoriesExist(categoryIds);
      data.categories = {
        deleteMany: {},
        create: categoryIds.map((categoryId) => ({
          category: {
            connect: {
              id: categoryId,
            },
          },
        })),
      };
    }

    const updated = await prisma.watchlist.update({
      where: { id: watchlist.id },
      data,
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

    const metrics = await computeWatchlistMetrics([updated]);
    return NextResponse.json({
      watchlist: {
        ...updated,
        metric: metrics.get(updated.id) ?? null,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Falha ao atualizar watchlist.",
      },
      { status: 400 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteParams) {
  const { watchlistId } = await context.params;

  const watchlist = await prisma.watchlist.findUnique({
    where: { id: watchlistId },
    select: { id: true },
  });
  if (!watchlist) {
    return NextResponse.json({ error: "Watchlist nao encontrada." }, { status: 404 });
  }

  await prisma.watchlist.delete({
    where: { id: watchlist.id },
  });

  return NextResponse.json({ deleted: true });
}
