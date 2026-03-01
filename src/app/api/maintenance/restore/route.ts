import { restoreFromBackup } from "@/lib/backup";

type RestoreBody = {
  backup?: unknown;
};

async function extractPayload(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new Error("Envie o arquivo de backup no campo 'file'.");
    }

    const text = await file.text();
    return JSON.parse(text);
  }

  const body = (await request.json()) as RestoreBody;
  return body.backup ?? body;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await extractPayload(request);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao ler payload de restauracao.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await restoreFromBackup(payload);
    return Response.json(result);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Falha ao restaurar backup.",
      },
      { status: 400 },
    );
  }
}
