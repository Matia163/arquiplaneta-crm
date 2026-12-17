// KPIs del Tablero. Mismas definiciones que el Excel v2 y que la vista SQL v_kpis.
import { agendaStatus } from "./agenda";
import { isClosed, isExcluded, isOpportunity, isResponse, type Priority, type StageKey } from "./catalog";

export type KpiInput = { stage_key: StageKey; priority: Priority | null; next_action_date: string | null };

export function computeKpis(rows: KpiInput[], todayISO: string) {
  let active = 0, responses = 0, opportunities = 0, hot = 0, overdue = 0, today = 0, excluded = 0;
  for (const r of rows) {
    if (isExcluded(r.stage_key)) excluded++;
    else active++;
    if (isResponse(r.stage_key)) responses++;
    if (isOpportunity(r.stage_key)) opportunities++;
    if (r.priority === "caliente" && !isClosed(r.stage_key)) hot++;
    const s = agendaStatus(r.stage_key, r.next_action_date, todayISO);
    if (s === "Vencida") overdue++;
    if (s === "Hoy") today++;
  }
  return {
    active,
    excluded,
    responses,
    responseRate: active ? responses / active : 0,
    opportunities,
    hot,
    overdue,
    today,
    overdueOrToday: overdue + today,
  };
}
