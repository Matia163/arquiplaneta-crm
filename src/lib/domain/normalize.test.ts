// Casos límite de los normalizadores (datos sucios del Excel, de la app o de la IA).
import { describe, expect, it } from "vitest";
import { agendaStatus, isInviteCheck } from "./agenda";
import {
  dedupeKey,
  normalizeCountry,
  normalizeDate,
  normalizeInt,
  normalizeMoney,
  normalizeMonth,
  normalizePriority,
  normalizeSegment,
  normalizeStage,
  normalizeVariant,
  referencedId,
} from "./normalize";

describe("normalizeDate · límites", () => {
  it.each([
    [null, null],
    [undefined, null],
    ["", null],
    ["   ", null],
    [0, null], // serial fuera de rango
    [-5, null],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
    [46372.75, "2026-12-16"], // serial con hora
    ["46372", "2026-12-16"],
    ["2026-02-29", null], // 2026 no es bisiesto
    ["2028-02-29", "2028-02-29"],
    ["2026-13-01", null],
    ["2026-00-10", null],
    ["2026-12-16T10:30:00Z", "2026-12-16"],
    ["1/1/2027", "2027-01-01"],
    ["01.02.2027", "2027-02-01"], // dd.mm.yyyy
    ["16/12/2026 10:30", "2026-12-16"], // con hora
    [" 16/12/2026 ", "2026-12-16"],
    ["32/01/2026", null],
    ["1899-12-31", null], // año absurdo
    ["16 de diciembre", null],
    [new Date(Number.NaN), null],
  ])("%j → %j", (raw, out) => expect(normalizeDate(raw)).toBe(out));
});

describe("normalizeMonth · límites", () => {
  it.each([
    ["2026-13", null],
    ["13/2026", null],
    ["2026/1", "2026-01"],
    ["set 2026", "2026-09"],
    ["Septiembre 2026", "2026-09"],
    ["diciembre de 2026", "2026-12"],
    ["xyz 2026", null],
    ["", null],
  ])("%j → %j", (raw, out) => expect(normalizeMonth(raw)).toBe(out));
});

describe("normalizeMoney / normalizeInt · límites", () => {
  it.each([
    ["USD 1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["1.234", 1234], // miles con punto (formato es)
    ["1.234.567", 1234567],
    ["1,234", 1234],
    ["12,5", 12.5],
    ["0,5", 0.5],
    ["US$ 2500", 2500],
    ["-", null],
    ["", null],
    ["abc", null],
    [Number.NaN, null],
    [1500, 1500],
  ])("%j → %j", (raw, out) => expect(normalizeMoney(raw)).toBe(out));
  it("enteros redondean", () => {
    expect(normalizeInt("2,6")).toBe(3);
    expect(normalizeInt(null)).toBeNull();
  });
});

describe("etapa / prioridad / variante / segmento / país · límites", () => {
  it("etapa", () => {
    expect(normalizeStage(null)).toBe("sin_etapa");
    expect(normalizeStage("   ")).toBe("sin_etapa");
    expect(normalizeStage("9 · No es prospecto")).toBe("no_prospecto");
    expect(normalizeStage("SOLICITUD ENVIADA")).toBe("solicitud_enviada");
    expect(normalizeStage(5)).toBe("reunion");
  });
  it("prioridad", () => {
    expect(normalizePriority(" a ")).toBe("A");
    expect(normalizePriority("Caliente 🔥")).toBe("caliente");
    expect(normalizePriority("BAJA")).toBe("C");
    expect(normalizePriority("urgente")).toBeNull();
  });
  it("variante acepta formas cortas", () => {
    expect(normalizeVariant("TEST A")).toBe("test_a");
    expect(normalizeVariant("test-b")).toBe("test_b");
    expect(normalizeVariant("Test C · valor")).toBe("test_c");
    expect(normalizeVariant("A")).toBe("test_a");
    expect(normalizeVariant("c")).toBe("test_c");
    expect(normalizeVariant("Previo")).toBe("previo");
    expect(normalizeVariant("D")).toBeNull();
    expect(normalizeVariant("abc")).toBeNull();
  });
  it("segmento", () => {
    expect(normalizeSegment(null)).toBe("Sin dato");
    expect(normalizeSegment("Por confirmar")).toBe("Sin dato");
    expect(normalizeSegment("CONSTRUCTORA / desarrolladora")).toBe("Desarrolladora");
    expect(normalizeSegment("Ingeniería MEP")).toBe("Ingeniería");
    expect(normalizeSegment("Gobierno")).toBe("Otros");
  });
  it("país", () => {
    expect(normalizeCountry("")).toBe("Sin dato");
    expect(normalizeCountry("E.E.U.U.")).toBe("Estados Unidos");
    expect(normalizeCountry("  uy ")).toBe("Uruguay");
    expect(normalizeCountry("Chile (por confirmar)")).toBe("Chile");
    expect(normalizeCountry("Argentina / Uruguay")).toBe("Argentina");
    expect(normalizeCountry("Perú")).toBe("Perú");
    expect(normalizeCountry("Alemania")).toBe("Otros países");
  });
});

describe("dedupeKey / referencedId · límites", () => {
  it("dedupeKey ignora acentos, mayúsculas, puntuación y razón social", () => {
    expect(dedupeKey("  José  PÉREZ ")).toBe("jose perez");
    expect(dedupeKey("Constructora Sur S.A.")).toBe(dedupeKey("constructora sur"));
    expect(dedupeKey("Estudio X (Uruguay) SRL")).toBe("estudio x");
    expect(dedupeKey(null)).toBe("");
    expect(dedupeKey("")).toBe("");
  });
  it("referencedId solo toma 'ID nnn' como palabra", () => {
    expect(referencedId("Sí: ya existe como ID 816 (Juan)")).toBe(816);
    expect(referencedId("id:  42")).toBe(42);
    expect(referencedId("Válido 12 contactos")).toBeNull();
    expect(referencedId("IDEA 5")).toBeNull();
    expect(referencedId(null)).toBeNull();
  });
});

describe("agenda · límites", () => {
  it("bordes de 0, 7 y 8 días", () => {
    const t = "2026-12-21";
    expect(agendaStatus("contactado", "2026-12-20", t)).toBe("Vencida");
    expect(agendaStatus("contactado", t, t)).toBe("Hoy");
    expect(agendaStatus("contactado", "2026-12-28", t)).toBe("Próximos 7 días");
    expect(agendaStatus("contactado", "2026-12-29", t)).toBe("Programada");
    expect(agendaStatus("contactado", null, t)).toBe("Sin fecha");
    expect(agendaStatus("ganado", "2020-01-01", t)).toBe("Cerrado");
    expect(agendaStatus("no_prospecto", "2020-01-01", t)).toBe("Cerrado");
    // cruce de año y de horario de verano no corren el día
    expect(agendaStatus("contactado", "2027-01-01", "2026-12-31")).toBe("Próximos 7 días");
  });
  it("invitación solo antes de conversar", () => {
    expect(isInviteCheck({ stage_key: "contactado", next_action: "Revisar aceptación" })).toBe(true);
    expect(isInviteCheck({ stage_key: "seguimiento", next_action: "Revisar aceptación" })).toBe(false);
    expect(isInviteCheck({ stage_key: "sin_etapa", next_action: null })).toBe(false);
  });
});
