// Clasifica cada acción de la agenda según el protocolo comercial APL.
import { STAGE_BY_KEY, type StageKey } from "./catalog";

export const PROTOCOLS = [
  { key: "follow_up", label: "APL FOLLOW UP", hint: "Seguimientos y reactivaciones" },
  { key: "connect", label: "APL CONNECT", hint: "Primeros mensajes" },
  { key: "enviado", label: "APL ENVIADO", hint: "Respuestas pendientes de gestionar" },
  { key: "validaciones", label: "Validaciones", hint: "Errores de identificación y perfiles dudosos" },
  { key: "invitaciones", label: "Invitaciones", hint: "Solicitudes pendientes de aceptación" },
  { key: "otras", label: "Otras", hint: "Sin protocolo reconocido" },
] as const;
export type ProtocolKey = (typeof PROTOCOLS)[number]["key"];

type Row = { stage_key: StageKey; linkedin_status: string | null; next_action: string | null; is_invite_check?: boolean; duplicate_flag?: boolean };

const INVITE_RE = /aceptaci[oó]n|cuando acepte|acept[oó] la (invitaci|solicitud)|enviar (la )?(invitaci[oó]n|solicitud)|invitaci[oó]n pendiente/;
const VALIDATION_RE = /valid|verificar (perfil|identidad|si es|empresa|cargo|situaci)|identific|dudos|equivocad|duplicad|revisar (perfil|situaci)|open ?to ?work|no enviar mensaje/;
// "esperar respuesta", "si no responde", "sin respuesta" son seguimientos, no respuestas recibidas
const WAITING_RE = /sin respuesta|no respond|esperar (su )?respuesta|si no responde/;
const REPLY_RE = /respond|respuesta|contest|propon(er)? llamada|enviar (info|propuesta|presupuesto)|reuni[oó]n|cotizaci|presupuesto/;
const FOLLOW_RE = /seguimiento|follow ?up|reactiv|cierre amable|pregunta del trimestre|recordatorio|whatsapp|retomar|reintentar|volver a (escribir|contactar)|archivar/;
const CONNECT_RE = /primer mensaje|1er mensaje|1\.er mensaje/;
const SENT = ["primer_mensaje_enviado", "seguimiento_enviado", "cierre_enviado"];
const INVITE_STATUSES = ["solicitud_enviada", "invitacion_pendiente", "esperando_aceptacion"];

export function protocolOf(c: Row): ProtocolKey {
  const t = (c.next_action ?? "").toLowerCase();
  const code = STAGE_BY_KEY[c.stage_key]?.code ?? 0;
  const ls = c.linkedin_status ?? "";
  // 1) Lo que dice la próxima acción manda
  if (VALIDATION_RE.test(t)) return "validaciones";
  if (c.is_invite_check || (code <= 1 && INVITE_RE.test(t))) return "invitaciones";
  if (/apl follow ?up/.test(t)) return "follow_up";
  if (/apl connect/.test(t)) return "connect";
  if (/apl enviado/.test(t)) return "enviado";
  if (WAITING_RE.test(t)) return "follow_up";
  if (REPLY_RE.test(t)) return "enviado";
  if (FOLLOW_RE.test(t)) return "follow_up";
  if (CONNECT_RE.test(t)) return "connect";
  // 2) Si el texto no alcanza, la etapa y el estado de LinkedIn
  if (ls === "respondio" || (code >= 4 && code <= 6)) return "enviado";
  if (ls === "conexion_aceptada" && code <= 1) return "connect";
  if (code === 2 || code === 3 || SENT.includes(ls)) return "follow_up";
  if (INVITE_STATUSES.includes(ls) && code <= 1) return "invitaciones";
  return "otras";
}
