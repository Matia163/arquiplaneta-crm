// Escribe un ImportReport en Supabase SIN PISAR datos existentes:
// - contacto nuevo → se crea;
// - contacto que ya existe → solo se completan los campos que en el CRM están vacíos;
// - notas originales: una por contacto, nunca se duplican;
// - control diario: los días ya registrados no se tocan.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dedupeKey, linkedinSlug } from "../domain/normalize";
import type { ContactRow, ImportReport } from "./parse";

const CHUNK = 500;

export type PersistResult = {
  batchId: string;
  inserted: number;
  /** Contactos existentes a los que se les completó al menos un campo vacío */
  updated: number;
  /** Contactos existentes que ya tenían todo: no se modificaron */
  unchanged: number;
  fieldsFilled: number;
  notesAdded: number;
  dailyLogs: number;
  dailyLogsSkipped: number;
  unknownOwners: string[];
};

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Columnas que el import puede escribir (sin id, nombre, etapa ni duplicate_of: esos tienen reglas propias). */
export const FILLABLE = [
  "company", "segment", "segment_raw", "country", "country_raw", "owner_id", "priority", "priority_raw", "stage_raw",
  "message_variant", "linkedin_status", "linkedin_status_raw", "linkedin_url", "operational_status", "next_action",
  "next_action_date", "last_message_date", "last_activity_month", "last_writer", "contact_info", "suggested_message",
  "last_linkedin_message", "source", "last_review_date", "followups_done", "followup_type", "last_dem", "dem_sent_date",
  "meeting_date", "quote_sent_date", "quote_followup_date", "amount_quoted_usd", "amount_contracted_usd",
  "amount_invoiced_usd", "loss_reason", "data_quality_note", "duplicate_flag", "duplicate_note", "created_on",
] as const;
type Fillable = (typeof FILLABLE)[number];
export type DbContact = { id: number; full_name: string; stage_key: string; duplicate_of: number | null } & { [K in Fillable]: unknown };

/** "Vacío" en el CRM: sin valor, o el valor por defecto que significa "no hay dato". */
export function isEmptyValue(col: string, v: unknown): boolean {
  if (v == null || v === "") return true;
  if ((col === "segment" || col === "country") && v === "Sin dato") return true;
  if (col === "followups_done" && Number(v) === 0) return true;
  if (col === "duplicate_flag" && v === false) return true;
  return false;
}

/** Campos vacíos del existente que el archivo puede completar. Nunca devuelve un campo que ya tenía dato. */
export function fillBlanks(existing: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const col of FILLABLE) {
    const v = incoming[col];
    if (isEmptyValue(col, existing[col]) && !isEmptyValue(col, v)) patch[col] = v;
  }
  return patch;
}

const samePerson = (a: { full_name: string; linkedin_url?: unknown }, b: { full_name: string; linkedin_url?: unknown }) => {
  const sa = linkedinSlug(a.linkedin_url as string | null);
  const sb = linkedinSlug(b.linkedin_url as string | null);
  if (sa && sb) return sa === sb;
  return dedupeKey(a.full_name) === dedupeKey(b.full_name);
};

/**
 * Empareja cada fila del archivo con un contacto existente (si lo hay) y decide qué crear y qué completar.
 * - Mismo ID y misma persona → se completa.
 * - Sin ID válido, o ID ocupado por OTRA persona → se busca por perfil de LinkedIn o nombre+empresa; si no aparece, es nuevo.
 * - Los nuevos sin ID utilizable reciben uno por encima del mayor existente (nunca pisan a nadie).
 */
export function planImport(rows: ContactRow[], existing: DbContact[]) {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const bySlug = new Map<string, DbContact>();
  const byNameCompany = new Map<string, DbContact>();
  for (const e of existing) {
    const s = linkedinSlug(e.linkedin_url as string | null);
    if (s && !bySlug.has(s)) bySlug.set(s, e);
    if (e.company) {
      const k = `${dedupeKey(e.full_name)}|${dedupeKey(e.company as string)}`;
      if (!byNameCompany.has(k)) byNameCompany.set(k, e);
    }
  }
  const findOther = (c: ContactRow) => {
    const s = linkedinSlug(c.linkedin_url);
    if (s && bySlug.has(s)) return bySlug.get(s)!;
    if (c.company) return byNameCompany.get(`${dedupeKey(c.full_name)}|${dedupeKey(c.company)}`);
    return undefined;
  };

  const remap = new Map<number, number>(); // ID del archivo → ID final
  const finalIds: number[] = new Array(rows.length); // ID final de cada fila del archivo (mismo orden)
  const matched: { row: ContactRow; target: DbContact }[] = [];
  const fresh: { row: ContactRow; idx: number }[] = [];
  rows.forEach((c, idx) => {
    let target: DbContact | undefined;
    if (!c.id_generated && byId.has(c.id) && samePerson(c, byId.get(c.id)!)) target = byId.get(c.id);
    else target = findOther(c);
    if (target) {
      remap.set(c.id, target.id);
      finalIds[idx] = target.id;
      matched.push({ row: c, target });
    } else {
      // ID ocupado por otra persona → se trata como sin ID
      fresh.push({ row: !c.id_generated && byId.has(c.id) ? { ...c, id_generated: true } : c, idx });
    }
  });
  const assigned = assignIds(fresh.map((f) => f.row), existing.map((e) => e.id));
  fresh.forEach((f, i) => {
    remap.set(f.row.id, assigned[i].id);
    finalIds[f.idx] = assigned[i].id;
  });
  const fixDup = (id: number | null) => (id == null ? null : remap.get(id) ?? (byId.has(id) ? id : null));
  return {
    matched,
    // La referencia se traduce desde el ID original del archivo (assignIds ya la había movido: no traducir dos veces).
    inserts: assigned.map((c, i) => ({ ...c, duplicate_of: fixDup(fresh[i].row.duplicate_of) })),
    finalIds,
    fixDup,
  };
}

/**
 * Los IDs provisorios (filas sin ID válido o con ID repetido) se mueven por encima del mayor ID de la base y del archivo,
 * para que nunca pisen un contacto existente (ej. uno creado en la app después de exportar el Excel).
 * También corrige las referencias de duplicado que apuntaban al ID provisorio.
 */
export function assignIds(contacts: ContactRow[], existingIds: Iterable<number>): ContactRow[] {
  let next = 0;
  for (const id of existingIds) next = Math.max(next, id);
  for (const c of contacts) if (!c.id_generated) next = Math.max(next, c.id);
  const remap = new Map<number, number>();
  const out = contacts.map((c) => {
    if (!c.id_generated) return c;
    const id = ++next;
    remap.set(c.id, id);
    return { ...c, id };
  });
  return remap.size ? out.map((c) => (c.duplicate_of != null && remap.has(c.duplicate_of) ? { ...c, duplicate_of: remap.get(c.duplicate_of)! } : c)) : out;
}

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function persistImport(
  sb: SupabaseClient,
  report: ImportReport,
  meta: { fileName: string; importedBy?: string | null; onProgress?: (step: string, pct: number) => void },
): Promise<PersistResult> {
  const progress = meta.onProgress ?? (() => {});
  progress("Preparando", 2);
  const { data: members, error: mErr } = await sb.from("team_members").select("id,name,aliases,daily_request_goal");
  if (mErr) throw mErr;
  const ownerByName = new Map<string, string>();
  for (const m of members ?? []) {
    ownerByName.set(key(m.name), m.id);
    for (const a of m.aliases ?? []) ownerByName.set(key(a), m.id);
  }
  const unknownOwners = new Set<string>();
  const ownerId = (name: string | null) => {
    if (!name) return null;
    const id = ownerByName.get(key(name)) ?? ownerByName.get(key(name.split(/[\s/]/)[0]));
    if (!id) unknownOwners.add(name);
    return id ?? null;
  };

  progress("Leyendo contactos actuales", 5);
  const cols = ["id", "full_name", "stage_key", "duplicate_of", ...FILLABLE].join(",");
  const existing = await fetchAll<DbContact>((a, b) => sb.from("contacts").select(cols).order("id").range(a, b) as never);
  const plan = planImport(report.contacts, existing);

  const { data: batch, error: bErr } = await sb
    .from("import_batches")
    .insert({ file_name: meta.fileName, imported_by: meta.importedBy ?? null, rows_total: report.contacts.length, stats: report.stats, warnings: report.warnings.slice(0, 500) })
    .select("id")
    .single();
  if (bErr) throw bErr;

  const fileValues = (c: ContactRow): Record<string, unknown> => ({
    company: c.company, segment: c.segment, segment_raw: c.segment_raw, country: c.country, country_raw: c.country_raw,
    owner_id: ownerId(c.owner_name), priority: c.priority, priority_raw: c.priority_raw, stage_raw: c.stage_raw,
    message_variant: c.message_variant, linkedin_status: c.linkedin_status, linkedin_status_raw: c.linkedin_status_raw,
    linkedin_url: c.linkedin_url, operational_status: c.operational_status, next_action: c.next_action,
    next_action_date: c.next_action_date, last_message_date: c.last_message_date, last_activity_month: c.last_activity_month,
    last_writer: c.last_writer, contact_info: c.contact_info, suggested_message: c.suggested_message,
    last_linkedin_message: c.last_linkedin_message, source: c.source, last_review_date: c.last_review_date,
    followups_done: c.followups_done ?? 0, followup_type: c.followup_type, last_dem: c.last_dem, dem_sent_date: c.dem_sent_date,
    meeting_date: c.meeting_date, quote_sent_date: c.quote_sent_date, quote_followup_date: c.quote_followup_date,
    amount_quoted_usd: c.amount_quoted_usd, amount_contracted_usd: c.amount_contracted_usd, amount_invoiced_usd: c.amount_invoiced_usd,
    loss_reason: c.loss_reason, data_quality_note: c.data_quality_note, duplicate_flag: c.duplicate_flag, duplicate_note: c.duplicate_note,
    created_on: c.created_on,
  });

  // 1) Nuevos (sin duplicate_of: se vincula en el paso 3, cuando ya existen todos)
  for (let i = 0; i < plan.inserts.length; i += CHUNK) {
    progress(`Creando contactos nuevos ${i + 1}–${Math.min(i + CHUNK, plan.inserts.length)}`, 10 + Math.round((i / Math.max(plan.inserts.length, 1)) * 40));
    const rows = plan.inserts.slice(i, i + CHUNK).map((c) => ({ id: c.id, full_name: c.full_name, stage_key: c.stage_key, ...fileValues(c), import_batch_id: batch.id }));
    const { error } = await sb.from("contacts").insert(rows);
    if (error) throw new Error(`Contactos nuevos ${i + 1}-${i + rows.length}: ${error.message}`);
  }
  await sb.rpc("sync_contacts_id_seq");

  // 2) Existentes: solo campos vacíos. Si dos filas apuntan al mismo contacto, la segunda completa lo que quede vacío.
  progress("Completando datos vacíos de contactos existentes", 55);
  const working = new Map<number, Record<string, unknown>>();
  const patches = new Map<number, Record<string, unknown>>();
  for (const { row, target } of plan.matched) {
    const cur = working.get(target.id) ?? { ...target };
    const patch = fillBlanks(cur, fileValues(row));
    if (cur.duplicate_of == null) {
      const dup = plan.fixDup(row.duplicate_of);
      if (dup != null && dup !== target.id) patch.duplicate_of = dup;
    }
    Object.assign(cur, patch);
    working.set(target.id, cur);
    if (Object.keys(patch).length) patches.set(target.id, { ...(patches.get(target.id) ?? {}), ...patch });
  }
  let fieldsFilled = 0;
  const updates = [...patches.entries()];
  for (let i = 0; i < updates.length; i += 20) {
    progress(`Completando ${i + 1}–${Math.min(i + 20, updates.length)} de ${updates.length}`, 55 + Math.round((i / Math.max(updates.length, 1)) * 25));
    await Promise.all(
      updates.slice(i, i + 20).map(async ([id, patch]) => {
        fieldsFilled += Object.keys(patch).filter((k) => k !== "duplicate_of").length;
        const { error } = await sb.from("contacts").update(patch).eq("id", id);
        if (error) throw new Error(`Contacto ${id}: ${error.message}`);
      }),
    );
  }

  // 3) Vincular duplicados de los nuevos
  progress("Vinculando duplicados", 82);
  const dupLinks = plan.inserts.filter((c) => c.duplicate_of != null && c.duplicate_of !== c.id);
  for (let i = 0; i < dupLinks.length; i += 20) {
    await Promise.all(
      dupLinks.slice(i, i + 20).map(async (c) => {
        const { error } = await sb.from("contacts").update({ duplicate_of: c.duplicate_of }).eq("id", c.id);
        if (error) throw error;
      }),
    );
  }

  // 4) Notas originales: una por contacto, nunca se pisa ni se duplica.
  progress("Guardando notas originales", 88);
  const withNote = new Set(
    (await fetchAll<{ contact_id: number }>((a, b) => sb.from("contact_notes").select("contact_id").eq("kind", "import").range(a, b) as never)).map((r) => Number(r.contact_id)),
  );
  const notes: { contact_id: number; body: string; kind: "import" }[] = [];
  for (const [i, c] of report.contacts.entries()) {
    const id = plan.finalIds[i];
    if (!c.import_note || id == null || withNote.has(id)) continue;
    withNote.add(id);
    notes.push({ contact_id: id, body: c.import_note, kind: "import" });
  }
  for (let i = 0; i < notes.length; i += CHUNK) {
    const { error } = await sb.from("contact_notes").insert(notes.slice(i, i + CHUNK));
    if (error) throw error;
  }

  // 5) Control diario: los días que ya están registrados no se tocan.
  progress("Control diario", 95);
  const goals = new Map((members ?? []).map((m) => [m.id, m.daily_request_goal as number]));
  const logs = report.dailyLogs
    .map(({ member_name, ...l }) => ({ ...l, member_id: ownerId(member_name) }))
    .filter((l): l is typeof l & { member_id: string } => !!l.member_id);
  let dailyInserted = 0;
  if (logs.length) {
    const { data, error } = await sb
      .from("daily_logs")
      .upsert(logs.map((l) => ({ ...l, goal_snapshot: goals.get(l.member_id) ?? 0 })), { onConflict: "log_date,member_id", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    dailyInserted = data?.length ?? 0;
  }

  const result: PersistResult = {
    batchId: batch.id,
    inserted: plan.inserts.length,
    updated: patches.size,
    unchanged: new Set(plan.matched.map((m) => m.target.id)).size - patches.size,
    fieldsFilled,
    notesAdded: notes.length,
    dailyLogs: dailyInserted,
    dailyLogsSkipped: logs.length - dailyInserted,
    unknownOwners: [...unknownOwners],
  };
  await sb.from("import_batches").update({ rows_inserted: result.inserted, rows_updated: result.updated }).eq("id", batch.id);
  progress("Listo", 100);
  return result;
}
