"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ErrorBox, fmtDate, fmtInt, fmtPct, Kpi, PageHeader, todayISO } from "@/components/ui";
import { useMe, useTeam } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

type Log = {
  id: number | null; reported: boolean; log_date: string; member_id: string; member_name: string; new_requests: number; replies_handled: number;
  followups_sent: number; critical_pending: number; overtime_hours: number; notes: string | null; goal_snapshot: number;
  goal_pct: number; goal_met: boolean;
};
type TeamDay = { log_date: string; new_requests: number; team_goal: number; team_goal_pct: number; members_reported: number; replies_handled: number; followups_sent: number };

// "Solicitudes nuevas" no se carga: se cuenta sola (contactos que cada persona cargó ese día).
const FIELDS = [
  ["replies_handled", "Respuestas atendidas"],
  ["followups_sent", "Seguimientos enviados"],
  ["critical_pending", "Pendientes críticos"],
  ["overtime_hours", "Horas extras"],
] as const;

export default function ControlDiarioPage() {
  const sb = supabaseBrowser();
  const qc = useQueryClient();
  const { data: team } = useTeam();
  const { data: me } = useMe();
  const [date, setDate] = useState(todayISO());
  const [member, setMember] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!member && me?.memberId) setMember(me.memberId);
  }, [me, member]);

  const logs = useQuery({
    queryKey: ["daily", "logs"],
    queryFn: async () => {
      const r = await sb.from("v_daily_logs").select("*").order("log_date", { ascending: false }).limit(300);
      if (r.error) throw new Error(r.error.message);
      return r.data as Log[];
    },
  });
  const teamDays = useQuery({
    queryKey: ["daily", "team"],
    queryFn: async () => {
      const r = await sb.from("v_daily_team").select("*").limit(60);
      if (r.error) throw new Error(r.error.message);
      return r.data as TeamDay[];
    },
  });

  const row = logs.data?.find((l) => l.log_date === date && l.member_id === member);
  const existing = row?.reported ? row : undefined;
  const autoRequests = row?.new_requests ?? 0;
  useEffect(() => {
    setForm(
      existing
        ? Object.fromEntries([...FIELDS.map(([k]) => [k, String(existing[k] ?? "")]), ["notes", existing.notes ?? ""]])
        : {},
    );
  }, [existing, date, member]);

  const save = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = { log_date: date, member_id: member, notes: form.notes || null };
      FIELDS.forEach(([k]) => (payload[k] = Number(form[k] || 0)));
      const r = await sb.from("daily_logs").upsert(payload, { onConflict: "log_date,member_id" });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["daily"] }),
  });

  const goal = team?.find((t) => t.id === member)?.daily_request_goal ?? 0;
  const myPct = goal ? autoRequests / goal : 0;
  const day = teamDays.data?.find((d) => d.log_date === date);
  const dayLogs = logs.data?.filter((l) => l.log_date === date) ?? [];

  return (
    <>
      <PageHeader
        title="Control diario"
        subtitle="Las solicitudes nuevas se cuentan solas: contactos que esa persona cargó ese día (en la app o con la IA). El resto se carga a mano."
      />
      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <form
          className="card space-y-3 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-500">
              Fecha
              <input type="date" className="input mt-1 w-full" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="text-xs font-medium text-slate-500">
              Responsable
              <select className="select mt-1 w-full py-2" value={member} onChange={(e) => setMember(e.target.value)} required>
                <option value="">—</option>
                {team?.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name} (meta {t.daily_request_goal})</option>)}
              </select>
            </label>
            <div className="col-span-2 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <div>
                <div className="text-xs font-medium text-slate-500">Solicitudes nuevas</div>
                <div className="text-[11px] text-slate-400">Automático · contactos que cargó ese día</div>
              </div>
              <span className="text-2xl font-semibold tabular-nums text-navy-900">{member ? autoRequests : "—"}</span>
            </div>
            {FIELDS.map(([k, l]) => (
              <label key={k} className="text-xs font-medium text-slate-500">
                {l}
                <input type="number" min={0} step={k === "overtime_hours" ? 0.5 : 1} className="input mt-1 w-full" value={form[k] ?? ""} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
          <label className="block text-xs font-medium text-slate-500">
            Observaciones
            <textarea className="input mt-1 min-h-[60px] w-full" value={form.notes ?? ""} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </label>
          <div className="flex items-center justify-between rounded-md bg-slate-50 p-3 text-sm">
            <span>% meta individual</span>
            <span className={`text-lg font-semibold ${myPct >= 1 ? "text-ok" : myPct >= 0.7 ? "text-today" : "text-overdue"}`}>{goal ? fmtPct(myPct, 0) : "—"}</span>
          </div>
          {save.error && <ErrorBox error={save.error} />}
          <button className="btn-primary w-full" disabled={!member || save.isPending}>
            {save.isPending ? "Guardando…" : existing ? "Actualizar registro" : "Guardar registro"}
          </button>
        </form>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi label={`Equipo · ${fmtDate(date)}`} value={day ? fmtInt(day.new_requests) : "0"} hint={`Meta ${day?.team_goal ?? 80} solicitudes`} />
            <Kpi label="Cumplimiento equipo" value={fmtPct(day?.team_goal_pct ?? 0, 0)} tone={(day?.team_goal_pct ?? 0) >= 1 ? "green" : "amber"} />
            <Kpi label="Respuestas atendidas" value={fmtInt(day?.replies_handled ?? 0)} tone="blue" />
            <Kpi label="Reportaron" value={`${day?.members_reported ?? 0} / ${team?.filter((t) => t.active).length ?? "…"}`} />
          </div>
          <div className="card overflow-hidden">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th">Responsable</th>
                  <th className="th text-right">Solicitudes</th>
                  <th className="th text-right">Meta</th>
                  <th className="th text-right">% meta</th>
                  <th className="th text-right">Resp.</th>
                  <th className="th text-right">Seguim.</th>
                  <th className="th text-right">Críticos</th>
                  <th className="th text-right">H. extra</th>
                  <th className="th">Obs.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {team?.filter((t) => t.active).map((t) => {
                  const l = dayLogs.find((x) => x.member_id === t.id);
                  return (
                    <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setMember(t.id)}>
                      <td className="td font-medium">{t.name}</td>
                      <td className="td text-right tabular-nums">{l?.new_requests ?? 0}</td>
                      <td className="td text-right tabular-nums text-slate-500">{l?.goal_snapshot ?? t.daily_request_goal}</td>
                      <td className={`td text-right font-semibold tabular-nums ${l?.goal_met ? "text-ok" : "text-overdue"}`}>{fmtPct(l?.goal_pct ?? 0, 0)}</td>
                      <td className="td text-right tabular-nums">{l?.reported ? l.replies_handled : <span className="text-slate-400">—</span>}</td>
                      <td className="td text-right tabular-nums">{l?.reported ? l.followups_sent : <span className="text-slate-400">—</span>}</td>
                      <td className="td text-right tabular-nums">{l?.reported ? l.critical_pending : <span className="text-slate-400">—</span>}</td>
                      <td className="td text-right tabular-nums">{l?.reported ? l.overtime_hours : <span className="text-slate-400">—</span>}</td>
                      <td className="td max-w-[200px] truncate text-xs text-slate-500">{l?.notes ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-navy-900">Historial del equipo</div>
            <div className="max-h-80 overflow-auto">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 bg-slate-50">
                  <tr><th className="th">Fecha</th><th className="th text-right">Solicitudes</th><th className="th text-right">Meta</th><th className="th text-right">Cumplimiento</th><th className="th text-right">Reportaron</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teamDays.data?.map((d) => (
                    <tr key={d.log_date} className="cursor-pointer hover:bg-slate-50" onClick={() => setDate(d.log_date)}>
                      <td className="td">{fmtDate(d.log_date)}</td>
                      <td className="td text-right tabular-nums">{d.new_requests}</td>
                      <td className="td text-right tabular-nums text-slate-500">{d.team_goal}</td>
                      <td className={`td text-right font-semibold tabular-nums ${d.team_goal_pct >= 1 ? "text-ok" : "text-overdue"}`}>{fmtPct(d.team_goal_pct, 0)}</td>
                      <td className="td text-right tabular-nums">{d.members_reported}</td>
                    </tr>
                  ))}
                  {!teamDays.data?.length && <tr><td colSpan={5} className="p-6 text-center text-slate-400">Todavía no hay registros.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
