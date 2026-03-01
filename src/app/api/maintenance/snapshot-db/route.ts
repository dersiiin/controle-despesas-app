import { createDatabaseSnapshot } from "@/lib/backup";

export async function POST() {
  try {
    const result = await createDatabaseSnapshot();
    return Response.json(result);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao criar snapshot do banco.",
      },
      { status: 400 },
    );
  }
}
