// Importación inicial por consola (usa la service role key; saltea RLS).
//   npm run import:xlsx -- "../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx"            → vista previa
//   npm run import:xlsx -- "../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx" --apply    → importa
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseWorkbook } from "../src/lib/import/parse";
import { persistImport } from "../src/lib/import/persist";

config({ path: ".env.local" });

async function main() {
  const file = process.argv[2];
  const apply = process.argv.includes("--apply");
  if (!file) throw new Error('Uso: npm run import:xlsx -- "<archivo.xlsx>" [--apply]');

  const report = parseWorkbook(new Uint8Array(readFileSync(file)), { fileName: path.basename(file) });
  console.log(`Contactos leídos: ${report.contacts.length} · control diario: ${report.dailyLogs.length}`);
  console.log("Reclasificaciones de etapa:", report.stats.stageReclassified);
  console.log(`Fechas de texto convertidas: ${report.stats.datesFromText} · duplicados marcados: ${report.stats.duplicatesFlagged} + detectados: ${report.stats.duplicatesDetected}`);
  if (report.warnings.length) {
    console.log(`Advertencias (${report.warnings.length}):`);
    report.warnings.slice(0, 30).forEach((w) => console.log(`  fila ${w.row} · ${w.field}: "${w.value}" — ${w.message}`));
  }
  if (!apply) {
    console.log("\nVista previa: no se guardó nada. Agregá --apply para importar.");
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const r = await persistImport(sb, report, { fileName: path.basename(file) });
  console.log(
    `\nListo (sin pisar datos): ${r.inserted} nuevos · ${r.updated} completados (${r.fieldsFilled} campos vacíos) · ${r.unchanged} sin cambios · ${r.notesAdded} notas · ${r.dailyLogs} días de control diario (${r.dailyLogsSkipped} ya existían)`,
  );
  if (r.unknownOwners.length) console.log("Responsables no reconocidos:", r.unknownOwners);

  const { data: k } = await sb.from("v_kpis").select("*").single();
  console.log("KPIs en la base:", k);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
