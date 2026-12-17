// Servidor MCP mínimo (JSON-RPC 2.0, transporte Streamable HTTP sin estado, respuestas JSON).
import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { TOOLS, type ToolCtx } from "./tools";

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = `CRM comercial de ARQUIPLANETA (prospección B2B por LinkedIn: construcción, arquitectura, ingeniería, desarrollos inmobiliarios).
Comandos del protocolo → herramientas: APL PROSPECT → crear_contacto · APL CONNECT → marcar_conexion_aceptada · APL ENVIADO → registrar_envio · APL FOLLOW UP → registrar_respuesta · APL AGENDA → ver_agenda · APL ANALYTICS → ver_metricas.
Reglas: buscá siempre con buscar_contactos antes de modificar; nunca inventes IDs; si crear_contacto devuelve coincidencias, preguntá antes de usar forzar=true. Etapas: 0 Sin etapa / Solicitud enviada, 1 Contactado, 2 Seguimiento, 3 Respondió frío, 4 Interés, 5 Reunión, 6 Presupuesto, 7 Ganado, 8 Perdido, 9 No es prospecto. Cada cambio queda en el historial a nombre del usuario del conector.`;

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

export async function resolveToken(token: string | null): Promise<ToolCtx["member"] | null> {
  if (!token || !/^apl_[A-Za-z0-9_-]{30,}$/.test(token)) return null;
  const sb = serviceClient();
  const r = await sb
    .from("api_tokens")
    .select("id, member:team_members!inner(id,name,active)")
    .eq("token_hash", hashToken(token))
    .is("revoked_at", null)
    .maybeSingle();
  const member = r.data?.member as unknown as { id: string; name: string; active: boolean } | undefined;
  if (!r.data || !member?.active) return null;
  await sb.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", r.data.id);
  return { id: member.id, name: member.name };
}

const todayMvd = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo" }).format(new Date());

const toolList = () =>
  TOOLS.map((t) => {
    const inputSchema = z.toJSONSchema(t.schema) as Record<string, unknown>;
    delete inputSchema.$schema;
    return {
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema,
      annotations: { title: t.title, readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false },
    };
  });

async function dispatch(msg: JsonRpc, member: ToolCtx["member"]): Promise<unknown> {
  switch (msg.method) {
    case "initialize": {
      const requested = String(msg.params?.protocolVersion ?? "");
      return {
        protocolVersion: SUPPORTED.includes(requested) ? requested : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "arquiplaneta-crm", title: "ARQUIPLANETA CRM", version: "1.0.0" },
        instructions: `${INSTRUCTIONS}\nUsuario conectado: ${member.name}. Hoy: ${todayMvd()}.`,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: toolList() };
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) throw Object.assign(new Error(`Herramienta desconocida: ${name}`), { code: -32602 });
      const parsed = tool.schema.safeParse(msg.params?.arguments ?? {});
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: `Argumentos inválidos: ${z.prettifyError(parsed.error)}` }] };
      }
      try {
        const ctx: ToolCtx = { sb: serviceClient(member.id), member, today: todayMvd() };
        const out = await tool.run(parsed.data as never, ctx);
        return { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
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
export async function handleRpc(body: unknown, member: ToolCtx["member"]) {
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
