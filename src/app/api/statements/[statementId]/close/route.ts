import { NextResponse } from "next/server";
import { closeStatement } from "@/lib/statement-actions";

type RouteParams = {
  params: Promise<{ statementId: string }>;
};

export async function POST(_: Request, context: RouteParams) {
  const { statementId } = await context.params;

  try {
    const statement = await closeStatement(statementId);
    return NextResponse.json({ statement });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao fechar fatura.",
      },
      { status: 400 },
    );
  }
}
