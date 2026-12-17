import { NextResponse } from "next/server";
import { parseWorkbook } from "@/lib/import/parse";
import { persistImport } from "@/lib/import/persist";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_BYTES = 15 * 1024 * 1024;

/** POST multipart: file=<xlsx|csv>, dryRun=1 → solo reporte; sin dryRun → importa. */
export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: role } = await sb.rpc("current_member_role");
  if (role !== "admin" && role !== "ceo") {
    return NextResponse.json({ error: "Solo admin o CEO pueden importar." }, { status: 403 });
  }
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Archivo demasiado grande (máx. 15 MB)." }, { status: 413 });
  if (!/\.(xlsx|xlsm|xls|csv)$/i.test(file.name)) {
    return NextResponse.json({ error: "Formato no soportado: usá .xlsx o .csv." }, { status: 400 });
  }

  try {
    const report = parseWorkbook(new Uint8Array(await file.arrayBuffer()), { fileName: file.name });
    const summary = {
      rows: report.contacts.length,
      stats: report.stats,
      warnings: report.warnings.slice(0, 200),
      warningsTotal: report.warnings.length,
      dailyLogs: report.dailyLogs.length,
      byStage: count(report.contacts.map((c) => c.stage_key)),
      byOwner: count(report.contacts.map((c) => c.owner_name ?? "(sin responsable)")),
      withNotes: report.contacts.filter((c) => c.import_note).length,
    };
    if (form.get("dryRun") === "1") return NextResponse.json({ dryRun: true, ...summary });

    const { data: me } = await sb.rpc("current_member_id");
    const result = await persistImport(sb, report, { fileName: file.name, importedBy: me as string | null });
    return NextResponse.json({ dryRun: false, ...summary, result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

function count(xs: string[]) {
  const m: Record<string, number> = {};
  xs.forEach((x) => (m[x] = (m[x] ?? 0) + 1));
  return m;
}
