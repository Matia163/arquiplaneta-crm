"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { ActionTable } from "@/components/action-table";
import { useScope } from "@/components/providers";
import { ErrorBox, fmtDate, Loading, PageHeader, todayISO } from "@/components/ui";
import { useContactList } from "@/lib/data";
import { PROTOCOLS, protocolOf, type ProtocolKey } from "@/lib/domain/protocol";

export default function AgendaPage() {
  return (
    <Suspense>
      <Agenda />
    </Suspense>
  );
}

function Agenda() {
  const { owner } = useScope();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const selected = (params.get("protocolo") as ProtocolKey | null) ?? null;

  const { data, isLoading, error } = useContactList(`agenda:${owner}`, (q) => {
    q = q.in("agenda_status", ["Vencida", "Hoy"]);
    if (owner) q = q.eq("owner_id", owner);
    return q.order("priority_rank").order("next_action_date");
  });

  const { byProtocol, counts } = useMemo(() => {
    const byProtocol = (data ?? []).map((c) => ({ c, p: protocolOf(c) }));
    const counts = Object.fromEntries(PROTOCOLS.map((p) => [p.key, 0])) as Record<ProtocolKey, number>;
    byProtocol.forEach(({ p }) => counts[p]++);
    return { byProtocol, counts };
  }, [data]);

  // Sin filtro: todas las acciones salvo las verificaciones de invitación (como siempre).
  const rows = byProtocol.filter(({ p }) => (selected ? p === selected : p !== "invitaciones")).map(({ c }) => c);
  const overdue = rows.filter((c) => c.agenda_status === "Vencida").length;
  const today = rows.filter((c) => c.agenda_status === "Hoy").length;
  const allButInvites = byProtocol.length - counts.invitaciones;

  const pick = (k: ProtocolKey | null) => {
    const p = new URLSearchParams(params.toString());
    if (k) p.set("protocolo", k);
    else p.delete("protocolo");
    router.replace(`${pathname}?${p.toString()}`);
  };
  const chip = (key: ProtocolKey | null, label: string, hint: string, n: number) => {
    const on = selected === key;
    return (
      <button
        key={key ?? "all"}
        onClick={() => pick(key)}
        aria-pressed={on}
        className={`rounded-lg border px-3 py-2 text-left transition ${on ? "border-navy-900 bg-navy-900 text-white" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}
      >
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold">{label}</span>
          <span className={`tabular-nums text-sm ${on ? "text-white/80" : "text-slate-500"}`}>{n}</span>
        </div>
        <div className={`text-xs ${on ? "text-white/70" : "text-slate-500"}`}>{hint}</div>
      </button>
    );
  };

  return (
    <>
      <PageHeader
        title="Agenda de hoy"
        subtitle={`Acciones vencidas y del día · ${fmtDate(todayISO())} · ordenado por prioridad (🔥 → A → B → C) y fecha más antigua.`}
      >
        <span className="rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-overdue">{overdue} vencidas</span>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-today">{today} para hoy</span>
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar por protocolo">
        {chip(null, "Todo", "Sin invitaciones", allButInvites)}
        {PROTOCOLS.filter((p) => p.key !== "otras" || counts.otras > 0).map((p) => chip(p.key, p.label, p.hint, counts[p.key]))}
      </div>

      {error && <ErrorBox error={error} />}
      {isLoading ? (
        <Loading />
      ) : (
        <ActionTable
          key={selected ?? "all"}
          rows={rows}
          cols={["stage", "priority", "status", "date", "overdue", "action", "owner"]}
          actions={selected === "invitaciones" ? ["accept-invite", "reschedule"] : ["complete", "reschedule"]}
          empty={selected ? "Nada pendiente en este protocolo 🎉" : undefined}
        />
      )}
    </>
  );
}
