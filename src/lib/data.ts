"use client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgendaStatus, LinkedinStatus, Priority, StageKey, Variant } from "./domain/catalog";
import { supabaseBrowser } from "./supabase/client";

export type Contact = {
  id: number;
  full_name: string;
  company: string | null;
  segment: string;
  segment_raw: string | null;
  country: string;
  country_raw: string | null;
  owner_id: string | null;
  owner_name: string | null;
  priority: Priority | null;
  stage_key: StageKey;
  stage_code: number;
  stage_label: string;
  stage_raw: string | null;
  message_variant: Variant | null;
  linkedin_status: LinkedinStatus | null;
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
  followups_done: number;
  followup_type: string | null;
  meeting_date: string | null;
  /** HH:MM:SS o null (reunión de día completo). Viene de contacts (no está en v_contacts). */
  meeting_time?: string | null;
  quote_sent_date: string | null;
  amount_quoted_usd: number | null;
  amount_contracted_usd: number | null;
  amount_invoiced_usd: number | null;
  loss_reason: string | null;
  data_quality_note: string | null;
  duplicate_flag: boolean;
  duplicate_note: string | null;
  duplicate_of: number | null;
  created_on: string | null;
  updated_at: string;
  agenda_status: AgendaStatus;
  urgency_rank: number;
  days_overdue: number;
  priority_rank: number;
  is_invite_check: boolean;
  is_response: boolean;
  is_opportunity: boolean;
  is_excluded: boolean;
};

export type ContactPatch = Partial<
  Pick<
    Contact,
    | "full_name" | "company" | "segment" | "country" | "owner_id" | "priority" | "stage_key" | "message_variant"
    | "linkedin_status" | "linkedin_url" | "operational_status" | "next_action" | "next_action_date"
    | "last_message_date" | "contact_info" | "followups_done" | "amount_quoted_usd" | "amount_contracted_usd"
    | "amount_invoiced_usd" | "loss_reason" | "duplicate_flag" | "duplicate_note" | "meeting_date" | "meeting_time" | "quote_sent_date"
  >
>;

export type TeamMember = {
  id: string;
  name: string;
  email: string | null;
  role: "admin" | "ceo" | "seller";
  daily_request_goal: number;
  active: boolean;
  aliases: string[];
};

const sb = () => supabaseBrowser();

function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

// ---------- Equipo / sesión ----------
export function useTeam() {
  return useQuery({
    queryKey: ["team"],
    queryFn: async () =>
      unwrap(await sb().from("team_members").select("id,name,email,role,daily_request_goal,active,aliases").order("name")) as TeamMember[],
    staleTime: 60_000,
  });
}

export function useTerritories() {
  return useQuery({
    queryKey: ["territories"],
    queryFn: async () => unwrap(await sb().from("member_territories").select("member_id,country")) as { member_id: string; country: string }[],
    staleTime: 60_000,
  });
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data } = await sb().auth.getUser();
      const [id, role] = await Promise.all([sb().rpc("current_member_id"), sb().rpc("current_member_role")]);
      return {
        email: data.user?.email ?? null,
        memberId: unwrap(id) as string | null,
        role: unwrap(role) as "admin" | "ceo" | "seller" | null,
        mustChangePassword: data.user?.user_metadata?.must_change_password === true,
        googleCalendar: !!data.user?.user_metadata?.google_ical_url,
      };
    },
    staleTime: 5 * 60_000,
  });
}

// ---------- Vistas agregadas ----------
export function useView<T = Record<string, unknown>>(view: string, opts: { single?: boolean } = {}) {
  return useQuery({
    queryKey: ["view", view],
    queryFn: async () => {
      const q = sb().from(view).select("*");
      return (opts.single ? unwrap(await q.single()) : unwrap(await q)) as T;
    },
  });
}

// ---------- Listas de contactos ----------
export type ContactFilters = {
  q?: string;
  stage?: string;
  owner?: string;
  country?: string;
  segment?: string;
  priority?: string;
  variant?: string;
  agenda?: string;
  duplicates?: boolean;
  /** Fecha de carga (created_on), AAAA-MM-DD inclusive */
  loaded_from?: string;
  loaded_to?: string;
  quality?:"no_stage" | "no_country" | "no_company" | "no_next_date" | "no_segment" | "no_owner";
};

const LIST_COLUMNS = "*";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters(q: any, f: ContactFilters) {
  if (f.q?.trim()) {
    const term = f.q.trim().replace(/[%,()]/g, " ");
    if (/^\d+$/.test(term)) q = q.or(`id.eq.${term},full_name.ilike.%${term}%`);
    else q = q.or(`full_name.ilike.%${term}%,company.ilike.%${term}%,next_action.ilike.%${term}%`);
  }
  if (f.stage) q = q.eq("stage_key", f.stage);
  if (f.owner === "none") q = q.is("owner_id", null);
  else if (f.owner) q = q.eq("owner_id", f.owner);
  if (f.country) q = q.eq("country", f.country);
  if (f.segment) q = q.eq("segment", f.segment);
  if (f.priority === "none") q = q.is("priority", null);
  else if (f.priority) q = q.eq("priority", f.priority);
  if (f.variant === "none") q = q.is("message_variant", null);
  else if (f.variant) q = q.eq("message_variant", f.variant);
  if (f.agenda) q = q.eq("agenda_status", f.agenda);
  if (f.duplicates) q = q.eq("duplicate_flag", true);
  if (f.loaded_from) q = q.gte("created_on", f.loaded_from);
  if (f.loaded_to) q = q.lte("created_on", f.loaded_to);
  switch (f.quality) {
    case "no_stage": q = q.eq("stage_key", "sin_etapa"); break;
    case "no_country": q = q.eq("country", "Sin dato"); break;
    case "no_company": q = q.or("company.is.null,company.eq."); break;
    case "no_next_date": q = q.is("next_action_date", null).lt("stage_code", 7); break;
    case "no_segment": q = q.eq("segment", "Sin dato"); break;
    case "no_owner": q = q.is("owner_id", null); break;
  }
  return q;
}

export function useContactsPage(filters: ContactFilters, page: number, pageSize: number, sort: { col: string; asc: boolean }) {
  return useQuery({
    queryKey: ["contacts", "page", filters, page, pageSize, sort],
    queryFn: async () => {
      let q = sb().from("v_contacts").select(LIST_COLUMNS, { count: "exact" });
      q = applyFilters(q, filters);
      q = q.order(sort.col, { ascending: sort.asc, nullsFirst: false }).order("id");
      const r = await q.range(page * pageSize, page * pageSize + pageSize - 1);
      if (r.error) throw new Error(r.error.message);
      return { rows: r.data as Contact[], total: r.count ?? 0 };
    },
    placeholderData: keepPreviousData,
  });
}

/** Todos los contactos que cumplen los filtros (para exportar), con sus notas. */
export async function fetchContactsForExport(filters: ContactFilters, sort: { col: string; asc: boolean }) {
  const PAGE = 1000;
  const page = (from: number) =>
    applyFilters(sb().from("v_contacts").select(LIST_COLUMNS, from === 0 ? { count: "exact" } : undefined), filters)
      .order(sort.col, { ascending: sort.asc, nullsFirst: false })
      .order("id")
      .range(from, from + PAGE - 1);
  // Primera página con el total; el resto en paralelo.
  const first = await page(0);
  if (first.error) throw new Error(first.error.message);
  const total: number = first.count ?? first.data.length;
  const rest = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE) - 1 }, (_, i) => page((i + 1) * PAGE)),
  );
  const contacts: Contact[] = [...first.data];
  for (const r of rest) {
    if (r.error) throw new Error(r.error.message);
    contacts.push(...r.data);
  }

  // Notas: ids en tandas de 200, de a 4 tandas en paralelo.
  const ids = contacts.map((c) => c.id);
  const chunks = Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200));
  const notesOf = async (chunk: number[]) => {
    const out: ExportNote[] = [];
    for (let from = 0; ; from += PAGE) {
      const r = await sb()
        .from("contact_notes")
        .select("contact_id,body,kind,created_at,author_id")
        .in("contact_id", chunk)
        .order("created_at")
        .order("id")
        .range(from, from + PAGE - 1);
      if (r.error) throw new Error(r.error.message);
      out.push(...(r.data as ExportNote[]));
      if (r.data.length < PAGE) return out;
    }
  };
  const notes: ExportNote[] = [];
  for (let i = 0; i < chunks.length; i += 4) {
    (await Promise.all(chunks.slice(i, i + 4).map(notesOf))).forEach((n) => notes.push(...n));
  }
  return { contacts, notes };
}
export type ExportNote = { contact_id: number; body: string; kind: string; created_at: string; author_id: string | null };

/** Lista para vistas operativas (Agenda, Seguimientos, Prioridades, Invitaciones). Trae todo, paginando de a 1000. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = any;
export function useContactList(key: string, build: (q: Q) => Q) {
  return useQuery({
    queryKey: ["contacts", "list", key],
    queryFn: async () => {
      const out: Contact[] = [];
      for (let from = 0; from < 20000; from += 1000) {
        const q = build(sb().from("v_contacts").select(LIST_COLUMNS));
        const r = await q.order("id").range(from, from + 999);
        if (r.error) throw new Error(r.error.message);
        out.push(...(r.data as Contact[]));
        if (r.data.length < 1000) break;
      }
      return out;
    },
  });
}

export function useContact(id: number | null) {
  return useQuery({
    queryKey: ["contacts", "one", id],
    enabled: id != null,
    queryFn: async () => {
      const [c, t] = await Promise.all([
        sb().from("v_contacts").select("*").eq("id", id!).single(),
        sb().from("contacts").select("meeting_time").eq("id", id!).maybeSingle(),
      ]);
      // meeting_time puede no existir si todavía no se corrió la migración del calendario.
      return { ...(unwrap(c) as Contact), meeting_time: t.error ? null : (t.data?.meeting_time ?? null) };
    },
  });
}

export type Meeting = {
  id: number;
  full_name: string;
  company: string | null;
  meeting_date: string;
  meeting_time: string | null;
  owner_id: string | null;
  stage_key: StageKey;
  next_action: string | null;
  linkedin_url: string | null;
  contact_info: string | null;
};

export type GoogleEventDTO = {
  id: string; title: string; date: string; endDate: string; allDay: boolean;
  start?: number; end?: number; location?: string; description?: string;
};

/** Eventos del Google Calendar propio (si conectó su dirección secreta). */
export function useGoogleEvents(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["google-events", from, to],
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const r = await fetch(`/api/google-events?from=${from}&to=${to}`, { cache: "no-store" });
      const body = (await r.json().catch(() => ({}))) as { events?: GoogleEventDTO[]; error?: string; connected?: boolean };
      if (!r.ok) throw new Error(body.error ?? `Error ${r.status}`);
      return { events: body.events ?? [], error: body.error ?? null, connected: !!body.connected };
    },
  });
}

/** Guarda (o borra con null) la dirección secreta iCal de Google en los metadatos del usuario. */
export function useSetGoogleCalendar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (url: string | null) => {
      const r = await sb().auth.updateUser({ data: { google_ical_url: url } });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["google-events"] })]),
  });
}

/** Reuniones entre dos fechas (inclusive), opcionalmente de un responsable. */
export function useMeetings(from: string, to: string, owner?: string) {
  return useQuery({
    queryKey: ["contacts", "meetings", from, to, owner ?? ""],
    queryFn: async () => {
      let q = sb()
        .from("contacts")
        .select("id,full_name,company,meeting_date,meeting_time,owner_id,stage_key,next_action,linkedin_url,contact_info")
        .gte("meeting_date", from)
        .lte("meeting_date", to)
        .order("meeting_date")
        .order("meeting_time", { nullsFirst: true })
        .limit(2000);
      if (owner) q = q.eq("owner_id", owner);
      return unwrap(await q) as Meeting[];
    },
    placeholderData: keepPreviousData,
  });
}

export function usePossibleDuplicates(c: Contact | undefined) {
  return useQuery({
    queryKey: ["contacts", "dups", c?.id],
    enabled: !!c,
    queryFn: async () => {
      const ids = [c!.duplicate_of].filter(Boolean) as number[];
      const first = c!.full_name.split(/\s+/).slice(0, 2).join(" ").replace(/[%,()]/g, "");
      const ors = [`full_name.ilike.%${first}%`];
      if (c!.linkedin_url) ors.push(`linkedin_url.eq.${c!.linkedin_url.replace(/[,()]/g, "")}`);
      if (ids.length) ors.push(`id.in.(${ids.join(",")})`);
      const r = await sb()
        .from("v_contacts")
        .select("id,full_name,company,stage_label,owner_name")
        .or(ors.join(","))
        .neq("id", c!.id)
        .limit(8);
      return unwrap(r) as Pick<Contact, "id" | "full_name" | "company" | "stage_label" | "owner_name">[];
    },
  });
}

type Note = { id: number; body: string; kind: string; created_at: string; author_id: string | null };
type ContactEvent = { id: number; field: string; old_value: string | null; new_value: string | null; created_at: string; actor_id: string | null };

export function useNotes(contactId: number | null) {
  return useQuery({
    queryKey: ["notes", contactId],
    enabled: contactId != null,
    queryFn: async () => {
      const [n, e] = await Promise.all([
        sb().from("contact_notes").select("*").eq("contact_id", contactId!).order("created_at", { ascending: false }),
        sb().from("contact_events").select("*").eq("contact_id", contactId!).order("created_at", { ascending: false }).limit(50),
      ]);
      return { notes: unwrap(n) as Note[], events: unwrap(e) as ContactEvent[] };
    },
  });
}

// ---------- Mutaciones ----------
// Solo lo que depende de contactos (no equipo, sesión ni enlaces de IA).
const CONTACT_KEYS = ["contacts", "view", "notes", "daily"];
const invalidateContacts = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all(CONTACT_KEYS.map((k) => qc.invalidateQueries({ queryKey: [k] })));
export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch, note }: { id: number; patch: ContactPatch; note?: string }) => {
      const r = await sb().from("contacts").update(patch).eq("id", id).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("No tenés permiso para editar este contacto.");
      if (note?.trim()) {
        const me = unwrap(await sb().rpc("current_member_id")) as string | null;
        const n = await sb().from("contact_notes").insert({ contact_id: id, body: note.trim(), kind: "operativa", author_id: me });
        if (n.error) throw new Error(n.error.message);
      }
    },
    onSuccess: () => invalidateContacts(qc),
  });
}

export function useAddNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ contactId, body }: { contactId: number; body: string }) => {
      const me = unwrap(await sb().rpc("current_member_id")) as string | null;
      unwrap(await sb().from("contact_notes").insert({ contact_id: contactId, body, kind: "manual", author_id: me }));
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["notes", v.contactId] }),
  });
}

/** Une dos contactos en una sola transacción (función SQL merge_contacts). */
export function useMergeContacts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { keep: number; drop: number; patch: Record<string, unknown>; note: string | null }) => {
      const r = await sb().rpc("merge_contacts", { p_keep: v.keep, p_drop: v.drop, p_patch: v.patch, p_note: v.note });
      if (r.error) {
        if (/merge_contacts/.test(r.error.message) && /find|schema cache|not exist/i.test(r.error.message))
          throw new Error("Falta correr el SQL de la migración 20261222000010_merge_contacts.sql en Supabase.");
        throw new Error(r.error.message);
      }
      return r.data as { keep: number; dropped: number; notes_moved: number; events_moved: number; refs_updated: number };
    },
    onSuccess: () => invalidateContacts(qc),
  });
}

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: ContactPatch & { full_name: string }) =>
      (unwrap(await sb().from("contacts").insert(c).select("id").single()) as { id: number }).id,
    onSuccess: () => invalidateContacts(qc),
  });
}
