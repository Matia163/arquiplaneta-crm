// Escribe un ImportReport en Supabase: upsert por ID, notas sin duplicar, control diario.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContactRow, ImportReport } from "./parse";

const CHUNK = 500;

export type PersistResult = {
  batchId: string;
  inserted: number;
  updated: number;
  notesAdded: number;
  dailyLogs: number;
  unknownOwners: string[];
};

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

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

export async function persistImport(
  sb: SupabaseClient,
  report: ImportReport,
  meta: { fileName: string; importedBy?: string | null; onProgress?: (step: string, pct: number) => void },
): Promise<PersistResult> {
  const progress = meta.onProgress ?? (() => {});
  progress("Preparando", 2);
  const { data: members, error: mErr } = await sb.from("team_members").select("id,name,aliases");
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

  // IDs existentes → contar insertados vs actualizados
  const existing = new Set<number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("contacts").select("id").range(from, from + 999);
    if (error) throw error;
    data.forEach((r) => existing.add(Number(r.id)));
    if (data.length < 1000) break;
  }
  const contacts = assignIds(report.contacts, existing);

  const { data: batch, error: bErr } = await sb
    .from("import_batches")
    .insert({
      file_name: meta.fileName,
      imported_by: meta.importedBy ?? null,
      rows_total: contacts.length,
      stats: report.stats,
      warnings: report.warnings.slice(0, 500),
    })
    .select("id")
    .single();
  if (bErr) throw bErr;

  const ids = new Set(contacts.map((c) => c.id));
  const toDb = (c: ContactRow, withDupRef: boolean) => ({
    id: c.id,
    full_name: c.full_name,
    company: c.company,
    segment: c.segment,
    segment_raw: c.segment_raw,
    country: c.country,
    country_raw: c.country_raw,
    owner_id: ownerId(c.owner_name),
    priority: c.priority,
    priority_raw: c.priority_raw,
    stage_key: c.stage_key,
    stage_raw: c.stage_raw,
    message_variant: c.message_variant,
    linkedin_status: c.linkedin_status,
    linkedin_status_raw: c.linkedin_status_raw,
    linkedin_url: c.linkedin_url,
    operational_status: c.operational_status,
    next_action: c.next_action,
    next_action_date: c.next_action_date,
    last_message_date: c.last_message_date,
    last_activity_month: c.last_activity_month,
    last_writer: c.last_writer,
    contact_info: c.contact_info,
    suggested_message: c.suggested_message,
    last_linkedin_message: c.last_linkedin_message,
    source: c.source,
    last_review_date: c.last_review_date,
    followups_done: c.followups_done ?? 0,
    followup_type: c.followup_type,
    last_dem: c.last_dem,
    dem_sent_date: c.dem_sent_date,
    meeting_date: c.meeting_date,
    quote_sent_date: c.quote_sent_date,
    quote_followup_date: c.quote_followup_date,
    amount_quoted_usd: c.amount_quoted_usd,
    amount_contracted_usd: c.amount_contracted_usd,
    amount_invoiced_usd: c.amount_invoiced_usd,
    loss_reason: c.loss_reason,
    data_quality_note: c.data_quality_note,
    duplicate_flag: c.duplicate_flag,
    duplicate_note: c.duplicate_note,
    // 1ª pasada sin referencia (evita FK hacia filas aún no insertadas)
    duplicate_of: withDupRef && c.duplicate_of && ids.has(c.duplicate_of) && c.duplicate_of !== c.id ? c.duplicate_of : null,
    created_on: c.created_on,
    import_batch_id: batch.id,
  });

  for (let i = 0; i < contacts.length; i += CHUNK) {
    progress(`Guardando contactos ${i + 1}–${Math.min(i + CHUNK, contacts.length)}`, 5 + Math.round((i / contacts.length) * 70));
    const rows = contacts.slice(i, i + CHUNK).map((c) => toDb(c, false));
    const { error } = await sb.from("contacts").upsert(rows, { onConflict: "id" });
    if (error) throw new Error(`Contactos ${i + 1}-${i + rows.length}: ${error.message}`);
  }
  progress("Vinculando duplicados", 78);
  const dupRows = contacts.filter((c) => c.duplicate_of && ids.has(c.duplicate_of) && c.duplicate_of !== c.id);
  await Promise.all(
    dupRows.map(async (c) => {
      const { error } = await sb.from("contacts").update({ duplicate_of: c.duplicate_of }).eq("id", c.id);
      if (error) throw error;
    }),
  );
  await sb.rpc("sync_contacts_id_seq");
  progress("Guardando notas originales", 85);

  // Notas originales: una por contacto, nunca se pisa ni se duplica.
  const withNote = new Set<number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("contact_notes").select("contact_id").eq("kind", "import").range(from, from + 999);
    if (error) throw error;
    data.forEach((r) => withNote.add(Number(r.contact_id)));
    if (data.length < 1000) break;
  }
  const notes = contacts
    .filter((c) => c.import_note && !withNote.has(c.id))
    .map((c) => ({ contact_id: c.id, body: c.import_note!, kind: "import" as const }));
  for (let i = 0; i < notes.length; i += CHUNK) {
    const { error } = await sb.from("contact_notes").insert(notes.slice(i, i + CHUNK));
    if (error) throw error;
  }

  // Control diario
  progress("Control diario", 95);
  const logs = report.dailyLogs
    .map(({ member_name, ...l }) => ({ ...l, member_id: ownerId(member_name) }))
    .filter((l) => l.member_id);
  const goals = new Map<string, number>();
  if (logs.length) {
    const { data } = await sb.from("team_members").select("id,daily_request_goal");
    data?.forEach((m) => goals.set(m.id, m.daily_request_goal));
    const { error } = await sb
      .from("daily_logs")
      .upsert(
        logs.map((l) => ({ ...l, goal_snapshot: goals.get(l.member_id!) ?? 0 })),
        { onConflict: "log_date,member_id" },
      );
    if (error) throw error;
  }

  const inserted = contacts.filter((c) => !existing.has(c.id)).length;
  const updated = contacts.length - inserted;
  await sb.from("import_batches").update({ rows_inserted: inserted, rows_updated: updated }).eq("id", batch.id);
  progress("Listo", 100);

  return {
    batchId: batch.id,
    inserted,
    updated,
    notesAdded: notes.length,
    dailyLogs: logs.length,
    unknownOwners: [...unknownOwners],
  };
}
