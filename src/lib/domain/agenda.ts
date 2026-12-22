// Reglas de agenda/urgencia. Espejo de la vista SQL v_contacts (0002_views.sql).
import { isClosed, type AgendaStatus, type StageKey } from "./catalog";

function daysBetween(fromISO: string, toISO: string): number {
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
// Misma regla en SQL (v_contacts.is_invite_check, 0002_views.sql): mantener en sincronía.
export const INVITE_ACTION_RE =
  /(revisar|verificar|esperar)\s+(la\s+)?aceptaci[oó]n|enviar\s+(la\s+)?(invitaci[oó]n|solicitud de conexi[oó]n)/i;

/**
 * Contactos cuya próxima acción es solo gestionar la invitación de LinkedIn (aún no hay conversación).
 * Se muestran en "Invitaciones" y se excluyen de "Agenda de hoy" y "Seguimientos".
 */
export function isInviteCheck(c: { stage_key: StageKey; next_action: string | null }): boolean {
  const code = { sin_etapa: 0, solicitud_enviada: 0, contactado: 1 } as Record<string, number>;
  if (!(c.stage_key in code)) return false;
  return INVITE_ACTION_RE.test(c.next_action ?? "");
}
