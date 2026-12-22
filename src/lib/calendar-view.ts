// Lógica de la vista de calendario (estilo Google Calendar): fechas, rangos y ubicación de eventos en la grilla.

export type CalEvent = {
  key: string;
  source: "crm" | "google";
  title: string;
  subtitle?: string;
  date: string; // AAAA-MM-DD
  endDate: string; // inclusive
  allDay: boolean;
  start?: number; // minutos desde 00:00
  end?: number;
  contactId?: number;
  location?: string;
  description?: string;
};

export type View = "day" | "week" | "month";

const pad = (n: number) => String(n).padStart(2, "0");
export const parseISO = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const toISO = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (iso: string, n: number) => {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
};
export const addMonths = (iso: string, n: number) => {
  const d = parseISO(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toISO(d);
};
/** Domingo de la semana (como Google Calendar en español de América). */
export const startOfWeek = (iso: string) => addDays(iso, -parseISO(iso).getUTCDay());
export const dayOfWeek = (iso: string) => parseISO(iso).getUTCDay();

/** Días visibles para la vista. El mes siempre muestra semanas completas (5 o 6). */
export function visibleDays(view: View, anchor: string): string[] {
  if (view === "day") return [anchor];
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i));
  const first = `${anchor.slice(0, 8)}01`;
  const start = startOfWeek(first);
  const lastOfMonth = addDays(addMonths(first, 1), -1);
  const weeks = Math.ceil((dayOfWeek(first) + Number(lastOfMonth.slice(8))) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

export function shift(view: View, anchor: string, dir: 1 | -1) {
  if (view === "day") return addDays(anchor, dir);
  if (view === "week") return addDays(anchor, 7 * dir);
  return addMonths(anchor, dir);
}

export const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
export const DOW_SHORT = ["DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"];
export const DOW_LETTER = ["D", "L", "M", "X", "J", "V", "S"];

export function rangeTitle(view: View, anchor: string) {
  const d = parseISO(anchor);
  const m = d.getUTCMonth(), y = d.getUTCFullYear();
  if (view === "day") return `${d.getUTCDate()} ${MONTHS[m]} ${y}`;
  if (view === "month") return `${MONTHS[m]} ${y}`;
  const days = visibleDays("week", anchor);
  const a = parseISO(days[0]), b = parseISO(days[6]);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  if (a.getUTCFullYear() === b.getUTCFullYear()) return `${MONTHS_SHORT[a.getUTCMonth()]} – ${MONTHS_SHORT[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  return `${MONTHS_SHORT[a.getUTCMonth()]} ${a.getUTCFullYear()} – ${MONTHS_SHORT[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

/** "10am", "10:30am", "12pm" (como Google Calendar). */
export function fmtTime(min: number) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${pad(m)}` : ""}${h < 12 ? "am" : "pm"}`;
}
/** "10 – 11am", "10:30am – 1pm" */
export function fmtRange(start: number, end: number) {
  const sameHalf = start < 720 === end < 720 && end < 1440;
  const s = fmtTime(start);
  return `${sameHalf ? s.replace(/[ap]m$/, "") : s} – ${end >= 1440 ? "12am" : fmtTime(end)}`;
}
export const hourLabel = (h: number) => (h === 0 ? "" : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`);

/** Eventos con hora de un día, con columna y ancho para que no se tapen (como Google). */
export type Placed = CalEvent & { top: number; height: number; col: number; cols: number };
export function layoutDay(events: CalEvent[], hourPx: number): Placed[] {
  const timed = events
    .filter((e) => !e.allDay && e.start != null)
    .map((e) => ({ ...e, s: e.start!, en: Math.max(e.end ?? e.start! + 60, e.start! + 15) }))
    .sort((a, b) => a.s - b.s || b.en - a.en);
  const out: Placed[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    const placed = cluster.map((e) => {
      let col = colEnds.findIndex((end) => end <= e.s);
      if (col < 0) col = colEnds.push(0) - 1;
      colEnds[col] = e.en;
      return { e, col };
    });
    for (const { e, col } of placed) {
      const { s, en, ...rest } = e;
      out.push({ ...rest, top: (s / 60) * hourPx, height: Math.max(((en - s) / 60) * hourPx, 18), col, cols: colEnds.length });
    }
    cluster = [];
  };
  for (const e of timed) {
    if (cluster.length && e.s >= clusterEnd) flush();
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, e.en);
  }
  if (cluster.length) flush();
  return out;
}

/** Eventos que tocan un día (para la vista mes y la fila de "todo el día"). */
export const onDay = (e: CalEvent, day: string) => e.date <= day && e.endDate >= day;
