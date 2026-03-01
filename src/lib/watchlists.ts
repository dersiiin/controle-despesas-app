import type { Watchlist } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type WatchlistMetric = {
  watchlistId: string;
  spentCents: number;
  limitCents: number;
  remainingCents: number;
  progressPercent: number;
  projectedCents: number;
};

type WatchlistWithCategories = Pick<Watchlist, "id" | "monthlyLimitCents"> & {
  categories: Array<{ categoryId: string }>;
};

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export async function computeWatchlistMetric(
  watchlist: WatchlistWithCategories,
  now = new Date(),
): Promise<WatchlistMetric> {
  const categoryIds = watchlist.categories.map((item) => item.categoryId);
  if (categoryIds.length === 0) {
    return {
      watchlistId: watchlist.id,
      spentCents: 0,
      limitCents: watchlist.monthlyLimitCents,
      remainingCents: watchlist.monthlyLimitCents,
      progressPercent: 0,
      projectedCents: 0,
    };
  }

  const monthStart = startOfMonth(now);
  const monthEndExclusive = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const [transactionSum, projectedInstallmentSum] = await Promise.all([
    prisma.transaction.aggregate({
      where: {
        amountCents: {
          gt: 0,
        },
        occurredAt: {
          gte: monthStart,
          lt: monthEndExclusive,
        },
        OR: [
          {
            categoryId: {
              in: categoryIds,
            },
          },
          {
            installment: {
              is: {
                plan: {
                  categoryId: {
                    in: categoryIds,
                  },
                },
              },
            },
          },
        ],
      },
      _sum: {
        amountCents: true,
      },
    }),
    prisma.installment.aggregate({
      where: {
        amountCents: {
          gt: 0,
        },
        dueDate: {
          gte: monthStart,
          lt: monthEndExclusive,
        },
        transaction: {
          is: null,
        },
        plan: {
          categoryId: {
            in: categoryIds,
          },
        },
      },
      _sum: {
        amountCents: true,
      },
    }),
  ]);

  const spentCents =
    (transactionSum._sum.amountCents ?? 0) + (projectedInstallmentSum._sum.amountCents ?? 0);
  const limitCents = watchlist.monthlyLimitCents;
  const remainingCents = Math.max(limitCents - spentCents, 0);
  const progressPercent = limitCents > 0 ? Math.min(Math.round((spentCents / limitCents) * 100), 999) : 0;

  const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsedDays = Math.max(1, now.getDate());
  const projectedCents = Math.round((spentCents / elapsedDays) * totalDays);

  return {
    watchlistId: watchlist.id,
    spentCents,
    limitCents,
    remainingCents,
    progressPercent,
    projectedCents,
  };
}

export async function computeWatchlistMetrics(
  watchlists: WatchlistWithCategories[],
  now = new Date(),
): Promise<Map<string, WatchlistMetric>> {
  const metrics = await Promise.all(watchlists.map((watchlist) => computeWatchlistMetric(watchlist, now)));
  return new Map(metrics.map((metric) => [metric.watchlistId, metric]));
}
