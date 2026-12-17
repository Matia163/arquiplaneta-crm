// Reglas de agenda/urgencia. Espejo de la vista SQL v_contacts (0002_views.sql).
import { isClosed, priorityRank, type AgendaStatus, type Priority, type StageKey } from "./catalog";

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86400000);
}

/** Port de Contactos!AO. */
export function agendaStatus(stage: StageKey, nextDate: string | null, todayISO: string): AgendaStatus {
  if (isClosed(stage)) return "Cerrado";
  if (!nextDate) return "Sin fecha";
  const diff = daysBetween(todayISO, nextDate);
  if (diff < 0) return "Vencida";
  if (diff === 0) return "Hoy";
  if (diff <= 7) return "Próximos 7 días";
  return "Programada";
}

// "Revisar/Verificar/Esperar aceptación…", "Enviar invitación/solicitud de conexión…"
export const INVITE_ACTION_RE =
  /(revisar|verificar|esperar)\s+(la\s+)?aceptaci[oó]n|enviar\s+(la\s+)?(invitaci[oó]n|solicitud de conexi[oó]n)/i;
// Misma regla en SQL (v_contacts.is_invite_check): mantener en sincronía.
export const INVITE_ACTION_SQL =
  "(revisar|verificar|esperar)\\s+(la\\s+)?aceptaci[oó]n|enviar\\s+(la\\s+)?(invitaci[oó]n|solicitud de conexi[oó]n)";

/**
 * Contactos cuya próxima acción es solo gestionar la invitación de LinkedIn (aún no hay conversación).
 * Se muestran en "Invitaciones" y se excluyen de "Agenda de hoy" y "Seguimientos".
 */
export function isInviteCheck(c: { stage_key: StageKey; next_action: string | null }): boolean {
  const code = { sin_etapa: 0, solicitud_enviada: 0, contactado: 1 } as Record<string, number>;
  if (!(c.stage_key in code)) return false;
  return INVITE_ACTION_RE.test(c.next_action ?? "");
}

export const URGENCY_ORDER: Record<AgendaStatus, number> = {
  Vencida: 0,
  Hoy: 1,
  "Próximos 7 días": 2,
  Programada: 3,
  "Sin fecha": 4,
  Cerrado: 5,
};

export function byPriorityThenDate<T extends { priority: Priority | null; next_action_date: string | null }>(
  a: T,
  b: T,
) {
  return (
    priorityRank(a.priority) - priorityRank(b.priority) ||
    (a.next_action_date ?? "9999").localeCompare(b.next_action_date ?? "9999")
  );
}
