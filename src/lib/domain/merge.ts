// Unir dos contactos duplicados: qué valor queda en cada campo.
// Regla general: nunca se pierde un dato. Si solo uno lo tiene, queda ese; si los dos tienen valores
// distintos, el usuario elige (con una sugerencia), y el valor que no queda se guarda en la nota de la unión.
import { isEmptyValue } from "../import/persist";

type Row = Record<string, unknown> & { id: number; updated_at?: string | null };
export type Side = "keep" | "drop";

/** Cómo se sugiere el valor cuando los dos contactos tienen uno distinto. */
type Rule = "keep" | "recent" | "max" | "min";

export const MERGE_FIELDS: { key: string; label: string; rule: Rule; raw?: string }[] = [
  { key: "full_name", label: "Nombre", rule: "keep" },
  { key: "company", label: "Empresa", rule: "keep" },
  { key: "stage_key", label: "Etapa", rule: "recent", raw: "stage_raw" },
  { key: "priority", label: "Prioridad", rule: "recent", raw: "priority_raw" },
  { key: "owner_id", label: "Responsable", rule: "recent" },
  { key: "next_action", label: "Próxima acción", rule: "recent" },
  { key: "next_action_date", label: "Prox. vto.", rule: "recent" },
  { key: "linkedin_status", label: "Estado LinkedIn", rule: "recent", raw: "linkedin_status_raw" },
  { key: "operational_status", label: "Estado operativo", rule: "recent" },
  { key: "message_variant", label: "Variante", rule: "keep" },
  { key: "segment", label: "Segmento", rule: "keep", raw: "segment_raw" },
  { key: "country", label: "País", rule: "keep", raw: "country_raw" },
  { key: "linkedin_url", label: "URL LinkedIn", rule: "keep" },
  { key: "contact_info", label: "Contacto (mail / tel)", rule: "keep" },
  { key: "source", label: "Fuente", rule: "keep" },
  { key: "last_message_date", label: "Fecha último mensaje", rule: "max" },
  { key: "last_activity_month", label: "Mes última actividad", rule: "max" },
  { key: "last_writer", label: "Último en escribir", rule: "recent" },
  { key: "last_linkedin_message", label: "Último mensaje LinkedIn", rule: "recent" },
  { key: "suggested_message", label: "Mensaje sugerido", rule: "recent" },
  { key: "followups_done", label: "Seguimientos realizados", rule: "max" },
  { key: "followup_type", label: "Tipo de seguimiento", rule: "recent" },
  { key: "last_review_date", label: "Fecha última revisión", rule: "max" },
  { key: "last_dem", label: "Último DEM", rule: "recent" },
  { key: "dem_sent_date", label: "Fecha envío DEM", rule: "max" },
  { key: "meeting_date", label: "Fecha reunión", rule: "recent", raw: "meeting_time" },
  { key: "quote_sent_date", label: "Fecha presupuesto", rule: "recent" },
  { key: "quote_followup_date", label: "Seguimiento presupuesto", rule: "recent" },
  { key: "amount_quoted_usd", label: "Presupuestado USD", rule: "max" },
  { key: "amount_contracted_usd", label: "Contratado USD", rule: "max" },
  { key: "amount_invoiced_usd", label: "Facturado USD", rule: "max" },
  { key: "loss_reason", label: "Motivo pérdida", rule: "recent" },
  { key: "data_quality_note", label: "Control de datos", rule: "keep" },
  { key: "created_on", label: "Fecha (carga)", rule: "min" },
];

export type MergeRow = {
  key: string;
  label: string;
  keep: unknown;
  drop: unknown;
  /** same: iguales o ambos vacíos · fill: solo el duplicado tiene dato · conflict: valores distintos */
  status: "same" | "fill" | "conflict";
  pick: Side;
};

/** Sin mayúsculas, acentos ni espacios de más: "Ana Pérez" = "ana  perez". */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function same(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == b;
  if (typeof a === "string" && typeof b === "string") return fold(a) === fold(b);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return a === b;
}

const cmp = (a: unknown, b: unknown) => (typeof a === "number" || typeof b === "number" ? Number(a) - Number(b) : String(a).localeCompare(String(b)));

function suggest(rule: Rule, keep: Row, drop: Row, k: unknown, d: unknown): Side {
  switch (rule) {
    case "max": return cmp(d, k) > 0 ? "drop" : "keep";
    case "min": return cmp(d, k) < 0 ? "drop" : "keep";
    case "recent": return String(drop.updated_at ?? "") > String(keep.updated_at ?? "") ? "drop" : "keep";
    default: return "keep";
  }
}

/** Cuál conviene conservar: al que el otro apunta como "duplicado de", o el más antiguo (menor ID). */
export function defaultKeep(a: Row, b: Row): [Row, Row] {
  if (a.duplicate_of === b.id) return [b, a];
  if (b.duplicate_of === a.id) return [a, b];
  return a.id <= b.id ? [a, b] : [b, a];
}

export function planMerge(
  keep: Row,
  drop: Row,
  picks: Record<string, Side> = {},
  fmt: (key: string, v: unknown) => string = (_k, v) => String(v),
) {
  const rows: MergeRow[] = MERGE_FIELDS.map(({ key, label, rule }) => {
    const k = keep[key], d = drop[key];
    const ke = isEmptyValue(key, k), de = isEmptyValue(key, d);
    if (de || same(k, d)) return { key, label, keep: k, drop: d, status: "same", pick: "keep" };
    if (ke) return { key, label, keep: k, drop: d, status: "fill", pick: "drop" };
    return { key, label, keep: k, drop: d, status: "conflict", pick: picks[key] ?? suggest(rule, keep, drop, k, d) };
  });

  const patch: Record<string, unknown> = {};
  const lost: string[] = [];
  for (const r of rows) {
    if (r.pick !== "drop") {
      if (r.status === "conflict") lost.push(`${r.label}: ${fmt(r.key, r.drop)} (ID ${drop.id})`);
      continue;
    }
    patch[r.key] = r.drop;
    const raw = MERGE_FIELDS.find((f) => f.key === r.key)?.raw;
    if (raw) patch[raw] = drop[raw] ?? null;
    if (r.key === "created_on") patch.created_by = drop.created_by ?? null;
    if (r.status === "conflict") lost.push(`${r.label}: ${fmt(r.key, r.keep)} (ID ${keep.id})`);
  }

  // Marca de duplicado: se conserva solo si alguno apunta a un TERCER contacto.
  const pair = [keep.id, drop.id];
  const third = [keep, drop].find((c) => c.duplicate_of != null && !pair.includes(Number(c.duplicate_of)));
  const dup = third
    ? { duplicate_flag: true, duplicate_of: third.duplicate_of, duplicate_note: third.duplicate_note ?? null }
    : { duplicate_flag: false, duplicate_of: null, duplicate_note: null };
  for (const [k, v] of Object.entries(dup)) if (keep[k] !== v && !(keep[k] == null && v == null)) patch[k] = v;

  const note = lost.length ? `Valores que no quedaron:\n${lost.map((l) => `• ${l}`).join("\n")}` : null;
  return { rows, patch, note, conflicts: rows.filter((r) => r.status === "conflict").length, fills: rows.filter((r) => r.status === "fill").length };
}
