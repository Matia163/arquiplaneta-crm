// Casos límite del conector de IA que no necesitan base de datos.
import { describe, expect, it } from "vitest";
import { linkedinSlug } from "../domain/normalize";
import { handleRpc, type Auth } from "./server";
import { isSameContact, namePattern, TOOLS } from "./tools";

const personal: Auth = { team: false, member: { id: "00000000-0000-0000-0000-000000000001", name: "Florencia" } };
const team: Auth = { team: true, member: null };
type Res = { jsonrpc: string; id: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } };
const call = (body: unknown, auth: Auth = personal) => handleRpc(body, auth) as Promise<Res | Res[] | null>;
const rpc = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });

describe("JSON-RPC · límites", () => {
  it("initialize negocia versión y avisa el modo", async () => {
    const r = (await call(rpc("initialize", { protocolVersion: "2025-03-26" }))) as Res;
    expect(r.result!.protocolVersion).toBe("2025-03-26");
    expect(String(r.result!.instructions)).toContain("Florencia");
    const old = (await call(rpc("initialize", { protocolVersion: "1999-01-01" }))) as Res;
    expect(old.result!.protocolVersion).toBe("2025-06-18");
    const t = (await call(rpc("initialize", {}), team)) as Res;
    expect(String(t.result!.instructions)).toContain("ENLACE DE EQUIPO");
  });
  it("notificaciones no responden; lotes responden en orden", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    const out = (await call([rpc("ping", undefined, "a"), { jsonrpc: "2.0", method: "notifications/x" }, rpc("ping", undefined, 7)])) as Res[];
    expect(out.map((r) => r.id)).toEqual(["a", 7]);
  });
  it("pedidos inválidos y métodos desconocidos", async () => {
    expect(((await call({ foo: 1 })) as Res).error!.code).toBe(-32600);
    expect(((await call(null)) as Res).error!.code).toBe(-32600);
    expect(((await call(rpc("no/existe"))) as Res).error!.code).toBe(-32601);
    expect(((await call(rpc("tools/call", { name: "borrar_todo" }))) as Res).error!.code).toBe(-32602);
    expect(((await call([])) as unknown)).toBeNull();
  });
});

describe("herramientas · validación de argumentos (antes de tocar la base)", () => {
  const callTool = async (name: string, args: unknown, auth: Auth = personal) => {
    const r = (await call(rpc("tools/call", { name, arguments: args }), auth)) as Res;
    return r.result as { isError?: boolean; content: { text: string }[] };
  };
  it("rechaza lotes vacíos y de más de 50", async () => {
    expect((await callTool("crear_contactos_lote", { contactos: [] })).isError).toBe(true);
    const many = Array.from({ length: 51 }, (_, i) => ({ nombre: `Persona ${i}` }));
    const r = await callTool("crear_contactos_lote", { contactos: many });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/50/);
  });
  it("rechaza tipos y valores imposibles", async () => {
    expect((await callTool("ver_contacto", { id: "12" })).isError).toBe(true);
    expect((await callTool("ver_contacto", { id: 1.5 })).isError).toBe(true);
    expect((await callTool("crear_contacto", { nombre: "A" })).isError).toBe(true);
    expect((await callTool("actualizar_contacto", { id: 1, monto_contratado_usd: -10 })).isError).toBe(true);
    expect((await callTool("registrar_envio", { id: 1, tipo: "spam" })).isError).toBe(true);
    expect((await callTool("buscar_contactos", { limite: 0 })).isError).toBe(true);
  });
});

describe("tools/list · esquemas", () => {
  const list = async (auth: Auth) =>
    ((await call(rpc("tools/list"), auth)) as Res).result!.tools as { name: string; inputSchema: { properties: Record<string, unknown>; required?: string[] }; annotations: { readOnlyHint: boolean } }[];
  it("personal: sin hecho_por", async () => {
    const tools = await list(personal);
    expect(tools).toHaveLength(TOOLS.length);
    expect(tools.every((t) => !("hecho_por" in t.inputSchema.properties))).toBe(true);
  });
  it("equipo: hecho_por obligatorio solo en las que escriben", async () => {
    const tools = await list(team);
    for (const t of tools) {
      expect(t.inputSchema.properties).toHaveProperty("hecho_por");
      expect(t.inputSchema.required?.includes("hecho_por") ?? false).toBe(!t.annotations.readOnlyHint);
    }
  });
  it("nombres únicos y descripciones presentes", () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
    expect(TOOLS.every((t) => t.description.length > 20)).toBe(true);
  });
});

describe("duplicados · límites", () => {
  it("namePattern tolera acentos y caracteres que rompen el filtro", () => {
    expect(namePattern("José Pérez Gómez")).toBe("%J_s_ P_r_z%");
    expect(namePattern("Jose Perez")).toBe("%J_s_ P_r_z%");
    expect(namePattern("Ana (Arq.), S.A.")).toBe("%_n_ _rq%");
    expect(namePattern("  ")).toBeNull();
    expect(namePattern("%")).toBeNull();
  });
  it("linkedinSlug ignora protocolo, www, barra final, query y mayúsculas", () => {
    const s = "juan-perez-1a2b";
    expect(linkedinSlug("https://www.linkedin.com/in/juan-perez-1a2b/")).toBe(s);
    expect(linkedinSlug("linkedin.com/in/Juan-Perez-1a2b?trk=x")).toBe(s);
    expect(linkedinSlug("https://uy.linkedin.com/in/juan-perez-1a2b#about")).toBe(s);
    expect(linkedinSlug("https://www.linkedin.com/in/jos%C3%A9")).toBe("josé");
    expect(linkedinSlug("https://www.linkedin.com/in/%E0%A4%A")).toBe("%e0%a4%a"); // mal codificada
    expect(linkedinSlug("https://www.linkedin.com/company/acme")).toBeNull();
    expect(linkedinSlug("")).toBeNull();
  });
  it("isSameContact", () => {
    const db = { full_name: "José Pérez", company: "Constructora Sur S.A.", linkedin_url: "https://www.linkedin.com/in/jperez/" };
    expect(isSameContact({ nombre: "jose perez" }, db)).toBe(true); // sin empresa = compatible
    expect(isSameContact({ nombre: "Jose Perez", empresa: "constructora sur" }, db)).toBe(true);
    expect(isSameContact({ nombre: "Jose Perez", empresa: "Otra SRL" }, db)).toBe(false);
    expect(isSameContact({ nombre: "Otro Nombre", url_linkedin: "linkedin.com/in/JPEREZ?x=1" }, db)).toBe(true);
    expect(isSameContact({ nombre: "José Pérez Gómez" }, db)).toBe(false);
    expect(isSameContact({ nombre: "Ana", url_linkedin: "https://linkedin.com/in/ana" }, { ...db, full_name: "Ana", linkedin_url: null, company: null })).toBe(true);
  });
});
