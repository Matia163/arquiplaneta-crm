// Calendario: eventos de reunión del CRM → feed iCalendar (.ics, suscripción desde Google Calendar)
// y enlace "Agregar a Google Calendar" (instantáneo, sin permisos de Google).

export const CAL_TZ = "America/Montevideo";
export const MEETING_MINUTES = 60;

export type MeetingEvent = {
  id: number;
  full_name: string;
  company: string | null;
  meeting_date: string; // AAAA-MM-DD
  meeting_time: string | null; // HH:MM[:SS] o null = día completo
  owner_name: string | null;
  stage_label?: string | null;
  next_action?: string | null;
  linkedin_url?: string | null;
  contact_info?: string | null;
};

const ymd = (iso: string) => iso.slice(0, 10).replace(/-/g, "");
const hms = (t: string) => {
  const [h, m, s] = t.split(":");
  return `${h.padStart(2, "0")}${(m ?? "00").padStart(2, "0")}${(s ?? "00").slice(0, 2).padStart(2, "0")}`;
};

/** Suma días a 'AAAA-MM-DD' (en UTC, sin corrimientos). */
function addDays(iso: string, n: number) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Inicio y fin "flotantes" (hora local de CAL_TZ) en formato iCal/Google. */
export function eventTimes(e: Pick<MeetingEvent, "meeting_date" | "meeting_time">) {
  if (!e.meeting_time) return { allDay: true as const, start: ymd(e.meeting_date), end: ymd(addDays(e.meeting_date, 1)) };
  const [h, m] = e.meeting_time.split(":").map(Number);
  const total = h * 60 + (m || 0) + MEETING_MINUTES;
  const endDate = total >= 24 * 60 ? addDays(e.meeting_date, 1) : e.meeting_date;
  const endTime = `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return {
    allDay: false as const,
    start: `${ymd(e.meeting_date)}T${hms(e.meeting_time)}`,
    end: `${ymd(endDate)}T${hms(endTime)}`,
  };
}

export const eventTitle = (e: Pick<MeetingEvent, "full_name" | "company">) =>
  `Reunión: ${e.full_name}${e.company ? ` · ${e.company}` : ""}`;

export function eventDescription(e: MeetingEvent, crmUrl?: string) {
  return [
    e.owner_name && `Responsable: ${e.owner_name}`,
    e.stage_label && `Etapa: ${e.stage_label}`,
    e.next_action && `Próxima acción: ${e.next_action}`,
    e.contact_info && `Contacto: ${e.contact_info}`,
    e.linkedin_url && `LinkedIn: ${e.linkedin_url}`,
    crmUrl && `Ficha en el CRM: ${crmUrl}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Enlace que abre Google Calendar con el evento precargado (el usuario solo toca Guardar). */
export function googleCalendarLink(e: MeetingEvent, crmUrl?: string) {
  const t = eventTimes(e);
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: eventTitle(e),
    dates: `${t.start}/${t.end}`,
    details: eventDescription(e, crmUrl),
  });
  if (!t.allDay) p.set("ctz", CAL_TZ);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

// ---------- iCalendar (RFC 5545) ----------
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Corta líneas a 75 octetos (UTF-8) como pide RFC 5545. */
function fold(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function buildIcs(events: MeetingEvent[], opts: { name: string; host: string; crmUrl?: (id: number) => string; now?: Date }) {
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ARQUIPLANETA//CRM Comercial//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(opts.name)}`,
    `X-WR-TIMEZONE:${CAL_TZ}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    const t = eventTimes(e);
    lines.push(
      "BEGIN:VEVENT",
      // Un evento por contacto: si cambia la fecha, Google mueve el mismo evento.
      `UID:reunion-${e.id}@${opts.host}`,
      `DTSTAMP:${stamp}`,
      t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART;TZID=${CAL_TZ}:${t.start}`,
      t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND;TZID=${CAL_TZ}:${t.end}`,
      `SUMMARY:${esc(eventTitle(e))}`,
      `DESCRIPTION:${esc(eventDescription(e, opts.crmUrl?.(e.id)))}`,
      ...(opts.crmUrl ? [`URL:${opts.crmUrl(e.id)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
