// Lee el calendario de Google de cada integrante desde su "Dirección secreta en formato iCal" (solo lectura).
// Solo servidor. La URL se valida estrictamente (solo calendar.google.com) para que nadie use el CRM para pedir otras URLs.
import ical, { type VEvent } from "node-ical";
import { CAL_TZ } from "./calendar";

export type GoogleEvent = {
  id: string;
  title: string;
  /** Día de inicio y de fin (inclusive), AAAA-MM-DD en hora de CAL_TZ */
  date: string;
  endDate: string;
  allDay: boolean;
  /** Minutos desde 00:00 (solo con hora) */
  start?: number;
  end?: number;
  location?: string;
  description?: string;
};

/** Acepta https:// o webcal:// de calendar.google.com/calendar/ical/…/basic.ics. Devuelve la URL https normalizada o null. */
export function normalizeGoogleIcalUrl(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().replace(/^webcal:\/\//i, "https://");
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "calendar.google.com" || u.port || u.username || u.password) return null;
  if (!/^\/calendar\/ical\/[^/]+\/[^/]+\/[^/]+\.ics$/.test(u.pathname)) return null;
  return `https://calendar.google.com${u.pathname}`;
}

const text = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === "string") return v;
  if (typeof v === "object" && "val" in (v as object)) return String((v as { val: unknown }).val);
  return String(v);
};

const pad = (n: number) => String(n).padStart(2, "0");
const localISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: CAL_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** Instante → { día, minutos } en la hora de CAL_TZ */
function wall(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
function prevDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** Convierte el texto .ics en eventos entre dos días (inclusive), con repeticiones expandidas. */
export function eventsFromIcs(ics: string, fromISO: string, toISO: string): GoogleEvent[] {
  const data = ical.sync.parseICS(ics);
  // Margen de un día a cada lado por las zonas horarias; después se filtra por día local.
  const from = new Date(`${prevDay(fromISO)}T00:00:00Z`);
  const to = new Date(new Date(`${toISO}T23:59:59Z`).getTime() + 86400000);
  const out: GoogleEvent[] = [];
  for (const comp of Object.values(data)) {
    if (!comp || (comp as { type?: string }).type !== "VEVENT") continue;
    const ev = comp as VEvent;
    if (text(ev.status)?.toUpperCase() === "CANCELLED" || !ev.start) continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(ev, { from, to, expandOngoing: true, maxIterations: 5000 });
    } catch {
      continue; // regla de repetición inválida o gigante: se ignora ese evento, no todo el calendario
    }
    for (const i of instances) {
      if (text(i.event.status)?.toUpperCase() === "CANCELLED") continue;
      const title = text(i.summary) || text(i.event.summary) || "(Sin título)";
      const base = {
        id: `${ev.uid ?? title}|${i.start.toISOString()}`,
        title,
        location: text(i.event.location)?.slice(0, 300),
        description: text(i.event.description)?.replace(/<[^>]+>/g, " ").slice(0, 600),
      };
      if (i.isFullDay) {
        const s = localISO(i.start);
        const e = i.end && i.end > i.start ? prevDay(localISO(i.end)) : s;
        if (e < fromISO || s > toISO) continue;
        out.push({ ...base, date: s, endDate: e < s ? s : e, allDay: true });
      } else {
        const s = wall(i.start);
        const e = wall(i.end && i.end > i.start ? i.end : new Date(i.start.getTime() + 3600000));
        // Termina justo a medianoche → cuenta como fin del día anterior
        const endDate = e.min === 0 && e.date > s.date ? prevDay(e.date) : e.date;
        if (endDate < fromISO || s.date > toISO) continue;
        out.push({ ...base, date: s.date, endDate, allDay: false, start: s.min, end: endDate === s.date ? (e.min === 0 ? 1440 : e.min) : 1440 });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
}

// Caché en memoria (por instancia del servidor): Google tarda igual en reflejar cambios en el iCal.
const cache = new Map<string, { at: number; body: string }>();
const TTL = 3 * 60_000;
const MAX_BYTES = 20 * 1024 * 1024;

export async function fetchGoogleIcs(url: string): Promise<string> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.body;
  const get = (u: string) => fetch(u, { redirect: "manual", signal: AbortSignal.timeout(12_000), headers: { accept: "text/calendar" } });
  let res = await get(url);
  // Una sola redirección, y solo hacia Google.
  if (res.status >= 300 && res.status < 400) {
    const loc = new URL(res.headers.get("location") ?? "", url);
    if (loc.protocol !== "https:" || !/(^|\.)(google\.com|googleusercontent\.com)$/.test(loc.hostname)) throw new Error("Google respondió con una redirección inesperada.");
    res = await get(loc.toString());
  }
  if (res.status === 404 || res.status === 403 || res.status === 401) throw new Error("Google no reconoce esa dirección: puede que la hayas restablecido. Pegá la nueva.");
  if (!res.ok) throw new Error(`Google respondió ${res.status}.`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new Error("El calendario de Google es demasiado grande.");
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error("El calendario de Google es demasiado grande.");
  if (!body.includes("BEGIN:VCALENDAR")) throw new Error("La dirección no devolvió un calendario.");
  cache.set(url, { at: Date.now(), body });
  if (cache.size > 50) cache.delete(cache.keys().next().value!);
  return body;
}
