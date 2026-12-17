"use client";
import clsx from "clsx";
import { useState } from "react";
import { ActionTable } from "@/components/action-table";
import { useScope } from "@/components/providers";
import { ErrorBox, Loading, PageHeader } from "@/components/ui";
import { useContactList } from "@/lib/data";

const TABS = [
  { key: "due", label: "Para revisar hoy", statuses: ["Vencida", "Hoy"] },
  { key: "week", label: "Próximos 7 días", statuses: ["Próximos 7 días"] },
  { key: "all", label: "Todas", statuses: null },
] as const;

export default function InvitacionesPage() {
  const { owner } = useScope();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("due");
  const { data, isLoading, error } = useContactList(`invitaciones:${owner}`, (q) => {
    q = q.eq("is_invite_check", true);
    if (owner) q = q.eq("owner_id", owner);
    return q.order("next_action_date", { nullsFirst: false }).order("priority_rank");
  });
  const t = TABS.find((x) => x.key === tab)!;
  const rows = (data ?? []).filter((c) => !t.statuses || (t.statuses as readonly string[]).includes(c.agenda_status));
  const count = (k: (typeof TABS)[number]) => (data ?? []).filter((c) => !k.statuses || (k.statuses as readonly string[]).includes(c.agenda_status)).length;

  return (
    <>
      <PageHeader
        title="Invitaciones de LinkedIn"
        subtitle="Pendientes de verificar aceptación. Al marcar “Aceptó”, el contacto pasa a Conexión aceptada y se agenda el primer mensaje para hoy (APL CONNECT)."
      />
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {TABS.map((x) => (
          <button
            key={x.key}
            onClick={() => setTab(x.key)}
            className={clsx("-mb-px border-b-2 px-3 py-2 text-sm", tab === x.key ? "border-navy-900 font-medium text-navy-900" : "border-transparent text-slate-500 hover:text-slate-800")}
          >
            {x.label} <span className="text-slate-400">({data ? count(x) : "…"})</span>
          </button>
        ))}
      </div>
      {error && <ErrorBox error={error} />}
      {isLoading ? (
        <Loading />
      ) : (
        <ActionTable
          rows={rows}
          cols={["priority", "status", "date", "linkedin", "action", "owner"]}
          actions={["accept-invite", "reschedule"]}
          empty="No hay invitaciones para revisar."
        />
      )}
    </>
  );
}
