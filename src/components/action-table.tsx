"use client";
import { CalendarClock, Check, UserCheck } from "lucide-react";
import { useMemo, useState } from "react";
import type { Contact } from "@/lib/data";
import { ActionDialog, type DialogMode } from "./action-dialog";
import { useScope } from "./providers";
import { AgendaBadge, Empty, fmtDate, PriorityBadge, StageBadge } from "./ui";

type Col = "stage" | "priority" | "status" | "date" | "overdue" | "action" | "owner" | "linkedin" | "usd";

export function ActionTable({
  rows,
  cols,
  actions = ["complete", "reschedule"],
  empty = "Nada pendiente 🎉",
  pageSize = 100,
}: {
  rows: Contact[];
  cols: Col[];
  actions?: DialogMode[];
  empty?: string;
  pageSize?: number;
}) {
  const { openContact } = useScope();
  const [dialog, setDialog] = useState<{ c: Contact; mode: DialogMode } | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const shown = useMemo(() => rows.slice(0, limit), [rows, limit]);

  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Contacto</th>
              {cols.includes("stage") && <th className="th">Etapa</th>}
              {cols.includes("priority") && <th className="th">Prior.</th>}
              {cols.includes("status") && <th className="th">Estado</th>}
              {cols.includes("date") && <th className="th">Prox. vto.</th>}
              {cols.includes("date") && <th className="th" title="Fecha de carga del contacto">Fecha</th>}
              {cols.includes("overdue") && <th className="th text-right">Atraso</th>}
              {cols.includes("linkedin") && <th className="th">LinkedIn</th>}
              {cols.includes("action") && <th className="th">Próxima acción</th>}
              {cols.includes("usd") && <th className="th text-right">USD presup.</th>}
              {cols.includes("owner") && <th className="th">Resp.</th>}
              <th className="th text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/70">
                <td className="td max-w-[240px]">
                  <button onClick={() => openContact(c.id)} className="block max-w-full truncate text-left font-medium text-navy-900 hover:underline">
                    {c.full_name}
                  </button>
                  <div className="truncate text-xs text-slate-500">{c.company ?? "—"}</div>
                </td>
                {cols.includes("stage") && <td className="td"><StageBadge code={c.stage_code} label={c.stage_label} /></td>}
                {cols.includes("priority") && <td className="td"><PriorityBadge p={c.priority} /></td>}
                {cols.includes("status") && <td className="td"><AgendaBadge status={c.agenda_status} /></td>}
                {cols.includes("date") && <td className="td whitespace-nowrap tabular-nums">{fmtDate(c.next_action_date)}</td>}
                {cols.includes("date") && <td className="td whitespace-nowrap tabular-nums text-xs text-slate-500">{fmtDate(c.created_on)}</td>}
                {cols.includes("overdue") && (
                  <td className={`td text-right tabular-nums ${c.days_overdue > 0 ? "font-semibold text-overdue" : "text-slate-400"}`}>
                    {c.days_overdue > 0 ? `${c.days_overdue} d` : "—"}
                  </td>
                )}
                {cols.includes("linkedin") && <td className="td whitespace-nowrap text-xs text-slate-600">{c.linkedin_status?.replaceAll("_", " ") ?? "—"}</td>}
                {cols.includes("action") && <td className="td min-w-[260px] max-w-[420px] text-slate-700"><span className="line-clamp-2">{c.next_action ?? "—"}</span></td>}
                {cols.includes("usd") && <td className="td text-right tabular-nums">{c.amount_quoted_usd ? Number(c.amount_quoted_usd).toLocaleString("es-UY") : "—"}</td>}
                {cols.includes("owner") && <td className="td whitespace-nowrap text-slate-600">{c.owner_name ?? "—"}</td>}
                <td className="td whitespace-nowrap text-right">
                  <div className="inline-flex gap-1">
                    {actions.includes("accept-invite") && (
                      <button className="btn btn-sm border-green-300 text-ok" onClick={() => setDialog({ c, mode: "accept-invite" })} title="Marcar invitación aceptada">
                        <UserCheck size={13} /> Aceptó
                      </button>
                    )}
                    {actions.includes("complete") && (
                      <button className="btn btn-sm" onClick={() => setDialog({ c, mode: "complete" })} title="Completar">
                        <Check size={13} /> Hecho
                      </button>
                    )}
                    {actions.includes("reschedule") && (
                      <button className="btn btn-sm" onClick={() => setDialog({ c, mode: "reschedule" })} title="Reprogramar">
                        <CalendarClock size={13} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div className="border-t border-slate-200 p-3 text-center">
          <button className="btn" onClick={() => setLimit((l) => l + pageSize)}>
            Mostrar más ({rows.length - limit} restantes)
          </button>
        </div>
      )}
      {dialog && <ActionDialog contact={dialog.c} mode={dialog.mode} onClose={() => setDialog(null)} />}
    </div>
  );
}
