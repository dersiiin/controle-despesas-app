import { purgeOldPaidStatements } from "@/lib/statement-retention";

type PurgeOldPaidStatementsBody = {
  cardId?: string;
  runAt?: string;
  keepMonths?: number;
  dryRun?: boolean;
  confirm?: string;
};

export async function POST(request: Request) {
  let body: PurgeOldPaidStatementsBody;
  try {
    body = (await request.json()) as PurgeOldPaidStatementsBody;
  } catch {
    return Response.json(
      {
        error: "Payload invalido. Envie JSON valido.",
      },
      { status: 400 },
    );
  }

  const dryRun = body.dryRun !== false;
  if (!dryRun && body.confirm?.trim().toUpperCase() !== "PURGE") {
    return Response.json(
      {
        error:
          "Para apagar definitivamente, envie confirm='PURGE' e dryRun=false.",
      },
      { status: 400 },
    );
  }

  let runAt: Date | undefined;
  if (body.runAt && body.runAt.trim().length > 0) {
    runAt = new Date(body.runAt);
    if (Number.isNaN(runAt.getTime())) {
      return Response.json(
        { error: "Campo runAt invalido." },
        { status: 400 },
      );
    }
  }

  try {
    const result = await purgeOldPaidStatements({
      cardId: body.cardId?.trim() || undefined,
      runAt,
      keepMonths: body.keepMonths,
      dryRun,
    });

    return Response.json(result);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao executar limpeza de faturas pagas antigas.",
      },
      { status: 400 },
    );
  }
}
