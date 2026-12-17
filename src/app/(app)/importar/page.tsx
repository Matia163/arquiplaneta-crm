"use client";
import { useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { ErrorBox, fmtInt, PageHeader } from "@/components/ui";
import { STAGE_BY_KEY, type StageKey } from "@/lib/domain/catalog";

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
  result?: { inserted: number; updated: number; notesAdded: number; dailyLogs: number; unknownOwners: string[] };
};

export default function ImportarPage() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  async function send(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    if (dryRun) fd.append("dryRun", "1");
    try {
      const res = await fetch("/api/import", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? res.statusText);
      setSummary(json);
      if (!dryRun) qc.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Importar Excel / CSV"
        subtitle="Lee la hoja “Contactos” (y “Control diario” si existe). Actualiza por ID sin duplicar, conserva las notas originales y normaliza etapas, fechas, meses, segmentos y países."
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
          {busy && <span className="self-center text-sm text-slate-500">Procesando…</span>}
        </div>
        {error && <ErrorBox error={error} />}
      </div>

      {summary && (
        <div className="mt-6 space-y-4">
          {summary.result && (
            <div className="card border-green-200 bg-green-50 p-4 text-sm text-green-800">
              Importación completa: {fmtInt(summary.result.inserted)} nuevos, {fmtInt(summary.result.updated)} actualizados,{" "}
              {fmtInt(summary.result.notesAdded)} notas originales agregadas, {fmtInt(summary.result.dailyLogs)} registros de control diario.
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
