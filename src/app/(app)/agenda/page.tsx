"use client";
import { ActionTable } from "@/components/action-table";
import { useScope } from "@/components/providers";
import { ErrorBox, fmtDate, Loading, PageHeader, todayISO } from "@/components/ui";
import { useContactList } from "@/lib/data";

export default function AgendaPage() {
  const { owner } = useScope();
  const { data, isLoading, error } = useContactList(`agenda:${owner}`, (q) => {
    q = q.in("agenda_status", ["Vencida", "Hoy"]).eq("is_invite_check", false);
    if (owner) q = q.eq("owner_id", owner);
    return q.order("priority_rank").order("next_action_date");
  });
  const overdue = data?.filter((c) => c.agenda_status === "Vencida").length ?? 0;
  const today = data?.filter((c) => c.agenda_status === "Hoy").length ?? 0;

  return (
    <>
      <PageHeader
        title="Agenda de hoy"
        subtitle={`Acciones vencidas y del día · ${fmtDate(todayISO())} · ordenado por prioridad (🔥 → A → B → C) y fecha más antigua. Excluye verificaciones de invitación y cerrados.`}
      >
        <span className="rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-overdue">{overdue} vencidas</span>
        <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-today">{today} para hoy</span>
      </PageHeader>
      {error && <ErrorBox error={error} />}
      {isLoading ? <Loading /> : <ActionTable rows={data ?? []} cols={["stage", "priority", "status", "date", "overdue", "action", "owner"]} />}
    </>
  );
}
