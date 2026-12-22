// Parser del Excel/CSV de ARQUIPLANETA → filas normalizadas listas para upsert.
// Lee por NOMBRE de encabezado (tolera columnas reordenadas o faltantes).
import * as XLSX from "xlsx";
import { STAGES, type Country, type LinkedinStatus, type Priority, type Segment, type StageKey, type Variant } from "../domain/catalog";
import {
  dedupeKey,
  linkedinSlug,
  normalizeCountry,
  normalizeDate,
  normalizeInt,
  normalizeLinkedin,
  normalizeMoney,
  normalizeMonth,
  normalizePriority,
  normalizeSegment,
  normalizeStage,
  normalizeVariant,
  referencedId,
} from "../domain/normalize";

export type ContactRow = {
  id: number;
  /** El archivo no traía un ID válido/único: el ID es provisorio y se reasigna al guardar (nunca pisa uno existente). */
  id_generated: boolean;
  full_name: string;
  company: string | null;
  segment: Segment;
  segment_raw: string | null;
  country: Country;
  country_raw: string | null;
  owner_name: string | null;
  priority: Priority | null;
  priority_raw: string | null;
  stage_key: StageKey;
  stage_raw: string | null;
  message_variant: Variant | null;
  linkedin_status: LinkedinStatus | null;
  linkedin_status_raw: string | null;
  linkedin_url: string | null;
  operational_status: string | null;
  next_action: string | null;
  next_action_date: string | null;
  last_message_date: string | null;
  last_activity_month: string | null;
  last_writer: string | null;
  contact_info: string | null;
  suggested_message: string | null;
  last_linkedin_message: string | null;
  source: string | null;
  last_review_date: string | null;
  followups_done: number | null;
  followup_type: string | null;
  last_dem: string | null;
  dem_sent_date: string | null;
  meeting_date: string | null;
  quote_sent_date: string | null;
  quote_followup_date: string | null;
  amount_quoted_usd: number | null;
  amount_contracted_usd: number | null;
  amount_invoiced_usd: number | null;
  loss_reason: string | null;
  data_quality_note: string | null;
  duplicate_flag: boolean;
  duplicate_note: string | null;
  duplicate_of: number | null;
  created_on: string | null;
  /** Nota manual original (col "Notas"): se guarda en contact_notes, kind='import'. */
  import_note: string | null;
};

export type DailyLogRow = {
  log_date: string;
  member_name: string;
  new_requests: number;
  replies_handled: number;
  followups_sent: number;
  critical_pending: number;
  overtime_hours: number;
  notes: string | null;
};

export type ImportWarning = { row: number; field: string; value: string; message: string };

export type ImportReport = {
  contacts: ContactRow[];
  dailyLogs: DailyLogRow[];
  warnings: ImportWarning[];
  stats: {
    rows: number;
    skippedEmpty: number;
    stageReclassified: Record<string, number>;
    datesFromText: number;
    monthsNormalized: number;
    duplicatesFlagged: number;
    duplicatesDetected: number;
  };
};

/** Encabezado canónico → alias aceptados (comparación sin acentos, minúsculas, prefijo). */
const HEADERS: Record<string, string[]> = {
  id: ["id"],
  full_name: ["nombre"],
  company: ["empresa"],
  segment: ["segmento"],
  country: ["pais"],
  month: ["mes ultima actividad", "mes"],
  last_message_date: ["fecha ultimo msj", "fecha ultimo mensaje"],
  stage: ["etapa"],
  priority: ["prioridad"],
  next_action: ["proxima accion"],
  next_action_date: ["fecha proxima accion"],
  owner: ["responsable"],
  last_writer: ["ultimo en escribir"],
  contact_info: ["contacto"],
  suggested_message: ["mensaje sugerido"],
  last_linkedin_message: ["ultimo mensaje"],
  notes: ["notas"],
  source: ["fuente"],
  linkedin_status: ["estado linkedin"],
  last_review_date: ["fecha ultima revision"],
  operational_status: ["estado operativo"],
  duplicate: ["posible duplicado", "duplicado"],
  linkedin_url: ["url perfil", "url linkedin", "linkedin"],
  created_on: ["fecha alta"],
  followups_done: ["seguimientos realizados"],
  data_quality: ["control de datos"],
  variant: ["variante"],
  followup_type: ["tipo de seguimiento"],
  last_dem: ["ultimo dem"],
  dem_sent_date: ["fecha envio dem"],
  meeting_date: ["fecha reunion"],
  quote_sent_date: ["fecha presupuesto"],
  amount_quoted: ["importe presupuestado"],
  quote_followup_date: ["fecha seguimiento presupuesto"],
  amount_contracted: ["importe contratado"],
  amount_invoiced: ["facturacion real", "facturado"],
  loss_reason: ["motivo perdida"],
};

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function mapHeaders(headerRow: unknown[]): Record<string, number> {
  const out: Record<string, number> = {};
  const cells = headerRow.map((h) => norm(String(h ?? "")));
  // Orden: los alias más largos primero, para que "fecha proxima accion" no caiga en "proxima accion".
  const entries = Object.entries(HEADERS).flatMap(([k, aliases]) => aliases.map((a) => [k, a] as const));
  entries.sort((a, b) => b[1].length - a[1].length);
  const taken = new Set<number>();
  for (const [key, alias] of entries) {
    if (out[key] != null) continue;
    const idx = cells.findIndex((c, i) => !taken.has(i) && !c.includes("[auto]") && c.startsWith(alias));
    if (idx >= 0) {
      out[key] = idx;
      taken.add(idx);
    }
  }
  return out;
}

const text = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

function findSheet(wb: XLSX.WorkBook, names: string[]): XLSX.WorkSheet | null {
  const n = wb.SheetNames.find((s) => names.some((x) => norm(s) === norm(x)));
  return n ? wb.Sheets[n] : null;
}

/** CSV → texto: UTF-8 (con o sin BOM, como los de Google Sheets); si no es UTF-8 válido, Windows-1252 (Excel en español). */
function csvText(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseWorkbook(data: ArrayBuffer | Uint8Array, opts: { fileName?: string } = {}): ImportReport {
  const isCsv = opts.fileName?.toLowerCase().endsWith(".csv");
  const wb = isCsv
    ? XLSX.read(csvText(data), { type: "string", cellDates: false, raw: false })
    : XLSX.read(data, { type: "array", cellDates: false });
  const warnings: ImportWarning[] = [];
  const stats: ImportReport["stats"] = {
    rows: 0,
    skippedEmpty: 0,
    stageReclassified: {},
    datesFromText: 0,
    monthsNormalized: 0,
    duplicatesFlagged: 0,
    duplicatesDetected: 0,
  };

  const sheet = isCsv ? wb.Sheets[wb.SheetNames[0]] : findSheet(wb, ["Contactos"]) ?? wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const headerIdx = rows.findIndex((r) => r.some((c) => norm(String(c ?? "")) === "id"));
  if (headerIdx < 0) throw new Error("No se encontró la fila de encabezados (columna 'ID') en la hoja Contactos.");
  const H = mapHeaders(rows[headerIdx]);
  for (const req of ["id", "full_name"]) {
    if (H[req] == null) throw new Error(`Falta la columna obligatoria '${HEADERS[req][0]}'.`);
  }
  const get = (r: unknown[], k: string) => (H[k] == null ? null : r[H[k]]);

  const date = (r: unknown[], k: string, rowNum: number) => {
    const v = get(r, k);
    const d = normalizeDate(v);
    if (v != null && v !== "" && typeof v === "string" && d) stats.datesFromText++;
    if (v != null && v !== "" && !d) {
      warnings.push({ row: rowNum, field: k, value: String(v), message: "Fecha no reconocida; se deja vacía" });
    }
    return d;
  };

  const contacts: ContactRow[] = [];
  const seenIds = new Set<number>();
  let nextFreeId = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    const n = Number(get(r, "id"));
    if (Number.isInteger(n) && n > 0) nextFreeId = Math.max(nextFreeId, n);
  }

  rows.slice(headerIdx + 1).forEach((r, i) => {
    const rowNum = headerIdx + i + 2;
    const name = text(get(r, "full_name"));
    if (!name) {
      stats.skippedEmpty++;
      return;
    }
    stats.rows++;
    const rawId = get(r, "id");
    let id = rawId == null || String(rawId).trim() === "" ? Number.NaN : Number(rawId);
    const idGenerated = !Number.isInteger(id) || id <= 0 || seenIds.has(id);
    if (idGenerated) {
      id = ++nextFreeId;
      warnings.push({ row: rowNum, field: "id", value: String(rawId ?? ""), message: "ID vacío, inválido o repetido; se asigna uno nuevo al guardar" });
    }
    seenIds.add(id);

    const stageRaw = text(get(r, "stage"));
    const stage = normalizeStage(stageRaw);
    if (stageRaw && stageRaw !== STAGE_LABEL_FOR[stage]) {
      const k = `${stageRaw} → ${STAGE_LABEL_FOR[stage]}`;
      stats.stageReclassified[k] = (stats.stageReclassified[k] ?? 0) + 1;
    }

    const monthRaw = get(r, "month");
    const lastMsg = date(r, "last_message_date", rowNum);
    let month = normalizeMonth(monthRaw);
    if (monthRaw != null && monthRaw !== "" && month !== String(monthRaw).trim()) stats.monthsNormalized++;
    if (!month && lastMsg) month = lastMsg.slice(0, 7);

    const priorityRaw = text(get(r, "priority"));
    const priority = normalizePriority(priorityRaw);
    if (priorityRaw && !priority && priorityRaw !== "—") {
      warnings.push({ row: rowNum, field: "priority", value: priorityRaw, message: "Prioridad no reconocida" });
    }

    const dupNote = text(get(r, "duplicate"));
    if (dupNote) stats.duplicatesFlagged++;
    const lsRaw = text(get(r, "linkedin_status"));

    contacts.push({
      id,
      id_generated: idGenerated,
      full_name: name,
      company: text(get(r, "company")),
      segment: normalizeSegment(get(r, "segment")),
      segment_raw: text(get(r, "segment")),
      country: normalizeCountry(get(r, "country")),
      country_raw: text(get(r, "country")),
      owner_name: text(get(r, "owner")),
      priority,
      priority_raw: priorityRaw,
      stage_key: stage,
      stage_raw: stageRaw,
      message_variant: normalizeVariant(get(r, "variant")),
      linkedin_status: normalizeLinkedin(lsRaw),
      linkedin_status_raw: lsRaw,
      linkedin_url: text(get(r, "linkedin_url")),
      operational_status: text(get(r, "operational_status")),
      next_action: text(get(r, "next_action")),
      next_action_date: date(r, "next_action_date", rowNum),
      last_message_date: lastMsg,
      last_activity_month: month,
      last_writer: text(get(r, "last_writer")),
      contact_info: text(get(r, "contact_info")),
      suggested_message: text(get(r, "suggested_message")),
      last_linkedin_message: text(get(r, "last_linkedin_message")),
      source: text(get(r, "source")),
      last_review_date: date(r, "last_review_date", rowNum),
      followups_done: normalizeInt(get(r, "followups_done")),
      followup_type: text(get(r, "followup_type")),
      last_dem: text(get(r, "last_dem")),
      dem_sent_date: date(r, "dem_sent_date", rowNum),
      meeting_date: date(r, "meeting_date", rowNum),
      quote_sent_date: date(r, "quote_sent_date", rowNum),
      quote_followup_date: date(r, "quote_followup_date", rowNum),
      amount_quoted_usd: normalizeMoney(get(r, "amount_quoted")),
      amount_contracted_usd: normalizeMoney(get(r, "amount_contracted")),
      amount_invoiced_usd: normalizeMoney(get(r, "amount_invoiced")),
      loss_reason: text(get(r, "loss_reason")),
      data_quality_note: text(get(r, "data_quality")),
      duplicate_flag: !!dupNote,
      duplicate_note: dupNote,
      duplicate_of: referencedId(dupNote),
      created_on: date(r, "created_on", rowNum),
      import_note: text(get(r, "notes")),
    });
  });

  // Detección propia de duplicados: mismo nombre+empresa normalizados, o misma URL de LinkedIn.
  const byKey = new Map<string, number>();
  for (const c of contacts) {
    const keys = [
      c.company ? `nc:${dedupeKey(c.full_name)}|${dedupeKey(c.company)}` : null,
      linkedinSlug(c.linkedin_url) ? `url:${linkedinSlug(c.linkedin_url)}` : null,
    ].filter(Boolean) as string[];
    for (const k of keys) {
      const first = byKey.get(k);
      if (first == null) {
        byKey.set(k, c.id);
      } else if (first !== c.id && !c.duplicate_flag) {
        c.duplicate_flag = true;
        c.duplicate_of = first;
        c.duplicate_note = `Detectado al importar: coincide con ID ${first}`;
        stats.duplicatesDetected++;
      }
    }
  }

  return { contacts, dailyLogs: parseDailyLogs(wb, warnings), warnings, stats };
}

const STAGE_LABEL_FOR = Object.fromEntries(STAGES.map((s) => [s.key, s.label])) as Record<StageKey, string>;

function parseDailyLogs(wb: XLSX.WorkBook, warnings: ImportWarning[]): DailyLogRow[] {
  const sheet = findSheet(wb, ["Control diario"]);
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const h = rows.findIndex((r) => norm(String(r[0] ?? "")) === "fecha");
  if (h < 0) return [];
  const out: DailyLogRow[] = [];
  rows.slice(h + 1).forEach((r, i) => {
    const d = normalizeDate(r[0]);
    const who = text(r[1]);
    if (!d || !who) return;
    // Las solicitudes nuevas ahora se cuentan solas: se importa la fila aunque esa columna venga vacía,
    // pero se omite si no trae ningún dato.
    if (r.slice(2, 10).every((v) => v == null || v === "")) {
      warnings.push({ row: h + i + 2, field: "control_diario", value: who, message: "Fila sin datos; se omite" });
      return;
    }
    out.push({
      log_date: d,
      member_name: who,
      new_requests: normalizeInt(r[2]) ?? 0,
      replies_handled: normalizeInt(r[3]) ?? 0,
      followups_sent: normalizeInt(r[4]) ?? 0,
      critical_pending: normalizeInt(r[5]) ?? 0,
      overtime_hours: normalizeMoney(r[6]) ?? 0,
      notes: text(r[9]),
    });
  });
  return out;
}
