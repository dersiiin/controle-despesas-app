import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date: Date): Date {
  const day = date.getDay();
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  const base = startOfDay(date);
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetToMonday);
}

export async function GET() {
  const now = new Date();
  const weekStart = startOfWeek(now);
  const weekEndExclusive = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);

  const [pendingThisWeek, reviewedThisWeek, overdueUnreviewed] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        amountCents: {
          gt: 0,
        },
        occurredAt: {
          gte: weekStart,
          lt: weekEndExclusive,
        },
        reviewedAt: null,
      },
      include: {
        card: {
          select: {
            id: true,
            name: true,
          },
        },
        category: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    }),
    prisma.transaction.count({
      where: {
        amountCents: {
          gt: 0,
        },
        occurredAt: {
          gte: weekStart,
          lt: weekEndExclusive,
        },
        reviewedAt: {
          not: null,
        },
      },
    }),
    prisma.transaction.count({
      where: {
        amountCents: {
          gt: 0,
        },
        occurredAt: {
          lt: weekStart,
        },
        reviewedAt: null,
      },
    }),
  ]);

  return NextResponse.json({
    period: {
      start: weekStart,
      endExclusive: weekEndExclusive,
    },
    pendingCount: pendingThisWeek.length,
    reviewedCount: reviewedThisWeek,
    overdueUnreviewedCount: overdueUnreviewed,
    pending: pendingThisWeek,
  });
}
