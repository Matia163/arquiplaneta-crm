"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErrorBox, fmtInt, fmtPct, fmtUsd, Kpi, Loading, PageHeader } from "@/components/ui";
import { VARIANT_LABEL, type Variant } from "@/lib/domain/catalog";
import { useView } from "@/lib/data";

type Kpis = {
  active: number; excluded: number; responses: number; response_rate: number; opportunities: number; meetings: number;
  won: number; hot: number; hot_due: number; overdue: number; due_today: number; quoted_usd: number; contracted_usd: number; invoiced_usd: number;
};
type Funnel = { key: string; code: number; label: string; contacts: number };
type Breakdown = { active: number; responses: number; opportunities: number; response_rate: number };
type Owner = { owner_id: string; owner_name: string; active: number; open_load: number; overdue: number; due_today: number; responses: number; opportunities: number; overdue_pct: number };
type Variants = { variant: Variant; contacts: number; responses: number; interested: number; response_rate: number };
type Month = { month: string; active: number; responses: number; opportunities: number };
type Quality = Record<"no_stage" | "no_country" | "no_company" | "no_next_date" | "duplicates" | "no_segment" | "no_owner", number>;

const NAVY = "#0f1e3a";
const SLATE = "#94a3b8";
const AXIS = { fontSize: 11, fill: "#64748b" };

export default function TableroPage() {
  const router = useRouter();
  const k = useView<Kpis>("v_kpis", { single: true });
  const funnel = useView<Funnel[]>("v_funnel");
  const seg = useView<(Breakdown & { segment: string })[]>("v_by_segment");
  const country = useView<(Breakdown & { country: string })[]>("v_by_country");
  const owners = useView<Owner[]>("v_by_owner");
  const variants = useView<Variants[]>("v_by_variant");
  const months = useView<Month[]>("v_by_month");
  const q = useView<Quality>("v_data_quality", { single: true });

  if (k.error) return <ErrorBox error={k.error} />;
  const K = k.data;

  return (
    <>
      <PageHeader title="Tablero ejecutivo" subtitle="Todas las métricas excluyen “9 · No es prospecto”. Se actualiza en tiempo real con cada cambio en Contactos." />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Prospectos activos" value={K ? fmtInt(K.active) : "…"} hint={K && `${K.excluded} excluidos (no prospecto)`} onClick={() => router.push("/contactos")} />
        <Kpi label="Respuestas reales" value={K ? fmtInt(K.responses) : "…"} hint="Etapas 3 a 7" />
        <Kpi label="Tasa de respuesta" value={K ? fmtPct(K.response_rate) : "…"} hint="Respuestas / activos" tone="blue" />
        <Kpi label="Oportunidades" value={K ? fmtInt(K.opportunities) : "…"} hint={K && `${K.meetings} reunión · ${K.won} ganados`} tone="green" onClick={() => router.push("/prioridades")} />
        <Kpi label="Leads 🔥 calientes" value={K ? fmtInt(K.hot) : "…"} hint={K && `${K.hot_due} vencidos o para hoy`} tone="red" onClick={() => router.push("/contactos?priority=caliente")} />
        <Kpi label="Vencidas / hoy" value={K ? fmtInt(K.overdue + K.due_today) : "…"} hint={K && `${K.overdue} venc. · ${K.due_today} hoy`} tone="amber" onClick={() => router.push("/agenda")} />
      </div>
      {K && (
        <div className="mt-3 text-sm text-slate-500">
          Pipeline: <b className="text-slate-700">{fmtUsd(K.quoted_usd)}</b> presupuestado · <b className="text-slate-700">{fmtUsd(K.contracted_usd)}</b> contratado · <b className="text-slate-700">{fmtUsd(K.invoiced_usd)}</b> facturado
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Embudo comercial" subtitle="Contactos por etapa (clic para ver la lista)">
          {funnel.data ? (
            <ResponsiveContainer width="100%" height={funnel.data.length * 30 + 10}>
              <BarChart data={funnel.data} layout="vertical" margin={{ left: 8, right: 48 }} barCategoryGap={4}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={200} tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(v) => [fmtInt(v as number), "Contactos"]} />
                <Bar dataKey="contacts" radius={[0, 4, 4, 0]} onClick={(d) => router.push(`/contactos?stage=${(d as unknown as Funnel).key}`)} className="cursor-pointer">
                  {funnel.data.map((f) => <Cell key={f.key} fill={f.code === 9 || f.code === 8 ? SLATE : NAVY} />)}
                  <LabelList dataKey="contacts" position="right" style={{ fontSize: 11, fill: "#334155" }} formatter={(v) => fmtInt(v as number)} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Loading />}
        </Panel>

        <Panel title="Test A/B/C · primer mensaje" subtitle="¿Qué variante convierte mejor?">
          {variants.data ? (
            <>
              <ResponsiveContainer width="100%" height={150}>
                <BarChart data={variants.data.map((v) => ({ ...v, name: VARIANT_LABEL[v.variant], rate: Number(v.response_rate) }))} margin={{ top: 16, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(s: string) => s.split(" — ")[0]} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v) => fmtPct(v, 0)} width={40} />
                  <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(v) => [fmtPct(v as number), "Tasa de respuesta"]} />
                  <Bar dataKey="rate" fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={56}>
                    <LabelList dataKey="rate" position="top" style={{ fontSize: 11, fill: "#334155" }} formatter={(v) => fmtPct(v as number)} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <Table
                head={["Variante", "Contactos", "Respuestas", "Interés (4–7)", "Tasa"]}
                rows={variants.data.map((v) => [
                  <Link key="l" className="hover:underline" href={`/contactos?variant=${v.variant}`}>{VARIANT_LABEL[v.variant]}</Link>,
                  fmtInt(v.contacts), fmtInt(v.responses), fmtInt(v.interested), fmtPct(v.response_rate),
                ])}
              />
            </>
          ) : <Loading />}
        </Panel>

        <Panel title="Desempeño por segmento">
          {seg.data ? (
            <Table
              head={["Segmento", "Activos", "Respuestas", "Oport.", "Tasa"]}
              rows={seg.data.map((s) => [
                <Link key="l" className="hover:underline" href={`/contactos?segment=${encodeURIComponent(s.segment)}`}>{s.segment}</Link>,
                fmtInt(s.active), fmtInt(s.responses), fmtInt(s.opportunities), <RateBar key="r" v={s.response_rate} />,
              ])}
            />
          ) : <Loading />}
        </Panel>

        <Panel title="Desempeño por país">
          {country.data ? (
            <Table
              head={["País", "Activos", "Respuestas", "Oport.", "Tasa"]}
              rows={country.data.map((s) => [
                <Link key="l" className="hover:underline" href={`/contactos?country=${encodeURIComponent(s.country)}`}>{s.country}</Link>,
                fmtInt(s.active), fmtInt(s.responses), fmtInt(s.opportunities), <RateBar key="r" v={s.response_rate} />,
              ])}
            />
          ) : <Loading />}
        </Panel>

        <Panel title="Carga de trabajo por responsable">
          {owners.data ? (
            <Table
              head={["Responsable", "Activos", "Abiertos", "Vencidas", "Hoy", "% vencidos", "Resp.", "Oport."]}
              rows={owners.data.map((o) => [
                <Link key="l" className="hover:underline" href={`/contactos?owner=${o.owner_id}`}>{o.owner_name}</Link>,
                fmtInt(o.active), fmtInt(o.open_load),
                <span key="v" className={o.overdue ? "font-semibold text-overdue" : ""}>{fmtInt(o.overdue)}</span>,
                <span key="h" className={o.due_today ? "text-today" : ""}>{fmtInt(o.due_today)}</span>,
                <span key="p" className={Number(o.overdue_pct) > 0.15 ? "font-semibold text-overdue" : ""}>{fmtPct(o.overdue_pct)}</span>,
                fmtInt(o.responses), fmtInt(o.opportunities),
              ])}
            />
          ) : <Loading />}
        </Panel>

        <Panel title="Evolución mensual" subtitle="Contactos por mes de última actividad (YYYY-MM)">
          {months.data ? (
            <>
              <ResponsiveContainer width="100%" height={170}>
                <BarChart data={months.data} margin={{ top: 16, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={AXIS} axisLine={false} tickLine={false} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} width={40} />
                  <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(v) => [fmtInt(v as number), "Activos"]} />
                  <Bar dataKey="active" fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
              <Table
                head={["Mes", "Activos", "Respuestas", "Oport.", "Tasa"]}
                rows={[...months.data].reverse().map((m) => [m.month, fmtInt(m.active), fmtInt(m.responses), fmtInt(m.opportunities), fmtPct(m.active ? m.responses / m.active : 0)])}
              />
            </>
          ) : <Loading />}
        </Panel>

        <Panel title="Auditoría y calidad de datos" subtitle="Clic para corregir en Contactos">
          {q.data ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {([
                ["Sin etapa", q.data.no_stage, "/contactos?quality=no_stage"],
                ["Sin país", q.data.no_country, "/contactos?quality=no_country"],
                ["Sin empresa", q.data.no_company, "/contactos?quality=no_company"],
                ["Sin fecha próx. acción", q.data.no_next_date, "/contactos?quality=no_next_date"],
                ["Posibles duplicados", q.data.duplicates, "/contactos?duplicates=1"],
                ["Sin segmento", q.data.no_segment, "/contactos?quality=no_segment"],
              ] as const).map(([l, n, href]) => (
                <Link key={l} href={href} className="rounded-md border border-slate-200 p-3 hover:border-slate-300 hover:bg-slate-50">
                  <div className={`text-2xl font-semibold tabular-nums ${n ? "text-today" : "text-ok"}`}>{fmtInt(n)}</div>
                  <div className="text-xs text-slate-500">{l}</div>
                </Link>
              ))}
            </div>
          ) : <Loading />}
        </Panel>
      </div>
    </>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="text-sm font-semibold text-navy-900">{title}</h2>
      {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="max-h-80 overflow-auto">
      <table className="min-w-full text-sm">
        <thead className="sticky top-0 bg-white">
          <tr>{head.map((h, i) => <th key={h} className={`th px-2 ${i ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className={`px-2 py-1.5 tabular-nums ${j ? "text-right" : "text-slate-800"}`}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RateBar({ v }: { v: number }) {
  const n = Number(v ?? 0);
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:inline-block">
        <span className="block h-full rounded-full bg-navy-900" style={{ width: `${Math.min(100, (n / 0.1) * 100)}%` }} />
      </span>
      {fmtPct(n)}
    </span>
  );
}
