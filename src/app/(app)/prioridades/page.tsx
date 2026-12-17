"use client";
import { ActionTable } from "@/components/action-table";
import { useScope } from "@/components/providers";
import { ErrorBox, fmtUsd, Kpi, Loading, PageHeader } from "@/components/ui";
import { useContactList, useView } from "@/lib/data";

type Kpis = { quoted_usd: number; contracted_usd: number; invoiced_usd: number; hot: number; opportunities: number };

export default function PrioridadesPage() {
  const { owner } = useScope();
  const kpis = useView<Kpis>("v_kpis", { single: true });
  const { data, isLoading, error } = useContactList(`prioridades:${owner}`, (q) => {
    q = q.or("priority.eq.caliente,stage_code.gte.4").lte("stage_code", 7);
    if (owner) q = q.eq("owner_id", owner);
    return q.order("urgency_rank").order("next_action_date").order("priority_rank");
  });
  const k = kpis.data;
  const groups = [
    { label: "Vencidas", rows: data?.filter((c) => c.agenda_status === "Vencida") ?? [] },
    { label: "Hoy", rows: data?.filter((c) => c.agenda_status === "Hoy") ?? [] },
    { label: "Próximos 7 días", rows: data?.filter((c) => c.agenda_status === "Próximos 7 días") ?? [] },
    { label: "Programadas, sin fecha y ganadas", rows: data?.filter((c) => !["Vencida", "Hoy", "Próximos 7 días"].includes(c.agenda_status)) ?? [] },
  ];

  return (
    <>
      <PageHeader title="Prioridades CEO" subtitle="Leads 🔥 Calientes y oportunidades en etapas 4 a 7, ordenados por urgencia." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Presupuestado" value={k ? fmtUsd(k.quoted_usd) : "…"} />
        <Kpi label="Contratado" value={k ? fmtUsd(k.contracted_usd) : "…"} tone="blue" />
        <Kpi label="Facturado" value={k ? fmtUsd(k.invoiced_usd) : "…"} tone="green" />
        <Kpi label="En esta vista" value={data?.length ?? "…"} hint={k ? `${k.hot} calientes · ${k.opportunities} oportunidades (equipo)` : undefined} tone="red" />
      </div>
      {error && <ErrorBox error={error} />}
      {isLoading ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          {groups.filter((g) => g.rows.length).map((g) => (
            <section key={g.label}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
                {g.label} <span className="text-slate-400">· {g.rows.length}</span>
              </h2>
              <ActionTable rows={g.rows} cols={["stage", "priority", "status", "date", "overdue", "action", "usd", "owner"]} />
            </section>
          ))}
          {!data?.length && <ActionTable rows={[]} cols={[]} empty="No hay leads calientes ni oportunidades activas." />}
        </div>
      )}
    </>
  );
}
