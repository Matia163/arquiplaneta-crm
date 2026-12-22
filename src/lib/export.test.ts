import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { Contact, ExportNote } from "./data";
import { buildContactsCsv, buildContactsWorkbook, EXPORT_COLUMNS, isoToSerial } from "./export";
import { parseWorkbook } from "./import/parse";
import { COUNTRIES, LINKEDIN_STATUSES, PRIORITIES, SEGMENTS, STAGES, VARIANTS } from "./domain/catalog";
import {
  normalizeCountry, normalizeLinkedin, normalizePriority, normalizeSegment, normalizeStage, normalizeVariant,
} from "./domain/normalize";

const base: Contact = {
  id: 101, full_name: "Ana Pérez", company: "Constructora Sur", segment: "Constructora", segment_raw: null,
  country: "Uruguay", country_raw: null, owner_id: "m1", owner_name: "Florencia", priority: "caliente",
  stage_key: "interes", stage_code: 4, stage_label: "4 · Interés / en conversación", stage_raw: null,
  message_variant: "test_b", linkedin_status: "conexion_aceptada", linkedin_url: "https://www.linkedin.com/in/ana-perez",
  operational_status: "Pidió portfolio", next_action: "APL FOLLOW UP · enviar portfolio", next_action_date: "2026-12-31",
  last_message_date: "2026-12-20", last_activity_month: "2026-12", last_writer: "Florencia", contact_info: "ana@sur.uy",
  suggested_message: null, last_linkedin_message: "Gracias, mandame info", source: "LinkedIn", followups_done: 2,
  followup_type: "SEG-2", meeting_date: null, quote_sent_date: "2026-12-01", amount_quoted_usd: 1234.5,
  amount_contracted_usd: null, amount_invoiced_usd: null, loss_reason: null, data_quality_note: null,
  duplicate_flag: true, duplicate_note: null, duplicate_of: 55, created_on: "2026-11-03", updated_at: "",
  agenda_status: "Programada", urgency_rank: 3, days_overdue: 0, priority_rank: 0, is_invite_check: false,
  is_response: true, is_opportunity: true, is_excluded: false,
};
const other: Contact = { ...base, id: 102, full_name: "Bruno Díaz", company: null, priority: null, message_variant: null,
  linkedin_status: null, linkedin_url: null, next_action_date: null, created_on: null, duplicate_flag: false, duplicate_of: null,
  stage_key: "no_prospecto", amount_quoted_usd: null, quote_sent_date: null, owner_name: null };

const notes: ExportNote[] = [
  { contact_id: 101, body: "Primera charla", kind: "manual", created_at: "2026-12-20T15:30:00Z", author_id: "m1" },
  { contact_id: 999, body: "de otro contacto", kind: "manual", created_at: "2026-12-20T15:30:00Z", author_id: null },
];

const toBytes = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

describe("las etiquetas exportadas se reimportan igual", () => {
  it.each(STAGES.map((s) => [s.label, s.key]))("etapa %s", (label, key) => expect(normalizeStage(label)).toBe(key));
  it.each(COUNTRIES.map((c) => [c]))("país %s", (c) => expect(normalizeCountry(c)).toBe(c));
  it.each(SEGMENTS.map((c) => [c]))("segmento %s", (c) => expect(normalizeSegment(c)).toBe(c));
  it.each(PRIORITIES.map((p) => [p.label, p.key]))("prioridad %s", (l, k) => expect(normalizePriority(l)).toBe(k));
  it.each(VARIANTS.map((p) => [p.label, p.key]))("variante %s", (l, k) => expect(normalizeVariant(l)).toBe(k));
  it.each(LINKEDIN_STATUSES.map((p) => [p.label, p.key]))("LinkedIn %s", (l, k) => expect(normalizeLinkedin(l)).toBe(k));
});

describe("exportar contactos", () => {
  it("isoToSerial no se corre de día", () => {
    expect(isoToSerial("2026-12-31")).toBe(46387);
    expect(isoToSerial(null)).toBeNull();
    expect(isoToSerial("basura")).toBeNull();
  });

  it("el Excel exportado se vuelve a importar con los mismos datos", () => {
    const wb = buildContactsWorkbook(XLSX, [base, other], notes, (id) => (id === "m1" ? "Florencia" : null));
    expect(wb.SheetNames).toEqual(["Contactos", "Notas"]);
    const rep = parseWorkbook(toBytes(wb), { fileName: "export.xlsx" });
    expect(rep.contacts).toHaveLength(2);
    const a = rep.contacts.find((c) => c.id === 101)!;
    expect(a).toMatchObject({
      full_name: "Ana Pérez", company: "Constructora Sur", segment: "Constructora", country: "Uruguay",
      owner_name: "Florencia", priority: "caliente", stage_key: "interes", message_variant: "test_b",
      linkedin_status: "conexion_aceptada", linkedin_url: base.linkedin_url, next_action: base.next_action,
      next_action_date: "2026-12-31", created_on: "2026-11-03", last_message_date: "2026-12-20",
      last_activity_month: "2026-12", contact_info: "ana@sur.uy", followups_done: 2, quote_sent_date: "2026-12-01",
      amount_quoted_usd: 1234.5, duplicate_flag: true, duplicate_of: 55, import_note: null,
    });
    const b = rep.contacts.find((c) => c.id === 102)!;
    expect(b).toMatchObject({ company: null, priority: null, stage_key: "no_prospecto", next_action_date: null, duplicate_flag: false });
  });

  it("la hoja Notas solo trae notas de los contactos exportados", () => {
    const wb = buildContactsWorkbook(XLSX, [base], notes, () => "Florencia");
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Notas, { header: 1 });
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual(expect.arrayContaining([101, "Ana Pérez", "Florencia", "Manual", "Primera charla"]));
  });

  it("las fechas quedan como fecha real en Excel", () => {
    const wb = buildContactsWorkbook(XLSX, [base], [], () => null);
    const col = EXPORT_COLUMNS.findIndex((c) => c.header.startsWith("Fecha próxima"));
    const cell = wb.Sheets.Contactos[XLSX.utils.encode_cell({ r: 1, c: col })];
    expect(cell).toMatchObject({ t: "n", v: 46387, z: "dd/mm/yyyy" });
  });

  it("el CSV también se vuelve a importar", () => {
    const csv = buildContactsCsv(XLSX, [base, other]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("2026-12-31");
    // Con BOM (como lo exporta el CRM) y sin BOM (como lo baja Google Sheets)
    for (const text of [csv, csv.slice(1)]) {
      const rep = parseWorkbook(new TextEncoder().encode(text), { fileName: "export.csv" });
      expect(rep.contacts.find((c) => c.id === 101)).toMatchObject({
        next_action_date: "2026-12-31", priority: "caliente", stage_key: "interes", country: "Uruguay", full_name: "Ana Pérez",
      });
    }
  });

  it("CSV de Excel en Windows-1252 conserva los acentos", () => {
    const text = "ID,Nombre,País,Próxima acción\n7,José Núñez,Chile,Llamar\n";
    const bytes = Uint8Array.from([...text].map((ch) => ({ é: 0xe9, í: 0xed, ó: 0xf3, ú: 0xfa })[ch as "é"] ?? ch.charCodeAt(0)));
    const rep = parseWorkbook(bytes, { fileName: "excel.csv" });
    expect(rep.contacts[0]).toMatchObject({ full_name: "José Núñez", country: "Chile", next_action: "Llamar" });
  });
});
