// Herramientas del conector de IA (MCP). Equivalentes a los comandos APL del protocolo comercial.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { INVITE_ACTION_RE } from "../domain/agenda";
import { applySearch } from "../domain/search";
import { LINKEDIN_LABEL, PRIORITY_LABEL, STAGE_BY_KEY, VARIANT_LABEL, type StageKey } from "../domain/catalog";
import { addDaysISO as addDays, addWorkdaysISO as addWorkdays } from "../domain/dates";
import {
  dedupeKey,
  linkedinSlug,
  normalizeCountry,
  normalizeDate,
  normalizeLinkedin,
  normalizePriority,
  normalizeSegment,
  normalizeStage,
  normalizeVariant,
} from "../domain/normalize";

export type ToolCtx = {
  sb: SupabaseClient;
  /** Quién trabaja. Con enlace de equipo puede ser null en herramientas de solo lectura. */
  member: { id: string; name: string } | null;
  today: string; // YYYY-MM-DD en America/Montevideo
};

const actor = (ctx: ToolCtx) => {
  if (!ctx.member) throw new Error("Falta indicar quién trabaja (hecho_por).");
  return ctx.member;
};

type Tool = {
  name: string;
  title: string;
  description: string;
  schema: z.ZodObject;
  readOnly?: boolean;
  run: (args: never, ctx: ToolCtx) => Promise<unknown>;
};

// ---------- utilidades ----------
function date(v: string | undefined | null, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const d = normalizeDate(v);
  if (!d) throw new Error(`${field}: fecha no reconocida "${v}". Usá AAAA-MM-DD o DD/MM/AAAA.`);
  return d;
}
function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

const SUMMARY_COLS =
  "id,full_name,company,segment,country,owner_name,priority,stage_key,stage_label,agenda_status,days_overdue,next_action,next_action_date,linkedin_status,message_variant,linkedin_url,duplicate_flag";

type Row = Record<string, unknown> & { id: number; stage_key: StageKey };
const summarize = (c: Row) => ({
  id: c.id,
  nombre: c.full_name,
  empresa: c.company,
  etapa: c.stage_label,
  prioridad: c.priority ? PRIORITY_LABEL[c.priority as keyof typeof PRIORITY_LABEL] : null,
  responsable: c.owner_name,
  pais: c.country,
  segmento: c.segment,
  proxima_accion: c.next_action,
  fecha_proxima_accion: c.next_action_date,
  estado_agenda: c.agenda_status,
  dias_atraso: c.days_overdue || undefined,
  estado_linkedin: c.linkedin_status ? LINKEDIN_LABEL[c.linkedin_status as keyof typeof LINKEDIN_LABEL] : null,
  variante: c.message_variant ? VARIANT_LABEL[c.message_variant as keyof typeof VARIANT_LABEL] : null,
  posible_duplicado: c.duplicate_flag || undefined,
});

type Member = { id: string; name: string; aliases: string[]; active: boolean; role: string; daily_request_goal: number };
const teamCache = new WeakMap<ToolCtx, Promise<Member[]>>();
function team(ctx: ToolCtx): Promise<Member[]> {
  const cached = teamCache.get(ctx);
  if (cached) return cached;
  const p = (async () =>
    unwrap(
      await ctx.sb.from("team_members").select("id,name,aliases,active,role,daily_request_goal").order("daily_request_goal", { ascending: false }),
    ) as Member[])();
  teamCache.set(ctx, p);
  return p;
}
/** Busca un integrante activo por nombre o alias (Flor, Matias…). */
export async function findMember(ctx: ToolCtx, name: string) {
  const k = dedupeKey(name);
  const t = (await team(ctx)).filter((x) => x.active);
  return { match: t.find((x) => dedupeKey(x.name) === k || x.aliases.some((a) => dedupeKey(a) === k)), options: t.map((x) => x.name) };
}
async function resolveOwner(ctx: ToolCtx, name: string | undefined | null): Promise<string | null | undefined> {
  if (name === undefined) return undefined;
  if (name === null || name === "") return null;
  const k = dedupeKey(name);
  const t = await team(ctx);
  const m = t.find((x) => dedupeKey(x.name) === k || x.aliases.some((a) => dedupeKey(a) === k));
  if (!m) throw new Error(`Responsable "${name}" no existe. Opciones: ${t.map((x) => x.name).join(", ")}.`);
  return m.id;
}
async function ownerForCountry(ctx: ToolCtx, country: string): Promise<string | null> {
  const r = await ctx.sb.from("member_territories").select("member_id").eq("country", country).limit(1);
  return r.data?.[0]?.member_id ?? null;
}
async function getContact(ctx: ToolCtx, id: number): Promise<Row> {
  const r = await ctx.sb.from("v_contacts").select("*").eq("id", id).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new Error(`No existe el contacto ID ${id}. Buscalo primero con buscar_contactos.`);
  return r.data as Row;
}
async function addNote(ctx: ToolCtx, contactId: number, body: string, kind: "manual" | "operativa" = "operativa") {
  if (!body.trim()) return;
  unwrap(await ctx.sb.from("contact_notes").insert({ contact_id: contactId, body: `[IA] ${body.trim()}`, kind, author_id: actor(ctx).id }));
}
async function update(ctx: ToolCtx, id: number, patch: Record<string, unknown>) {
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (Object.keys(clean).length) unwrap(await ctx.sb.from("contacts").update(clean).eq("id", id).select("id"));
}
async function teamNames(ctx: ToolCtx) {
  return new Map((await team(ctx)).map((m) => [m.id, m.name]));
}

// ---------- duplicados (una sola consulta liviana a contacts, sirve para 1 o 50 altas) ----------
type Cand = { id: number; full_name: string; company: string | null; linkedin_url: string | null; stage_key: StageKey; owner_id: string | null };
type DupInput = { nombre: string; empresa?: string | null; url_linkedin?: string | null };
const CAND_COLS = "id,full_name,company,linkedin_url,stage_key,owner_id";
const uniq = <T,>(xs: (T | null | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null))];

/** Patrón ilike por las 2 primeras palabras, tolerante a acentos: cada vocal o ñ es "_" (cualquier carácter). */
export function namePattern(name: string): string | null {
  const t = name.replace(/[%_,()*\\".:]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
  return t.length >= 2 ? `%${t.replace(/[aeiouáéíóúüñ]/gi, "_")}%` : null;
}
/** Misma persona: mismo perfil de LinkedIn, o mismo nombre y empresa compatible (vacía cuenta como compatible). */
export function isSameContact(a: DupInput, b: { full_name: string; company: string | null; linkedin_url: string | null }): boolean {
  const sa = linkedinSlug(a.url_linkedin);
  if (sa && sa === linkedinSlug(b.linkedin_url)) return true;
  const ca = dedupeKey(a.empresa);
  const cb = dedupeKey(b.company);
  return dedupeKey(a.nombre) === dedupeKey(b.full_name) && (!ca || !cb || ca === cb);
}
async function duplicateCandidates(ctx: ToolCtx, items: DupInput[]): Promise<Cand[]> {
  const ors = [
    ...uniq(items.map((i) => namePattern(i.nombre))).map((p) => `full_name.ilike.${p}`),
    ...uniq(items.map((i) => linkedinSlug(i.url_linkedin)?.replace(/[%,()*\\"]/g, "_"))).map((s) => `linkedin_url.ilike.%/in/${s}%`),
  ];
  if (!ors.length) return [];
  return unwrap(await ctx.sb.from("contacts").select(CAND_COLS).or(ors.join(",")).limit(5000)) as Cand[];
}
const describeCand = (d: Cand, names: Map<string, string>) => ({
  id: d.id,
  nombre: d.full_name,
  empresa: d.company,
  etapa: STAGE_BY_KEY[d.stage_key]?.label,
  responsable: d.owner_id ? names.get(d.owner_id) ?? null : null,
  url_linkedin: d.linkedin_url,
});

// Campos editables comunes (texto libre normalizado)
const editable = {
  etapa: z.string().optional().describe('Etapa, ej. "1 · Contactado", "4", "interés", "reunión agendada", "ganado"'),
  prioridad: z.string().optional().describe('"caliente", "A", "B" o "C"'),
  responsable: z.string().optional().describe("Nombre del responsable: Florencia, Matías o Rocío"),
  pais: z.string().optional(),
  segmento: z.string().optional().describe("Desarrolladora, Constructora, Estudio, Ingeniería, Empresa grande, Retail, Aliado…"),
  variante: z.string().optional().describe('"TEST A", "TEST B", "TEST C" o "Previo"'),
  estado_linkedin: z.string().optional().describe('ej. "Invitación pendiente", "Conexión aceptada", "Primer mensaje enviado", "Respondió"'),
  empresa: z.string().optional(),
  url_linkedin: z.string().optional(),
  contacto: z.string().optional().describe("Email o teléfono"),
  proxima_accion: z.string().optional(),
  fecha_proxima_accion: z.string().optional().describe("AAAA-MM-DD o DD/MM/AAAA"),
  monto_presupuestado_usd: z.number().min(0).optional(),
  monto_contratado_usd: z.number().min(0).optional(),
  monto_facturado_usd: z.number().min(0).optional(),
  motivo_perdida: z.string().optional(),
};
type Editable = { [K in keyof typeof editable]?: z.infer<(typeof editable)[K]> };

function stageFromText(v: string): StageKey {
  const t = v.trim().toLowerCase();
  const words: [RegExp, StageKey][] = [
    [/^(sin etapa|por contactar)/, "sin_etapa"],
    [/^solicitud/, "solicitud_enviada"],
    [/^contactad/, "contactado"],
    [/^seguimiento/, "seguimiento"],
    [/^(fr[ií]o|respondi)/, "respondio_frio"],
    [/^(inter[eé]s|en conversaci)/, "interes"],
    [/^reuni/, "reunion"],
    [/^presupuesto/, "presupuesto"],
    [/^ganad/, "ganado"],
    [/^(perdid|descartad)/, "perdido"],
    [/^no es prospecto/, "no_prospecto"],
  ];
  for (const [re, k] of words) if (re.test(t)) return k;
  if (/^\d$/.test(t)) {
    const byCode: Record<string, StageKey> = { "0": "sin_etapa", "1": "contactado", "2": "seguimiento", "3": "respondio_frio", "4": "interes", "5": "reunion", "6": "presupuesto", "7": "ganado", "8": "perdido", "9": "no_prospecto" };
    return byCode[t];
  }
  return normalizeStage(v);
}

async function editableToPatch(ctx: ToolCtx, a: Editable) {
  const p: Record<string, unknown> = {};
  if (a.etapa !== undefined) p.stage_key = stageFromText(a.etapa);
  if (a.prioridad !== undefined) p.priority = normalizePriority(a.prioridad);
  if (a.responsable !== undefined) p.owner_id = await resolveOwner(ctx, a.responsable);
  if (a.pais !== undefined) p.country = normalizeCountry(a.pais);
  if (a.segmento !== undefined) p.segment = normalizeSegment(a.segmento);
  if (a.variante !== undefined) p.message_variant = normalizeVariant(a.variante);
  if (a.estado_linkedin !== undefined) p.linkedin_status = normalizeLinkedin(a.estado_linkedin);
  if (a.empresa !== undefined) p.company = a.empresa || null;
  if (a.url_linkedin !== undefined) p.linkedin_url = a.url_linkedin || null;
  if (a.contacto !== undefined) p.contact_info = a.contacto || null;
  if (a.proxima_accion !== undefined) p.next_action = a.proxima_accion || null;
  if (a.fecha_proxima_accion !== undefined) p.next_action_date = date(a.fecha_proxima_accion, "fecha_proxima_accion");
  if (a.monto_presupuestado_usd !== undefined) p.amount_quoted_usd = a.monto_presupuestado_usd;
  if (a.monto_contratado_usd !== undefined) p.amount_contracted_usd = a.monto_contratado_usd;
  if (a.monto_facturado_usd !== undefined) p.amount_invoiced_usd = a.monto_facturado_usd;
  if (a.motivo_perdida !== undefined) p.loss_reason = a.motivo_perdida || null;
  return p;
}

type NewContact = Editable & { nombre: string; nota?: string; forzar?: boolean };

/** Fila lista para insertar con los defaults del protocolo (solicitud enviada, revisar aceptación en 3 días hábiles). */
async function newContactRow(ctx: ToolCtx, a: NewContact, territoryOwner: (country: string) => Promise<string | null> | string | null) {
  const patch = await editableToPatch(ctx, a);
  const country = (patch.country as string) ?? "Sin dato";
  const owner = patch.owner_id ?? (await territoryOwner(country)) ?? actor(ctx).id;
  return {
    full_name: a.nombre.trim(),
    stage_key: "solicitud_enviada",
    segment: "Sin dato",
    country: "Sin dato",
    source: "Conector IA",
    ...patch,
    owner_id: owner,
    next_action: patch.next_action ?? "Revisar aceptación; al aceptar, APL CONNECT",
    next_action_date: patch.next_action_date ?? addWorkdays(ctx.today, 3),
    linkedin_status: patch.linkedin_status ?? "invitacion_pendiente",
    duplicate_flag: !!a.forzar,
    duplicate_note: a.forzar ? "Creado con forzar=true pese a coincidencias" : null,
  };
}

const newContactFields = {
  nombre: z.string().min(2),
  ...editable,
  nota: z.string().optional().describe("Contexto del perfil: cargo, proyectos, por qué es prospecto"),
  forzar: z.boolean().optional().describe("Crear aunque haya posibles duplicados (solo si el usuario confirmó que es otra persona)"),
};

const MAX_LOTE = 50;

// ---------- herramientas ----------
export const TOOLS: Tool[] = [
  {
    name: "buscar_contactos",
    title: "Buscar contactos",
    description:
      "Busca contactos del CRM por nombre, empresa o texto de próxima acción, con filtros opcionales. Usala SIEMPRE antes de crear o modificar, para obtener el ID.",
    readOnly: true,
    schema: z.object({
      texto: z.string().optional().describe("Nombre, empresa, parte de la próxima acción, o un ID numérico"),
      etapa: z.string().optional(),
      responsable: z.string().optional(),
      pais: z.string().optional(),
      prioridad: z.string().optional(),
      estado_agenda: z.enum(["Vencida", "Hoy", "Próximos 7 días", "Programada", "Sin fecha", "Cerrado"]).optional(),
      limite: z.number().int().min(1).max(100).optional().describe("Default 20"),
    }),
    run: async (a: { texto?: string; etapa?: string; responsable?: string; pais?: string; prioridad?: string; estado_agenda?: string; limite?: number }, ctx) => {
      let q = ctx.sb.from("v_contacts").select(SUMMARY_COLS, { count: "exact" });
      const t = a.texto?.trim() ?? "";
      // Un ID exacto va directo; si no, búsqueda por palabras sin tildes ni orden (como en la app).
      q = /^\d+$/.test(t) ? q.eq("id", Number(t)) : applySearch(q, t);
      if (a.etapa) q = q.eq("stage_key", stageFromText(a.etapa));
      if (a.responsable) q = q.eq("owner_id", (await resolveOwner(ctx, a.responsable))!);
      if (a.pais) q = q.eq("country", normalizeCountry(a.pais));
      if (a.prioridad) q = q.eq("priority", normalizePriority(a.prioridad)!);
      if (a.estado_agenda) q = q.eq("agenda_status", a.estado_agenda);
      const r = await q.order("urgency_rank").order("priority_rank").limit(a.limite ?? 20);
      if (r.error) throw new Error(r.error.message);
      return { total: r.count, mostrando: r.data.length, contactos: (r.data as Row[]).map(summarize) };
    },
  },
  {
    name: "ver_contacto",
    title: "Ver ficha de contacto",
    description: "Devuelve la ficha completa de un contacto: datos, último mensaje de LinkedIn, notas e historial de cambios.",
    readOnly: true,
    schema: z.object({ id: z.number().int() }),
    run: async (a: { id: number }, ctx) => {
      const c = await getContact(ctx, a.id);
      const [notes, events] = await Promise.all([
        ctx.sb.from("contact_notes").select("body,kind,created_at").eq("contact_id", a.id).order("created_at", { ascending: false }).limit(15),
        ctx.sb.from("contact_events").select("field,old_value,new_value,created_at").eq("contact_id", a.id).order("created_at", { ascending: false }).limit(15),
      ]);
      return {
        ...summarize(c),
        contacto: c.contact_info,
        url_linkedin: c.linkedin_url,
        ultimo_mensaje_linkedin: c.last_linkedin_message,
        fecha_ultimo_mensaje: c.last_message_date,
        seguimientos_realizados: c.followups_done,
        estado_operativo: c.operational_status,
        fuente: c.source,
        pipeline_usd: { presupuestado: c.amount_quoted_usd, contratado: c.amount_contracted_usd, facturado: c.amount_invoiced_usd },
        nota_duplicado: c.duplicate_note,
        notas: notes.data,
        historial: events.data,
      };
    },
  },
  {
    name: "crear_contacto",
    title: "Crear contacto (APL PROSPECT)",
    description:
      "Da de alta un prospecto nuevo. Antes de crear verifica duplicados por nombre+empresa y URL de LinkedIn: si encuentra coincidencias NO crea y las devuelve (reintentá con forzar=true solo si es otra persona). Si no se indica responsable, se asigna por territorio del país o a quien usa el conector.",
    schema: z.object(newContactFields),
    run: async (a: NewContact, ctx) => {
      if (!a.forzar) {
        const [cands, names] = await Promise.all([duplicateCandidates(ctx, [a]), teamNames(ctx)]);
        const dups = cands.filter((c) => isSameContact(a, c));
        if (dups.length) {
          return { creado: false, motivo: "Posible duplicado: revisá si es la misma persona.", coincidencias: dups.map((d) => describeCand(d, names)) };
        }
      }
      const row = await newContactRow(ctx, a, (country) => ownerForCountry(ctx, country));
      const created = unwrap(await ctx.sb.from("contacts").insert(row).select("id").single()) as { id: number };
      if (a.nota) await addNote(ctx, created.id, a.nota, "manual");
      return { creado: true, contacto: summarize(await getContact(ctx, created.id)) };
    },
  },
  {
    name: "crear_contactos_lote",
    title: `Crear hasta ${MAX_LOTE} contactos de una vez (APL PROSPECT en lote)`,
    description:
      `Da de alta hasta ${MAX_LOTE} prospectos en una sola llamada (ej. desde una captura o lista de LinkedIn). Mismas reglas que crear_contacto: chequea duplicados contra el CRM y dentro del mismo lote; los posibles duplicados NO se crean y se devuelven con sus coincidencias (reintentá solo esos con forzar=true si el usuario confirma que son otras personas). Devuelve el resultado fila por fila. Para más de ${MAX_LOTE}, partí la lista en varias llamadas.`,
    schema: z.object({
      contactos: z.array(z.object(newContactFields)).min(1).max(MAX_LOTE),
    }),
    run: async (a: { contactos: NewContact[] }, ctx) => {
      actor(ctx);
      const items = a.contactos;
      const [candidates, terr, names] = await Promise.all([
        duplicateCandidates(ctx, items.filter((c) => !c.forzar)),
        ctx.sb.from("member_territories").select("member_id,country"),
        teamNames(ctx),
      ]);
      const territory = new Map<string, string>();
      for (const t of unwrap(terr) as { member_id: string; country: string }[]) if (!territory.has(t.country)) territory.set(t.country, t.member_id);

      type Result = { fila: number; nombre: string; estado: "creado" | "duplicado" | "error"; id?: number; coincidencias?: unknown[]; error?: string };
      const results: Result[] = [];
      const toInsert: { idx: number; row: Record<string, unknown>; nota?: string }[] = [];
      const seen: { item: NewContact; fila: number }[] = [];

      for (const [i, c] of items.entries()) {
        const fila = i + 1;
        try {
          if (!c.forzar) {
            const inCrm = candidates.filter((d) => isSameContact(c, d));
            const inBatch = seen.filter((s) => isSameContact(c, { full_name: s.item.nombre, company: s.item.empresa ?? null, linkedin_url: s.item.url_linkedin ?? null }));
            if (inCrm.length || inBatch.length) {
              results.push({
                fila,
                nombre: c.nombre,
                estado: "duplicado",
                coincidencias: [
                  ...inCrm.map((d) => describeCand(d, names)),
                  ...inBatch.map((s) => ({ en_este_lote: true, fila: s.fila, nombre: s.item.nombre })),
                ],
              });
              continue;
            }
          }
          const row = await newContactRow(ctx, c, (country) => territory.get(country) ?? null);
          toInsert.push({ idx: results.length, row, nota: c.nota });
          results.push({ fila, nombre: c.nombre, estado: "creado" });
          seen.push({ item: c, fila });
        } catch (e) {
          results.push({ fila, nombre: c.nombre, estado: "error", error: e instanceof Error ? e.message : String(e) });
        }
      }

      if (toInsert.length) {
        const created = unwrap(await ctx.sb.from("contacts").insert(toInsert.map((t) => t.row)).select("id")) as { id: number }[];
        toInsert.forEach((t, k) => (results[t.idx].id = created[k]?.id));
        const notes = toInsert
          .map((t) => ({ contact_id: results[t.idx].id, body: t.nota?.trim() ? `[IA] ${t.nota.trim()}` : "", kind: "manual", author_id: actor(ctx).id }))
          .filter((n) => n.contact_id && n.body);
        if (notes.length) unwrap(await ctx.sb.from("contact_notes").insert(notes).select("id"));
      }

      const count = (s: Result["estado"]) => results.filter((r) => r.estado === s).length;
      return {
        creados: count("creado"),
        duplicados: count("duplicado"),
        errores: count("error"),
        resultados: results,
        siguiente_paso: count("duplicado") ? "Mostrale al usuario los duplicados y preguntá si alguno es otra persona; esos se reintentan con forzar=true." : undefined,
      };
    },
  },
  {
    name: "actualizar_contacto",
    title: "Actualizar contacto",
    description:
      "Modifica campos de un contacto existente (etapa, prioridad, responsable, próxima acción y fecha, montos, etc.). Solo se cambian los campos enviados. Opcionalmente agrega una nota al historial.",
    schema: z.object({ id: z.number().int(), ...editable, nombre: z.string().optional(), nota: z.string().optional() }),
    run: async (a: Editable & { id: number; nombre?: string; nota?: string }, ctx) => {
      await getContact(ctx, a.id);
      const patch = await editableToPatch(ctx, a);
      if (a.nombre) patch.full_name = a.nombre;
      if (!Object.keys(patch).length && !a.nota) throw new Error("No se indicó ningún campo para cambiar.");
      await update(ctx, a.id, patch);
      if (a.nota) await addNote(ctx, a.id, a.nota);
      return { actualizado: true, contacto: summarize(await getContact(ctx, a.id)) };
    },
  },
  {
    name: "registrar_envio",
    title: "Registrar mensaje enviado (APL ENVIADO)",
    description:
      "Registra que se envió un mensaje por LinkedIn/email: primer mensaje, seguimiento o cierre. Actualiza etapa, estado LinkedIn, fecha de último mensaje, variante TEST A/B/C y agenda la próxima acción con la cadencia del protocolo (seguimientos a día hábil 5, 12 y 25; reactivación a 3 meses) salvo que se indique otra.",
    schema: z.object({
      id: z.number().int(),
      tipo: z.enum(["primer_mensaje", "seguimiento", "cierre"]),
      variante: z.string().optional().describe("Obligatoria en primer_mensaje: TEST A, TEST B o TEST C"),
      mensaje: z.string().optional().describe("Texto enviado (se guarda como último mensaje)"),
      tipo_seguimiento: z.string().optional().describe('ej. "SEG-1 · Banco de horas"'),
      fecha: z.string().optional().describe("Fecha real del envío; default hoy"),
      proxima_accion: z.string().optional(),
      fecha_proxima_accion: z.string().optional(),
    }),
    run: async (
      a: { id: number; tipo: "primer_mensaje" | "seguimiento" | "cierre"; variante?: string; mensaje?: string; tipo_seguimiento?: string; fecha?: string; proxima_accion?: string; fecha_proxima_accion?: string },
      ctx,
    ) => {
      const c = await getContact(ctx, a.id);
      const sent = date(a.fecha, "fecha") ?? ctx.today;
      const code = STAGE_BY_KEY[c.stage_key].code;
      const followups = Number(c.followups_done ?? 0);
      const patch: Record<string, unknown> = { last_message_date: sent };
      if (a.mensaje) patch.last_linkedin_message = `Tú: ${a.mensaje}`;
      let next: [string, string];
      if (a.tipo === "primer_mensaje") {
        const v = a.variante ? normalizeVariant(a.variante) : null;
        if (!v && !c.message_variant) throw new Error("Indicá la variante del primer mensaje (TEST A, B o C).");
        if (v) patch.message_variant = v;
        if (code < 1) patch.stage_key = "contactado";
        patch.linkedin_status = "primer_mensaje_enviado";
        next = ["APL FOLLOW UP: seguimiento día 5 hábil (1er seguimiento)", addWorkdays(sent, 5)];
      } else if (a.tipo === "seguimiento") {
        if (code <= 2) patch.stage_key = "seguimiento";
        patch.linkedin_status = "seguimiento_enviado";
        patch.followups_done = followups + 1;
        next = followups + 1 >= 2
          ? ["APL FOLLOW UP: cierre amable día 25 hábil", addWorkdays(sent, 13)]
          : ["APL FOLLOW UP: 2º seguimiento día 12 hábil", addWorkdays(sent, 7)];
      } else {
        patch.linkedin_status = "cierre_enviado";
        patch.followups_done = followups + 1;
        next = ["Reactivación a 3 meses (pregunta del trimestre)", addDays(sent, 91)];
      }
      if (a.tipo_seguimiento) patch.followup_type = a.tipo_seguimiento;
      patch.next_action = a.proxima_accion ?? next[0];
      patch.next_action_date = date(a.fecha_proxima_accion, "fecha_proxima_accion") ?? next[1];
      await update(ctx, a.id, patch);
      await addNote(ctx, a.id, `${a.tipo.replace("_", " ")} enviado ${sent}${a.variante ? ` (${a.variante})` : ""}${a.tipo_seguimiento ? ` · ${a.tipo_seguimiento}` : ""}`);
      return { registrado: true, contacto: summarize(await getContact(ctx, a.id)) };
    },
  },
  {
    name: "registrar_respuesta",
    title: "Registrar respuesta del prospecto (APL FOLLOW UP)",
    description:
      "Registra una respuesta recibida y mueve la etapa según el resultado: frio (gracias / ahora no / equipo propio), interes (pregunta, pide info, deja contacto), reunion (fecha confirmada), presupuesto (cotización enviada), ganado, perdido, no_prospecto (candidato laboral, proveedor, spam). Guarda el resumen en el historial.",
    schema: z.object({
      id: z.number().int(),
      resultado: z.enum(["frio", "interes", "reunion", "presupuesto", "ganado", "perdido", "no_prospecto"]),
      resumen: z.string().min(3).describe("Qué respondió y contexto relevante"),
      mensaje_recibido: z.string().optional(),
      prioridad: z.string().optional(),
      proxima_accion: z.string().optional(),
      fecha_proxima_accion: z.string().optional(),
      fecha_reunion: z.string().optional(),
      hora_reunion: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Hora en formato HH:MM (24 h)").optional().describe("Hora de la reunión, HH:MM (24 h, hora de Uruguay). Sin hora = todo el día."),
      monto_presupuestado_usd: z.number().min(0).optional(),
      monto_contratado_usd: z.number().min(0).optional(),
      motivo_perdida: z.string().optional(),
    }),
    run: async (
      a: { id: number; resultado: "frio" | "interes" | "reunion" | "presupuesto" | "ganado" | "perdido" | "no_prospecto"; resumen: string; mensaje_recibido?: string; prioridad?: string; proxima_accion?: string; fecha_proxima_accion?: string; fecha_reunion?: string; hora_reunion?: string; monto_presupuestado_usd?: number; monto_contratado_usd?: number; motivo_perdida?: string },
      ctx,
    ) => {
      const c = await getContact(ctx, a.id);
      const map: Record<typeof a.resultado, [StageKey, string, string | null]> = {
        frio: ["respondio_frio", "Reactivar con la pregunta del trimestre o pedir derivación", addDays(ctx.today, 91)],
        interes: ["interes", "Proponer llamada con 2 horarios en menos de 24 h", addWorkdays(ctx.today, 1)],
        reunion: ["reunion", "Preparar 3 preguntas y la propuesta de piloto", null],
        presupuesto: ["presupuesto", "Llamada de cierre a las 48 h", addWorkdays(ctx.today, 2)],
        ganado: ["ganado", "Pedir recomendación en LinkedIn y un referido", addWorkdays(ctx.today, 5)],
        perdido: ["perdido", "", null],
        no_prospecto: ["no_prospecto", "", null],
      };
      const [stage, defAction, defDate] = map[a.resultado];
      const meeting = date(a.fecha_reunion, "fecha_reunion");
      const patch: Record<string, unknown> = {
        stage_key: stage,
        linkedin_status: "respondio",
        last_message_date: ctx.today,
        next_action: a.proxima_accion ?? (defAction || null),
        next_action_date: date(a.fecha_proxima_accion, "fecha_proxima_accion") ?? (a.resultado === "reunion" ? meeting ?? addWorkdays(ctx.today, 1) : defDate),
      };
      if (a.mensaje_recibido) patch.last_linkedin_message = `${String(c.full_name).split(" ")[0]}: ${a.mensaje_recibido}`;
      if (a.prioridad) patch.priority = normalizePriority(a.prioridad);
      else if (a.resultado === "interes" || a.resultado === "reunion" || a.resultado === "presupuesto") patch.priority = "caliente";
      if (meeting) {
        patch.meeting_date = meeting;
        patch.meeting_time = a.hora_reunion ?? null;
      }
      if (a.resultado === "presupuesto") patch.quote_sent_date = ctx.today;
      if (a.monto_presupuestado_usd !== undefined) patch.amount_quoted_usd = a.monto_presupuestado_usd;
      if (a.monto_contratado_usd !== undefined) patch.amount_contracted_usd = a.monto_contratado_usd;
      if (a.motivo_perdida) patch.loss_reason = a.motivo_perdida;
      await update(ctx, a.id, patch);
      await addNote(ctx, a.id, `Respuesta (${a.resultado}): ${a.resumen}`);
      return { registrado: true, contacto: summarize(await getContact(ctx, a.id)) };
    },
  },
  {
    name: "marcar_conexion_aceptada",
    title: "Conexiones aceptadas (APL CONNECT)",
    description:
      "Marca uno o varios contactos como 'Conexión aceptada' en LinkedIn y agenda para hoy el envío del primer mensaje. Acepta IDs o nombres (de una captura/lista de conexiones); los nombres se cruzan con el CRM y se informan los no encontrados o ambiguos.",
    schema: z.object({
      ids: z.array(z.number().int()).max(200).optional(),
      nombres: z.array(z.string()).max(200).optional(),
    }),
    // Consultas fijas, sin importar cuántos nombres: 1 búsqueda + 1 lectura + 2 updates + 1 insert de notas + 1 lectura final.
    run: async (a: { ids?: number[]; nombres?: string[] }, ctx) => {
      const author = actor(ctx).id;
      const ids = new Set(a.ids ?? []);
      const ambiguos: { nombre: string; opciones: unknown[] }[] = [];
      const noEncontrados: string[] = [];
      const nombres = uniq((a.nombres ?? []).map((n) => n.trim() || null));
      if (nombres.length) {
        const firsts = uniq(nombres.map((n) => namePattern(n.split(/\s+/)[0])));
        const open = firsts.length
          ? ((unwrap(await ctx.sb.from("contacts").select(CAND_COLS).or(firsts.map((p) => `full_name.ilike.${p}`).join(",")).limit(5000)) as Cand[])
              .filter((c) => STAGE_BY_KEY[c.stage_key].code < 7))
          : [];
        const names = await teamNames(ctx);
        for (const n of nombres) {
          const k = dedupeKey(n);
          const exact = open.filter((c) => dedupeKey(c.full_name) === k);
          const loose = exact.length ? exact : open.filter((c) => { const ck = dedupeKey(c.full_name); return !!k && (ck.startsWith(k) || k.startsWith(ck)); });
          if (loose.length === 1) ids.add(loose[0].id);
          else if (loose.length > 1) ambiguos.push({ nombre: n, opciones: loose.slice(0, 10).map((d) => describeCand(d, names)) });
          else noEncontrados.push(n);
        }
      }
      if (!ids.size) return { actualizados: [], ya_estaban_en_conversacion: [], ambiguos, no_encontrados: noEncontrados };

      const current = unwrap(await ctx.sb.from("contacts").select("id,stage_key,next_action").in("id", [...ids])) as { id: number; stage_key: StageKey; next_action: string | null }[];
      for (const id of ids) if (!current.some((c) => c.id === id)) noEncontrados.push(`ID ${id}`);
      const code = (c: (typeof current)[number]) => STAGE_BY_KEY[c.stage_key].code;
      const advanced = current.filter((c) => code(c) >= 1 && !INVITE_ACTION_RE.test(c.next_action ?? ""));
      const toAccept = current.filter((c) => !advanced.includes(c));
      const patch = { linkedin_status: "conexion_aceptada", next_action: "APL CONNECT · enviar primer mensaje", next_action_date: ctx.today };
      const stage0 = toAccept.filter((c) => code(c) === 0).map((c) => c.id);
      const rest = toAccept.filter((c) => code(c) !== 0).map((c) => c.id);
      await Promise.all([
        stage0.length ? ctx.sb.from("contacts").update({ ...patch, stage_key: "sin_etapa" }).in("id", stage0).select("id").then(unwrap) : null,
        rest.length ? ctx.sb.from("contacts").update(patch).in("id", rest).select("id").then(unwrap) : null,
      ]);
      if (toAccept.length) {
        unwrap(await ctx.sb.from("contact_notes").insert(toAccept.map((c) => ({ contact_id: c.id, body: "[IA] Invitación de LinkedIn aceptada (APL CONNECT)", kind: "operativa", author_id: author }))).select("id"));
      }
      const shown = unwrap(await ctx.sb.from("v_contacts").select(SUMMARY_COLS).in("id", current.map((c) => c.id))) as Row[];
      const byId = new Map(shown.map((c) => [c.id, summarize(c)]));
      return {
        actualizados: toAccept.map((c) => byId.get(c.id)),
        ya_estaban_en_conversacion: advanced.map((c) => byId.get(c.id)),
        ambiguos,
        no_encontrados: noEncontrados,
      };
    },
  },
  {
    name: "ver_agenda",
    title: "Agenda del día (APL AGENDA)",
    description:
      "Acciones vencidas y para hoy, ordenadas por prioridad (🔥 → A → B → C) y fecha más antigua, sin verificaciones de invitación. Opcionalmente incluye próximos 7 días o las invitaciones pendientes.",
    readOnly: true,
    schema: z.object({
      responsable: z.string().optional().describe("Default: quien usa el conector. 'todos' para el equipo"),
      incluir: z.enum(["vencidas_y_hoy", "proximos_7_dias", "invitaciones"]).optional(),
      limite: z.number().int().min(1).max(200).optional(),
    }),
    run: async (a: { responsable?: string; incluir?: string; limite?: number }, ctx) => {
      let q = ctx.sb.from("v_contacts").select(SUMMARY_COLS, { count: "exact" });
      const who = a.responsable?.toLowerCase() === "todos" ? null : a.responsable ? await resolveOwner(ctx, a.responsable) : ctx.member?.id ?? null;
      if (who) q = q.eq("owner_id", who);
      if (a.incluir === "invitaciones") q = q.eq("is_invite_check", true).in("agenda_status", ["Vencida", "Hoy"]);
      else if (a.incluir === "proximos_7_dias") q = q.eq("is_invite_check", false).eq("agenda_status", "Próximos 7 días");
      else q = q.eq("is_invite_check", false).in("agenda_status", ["Vencida", "Hoy"]);
      const r = await q.order("priority_rank").order("next_action_date").limit(a.limite ?? 50);
      if (r.error) throw new Error(r.error.message);
      return { fecha: ctx.today, responsable: who ? (await team(ctx)).find((t) => t.id === who)?.name : "Todo el equipo", total: r.count, acciones: (r.data as Row[]).map(summarize) };
    },
  },
  {
    name: "ver_equipo",
    title: "Ver equipo",
    description: "Integrantes del equipo comercial con su rol, meta diaria de solicitudes y países asignados, más la meta diaria del equipo. Usala para saber a quién preguntar quién está trabajando o a quién asignar un contacto.",
    readOnly: true,
    schema: z.object({}),
    run: async (_a: Record<string, never>, ctx) => {
      const [members, terr, goal] = await Promise.all([
        team(ctx),
        ctx.sb.from("member_territories").select("member_id,country"),
        ctx.sb.from("settings").select("value").eq("key", "team_daily_goal").maybeSingle(),
      ]);
      const t = unwrap(terr) as { member_id: string; country: string }[];
      return {
        trabajando_ahora: ctx.member?.name ?? "Sin indicar (enlace de equipo: preguntá quién está trabajando)",
        meta_diaria_equipo: Number(goal.data?.value ?? 80),
        integrantes: members
          .filter((m) => m.active)
          .map((m) => ({
            nombre: m.name,
            alias: m.aliases,
            rol: m.role,
            meta_diaria_solicitudes: m.daily_request_goal,
            paises: t.filter((x) => x.member_id === m.id).map((x) => x.country),
          })),
      };
    },
  },
  {
    name: "ver_metricas",
    title: "Métricas (APL ANALYTICS)",
    description: "KPIs del tablero, comparativa TEST A/B/C, carga por responsable y control diario de los últimos 7 días.",
    readOnly: true,
    schema: z.object({}),
    run: async (_a: Record<string, never>, ctx) => {
      const [k, v, o, d, logs] = await Promise.all([
        ctx.sb.from("v_kpis").select("*").single(),
        ctx.sb.from("v_by_variant").select("*"),
        ctx.sb.from("v_by_owner").select("owner_name,active,open_load,overdue,due_today,responses,opportunities,overdue_pct"),
        ctx.sb.from("v_daily_team").select("*").limit(7),
        ctx.sb.from("v_daily_logs").select("log_date,member_name,new_requests,goal_snapshot,goal_pct").order("log_date", { ascending: false }).limit(21),
      ]);
      return { fecha: ctx.today, kpis: k.data, test_abc: v.data, por_responsable: o.data, equipo_ultimos_dias: d.data, control_diario: logs.data };
    },
  },
  {
    name: "registrar_control_diario",
    title: "Registrar control diario",
    description:
      "Carga o actualiza el control diario de quien usa el conector (o del responsable indicado): respuestas atendidas, seguimientos, pendientes críticos, horas extras y observaciones. Las solicitudes nuevas NO se cargan: el CRM las cuenta solo (contactos que esa persona cargó ese día, en la app o con la IA vía hecho_por) y se devuelven en la respuesta.",
    schema: z.object({
      fecha: z.string().optional().describe("Default hoy"),
      responsable: z.string().optional(),
      respuestas_atendidas: z.number().int().min(0).optional(),
      seguimientos_enviados: z.number().int().min(0).optional(),
      pendientes_criticos: z.number().int().min(0).optional(),
      horas_extras: z.number().min(0).optional(),
      observaciones: z.string().optional(),
    }),
    run: async (
      a: { fecha?: string; responsable?: string; respuestas_atendidas?: number; seguimientos_enviados?: number; pendientes_criticos?: number; horas_extras?: number; observaciones?: string },
      ctx,
    ) => {
      const member = (await resolveOwner(ctx, a.responsable)) ?? actor(ctx).id;
      const row = {
        log_date: date(a.fecha, "fecha") ?? ctx.today,
        member_id: member,
        replies_handled: a.respuestas_atendidas ?? 0,
        followups_sent: a.seguimientos_enviados ?? 0,
        critical_pending: a.pendientes_criticos ?? 0,
        overtime_hours: a.horas_extras ?? 0,
        notes: a.observaciones ?? null,
      };
      unwrap(await ctx.sb.from("daily_logs").upsert(row, { onConflict: "log_date,member_id" }).select("id"));
      const r = unwrap(await ctx.sb.from("v_daily_logs").select("member_name,new_requests,goal_snapshot,goal_pct,goal_met").eq("log_date", row.log_date).eq("member_id", member).single());
      const t = unwrap(await ctx.sb.from("v_daily_team").select("new_requests,team_goal,team_goal_pct").eq("log_date", row.log_date).single());
      return { registrado: true, nota: "solicitudes nuevas = contactos que la persona cargó ese día (automático)", individual: r, equipo: t };
    },
  },
];
