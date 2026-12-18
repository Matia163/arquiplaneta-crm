// Servidor MCP mínimo (JSON-RPC 2.0, transporte Streamable HTTP sin estado, respuestas JSON).
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { findMember, TOOLS, type ToolCtx } from "./tools";

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = `CRM comercial de ARQUIPLANETA (prospección B2B por LinkedIn: construcción, arquitectura, ingeniería, desarrollos inmobiliarios).
Comandos del protocolo → herramientas: APL PROSPECT → crear_contacto (uno) o crear_contactos_lote (hasta 50 de una vez) · APL CONNECT → marcar_conexion_aceptada · APL ENVIADO → registrar_envio · APL FOLLOW UP → registrar_respuesta · APL AGENDA → ver_agenda · APL ANALYTICS → ver_metricas · equipo y metas → ver_equipo.
Reglas: buscá siempre con buscar_contactos antes de modificar; nunca inventes IDs; si crear_contacto o crear_contactos_lote devuelven coincidencias, preguntá antes de usar forzar=true. Para cargar varios prospectos usá crear_contactos_lote (no llames crear_contacto muchas veces). Etapas: 0 Sin etapa / Solicitud enviada, 1 Contactado, 2 Seguimiento, 3 Respondió frío, 4 Interés, 5 Reunión, 6 Presupuesto, 7 Ganado, 8 Perdido, 9 No es prospecto.`;

const TEAM_INSTRUCTIONS = `ENLACE DE EQUIPO: esta conexión la comparten varias personas. Al empezar la conversación, antes del primer cambio, preguntá "¿Quién está trabajando: Florencia, Matías o Rocío?" (podés ver los nombres con ver_equipo), recordá la respuesta durante toda la conversación y enviala en el parámetro hecho_por de cada herramienta. No la adivines ni la deduzcas del nombre de la cuenta. Si el usuario dice que cambió la persona, usá el nuevo nombre desde ese momento. Cada cambio queda en el historial a nombre de hecho_por.`;

/** Quién usa el conector: un integrante (enlace personal) o el equipo (enlace compartido, pregunta quién trabaja). */
export type Auth = { team: false; member: { id: string; name: string } } | { team: true; member: null };

const HECHO_POR = "hecho_por";

type JsonRpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

export function serviceClient(actorId?: string): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("El servidor no tiene configurada SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: actorId ? { headers: { "x-crm-actor": actorId } } : undefined,
  });
}

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function resolveToken(token: string | null): Promise<Auth | null> {
  if (!token || !/^apl_[A-Za-z0-9_-]{30,}$/.test(token)) return null;
  const sb = serviceClient();
  const r = await sb
    .from("api_tokens")
    // api_tokens tiene dos FK a team_members (member_id y created_by): hay que nombrar la relación.
    .select("id, is_team, member:team_members!api_tokens_member_id_fkey(id,name,active)")
    .eq("token_hash", hashToken(token))
    .is("revoked_at", null)
    .maybeSingle();
  if (r.error) console.error("resolveToken:", r.error.message);
  if (!r.data) return null;
  const member = r.data.member as unknown as { id: string; name: string; active: boolean } | null;
  let auth: Auth | null = null;
  if (r.data.is_team) auth = { team: true, member: null };
  else if (member?.active) auth = { team: false, member: { id: member.id, name: member.name } };
  if (!auth) return null;
  await sb.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", r.data.id);
  return auth;
}

const todayMvd = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo" }).format(new Date());

const toolList = (auth: Auth) =>
  TOOLS.map((t) => {
    const inputSchema = z.toJSONSchema(t.schema) as { properties?: Record<string, unknown>; required?: string[] } & Record<string, unknown>;
    delete inputSchema.$schema;
    if (auth.team) {
      inputSchema.properties = {
        [HECHO_POR]: {
          type: "string",
          description: t.readOnly
            ? "Quién está trabajando (Florencia, Matías o Rocío), si ya lo sabés."
            : "OBLIGATORIO. Quién está trabajando: Florencia, Matías o Rocío. Preguntalo al usuario una vez al inicio de la conversación y reutilizalo; nunca lo adivines.",
        },
        ...inputSchema.properties,
      };
      if (!t.readOnly) inputSchema.required = [HECHO_POR, ...(inputSchema.required ?? [])];
    }
    return {
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema,
      annotations: { title: t.title, readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false },
    };
  });

const toolError = (text: string) => ({ isError: true, content: [{ type: "text", text }] });

async function dispatch(msg: JsonRpc, auth: Auth): Promise<unknown> {
  switch (msg.method) {
    case "initialize": {
      const requested = String(msg.params?.protocolVersion ?? "");
      const who = auth.team ? TEAM_INSTRUCTIONS : `Cada cambio queda en el historial a nombre de ${auth.member.name}, la persona dueña de este enlace.`;
      return {
        protocolVersion: SUPPORTED.includes(requested) ? requested : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "arquiplaneta-crm", title: "ARQUIPLANETA CRM", version: "1.1.0" },
        instructions: `${INSTRUCTIONS}\n${who}\nHoy: ${todayMvd()}.`,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: toolList(auth) };
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) throw Object.assign(new Error(`Herramienta desconocida: ${name}`), { code: -32602 });
      const { [HECHO_POR]: hechoPor, ...args } = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      const parsed = tool.schema.safeParse(args);
      if (!parsed.success) return toolError(`Argumentos inválidos: ${z.prettifyError(parsed.error)}`);
      try {
        let member = auth.member;
        if (auth.team) {
          const base: ToolCtx = { sb: serviceClient(), member: null, today: todayMvd() };
          const who = typeof hechoPor === "string" && hechoPor.trim() ? await findMember(base, hechoPor) : null;
          if (who && !who.match) {
            return toolError(`"${hechoPor}" no es integrante del equipo. Opciones: ${who.options.join(", ")}. Preguntale al usuario quién está trabajando.`);
          }
          if (!who && !tool.readOnly) {
            const opts = (await findMember(base, "")).options.join(", ");
            return toolError(
              `No se hizo ningún cambio: este es el enlace de equipo y falta saber quién está trabajando. Preguntale al usuario "¿Quién está trabajando: ${opts}?", recordá la respuesta para el resto de la conversación y repetí la llamada con hecho_por.`,
            );
          }
          member = who?.match ? { id: who.match.id, name: who.match.name } : null;
        }
        const ctx: ToolCtx = { sb: serviceClient(member?.id), member, today: todayMvd() };
        const out = await tool.run(parsed.data as never, ctx);
        return { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out };
      } catch (e) {
        return toolError(e instanceof Error ? e.message : String(e));
      }
    }
    case "resources/list":
      return { resources: [] };
    case "prompts/list":
      return { prompts: [] };
    default:
      throw Object.assign(new Error(`Método no soportado: ${msg.method}`), { code: -32601 });
  }
}

/** Procesa un mensaje o lote JSON-RPC. Devuelve null si solo hubo notificaciones. */
export async function handleRpc(body: unknown, member: Auth) {
  const batch = Array.isArray(body) ? body : [body];
  const out = [];
  for (const m of batch as JsonRpc[]) {
    if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
      out.push({ jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "Invalid Request" } });
      continue;
    }
    if (m.id === undefined || m.id === null) continue; // notificación (ej. notifications/initialized)
    try {
      out.push({ jsonrpc: "2.0", id: m.id, result: await dispatch(m, member) });
    } catch (e) {
      const code = (e as { code?: number }).code ?? -32603;
      out.push({ jsonrpc: "2.0", id: m.id, error: { code, message: e instanceof Error ? e.message : String(e) } });
    }
  }
  if (!out.length) return null;
  return Array.isArray(body) ? out : out[0];
}
