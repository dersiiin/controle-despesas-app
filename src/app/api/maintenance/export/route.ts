import { BACKUP_DATASETS, buildBackupPayload, exportDatasetCsv } from "@/lib/backup";

function buildFilename(extension: "json" | "csv", dataset?: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const suffix = dataset ? `-${dataset}` : "";
  return `finance-backup${suffix}-${timestamp}.${extension}`;
}

function parseDataset(value: string | null) {
  if (!value) {
    return "transactions";
  }

  return BACKUP_DATASETS.includes(value as (typeof BACKUP_DATASETS)[number])
    ? (value as (typeof BACKUP_DATASETS)[number])
    : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "json";

  if (format === "json") {
    const backup = await buildBackupPayload();
    const json = JSON.stringify(backup, null, 2);
    const filename = buildFilename("json");

    return new Response(json, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  if (format === "csv") {
    const dataset = parseDataset(url.searchParams.get("dataset"));
    if (!dataset) {
      return Response.json(
        { error: `Dataset invalido. Use: ${BACKUP_DATASETS.join(", ")}` },
        { status: 400 },
      );
    }

    const csv = await exportDatasetCsv(dataset);
    const filename = buildFilename("csv", dataset);

    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  return Response.json(
    { error: "Formato invalido. Use format=json ou format=csv." },
    { status: 400 },
  );
}
