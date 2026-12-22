// Normalizadores: portan 1:1 las columnas [Auto] del Excel (AL, AM, AN, AO)
// y agregan limpieza de prioridad, fechas, meses, variante y estado LinkedIn.
import type { Country, LinkedinStatus, Priority, Segment, StageKey, Variant } from "./catalog";

const lower = (s: string) => s.toLowerCase();
const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** Port de Contactos!AL (Etapa limpia). Reclasifica "3 · Primer mensaje enviado" → Contactado. */
export function normalizeStage(raw: unknown): StageKey {
  const h = str(raw);
  const l = lower(h);
  if (h === "") return "sin_etapa";
  if (h[0] === "9" || l.startsWith("no objetivo")) return "no_prospecto";
  if (h[0] === "8") return "perdido";
  if (h[0] === "7") return "ganado";
  if (h[0] === "6") return "presupuesto";
  if (h[0] === "5") return "reunion";
  if (h[0] === "4") return "interes";
  if (h.startsWith("3 · Primer mensaje") || l.startsWith("primer mensaje")) return "contactado";
  if (h[0] === "3" || l.startsWith("respondió") || l === "frío" || l.startsWith("contacto de red"))
    return "respondio_frio";
  if (h[0] === "2") return "seguimiento";
  if (h.startsWith("1 · Prospecto")) return "sin_etapa";
  if (h[0] === "1") return "contactado";
  if (l === "solicitud enviada") return "solicitud_enviada";
  // Etiquetas del propio CRM (p. ej. un Excel exportado): "0 · Solicitud enviada", "0 · Sin etapa / Por contactar"
  if (h[0] === "0") return l.includes("solicitud") ? "solicitud_enviada" : "sin_etapa";
  return "contactado";
}

/** Port de Contactos!AM (Segmento limpio). */
export function normalizeSegment(raw: unknown): Segment {
  const d = lower(str(raw));
  if (d === "" || d === "sin dato" || d === "por confirmar") return "Sin dato";
  if (d.includes("desarrollad")) return "Desarrolladora";
  if (d.includes("construct")) return "Constructora";
  if (d.includes("retail")) return "Retail";
  if (d.includes("estudio")) return "Estudio";
  if (d.includes("ingenier")) return "Ingeniería";
  if (d.includes("empresa grande")) return "Empresa grande";
  if (d.includes("aliado")) return "Aliado";
  if (d.includes("inmobiliaria")) return "Desarrolladora";
  return "Otros";
}

/** Abreviaturas y códigos frecuentes (sin acentos, sin puntos). */
const COUNTRY_ALIASES: Record<string, Country> = {
  ar: "Argentina", arg: "Argentina",
  uy: "Uruguay", uru: "Uruguay", ury: "Uruguay",
  us: "Estados Unidos", usa: "Estados Unidos", eeuu: "Estados Unidos", eua: "Estados Unidos", "united states": "Estados Unidos",
  cl: "Chile", chi: "Chile",
  es: "España", esp: "España", espana: "España", spain: "España",
  py: "Paraguay", par: "Paraguay",
  mx: "México", mex: "México", mexico: "México",
  pe: "Perú", per: "Perú", peru: "Perú",
  co: "Colombia", col: "Colombia",
  pa: "Panamá", pan: "Panamá", panama: "Panamá",
};

/** Port de Contactos!AN (País limpio) + abreviaturas. */
export function normalizeCountry(raw: unknown): Country {
  const e = str(raw);
  const l = lower(e);
  if (e === "" || l === "por confirmar" || l === "sin dato") return "Sin dato";
  if (l === "otros países" || l === "otros paises") return "Otros países";
  const alias = COUNTRY_ALIASES[l.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\./g, "").trim()];
  if (alias) return alias;
  if (e === "AR" || l.includes("argentina")) return "Argentina";
  for (const c of ["España", "Uruguay", "Estados Unidos", "Chile", "Paraguay", "México", "Perú", "Colombia", "Panamá"] as const) {
    if (l.includes(lower(c))) return c;
  }
  return "Otros países";
}

export function normalizePriority(raw: unknown): Priority | null {
  const p = lower(str(raw));
  if (!p || p === "—" || p === "-") return null;
  if (p.includes("caliente") || p.includes("🔥")) return "caliente";
  if (p === "a" || p === "alta") return "A";
  if (p === "b" || p === "media") return "B";
  if (p === "c" || p === "d" || p === "baja") return "C";
  return null;
}

export function normalizeVariant(raw: unknown): Variant | null {
  const v = lower(str(raw));
  if (!v) return null;
  if (v.startsWith("previo")) return "previo";
  // "TEST A", "test-b", "Test C · …" o solo la letra
  const m = v.match(/^(?:test\s*[-_]?\s*)?([abc])(?![a-z])/);
  return m ? (`test_${m[1]}` as Variant) : null;
}

export function normalizeLinkedin(raw: unknown): LinkedinStatus | null {
  const s = lower(str(raw));
  if (!s) return null;
  if (s.startsWith("solicitud")) return "solicitud_enviada";
  if (s.startsWith("invitación") || s.startsWith("invitacion")) return "invitacion_pendiente";
  if (s.startsWith("esperando")) return "esperando_aceptacion";
  if (s.startsWith("conexión") || s.startsWith("conexion") || s.includes("aceptada")) return "conexion_aceptada";
  if (s.startsWith("primer mensaje")) return "primer_mensaje_enviado";
  if (s.startsWith("seguimiento")) return "seguimiento_enviado";
  if (s.startsWith("respondi")) return "respondio";
  if (s.startsWith("cierre")) return "cierre_enviado";
  return null;
}

// ---------- Fechas ----------
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function validYMD(y: number, m: number, d: number) {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1;
}

/** Serial de Excel (sistema 1900) → 'YYYY-MM-DD'. */
function excelSerialToISO(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const ms = Math.round((Math.floor(serial) - 25569) * 86400000);
  const d = new Date(ms);
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Acepta serial, Date, 'dd/mm/yyyy', 'dd-mm-yy', 'yyyy-mm-dd'. Devuelve ISO o null. */
export function normalizeDate(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    return isNaN(raw.getTime()) ? null : iso(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }
  if (typeof raw === "number") return excelSerialToISO(raw);
  const s = str(raw);
  if (/^\d+(\.\d+)?$/.test(s)) return excelSerialToISO(Number(s));
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return validYMD(y, mo, d) ? iso(y, mo, d) : null;
  }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[\sT]+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (m) {
    const d = +m[1], mo = +m[2];
    let y = +m[3];
    if (y < 100) y += 2000;
    return validYMD(y, mo, d) ? iso(y, mo, d) : null;
  }
  return null;
}

const MONTHS_ES: Record<string, number> = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
};

/** Unifica mes a 'YYYY-MM'. Acepta 'YYYY-MM', serial, fecha, 'mm/yyyy', 'dic 2026'. */
export function normalizeMonth(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number" || raw instanceof Date) return normalizeDate(raw)?.slice(0, 7) ?? null;
  const s = str(raw);
  let m = s.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad(+m[2])}`;
  m = s.match(/^(\d{1,2})[-/](\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${pad(+m[1])}`;
  m = lower(s).match(/^([a-zá]{3})[a-zá]*\.?\s*(?:de\s*)?(\d{4})$/);
  if (m && MONTHS_ES[m[1]]) return `${m[2]}-${pad(MONTHS_ES[m[1]])}`;
  return normalizeDate(s)?.slice(0, 7) ?? null;
}

export function normalizeMoney(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = str(raw).replace(/[^\d,.-]/g, "");
  if (!s) return null;
  // "1.234,56" → 1234.56 ; "1,234.56" → 1234.56 ; "1.234" / "1.234.567" (miles con punto) → 1234 / 1234567
  const normalized = /,\d{1,2}$/.test(s)
    ? s.replace(/\./g, "").replace(",", ".")
    : /^-?\d{1,3}(\.\d{3})+$/.test(s)
      ? s.replace(/\./g, "")
      : s.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function normalizeInt(raw: unknown): number | null {
  const n = normalizeMoney(raw);
  return n == null ? null : Math.round(n);
}

/** Clave para detectar duplicados: sin acentos, minúsculas, sin puntuación. */
export function dedupeKey(s: string | null | undefined): string {
  return str(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/\b(s\.?a\.?|s\.?r\.?l\.?|s\.?l\.?|llc|inc|ltda)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Identificador del perfil en una URL de LinkedIn ("…/in/juan-perez-123/?trk=x" → "juan-perez-123"). */
export function linkedinSlug(url: string | null | undefined): string | null {
  const m = str(url).match(/linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) return null;
  let s = m[1];
  try {
    s = decodeURIComponent(s);
  } catch {
    /* URL mal codificada: se usa tal cual */
  }
  return s.toLowerCase() || null;
}

/** Extrae ID referido en textos tipo "Sí: ya existe como ID 816 (...)". */
export function referencedId(note: string | null | undefined): number | null {
  const m = str(note).match(/\bID\b[\s:#]*(\d+)/i);
  return m ? Number(m[1]) : null;
}
