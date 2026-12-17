"use client";
import clsx from "clsx";
import { PRIORITY_LABEL, type AgendaStatus, type Priority } from "@/lib/domain/catalog";

export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y.slice(2)}`;
};
export const fmtPct = (n: number | string | null | undefined, digits = 1) =>
  n == null ? "—" : `${(Number(n) * 100).toFixed(digits).replace(".", ",")}%`;
export const fmtInt = (n: number | string | null | undefined) =>
  n == null ? "—" : Number(n).toLocaleString("es-UY", { maximumFractionDigits: 0 });
export const fmtUsd = (n: number | string | null | undefined) =>
  `USD ${Number(n ?? 0).toLocaleString("es-UY", { maximumFractionDigits: 0 })}`;

export function todayISO(): string {
  // Fecha local de Montevideo (coincide con crm_today() en la base)
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo" }).format(new Date());
}
export function addDaysISO(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** Suma días hábiles (lun-vie). */
export function addWorkdaysISO(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

const AGENDA_STYLE: Record<AgendaStatus, string> = {
  Vencida: "bg-red-50 text-overdue ring-red-200",
  Hoy: "bg-amber-50 text-today ring-amber-200",
  "Próximos 7 días": "bg-blue-50 text-upcoming ring-blue-200",
  Programada: "bg-slate-50 text-slate-600 ring-slate-200",
  "Sin fecha": "bg-slate-50 text-slate-400 ring-slate-200",
  Cerrado: "bg-green-50 text-ok ring-green-200",
};

export function AgendaBadge({ status, days }: { status: AgendaStatus; days?: number }) {
  return (
    <span className={clsx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", AGENDA_STYLE[status])}>
      {status}
      {status === "Vencida" && days ? ` · ${days}d` : ""}
    </span>
  );
}

export function PriorityBadge({ p }: { p: Priority | null }) {
  if (!p) return <span className="text-xs text-slate-400">—</span>;
  const cls =
    p === "caliente" ? "bg-red-600 text-white" : p === "A" ? "bg-navy-900 text-white" : p === "B" ? "bg-slate-200 text-slate-800" : "bg-slate-100 text-slate-500";
  return <span className={clsx("inline-flex rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap", cls)}>{PRIORITY_LABEL[p]}</span>;
}

export function StageBadge({ code, label }: { code: number; label: string }) {
  const cls =
    code === 7 ? "bg-green-50 text-ok" : code === 8 || code === 9 ? "bg-slate-100 text-slate-500" : code >= 4 ? "bg-blue-50 text-upcoming" : code === 3 ? "bg-indigo-50 text-indigo-700" : "bg-slate-50 text-slate-700";
  return <span className={clsx("inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", cls)}>{label}</span>;
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-navy-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Kpi({ label, value, hint, tone = "default", onClick }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "red" | "amber" | "green" | "blue"; onClick?: () => void }) {
  const accent = { default: "border-t-navy-900", red: "border-t-overdue", amber: "border-t-today", green: "border-t-ok", blue: "border-t-upcoming" }[tone];
  return (
    <button onClick={onClick} disabled={!onClick} className={clsx("card border-t-4 p-4 text-left enabled:hover:shadow-md", accent)}>
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums text-navy-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </button>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card p-10 text-center text-sm text-slate-500">{children}</div>;
}

export function Loading() {
  return <div className="p-10 text-center text-sm text-slate-400">Cargando…</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  return <div className="card border-red-200 bg-red-50 p-4 text-sm text-red-700">{error instanceof Error ? error.message : String(error)}</div>;
}
