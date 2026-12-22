"use client";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Plus, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useScope } from "@/components/providers";
import { AgendaBadge, ErrorBox, fmtDate, fmtInt, PageHeader, todayISO } from "@/components/ui";
import { buildContactsCsv, buildContactsWorkbook } from "@/lib/export";
import {
  AGENDA_STATUSES,
  COUNTRIES,
  PRIORITIES,
  SEGMENTS,
  STAGES,
  VARIANTS,
} from "@/lib/domain/catalog";
import {
  fetchContactsForExport,
  useContactsPage,
  useCreateContact,
  useTeam,
  useUpdateContact,
  type Contact,
  type ContactFilters,
  type ContactPatch,
} from "@/lib/data";

const PAGE_SIZE = 50;
const FILTER_KEYS = ["q", "stage", "owner", "country", "segment", "priority", "variant", "agenda", "duplicates", "loaded_from", "loaded_to", "quality"] as const;
const QUALITY_LABEL: Record<string, string> = {
  no_stage: "Sin etapa",
  no_country: "Sin país",
  no_company: "Sin empresa",
  no_next_date: "Sin fecha de próxima acción",
  no_segment: "Sin segmento",
  no_owner: "Sin responsable",
};

export default function ContactosPage() {
  return (
    <Suspense>
      <Contactos />
    </Suspense>
  );
}

function Contactos() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { owner: scopeOwner } = useScope();
  const { data: team } = useTeam();

  const filters: ContactFilters = useMemo(() => {
    const f: Record<string, unknown> = {};
    FILTER_KEYS.forEach((k) => {
      const v = params.get(k);
      if (v) f[k] = k === "duplicates" ? v === "1" : v;
    });
    if (!f.owner && scopeOwner) f.owner = scopeOwner;
    return f as ContactFilters;
  }, [params, scopeOwner]);

  const [search, setSearch] = useState(params.get("q") ?? "");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState({ col: "id", asc: true });
  const [creating, setCreating] = useState(false);

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (v) p.set(k, v);
    else p.delete(k);
    router.replace(`${pathname}?${p.toString()}`);
    setPage(0);
  };
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== search) setParam("q", search || null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const { data, isLoading, isFetching, error } = useContactsPage(filters, page, PAGE_SIZE, sort);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilters = FILTER_KEYS.filter((k) => k !== "q" && params.get(k));

  const fsel = (k: string, label: string, opts: { value: string; label: string }[]) => (
    <select className="select" value={params.get(k) ?? ""} onChange={(e) => setParam(k, e.target.value || null)}>
      <option value="">{label}</option>
      {opts.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
  const sortBy = (col: string) => setSort((s) => ({ col, asc: s.col === col ? !s.asc : true }));
  const th = (col: string, label: string, cls = "") => (
    <th className={`th cursor-pointer select-none hover:text-slate-800 ${cls}`} onClick={() => sortBy(col)}>
      {label}
      {sort.col === col ? (sort.asc ? " ▲" : " ▼") : ""}
    </th>
  );

  return (
    <>
      <PageHeader title="Contactos" subtitle={`${fmtInt(total)} contactos${activeFilters.length || filters.q ? " con los filtros aplicados" : ""}`}>
        <ExportMenu filters={filters} sort={sort} total={total} filtered={activeFilters.length > 0 || !!filters.q || !!filters.owner} />
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Plus size={15} /> Nuevo contacto
        </button>
      </PageHeader>

      <div className="card mb-4 space-y-3 p-3">
        <input className="input w-full" placeholder="Buscar por nombre, empresa, próxima acción o ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {fsel("stage", "Etapa", STAGES.map((s) => ({ value: s.key, label: s.label })))}
          {fsel("owner", "Responsable", [...(team ?? []).map((t) => ({ value: t.id, label: t.name })), { value: "none", label: "Sin responsable" }])}
          {fsel("country", "País", COUNTRIES.map((c) => ({ value: c, label: c })))}
          {fsel("segment", "Segmento", SEGMENTS.map((c) => ({ value: c, label: c })))}
          {fsel("priority", "Prioridad", [...PRIORITIES.map((p) => ({ value: p.key, label: p.label })), { value: "none", label: "Sin prioridad" }])}
          {fsel("variant", "Test A/B/C", [...VARIANTS.map((p) => ({ value: p.key, label: p.label })), { value: "none", label: "Sin variante" }])}
          {fsel("agenda", "Estado agenda", AGENDA_STATUSES.map((a) => ({ value: a, label: a })))}
          <label className="inline-flex items-center gap-1.5 text-sm text-slate-600">
            <input type="checkbox" checked={params.get("duplicates") === "1"} onChange={(e) => setParam("duplicates", e.target.checked ? "1" : null)} />
            Solo posibles duplicados
          </label>
          <div className="inline-flex items-center gap-1.5 text-sm text-slate-600">
            <span>Fecha de carga</span>
            <input type="date" aria-label="Fecha de carga desde" className="input py-1 text-sm" value={params.get("loaded_from") ?? ""} max={params.get("loaded_to") ?? undefined} onChange={(e) => setParam("loaded_from", e.target.value || null)} />
            <span>a</span>
            <input type="date" aria-label="Fecha de carga hasta" className="input py-1 text-sm" value={params.get("loaded_to") ?? ""} min={params.get("loaded_from") ?? undefined} onChange={(e) => setParam("loaded_to", e.target.value || null)} />
          </div>
          {params.get("quality") && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">
              Calidad: {QUALITY_LABEL[params.get("quality")!]}
              <button onClick={() => setParam("quality", null)}><X size={12} /></button>
            </span>
          )}
          {(activeFilters.length > 0 || search) && (
            <button
              className="text-sm text-upcoming hover:underline"
              onClick={() => {
                setSearch("");
                router.replace(pathname);
              }}
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBox error={error} />}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                {th("id", "ID", "w-14")}
                {th("full_name", "Contacto")}
                {th("stage_order", "Etapa")}
                {th("priority_rank", "Prior.")}
                {th("owner_name", "Resp.")}
                {th("country", "País")}
                {th("segment", "Segmento")}
                <th className="th">Próxima acción</th>
                {th("next_action_date", "Prox. vto.")}
                {th("created_on", "Fecha")}
                {th("last_activity_month", "Últ. act.")}
              </tr>
            </thead>
            <tbody className={`divide-y divide-slate-100 ${isFetching ? "opacity-60" : ""}`}>
              {isLoading && (
                <tr><td colSpan={11} className="p-8 text-center text-sm text-slate-400">Cargando…</td></tr>
              )}
              {data?.rows.map((c) => <Row key={c.id} c={c} />)}
              {data && !data.rows.length && (
                <tr><td colSpan={11} className="p-8 text-center text-sm text-slate-500">Sin resultados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-600">
          <span>
            {total ? `${page * PAGE_SIZE + 1}–${Math.min(total, (page + 1) * PAGE_SIZE)} de ${fmtInt(total)}` : "—"}
          </span>
          <div className="flex items-center gap-2">
            <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={14} /></button>
            <span>Página {page + 1} / {pages}</span>
            <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}><ChevronRight size={14} /></button>
          </div>
        </div>
      </div>
      {creating && <NewContact onClose={() => setCreating(false)} />}
    </>
  );
}

/** Fila con edición rápida inline de etapa, prioridad, responsable, próxima acción y fecha. */
function Row({ c }: { c: Contact }) {
  const { openContact } = useScope();
  const { data: team } = useTeam();
  const update = useUpdateContact();
  const save = (patch: ContactPatch) => update.mutate({ id: c.id, patch });
  const [action, setAction] = useState(c.next_action ?? "");
  useEffect(() => setAction(c.next_action ?? ""), [c.next_action]);

  return (
    <tr className="hover:bg-slate-50/70" title={update.error?.message}>
      <td className="td tabular-nums text-xs text-slate-400">{c.id}</td>
      <td className="td max-w-[220px]">
        <button onClick={() => openContact(c.id)} className="flex max-w-full items-center gap-1 text-left font-medium text-navy-900 hover:underline">
          <span className="truncate">{c.full_name}</span>
          {c.duplicate_flag && <AlertTriangle size={13} className="shrink-0 text-amber-500" aria-label="Posible duplicado" />}
        </button>
        <div className="truncate text-xs text-slate-500">{c.company ?? "—"}</div>
      </td>
      <td className="td">
        <select className="select max-w-[190px] border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-300" value={c.stage_key} onChange={(e) => save({ stage_key: e.target.value as Contact["stage_key"] })}>
          {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </td>
      <td className="td">
        <select className="select border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-300" value={c.priority ?? ""} onChange={(e) => save({ priority: (e.target.value || null) as Contact["priority"] })}>
          <option value="">—</option>
          {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </td>
      <td className="td">
        <select className="select border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-300" value={c.owner_id ?? ""} onChange={(e) => save({ owner_id: e.target.value || null })}>
          <option value="">—</option>
          {team?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </td>
      <td className="td whitespace-nowrap text-xs text-slate-600">{c.country}</td>
      <td className="td whitespace-nowrap text-xs text-slate-600">{c.segment}</td>
      <td className="td min-w-[220px]">
        <input
          className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-slate-700 hover:border-slate-300 focus:border-navy-700 focus:bg-white focus:outline-none"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          onBlur={() => action !== (c.next_action ?? "") && save({ next_action: action || null })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </td>
      <td className="td whitespace-nowrap">
        <input
          type="date"
          className="rounded border border-transparent bg-transparent px-1 py-0.5 text-xs hover:border-slate-300"
          value={c.next_action_date ?? ""}
          onChange={(e) => save({ next_action_date: e.target.value || null })}
        />
        <div className="mt-0.5"><AgendaBadge status={c.agenda_status} days={c.days_overdue} /></div>
      </td>
      <td className="td whitespace-nowrap text-xs text-slate-500" title="Fecha de carga del contacto">{fmtDate(c.created_on)}</td>
      <td className="td whitespace-nowrap text-xs text-slate-500">{c.last_activity_month ?? fmtDate(null)}</td>
    </tr>
  );
}

/** Exporta TODOS los contactos que cumplen los filtros (no solo la página visible). */
function ExportMenu({ filters, sort, total, filtered }: { filters: ContactFilters; sort: { col: string; asc: boolean }; total: number; filtered: boolean }) {
  const { data: team } = useTeam();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (format: "xlsx" | "csv") => {
    setOpen(false);
    setErr(null);
    setBusy("Preparando…");
    try {
      const [X, { contacts, notes }] = await Promise.all([import("xlsx"), fetchContactsForExport(filters, sort)]);
      const names = new Map((team ?? []).map((t) => [t.id, t.name]));
      const name = `contactos-arquiplaneta-${todayISO()}${filtered ? "-filtrado" : ""}`;
      if (format === "xlsx") {
        X.writeFile(buildContactsWorkbook(X, contacts, notes, (id) => (id ? names.get(id) ?? null : null)), `${name}.xlsx`, { compression: true });
      } else {
        const blob = new Blob([buildContactsCsv(X, contacts)], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${name}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative">
      <button className="btn" disabled={!!busy || !total} onClick={() => setOpen((o) => !o)} title={err ?? undefined}>
        <Download size={15} /> {busy ?? "Exportar"}
      </button>
      {err && <p className="absolute right-0 top-full mt-1 w-64 text-xs text-red-600">No se pudo exportar: {err}</p>}
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-50 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-lg">
            <p className="px-3 py-2 text-xs text-slate-500">
              {fmtInt(total)} contactos{filtered ? " (con los filtros aplicados)" : ""}
            </p>
            <button className="flex w-full flex-col items-start rounded px-3 py-2 text-left hover:bg-slate-50" onClick={() => run("xlsx")}>
              <span className="font-medium text-navy-900">Excel (.xlsx)</span>
              <span className="text-xs text-slate-500">Hoja Contactos + hoja Notas. También se abre en Google Sheets.</span>
            </button>
            <button className="flex w-full flex-col items-start rounded px-3 py-2 text-left hover:bg-slate-50" onClick={() => run("csv")}>
              <span className="font-medium text-navy-900">CSV</span>
              <span className="text-xs text-slate-500">Una sola hoja, sin notas.</span>
            </button>
            <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
              Google Sheets: en Drive, Nuevo → Subir archivo, y abrilo con Hojas de cálculo de Google.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function NewContact({ onClose }: { onClose: () => void }) {
  const { data: team } = useTeam();
  const { openContact } = useScope();
  const create = useCreateContact();
  const [f, setF] = useState<ContactPatch & { full_name: string }>({ full_name: "", stage_key: "solicitud_enviada", segment: "Sin dato", country: "Sin dato" });
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v === "" ? null : v }));

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(f, { onSuccess: (id) => { onClose(); openContact(id); } });
        }}
        className="grid w-full max-w-xl grid-cols-2 gap-3 rounded-xl bg-white p-6 shadow-2xl"
      >
        <h3 className="col-span-2 text-lg font-semibold text-navy-900">Nuevo contacto</h3>
        <label className="col-span-2 text-xs font-medium text-slate-500">Nombre *<input required className="input mt-1 w-full" value={f.full_name} onChange={(e) => set("full_name", e.target.value)} /></label>
        <label className="text-xs font-medium text-slate-500">Empresa<input className="input mt-1 w-full" onChange={(e) => set("company", e.target.value)} /></label>
        <label className="text-xs font-medium text-slate-500">URL LinkedIn<input className="input mt-1 w-full" onChange={(e) => set("linkedin_url", e.target.value)} /></label>
        <label className="text-xs font-medium text-slate-500">Segmento
          <select className="select mt-1 w-full" value={f.segment ?? ""} onChange={(e) => set("segment", e.target.value)}>{SEGMENTS.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">País
          <select className="select mt-1 w-full" value={f.country ?? ""} onChange={(e) => set("country", e.target.value)}>{COUNTRIES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">Responsable
          <select className="select mt-1 w-full" onChange={(e) => set("owner_id", e.target.value)} defaultValue=""><option value="">—</option>{team?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">Prioridad
          <select className="select mt-1 w-full" onChange={(e) => set("priority", e.target.value)} defaultValue=""><option value="">—</option>{PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">Etapa
          <select className="select mt-1 w-full" value={f.stage_key} onChange={(e) => set("stage_key", e.target.value)}>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">Variante
          <select className="select mt-1 w-full" onChange={(e) => set("message_variant", e.target.value)} defaultValue=""><option value="">—</option>{VARIANTS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        </label>
        <label className="text-xs font-medium text-slate-500">Próxima acción<input className="input mt-1 w-full" placeholder="Revisar aceptación; al aceptar, APL CONNECT" onChange={(e) => set("next_action", e.target.value)} /></label>
        <label className="text-xs font-medium text-slate-500">Prox. vto.<input type="date" className="input mt-1 w-full" onChange={(e) => set("next_action_date", e.target.value)} /></label>
        {create.error && <p className="col-span-2 text-sm text-red-600">{create.error.message}</p>}
        <div className="col-span-2 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={create.isPending}>Crear</button>
        </div>
      </form>
    </div>
  );
}
