// Ejecuta las migraciones en Postgres embebido (PGlite), carga el Excel real y
// verifica que las vistas SQL den los mismos KPIs que el Tablero del Excel y que la lógica TS.
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isInviteCheck } from "../src/lib/domain/agenda";
import { parseWorkbook } from "../src/lib/import/parse";

const XLSX_PATH = process.env.CRM_XLSX ?? path.resolve(__dirname, "../../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx");
const MIG_DIR = path.resolve(__dirname, "migrations");

// Lo mínimo de Supabase que usan las migraciones.
const SUPABASE_STUBS = `
create role authenticated; create role anon; create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('test.email', true)) $$;
create publication supabase_realtime;
`;

describe("migraciones SQL + vistas (con el Excel real)", async () => {
  if (!existsSync(XLSX_PATH)) {
    it.skip(`requiere el Excel en ${XLSX_PATH} (o la variable CRM_XLSX)`, () => {});
    return;
  }
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const f of readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(MIG_DIR, f), "utf8"));
  }
  // Fecha de corte del Excel
  await db.exec(`create or replace function public.crm_today() returns date language sql stable as $$ select date '2026-12-16' $$;`);

  const report = parseWorkbook(new Uint8Array(readFileSync(XLSX_PATH)));
  const members = (await db.query<{ id: string; name: string }>("select id, name from team_members")).rows;
  const owner = (n: string | null) => members.find((m) => m.name === n)?.id ?? null;

  const cols = ["id", "full_name", "company", "segment", "country", "owner_id", "priority", "stage_key",
    "message_variant", "linkedin_status", "next_action", "next_action_date", "last_activity_month",
    "duplicate_flag", "amount_quoted_usd"] as const;
  for (let i = 0; i < report.contacts.length; i += 300) {
    const chunk = report.contacts.slice(i, i + 300);
    const params: unknown[] = [];
    const values = chunk.map((c) => {
      const row = [c.id, c.full_name, c.company, c.segment, c.country, owner(c.owner_name), c.priority, c.stage_key,
        c.message_variant, c.linkedin_status, c.next_action, c.next_action_date, c.last_activity_month,
        c.duplicate_flag, c.amount_quoted_usd];
      const ph = row.map((v) => (params.push(v), `$${params.length}`));
      return `(${ph.join(",")})`;
    });
    await db.query(`insert into contacts (${cols.join(",")}) values ${values.join(",")}`, params);
  }
  await db.exec("select sync_contacts_id_seq()");

  it("v_kpis = Tablero del Excel", async () => {
    const k = (await db.query<Record<string, unknown>>("select * from v_kpis")).rows[0];
    expect(Number(k.active)).toBe(2734);
    expect(Number(k.responses)).toBe(88);
    expect(Number(k.opportunities)).toBe(33);
    expect(Number(k.hot)).toBe(12);
    expect(Number(k.overdue) + Number(k.due_today)).toBe(444);
  });

  it("is_invite_check SQL = TS", async () => {
    const sql = Number((await db.query<{ n: number }>("select count(*)::int n from v_contacts where is_invite_check")).rows[0].n);
    expect(sql).toBe(report.contacts.filter(isInviteCheck).length);
  });

  it("todas las vistas responden", async () => {
    for (const v of ["v_funnel", "v_by_segment", "v_by_country", "v_by_variant", "v_by_owner", "v_by_month", "v_data_quality", "v_daily_team", "v_daily_logs"]) {
      const r = await db.query(`select * from ${v}`);
      expect(Array.isArray(r.rows)).toBe(true);
    }
    const funnel = (await db.query<{ key: string; contacts: number }>("select key, contacts::int from v_funnel")).rows;
    expect(funnel.find((f) => f.key === "contactado")!.contacts).toBe(1671 - 13); // 13 "Prospecto identificado" corregidos
  });

  it("auditoría y mes de actividad al cambiar etapa", async () => {
    await db.exec("update contacts set stage_key = 'reunion' where id = 1");
    const ev = (await db.query<{ field: string; new_value: string }>("select field, new_value from contact_events where contact_id = 1")).rows;
    expect(ev).toContainEqual({ field: "stage_key", new_value: "reunion" });
    const m = (await db.query<{ last_activity_month: string }>("select last_activity_month from contacts where id = 1")).rows[0];
    expect(m.last_activity_month).toMatch(/^\d{4}-\d{2}$/);
  });

  it("conector IA: autoría por x-crm-actor solo con service_role", async () => {
    const flor = members.find((m) => m.name === "Florencia")!.id;
    const actorOf = async () =>
      (await db.query<{ actor_id: string | null }>(
        "select actor_id from contact_events where contact_id = 2 order by id desc limit 1")).rows[0].actor_id;
    // Con service_role + encabezado → se atribuye a Florencia
    await db.exec(`set request.jwt.claims = '{"role":"service_role"}'; set request.headers = '{"x-crm-actor":"${flor}"}'`);
    await db.exec("update contacts set priority = 'A' where id = 2 and priority is distinct from 'A'; update contacts set priority = 'B' where id = 2");
    expect(await actorOf()).toBe(flor);
    // Sin service_role el encabezado se ignora (no se puede suplantar)
    await db.exec(`set request.jwt.claims = '{"role":"authenticated"}'`);
    await db.exec("update contacts set priority = 'C' where id = 2");
    expect(await actorOf()).toBeNull();
    await db.exec("reset request.jwt.claims; reset request.headers");
  });

  it("RLS: sin sesión no se ve nada; miembro ve todo", async () => {
    await db.exec("update team_members set email = 'test@example.com' where name = 'Matías'");
    await db.exec("grant usage on schema public to authenticated; grant select on all tables in schema public to authenticated;");
    await db.exec("set role authenticated");
    await db.exec("set test.email = 'intruso@example.com'");
    expect(Number((await db.query<{ n: number }>("select count(*)::int n from contacts")).rows[0].n)).toBe(0);
    await db.exec("set test.email = 'test@example.com'");
    expect(Number((await db.query<{ n: number }>("select count(*)::int n from contacts")).rows[0].n)).toBe(2743);
    await db.exec("reset role");
  });
});

// No necesita el Excel: solo esquema + semilla.
describe("enlaces del conector IA (personal / equipo)", async () => {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const f of readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(MIG_DIR, f), "utf8"));
  }
  await db.exec(`
    update team_members set email = 'admin@example.com' where name = 'Florencia';
    update team_members set email = 'seller@example.com', role = 'seller' where name = 'Rocío';
    grant usage on schema public to authenticated;
    grant select, insert, update on public.api_tokens to authenticated;`);
  const id = async (n: string) => (await db.query<{ id: string }>("select id from team_members where name = $1", [n])).rows[0].id;
  const flor = await id("Florencia");
  const rocio = await id("Rocío");
  let n = 0;
  const insert = (memberId: string | null, team: boolean) =>
    db.query("insert into api_tokens (member_id, is_team, name, token_hash, token_hint) values ($1, $2, 't', $3, 'abcd')", [memberId, team, `h${++n}`]);
  const as = async (email: string, fn: () => Promise<unknown>) => {
    await db.exec(`set role authenticated; set test.email = '${email}'`);
    try {
      return await fn();
    } finally {
      await db.exec("reset role; set test.email = ''");
    }
  };

  it("equipo sin dueño y personal con dueño (no mezclados)", async () => {
    await expect(insert(null, true)).resolves.toBeTruthy();
    await expect(insert(flor, false)).resolves.toBeTruthy();
    await expect(insert(flor, true)).rejects.toThrow(/api_tokens_owner_chk/);
    await expect(insert(null, false)).rejects.toThrow(/api_tokens_owner_chk/);
  });

  it("RLS: admin crea y ve enlaces de equipo; vendedor no", async () => {
    await as("admin@example.com", () => insert(null, true));
    await as("seller@example.com", () => insert(rocio, false));
    await expect(as("seller@example.com", () => insert(null, true))).rejects.toThrow(/row-level security/);
    await expect(as("seller@example.com", () => insert(flor, false))).rejects.toThrow(/row-level security/);
    const seen = (email: string) =>
      as(email, async () => (await db.query<{ is_team: boolean; member_id: string | null }>("select is_team, member_id from api_tokens")).rows);
    const admin = (await seen("admin@example.com")) as { is_team: boolean; member_id: string | null }[];
    expect(admin.some((r) => r.is_team)).toBe(true);
    expect(admin.every((r) => r.is_team || r.member_id === flor)).toBe(true);
    const seller = (await seen("seller@example.com")) as { is_team: boolean; member_id: string | null }[];
    expect(seller.length).toBeGreaterThan(0);
    expect(seller.every((r) => !r.is_team && r.member_id === rocio)).toBe(true);
  });

  it("control diario: solicitudes nuevas = contactos cargados ese día por responsable", async () => {
    const mati = await id("Matías");
    const day = "2030-01-02";
    const add = (owner: string, n: number, on = day) =>
      db.query(`insert into contacts (full_name, owner_id, created_on) select 'Prueba ' || g, $1, $2::date from generate_series(1, $3) g`, [owner, on, n]);
    await add(flor, 50);
    await add(mati, 12);
    await add(rocio, 3, "2030-01-03"); // otro día: no cuenta
    // Matías reporta a mano el resto (y un número viejo de solicitudes que ya no manda)
    await db.query(`insert into daily_logs (log_date, member_id, new_requests, replies_handled) values ($1, $2, 99, 4)`, [day, mati]);
    const rows = (await db.query<{ member_name: string; new_requests: number; manual_new_requests: number | null; replies_handled: number; goal_met: boolean; reported: boolean }>(
      "select member_name, new_requests, manual_new_requests, replies_handled, goal_met, reported from v_daily_logs where log_date = $1 order by member_name", [day])).rows;
    expect(rows).toEqual([
      { member_name: "Florencia", new_requests: 50, manual_new_requests: null, replies_handled: 0, goal_met: true, reported: false },
      { member_name: "Matías", new_requests: 12, manual_new_requests: 99, replies_handled: 4, goal_met: false, reported: true },
    ]);
    const t = (await db.query<Record<string, unknown>>("select * from v_daily_team where log_date = $1", [day])).rows[0];
    expect(Number(t.new_requests)).toBe(62);
    expect(Number(t.team_goal_pct)).toBeCloseTo(62 / 80, 3);
    expect(Number(t.members_reported)).toBe(1);
  });

  it("control diario cuenta por quien carga (app / IA), no por el responsable; importación usa el responsable", async () => {
    const mati = await id("Matías");
    const day = "2030-02-03";
    const ins = (owner: string, batch: string | null = null) =>
      db.query("insert into contacts (full_name, owner_id, created_on, import_batch_id) values ('Carga', $1, $2, $3)", [owner, day, batch]);
    // Florencia con sesión en la app carga un contacto de Chile (responsable Rocío)
    await db.exec("grant select, insert on public.contacts to authenticated; grant usage on sequence public.contacts_id_seq to authenticated;");
    await as("admin@example.com", () => ins(rocio));
    // La IA con hecho_por = Matías (service_role + x-crm-actor) carga uno de Florencia
    await db.exec(`set request.jwt.claims = '{"role":"service_role"}'; set request.headers = '{"x-crm-actor":"${mati}"}'`);
    await ins(flor);
    await db.exec("reset request.jwt.claims; reset request.headers");
    // Importación de Excel ejecutada por Florencia: cuenta para el responsable (Rocío), no para quien importa
    const batch = (await db.query<{ id: string }>("insert into import_batches (file_name) values ('x.xlsx') returning id")).rows[0].id;
    await as("admin@example.com", () => ins(rocio, batch));
    const rows = (await db.query<{ member_name: string; new_requests: number }>(
      "select member_name, new_requests from v_daily_logs where log_date = $1 order by member_name", [day])).rows;
    expect(rows).toEqual([
      { member_name: "Florencia", new_requests: 1 },
      { member_name: "Matías", new_requests: 1 },
      { member_name: "Rocío", new_requests: 1 },
    ]);
  });

  it("unir contactos: aplica valores, mueve notas e historial, redirige referencias y borra el duplicado", async () => {
    await db.exec("grant execute on function public.merge_contacts(bigint, bigint, jsonb, text) to authenticated;");
    const ins = async (name: string, owner: string | null, extra = "") =>
      (await db.query<{ id: number }>(`insert into contacts (full_name, owner_id, company${extra ? ", next_action" : ""}) values ($1, $2, 'Sur'${extra ? ", $3" : ""}) returning id`,
        extra ? [name, owner, extra] : [name, owner])).rows[0].id;
    const keep = await ins("Ana Unir", rocio);
    const drop = await ins("Ana Unir bis", rocio, "Enviar portfolio");
    const other = await ins("Otro", null);
    await db.query("update contacts set duplicate_of = $1, duplicate_flag = true where id = $2", [drop, other]);
    await db.query("insert into contact_notes (contact_id, kind, body) values ($1, 'import', 'original keep'), ($2, 'import', 'original drop'), ($2, 'manual', 'charla')", [keep, drop]);
    await db.query("update contacts set priority = 'A' where id = $1", [drop]); // genera historial

    // Vendedora: no puede unir contactos de otra persona; admin sí
    await db.query("update contacts set owner_id = $1 where id = $2", [flor, drop]);
    await expect(as("seller@example.com", () => db.query("select merge_contacts($1, $2)", [keep, drop]))).rejects.toThrow(/Solo admin/);
    // Sin sesión: no autorizado
    await expect(db.query("select merge_contacts($1, $2)", [keep, drop])).rejects.toThrow(/No autorizado/);
    await expect(as("admin@example.com", () => db.query("select merge_contacts($1, $1)", [keep]))).rejects.toThrow(/distintos/);

    const res = (await as("admin@example.com", () =>
      db.query<{ r: Record<string, number> }>("select merge_contacts($1, $2, $3, $4) r", [
        keep, drop, JSON.stringify({ next_action: "Enviar portfolio", priority: "A", id: 999, search: "x", duplicate_of: drop }), "Valores que no quedaron: …",
      ]))) as { rows: { r: Record<string, number> }[] };
    expect(res.rows[0].r).toMatchObject({ keep, dropped: drop, notes_moved: 2, refs_updated: 1 });
    expect(res.rows[0].r.events_moved).toBeGreaterThan(0);

    const k = (await db.query<Record<string, unknown>>("select id, next_action, priority, duplicate_of from contacts where id = $1", [keep])).rows[0];
    expect(k).toMatchObject({ id: keep, next_action: "Enviar portfolio", priority: "A", duplicate_of: null });
    expect((await db.query("select 1 from contacts where id = $1", [drop])).rows).toHaveLength(0);
    expect((await db.query<{ duplicate_of: number }>("select duplicate_of from contacts where id = $1", [other])).rows[0].duplicate_of).toBe(keep);
    const notes = (await db.query<{ kind: string; body: string }>("select kind, body from contact_notes where contact_id = $1 order by id", [keep])).rows;
    expect(notes.filter((n) => n.kind === "import")).toEqual([{ kind: "import", body: "original keep" }]);
    expect(notes.some((n) => n.kind === "manual" && n.body.startsWith(`Nota original (Excel) del ID ${drop}`))).toBe(true);
    expect(notes.some((n) => n.body === "charla")).toBe(true);
    expect(notes.find((n) => n.kind === "sistema")!.body).toMatch(new RegExp(`^Unido con ID ${drop} · Ana Unir bis \\(Sur\\)\\. Se movieron 2 notas\\.\\nValores que no quedaron`));
    // Unir de nuevo el mismo: error claro
    await expect(as("admin@example.com", () => db.query("select merge_contacts($1, $2)", [keep, drop]))).rejects.toThrow(/ya se unió/);
  });

  it("unir contactos también lleva la hora de reunión (columnas tomadas de la tabla)", async () => {
    const a = (await db.query<{ id: number }>("insert into contacts (full_name) values ('Hora A') returning id")).rows[0].id;
    const b = (await db.query<{ id: number }>("insert into contacts (full_name, meeting_date, meeting_time) values ('Hora B', '2030-05-06', '15:30') returning id")).rows[0].id;
    await as("admin@example.com", () =>
      db.query("select merge_contacts($1, $2, $3)", [a, b, JSON.stringify({ meeting_date: "2030-05-06", meeting_time: "15:30:00", search: "no", created_at: "2000-01-01" })]));
    const r = (await db.query<{ meeting_date: string; meeting_time: string; created_at: Date }>("select meeting_date::text, meeting_time::text, created_at from contacts where id = $1", [a])).rows[0];
    expect(r).toMatchObject({ meeting_date: "2030-05-06", meeting_time: "15:30:00" });
    expect(new Date(r.created_at).getFullYear()).toBeGreaterThan(2000); // columnas de sistema no se tocan
  });

  it("enlaces de calendario: cada uno ve y crea solo los suyos", async () => {
    const ins = (member: string, hash: string) =>
      db.query("insert into calendar_feeds (member_id, scope, token_hash, token_hint) values ($1, 'mine', $2, 'abcd')", [member, hash]);
    await as("admin@example.com", () => ins(flor, "cal1"));
    await as("seller@example.com", () => ins(rocio, "cal2"));
    await expect(as("seller@example.com", () => ins(flor, "cal3"))).rejects.toThrow(/row-level security/);
    const seen = (await as("seller@example.com", async () => (await db.query<{ token_hash: string }>("select token_hash from calendar_feeds")).rows)) as { token_hash: string }[];
    expect(seen.map((r) => r.token_hash)).toEqual(["cal2"]);
  });

  it("búsqueda: search_text sin tildes, en cualquier orden, también mail y LinkedIn", async () => {
    const c = (await db.query<{ id: number }>(
      "insert into contacts (full_name, company, contact_info, linkedin_url, owner_id) values ('José Luis Benítez', 'COPESA Ingeniería', 'jl@copesa.com.uy', 'https://www.linkedin.com/in/jlbenitez', $1) returning id",
      [flor])).rows[0].id;
    const find = async (words: string[]) =>
      (await db.query<{ id: number }>(
        `select id from v_contacts v where ${words.map((_, i) => `search_text(v) ilike $${i + 1}`).join(" and ")}`,
        words.map((w) => `%${w}%`))).rows.map((r) => r.id);
    for (const w of [["jose", "luis", "benitez"], ["benitez", "jose"], ["jose", "copesa"], ["ingenieria"], ["jl@copesa"], ["jlbenitez"], ["florencia"]]) {
      expect(await find(w)).toContain(c);
    }
    expect(await find(["benitez", "rocio"])).not.toContain(c);
    expect((await db.query<{ f: string }>("select crm_fold('ÁÉÍÓÚ Ñandú Ç') f")).rows[0].f).toBe("aeiou nandu c");
  });
});
