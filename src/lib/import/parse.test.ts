// Reconciliación contra el Excel real de ARQUIPLANETA (fecha de corte 16/12/2026).
// Compara fila por fila con las columnas [Auto] AL/AM/AN/AO ya calculadas por el Excel
// y los KPIs con los valores cacheados del Tablero.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { agendaStatus, isInviteCheck } from "../domain/agenda";
import { STAGE_BY_KEY } from "../domain/catalog";
import { computeKpis } from "../domain/kpis";
import { normalizeDate, normalizeMonth, normalizePriority, normalizeStage } from "../domain/normalize";
import { parseWorkbook } from "./parse";

const XLSX_PATH =
  process.env.CRM_XLSX ?? path.resolve(__dirname, "../../../../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx");
const REF_DATE = "2026-12-16";

describe("normalizadores", () => {
  it("reclasifica etapas mal etiquetadas", () => {
    expect(normalizeStage("3 · Primer mensaje enviado")).toBe("contactado");
    expect(normalizeStage("Primer mensaje enviado")).toBe("contactado");
    expect(normalizeStage("frío")).toBe("respondio_frio");
    expect(normalizeStage("1 · Prospecto identificado")).toBe("sin_etapa");
    expect(normalizeStage("No objetivo comercial · Contacto de red")).toBe("no_prospecto");
    expect(normalizeStage("Contacto de red · Derivación potencial")).toBe("respondio_frio");
    expect(normalizeStage("Solicitud enviada")).toBe("solicitud_enviada");
    expect(normalizeStage("")).toBe("sin_etapa");
  });
  it("fechas texto y seriales", () => {
    expect(normalizeDate(46372)).toBe("2026-12-16");
    expect(normalizeDate("16/12/2026")).toBe("2026-12-16");
    expect(normalizeDate("5-1-27")).toBe("2027-01-05");
    expect(normalizeDate("31/02/2026")).toBeNull();
    expect(normalizeDate("pendiente")).toBeNull();
  });
  it("meses a YYYY-MM", () => {
    expect(normalizeMonth("2026-12")).toBe("2026-12");
    expect(normalizeMonth("12/2026")).toBe("2026-12");
    expect(normalizeMonth("dic 2026")).toBe("2026-12");
    expect(normalizeMonth("Noviembre de 2026")).toBe("2026-11");
    expect(normalizeMonth(46372)).toBe("2026-12");
  });
  it("prioridad", () => {
    expect(normalizePriority("🔥 Caliente")).toBe("caliente");
    expect(normalizePriority("Alta")).toBe("A");
    expect(normalizePriority("Media")).toBe("B");
    expect(normalizePriority("—")).toBeNull();
  });
});

describe.skipIf(!existsSync(XLSX_PATH))("import del Excel real", () => {
  const buf = existsSync(XLSX_PATH) ? readFileSync(XLSX_PATH) : Buffer.alloc(0);
  const report = buf.length ? parseWorkbook(new Uint8Array(buf)) : null!;

  // Valores [Auto] cacheados por Excel, por ID.
  const autoRows: { AL: string; AM: string; AN: string; AO: string }[] = [];
  if (buf.length) {
    const wb = XLSX.read(buf, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets["Contactos"], { defval: null });
    for (const r of rows) {
      autoRows.push({
        AL: String(r["Etapa limpia [Auto]"]),
        AM: String(r["Segmento limpio [Auto]"]),
        AN: String(r["País limpio [Auto]"]),
        AO: String(r["Estado agenda [Auto]"]),
      });
    }
  }

  it("lee todas las filas", () => {
    expect(autoRows.length).toBe(2743);
    expect(report.contacts.length).toBe(2743);
    expect(new Set(report.contacts.map((c) => c.id)).size).toBe(2743);
    // El Excel tiene el ID 279 repetido (filas 280 y 2710): el segundo recibe un ID nuevo.
    expect(report.warnings.filter((w) => w.field === "id")).toHaveLength(1);
  });

  it("etapa/segmento/país coinciden fila por fila con AL/AM/AN", () => {
    const diffs: string[] = [];
    for (const [i, c] of report.contacts.entries()) {
      const a = autoRows[i];
      // Bug conocido del Excel: AL compara LEFT(H,14)="1 · Prospecto" (13 caracteres), nunca coincide,
      // y deja "1 · Prospecto identificado" como Contactado. La app aplica la intención: Sin etapa.
      const excelBug = c.stage_raw?.startsWith("1 · Prospecto") && a.AL === "1 · Contactado";
      if (excelBug) expect(c.stage_key).toBe("sin_etapa");
      else if (STAGE_BY_KEY[c.stage_key].label !== a.AL) diffs.push(`${c.id} etapa ${c.stage_raw} → ${c.stage_key} vs ${a.AL}`);
      if (c.segment !== a.AM) diffs.push(`${c.id} segmento ${c.segment_raw} → ${c.segment} vs ${a.AM}`);
      if (c.country !== a.AN) diffs.push(`${c.id} país ${c.country_raw} → ${c.country} vs ${a.AN}`);
    }
    expect(diffs.slice(0, 20)).toEqual([]);
  });

  it("estado agenda coincide con AO (corte 16/12/2026)", () => {
    const diffs = report.contacts
      .map((c, i) => [c, autoRows[i].AO] as const)
      .filter(([c, ao]) => agendaStatus(c.stage_key, c.next_action_date, REF_DATE) !== ao)
      .map(([c, ao]) => `${c.id} ${c.next_action_date} ${agendaStatus(c.stage_key, c.next_action_date, REF_DATE)} vs ${ao}`);
    expect(diffs.slice(0, 20)).toEqual([]);
  });

  it("KPIs coinciden con el Tablero", () => {
    const k = computeKpis(report.contacts, REF_DATE);
    expect(k.active).toBe(2734);
    expect(k.responses).toBe(88);
    expect(k.opportunities).toBe(33);
    expect(k.hot).toBe(12);
    expect(k.overdueOrToday).toBe(444);
  });

  it("conserva notas, meses y montos", () => {
    expect(report.contacts.filter((c) => c.import_note).length).toBe(1715);
    expect(report.contacts.every((c) => !c.last_activity_month || /^\d{4}-\d{2}$/.test(c.last_activity_month))).toBe(true);
    expect(report.stats.duplicatesFlagged).toBe(10);
  });

  it("vistas derivadas aproximan las hojas del Excel", () => {
    const today = REF_DATE;
    const agenda = report.contacts.filter((c) => {
      const s = agendaStatus(c.stage_key, c.next_action_date, today);
      return (s === "Vencida" || s === "Hoy") && !isInviteCheck(c);
    });
    const invites = report.contacts.filter((c) => isInviteCheck(c));
    console.log("agenda", agenda.length, "(Excel 369) · invitaciones", invites.length, "(Excel 421)");
    console.log("warnings", report.warnings.length, report.warnings.slice(0, 5));
    console.log("reclasificaciones", report.stats.stageReclassified);
    expect(agenda.length).toBeGreaterThan(0);
  });
});
