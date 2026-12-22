// Casos límite del importador con archivos armados en memoria (no necesita el Excel real).
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseWorkbook } from "./parse";
import { assignIds, fillBlanks, isEmptyValue, planImport, type DbContact } from "./persist";

function book(sheets: Record<string, unknown[][]>, type: "xlsx" | "csv" = "xlsx"): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: type }));
}
const H = ["ID", "Nombre", "Empresa", "Etapa", "País", "Responsable", "URL LinkedIn", "Fecha próxima acción", "Duplicado"];

describe("parseWorkbook · límites", () => {
  it("sin hoja/encabezado o sin columnas obligatorias → error claro", () => {
    expect(() => parseWorkbook(book({ Hoja1: [["Hola"], ["mundo"]] }))).toThrow(/encabezados/);
    expect(() => parseWorkbook(book({ Contactos: [["ID", "Empresa"], [1, "X"]] }))).toThrow(/obligatoria/);
  });

  it("hoja vacía después del encabezado → 0 contactos, sin error", () => {
    const r = parseWorkbook(book({ Contactos: [H] }));
    expect(r.contacts).toEqual([]);
    expect(r.stats.rows).toBe(0);
  });

  it("encabezado no en la primera fila, columnas reordenadas, acentos y mayúsculas", () => {
    const r = parseWorkbook(book({ Contactos: [["CRM ARQUIPLANETA"], [], ["nombre", "ETAPA", "id"], ["Ana", "4 · Interés", 7]] }));
    expect(r.contacts).toHaveLength(1);
    expect(r.contacts[0]).toMatchObject({ id: 7, full_name: "Ana", stage_key: "interes", id_generated: false });
  });

  it("filas sin nombre se saltean; IDs vacíos, texto, decimales, negativos o repetidos quedan provisorios", () => {
    const r = parseWorkbook(
      book({
        Contactos: [
          H,
          [10, "A"],
          [10, "B"], // repetido
          ["", "C"], // vacío
          ["12.5", "D"], // decimal
          [-3, "E"], // negativo
          ["abc", "F"], // texto
          [" 11 ", "G"], // texto numérico con espacios
          [99, ""], // sin nombre → se saltea
          [null, null],
        ],
      }),
    );
    expect(r.contacts.map((c) => c.full_name)).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
    expect(r.contacts.filter((c) => c.id_generated).map((c) => c.full_name)).toEqual(["B", "C", "D", "E", "F"]);
    expect(r.contacts.find((c) => c.full_name === "G")!.id).toBe(11);
    expect(new Set(r.contacts.map((c) => c.id)).size).toBe(7);
    expect(r.contacts.every((c) => Number.isInteger(c.id) && c.id > 0)).toBe(true);
    expect(r.stats.skippedEmpty).toBe(2);
  });

  it("detecta duplicados por nombre+empresa y por perfil de LinkedIn aunque cambie la URL", () => {
    const r = parseWorkbook(
      book({
        Contactos: [
          H,
          [1, "José Pérez", "Sur S.A.", "", "", "", "https://www.linkedin.com/in/jperez/"],
          [2, "jose perez", "SUR", "", "", "", ""],
          [3, "Otro", "", "", "", "", "linkedin.com/in/JPEREZ?trk=1"],
          [4, "Ana", "", "", "", "", ""],
          [5, "Ana", "", "", "", "", ""], // mismo nombre sin empresa: no alcanza para marcar
        ],
      }),
    );
    const byId = new Map(r.contacts.map((c) => [c.id, c]));
    expect(byId.get(2)).toMatchObject({ duplicate_flag: true, duplicate_of: 1 });
    expect(byId.get(3)).toMatchObject({ duplicate_flag: true, duplicate_of: 1 });
    expect(byId.get(5)!.duplicate_flag).toBe(false);
  });

  it("valores sucios no rompen la fila: se normalizan o quedan vacíos con aviso", () => {
    const r = parseWorkbook(book({ Contactos: [H, [1, "  Ana  ", "", "cualquier cosa", "uy", "Flor", "", "31/02/2026", "Sí: ya existe como ID 1"]] }));
    const c = r.contacts[0];
    expect(c).toMatchObject({ full_name: "Ana", company: null, stage_key: "contactado", country: "Uruguay", owner_name: "Flor", next_action_date: null, duplicate_flag: true });
    expect(r.warnings.some((w) => w.field === "next_action_date")).toBe(true);
  });

  it("CSV con los mismos encabezados", () => {
    const r = parseWorkbook(book({ Contactos: [H, [5, "Ana", "X", "Solicitud enviada", "Chile"]] }, "csv"), { fileName: "contactos.CSV" });
    expect(r.contacts[0]).toMatchObject({ id: 5, stage_key: "solicitud_enviada", country: "Chile" });
  });

  it("control diario: importa filas sin 'solicitudes' si traen otros datos; omite las vacías y sin fecha", () => {
    const r = parseWorkbook(
      book({
        Contactos: [H, [1, "Ana"]],
        "Control diario": [
          ["Fecha", "Responsable", "Solicitudes", "Respuestas", "Seguimientos", "Críticos", "Horas"],
          ["16/12/2026", "Flor", 50, 3, 2, 0, 1.5],
          ["17/12/2026", "Matías", "", 4],
          ["18/12/2026", "Rocío"],
          ["no es fecha", "Rocío", 3],
        ],
      }),
    );
    expect(r.dailyLogs.map((l) => [l.log_date, l.member_name, l.replies_handled])).toEqual([
      ["2026-12-16", "Flor", 3],
      ["2026-12-17", "Matías", 4],
    ]);
  });
});

describe("importar sin pisar datos", () => {
  const db = (over: Partial<DbContact> & { id: number; full_name: string }): DbContact =>
    ({ stage_key: "contactado", duplicate_of: null, company: null, linkedin_url: null, segment: "Sin dato", country: "Sin dato", followups_done: 0, duplicate_flag: false, ...over }) as DbContact;
  const file = (id: number, full_name: string, over: Record<string, unknown> = {}) =>
    ({ id, id_generated: false, full_name, company: null, linkedin_url: null, duplicate_of: null, ...over }) as never;

  it("isEmptyValue: vacío, 'Sin dato', 0 seguimientos y false cuentan como vacíos", () => {
    expect(isEmptyValue("company", null)).toBe(true);
    expect(isEmptyValue("company", "")).toBe(true);
    expect(isEmptyValue("country", "Sin dato")).toBe(true);
    expect(isEmptyValue("company", "Sin dato")).toBe(false); // solo segmento/país usan "Sin dato"
    expect(isEmptyValue("followups_done", 0)).toBe(true);
    expect(isEmptyValue("amount_quoted_usd", 0)).toBe(false); // un monto 0 es un dato
    expect(isEmptyValue("duplicate_flag", false)).toBe(true);
    expect(isEmptyValue("next_action", "Llamar")).toBe(false);
  });

  it("fillBlanks nunca cambia un campo con dato; solo completa vacíos", () => {
    const existing = { company: "Sur", next_action: "Mi acción", country: "Sin dato", next_action_date: null, followups_done: 2, priority: "A" };
    const incoming = { company: "OTRA", next_action: "Del Excel", country: "Chile", next_action_date: "2027-01-10", followups_done: 5, priority: null, linkedin_url: "x" };
    expect(fillBlanks(existing, incoming)).toEqual({ country: "Chile", next_action_date: "2027-01-10", linkedin_url: "x" });
    expect(fillBlanks(existing, {})).toEqual({});
  });

  it("planImport: mismo ID y misma persona → completa; nuevo → crea", () => {
    const p = planImport([file(1, "Ana López"), file(500, "Nuevo Contacto")], [db({ id: 1, full_name: "ana lopez" })]);
    expect(p.matched.map((m) => m.target.id)).toEqual([1]);
    expect(p.inserts.map((c) => c.id)).toEqual([500]);
    expect(p.finalIds).toEqual([1, 500]);
  });

  it("mismo ID pero OTRA persona → no se mezcla: se crea con un ID libre", () => {
    const p = planImport([file(7, "Carlos Ruiz")], [db({ id: 7, full_name: "Ana López" }), db({ id: 3252, full_name: "Último" })]);
    expect(p.matched).toHaveLength(0);
    expect(p.inserts[0].id).toBe(3253);
  });

  it("sin ID o con otro ID: se reconoce por perfil de LinkedIn o por nombre+empresa", () => {
    const existing = [
      db({ id: 10, full_name: "José Pérez", linkedin_url: "https://www.linkedin.com/in/jperez/" }),
      db({ id: 11, full_name: "Ana Gómez", company: "Constructora Sur S.A." }),
    ];
    const p = planImport(
      [
        file(900, "Jose Perez", { id_generated: true, linkedin_url: "linkedin.com/in/JPEREZ?x=1" }),
        file(901, "ana gomez", { company: "constructora sur" }),
        file(902, "Ana Gómez"), // sin empresa ni URL: no alcanza para asegurar que es la misma → nuevo
      ],
      existing,
    );
    expect(p.matched.map((m) => m.target.id)).toEqual([10, 11]);
    expect(p.inserts.map((c) => c.full_name)).toEqual(["Ana Gómez"]);
  });

  it("mismo LinkedIn pero el nombre cambió (ej. agregó apellido): sigue siendo la misma persona", () => {
    const p = planImport([file(10, "José Pérez Gómez", { linkedin_url: "https://linkedin.com/in/jperez" })], [db({ id: 10, full_name: "José Pérez", linkedin_url: "https://www.linkedin.com/in/jperez/" })]);
    expect(p.matched).toHaveLength(1);
  });

  it("referencias de duplicado: apuntan al ID final; si apuntan a algo que no existe, se descartan", () => {
    const p = planImport(
      [file(1, "Ana"), file(0, "Ana bis", { id_generated: true }), file(600, "Copia", { duplicate_of: 0 }), file(601, "Huérfano", { duplicate_of: 99999 })],
      [db({ id: 1, full_name: "Ana" }), db({ id: 50, full_name: "Otro" })],
    );
    const anaBis = p.inserts.find((c) => c.full_name === "Ana bis")!;
    expect(p.inserts.find((c) => c.full_name === "Copia")!.duplicate_of).toBe(anaBis.id);
    expect(p.inserts.find((c) => c.full_name === "Huérfano")!.duplicate_of).toBeNull();
  });
});

describe("assignIds · nunca pisa contactos existentes", () => {
  const row = (id: number, gen = false, dup: number | null = null) => ({ id, id_generated: gen, duplicate_of: dup }) as never;
  it("los provisorios van arriba del mayor ID de la base y del archivo; se corrigen sus referencias", () => {
    // Archivo con máximo 100; la base ya tiene hasta 3252 (cargados en la app después de exportar)
    const out = assignIds([row(100), row(101, true), row(5, false, 101)], [1, 100, 3252]) as { id: number; duplicate_of: number | null }[];
    expect(out.map((c) => c.id)).toEqual([100, 3253, 5]);
    expect(out[2].duplicate_of).toBe(3253);
  });
  it("sin provisorios no cambia nada; base vacía arranca después del archivo", () => {
    const rows = [row(3), row(4)];
    expect(assignIds(rows, [1, 2, 900])).toEqual(rows);
    expect((assignIds([row(7), row(8, true)], []) as { id: number }[]).map((c) => c.id)).toEqual([7, 8]);
  });
});
