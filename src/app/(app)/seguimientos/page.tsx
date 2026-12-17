"use client";
import { ActionTable } from "@/components/action-table";
import { useScope } from "@/components/providers";
import { ErrorBox, Loading, PageHeader } from "@/components/ui";
import { useContactList } from "@/lib/data";

export default function SeguimientosPage() {
  const { owner } = useScope();
  const { data, isLoading, error } = useContactList(`seguimientos:${owner}`, (q) => {
    q = q.eq("agenda_status", "Próximos 7 días").eq("is_invite_check", false);
    if (owner) q = q.eq("owner_id", owner);
    return q.order("next_action_date").order("priority_rank");
  });

  return (
    <>
      <PageHeader
        title="Seguimientos · próximos 7 días"
        subtitle="Acciones programadas entre mañana y los próximos 7 días, por fecha de vencimiento y prioridad."
      >
        <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-upcoming">{data?.length ?? 0} en cola</span>
      </PageHeader>
      {error && <ErrorBox error={error} />}
      {isLoading ? (
        <Loading />
      ) : (
        <ActionTable rows={data ?? []} cols={["stage", "priority", "date", "action", "owner"]} empty="Sin seguimientos en los próximos 7 días." />
      )}
    </>
  );
}
