"use client";
import { useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { ErrorBox, fmtInt, PageHeader } from "@/components/ui";
import { STAGE_BY_KEY, type StageKey } from "@/lib/domain/catalog";
import { supabaseBrowser } from "@/lib/supabase/client";

type Summary = {
  dryRun: boolean;
  rows: number;
  dailyLogs: number;
  withNotes: number;
  warningsTotal: number;
  warnings: { row: number; field: string; value: string; message: string }[];
  byStage: Record<string, number>;
  byOwner: Record<string, number>;
  stats: { stageReclassified: Record<string, number>; datesFromText: number; monthsNormalized: number; duplicatesFlagged: number; duplicatesDetected: number };
  result?: import("@/lib/import/persist").PersistResult;
};

export default function ImportarPage() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [progress, setProgress] = useState<{ step: string; pct: number } | null>(null);

  // Todo corre en el navegador y guarda directo en Supabase con la sesión del usuario (RLS: admin/CEO),
  // así la importación no depende del límite de tiempo de las funciones del servidor.
  async function send(dryRun: boolean) {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError("Archivo demasiado grande (máx. 25 MB).");
      return;
    }
    setBusy(true);
    setError(null);
    setProgress(dryRun ? { step: "Leyendo archivo", pct: 30 } : { step: "Leyendo archivo", pct: 1 });
    try {
      const [{ parseWorkbook }, { persistImport }] = await Promise.all([import("@/lib/import/parse"), import("@/lib/import/persist")]);
      const report = parseWorkbook(new Uint8Array(await file.arrayBuffer()), { fileName: file.name });
      const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
      const base: Summary = {
        dryRun,
        rows: report.contacts.length,
        stats: report.stats,
        warnings: report.warnings.slice(0, 200),
        warningsTotal: report.warnings.length,
        dailyLogs: report.dailyLogs.length,
        byStage: count(report.contacts.map((c) => c.stage_key)),
        byOwner: count(report.contacts.map((c) => c.owner_name ?? "(sin responsable)")),
        withNotes: report.contacts.filter((c) => c.import_note).length,
      };
      if (!dryRun) {
        const sb = supabaseBrowser();
        const { data: role } = await sb.rpc("current_member_role");
        if (role !== "admin" && role !== "ceo") throw new Error("Solo admin o CEO pueden importar.");
        const { data: me } = await sb.rpc("current_member_id");
        base.result = await persistImport(sb, report, {
          fileName: file.name,
          importedBy: me as string | null,
          onProgress: (step, pct) => setProgress({ step, pct }),
        });
        qc.invalidateQueries();
      }
      setSummary(base);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Importar Excel / CSV"
        subtitle="Lee la hoja “Contactos” (y “Control diario” si existe). Nunca pisa datos: los contactos nuevos se crean y a los que ya existen solo se les completan los campos vacíos. Normaliza etapas, fechas, meses, segmentos y países."
      />
      <div className="card space-y-4 p-5">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 p-8 text-sm text-slate-500 hover:border-navy-700">
          <FileSpreadsheet size={28} className="text-slate-400" />
          {file ? <span className="font-medium text-navy-900">{file.name} · {(file.size / 1024).toFixed(0)} KB</span> : "Elegí el archivo .xlsx o .csv"}
          <input
            type="file"
            accept=".xlsx,.xlsm,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSummary(null);
            }}
          />
        </label>
        <div className="flex gap-2">
          <button className="btn" disabled={!file || busy} onClick={() => send(true)}>
            1 · Vista previa (no guarda)
          </button>
          <button className="btn-primary" disabled={!file || busy || !summary?.dryRun} onClick={() => send(false)}>
            2 · Confirmar importación
          </button>
        </div>
        {progress && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>{progress.step}…</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-navy-900 transition-all" style={{ width: `${progress.pct}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-400">No cierres esta pestaña hasta que termine.</p>
          </div>
        )}
        {error && <ErrorBox error={error} />}
      </div>

      {summary && (
        <div className="mt-6 space-y-4">
          {summary.result && (
            <div className="card border-green-200 bg-green-50 p-4 text-sm text-green-800">
              <div className="font-semibold">Importación completa. No se pisó ningún dato existente.</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                <li>{fmtInt(summary.result.inserted)} contactos nuevos creados.</li>
                <li>
                  {fmtInt(summary.result.updated)} contactos existentes completados ({fmtInt(summary.result.fieldsFilled)} campos que estaban vacíos);{" "}
                  {fmtInt(summary.result.unchanged)} ya tenían todo y quedaron igual.
                </li>
                <li>{fmtInt(summary.result.notesAdded)} notas originales agregadas.</li>
                <li>
                  Control diario: {fmtInt(summary.result.dailyLogs)} días agregados
                  {summary.result.dailyLogsSkipped > 0 && `, ${fmtInt(summary.result.dailyLogsSkipped)} ya estaban cargados y no se tocaron`}.
                </li>
              </ul>
              {summary.result.unknownOwners.length > 0 && (
                <div className="mt-1 text-amber-800">Responsables no reconocidos (quedan sin asignar): {summary.result.unknownOwners.join(", ")}</div>
              )}
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-4">
            <Stat label="Contactos leídos" v={summary.rows} />
            <Stat label="Con notas manuales" v={summary.withNotes} />
            <Stat label="Fechas de texto convertidas" v={summary.stats.datesFromText} />
            <Stat label="Posibles duplicados" v={summary.stats.duplicatesFlagged + summary.stats.duplicatesDetected} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="text-sm font-semibold text-navy-900">Etapas reclasificadas</h3>
              <p className="text-xs text-slate-500">Ej.: “3 · Primer mensaje enviado” pasa a “1 · Contactado” para no inflar la tasa de respuesta.</p>
              <table className="mt-2 w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(summary.stats.stageReclassified).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                    <tr key={k}><td className="py-1 text-slate-700">{k}</td><td className="py-1 text-right tabular-nums">{n}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card p-4">
              <h3 className="text-sm font-semibold text-navy-900">Distribución resultante</h3>
              <table className="mt-2 w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(summary.byStage).sort((a, b) => STAGE_BY_KEY[a[0] as StageKey].code - STAGE_BY_KEY[b[0] as StageKey].code).map(([k, n]) => (
                    <tr key={k}><td className="py-1 text-slate-700">{STAGE_BY_KEY[k as StageKey]?.label ?? k}</td><td className="py-1 text-right tabular-nums">{fmtInt(n)}</td></tr>
                  ))}
                  {Object.entries(summary.byOwner).map(([k, n]) => (
                    <tr key={k} className="text-slate-500"><td className="py-1">Responsable: {k}</td><td className="py-1 text-right tabular-nums">{fmtInt(n)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {summary.warningsTotal > 0 && (
            <div className="card p-4">
              <h3 className="text-sm font-semibold text-navy-900">Advertencias ({summary.warningsTotal})</h3>
              <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-xs text-slate-600">
                {summary.warnings.map((w, i) => (
                  <li key={i}>Fila {w.row} · {w.field}: “{w.value}” — {w.message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Stat({ label, v }: { label: string; v: number }) {
  return (
    <div className="card p-4">
      <div className="text-2xl font-semibold tabular-nums text-navy-900">{fmtInt(v)}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}
