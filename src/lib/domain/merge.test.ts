import { describe, expect, it } from "vitest";
import { defaultKeep, planMerge } from "./merge";

const keep = {
  id: 10, full_name: "Ana Pérez", company: "Constructora Sur", segment: "Constructora", country: "Sin dato",
  stage_key: "contactado", stage_raw: "1 · Contactado", priority: "B", owner_id: "flor", next_action: "Esperar respuesta",
  next_action_date: "2026-12-30", linkedin_url: null, followups_done: 1, created_on: "2026-05-01", created_by: "flor",
  amount_quoted_usd: null, duplicate_flag: false, duplicate_of: null, duplicate_note: null, updated_at: "2026-12-01T00:00:00Z",
};
const drop = {
  id: 25, full_name: "ana perez", company: "Sur Construcciones", segment: "Otros", country: "Uruguay",
  stage_key: "interes", stage_raw: "4 · Interés", priority: "A", owner_id: "rocio", next_action: "Enviar portfolio",
  next_action_date: "2026-12-24", linkedin_url: "https://linkedin.com/in/ana", followups_done: 3, created_on: "2026-03-10",
  created_by: "rocio", amount_quoted_usd: 5000, duplicate_flag: true, duplicate_of: 10, duplicate_note: "ya existe como ID 10",
  updated_at: "2026-12-20T00:00:00Z",
};

describe("unir contactos: qué valor queda", () => {
  it("conserva el contacto al que apunta 'duplicado de' (o el de menor ID)", () => {
    expect(defaultKeep(drop, keep)[0].id).toBe(10);
    expect(defaultKeep({ id: 7 }, { id: 3 })[0].id).toBe(3);
    expect(defaultKeep({ id: 3, duplicate_of: 7 }, { id: 7 })[0].id).toBe(7);
  });

  it("completa lo vacío, sugiere en conflictos y nunca pierde datos", () => {
    const p = planMerge(keep, drop);
    const row = (k: string) => p.rows.find((r) => r.key === k)!;
    // Iguales sin contar mayúsculas ni acentos: queda el que se conserva
    expect(row("full_name").status).toBe("same");
    // Vacíos en el que se conserva → se completan
    expect(row("country")).toMatchObject({ status: "fill", pick: "drop" });
    expect(row("linkedin_url")).toMatchObject({ status: "fill", pick: "drop" });
    expect(row("amount_quoted_usd")).toMatchObject({ status: "fill", pick: "drop" });
    // Estado actual → el que se actualizó más reciente (drop)
    expect(row("stage_key")).toMatchObject({ status: "conflict", pick: "drop" });
    expect(row("next_action")).toMatchObject({ status: "conflict", pick: "drop" });
    // Datos de la cuenta → el que se conserva
    expect(row("company")).toMatchObject({ status: "conflict", pick: "keep" });
    expect(row("segment")).toMatchObject({ status: "conflict", pick: "keep" });
    // Máximo / mínimo
    expect(row("followups_done").pick).toBe("drop");
    expect(row("created_on").pick).toBe("drop");

    expect(p.patch).toMatchObject({
      country: "Uruguay", linkedin_url: drop.linkedin_url, stage_key: "interes", stage_raw: "4 · Interés",
      followups_done: 3, created_on: "2026-03-10", created_by: "rocio",
    });
    expect(p.patch).not.toHaveProperty("company");
    expect(p.patch).not.toHaveProperty("full_name");
    // La marca de duplicado entre ellos dos desaparece (ya están unidos); el que se conserva no la tenía
    expect(p.patch).not.toHaveProperty("duplicate_flag");
    // Lo que no quedó queda registrado
    expect(p.note).toContain("Empresa: Sur Construcciones (ID 25)");
    expect(p.note).toContain("Etapa: contactado (ID 10)");
  });

  it("las elecciones del usuario mandan", () => {
    const p = planMerge(keep, drop, { stage_key: "keep", company: "drop" });
    expect(p.patch.stage_key).toBeUndefined();
    expect(p.patch.stage_raw).toBeUndefined();
    expect(p.patch.company).toBe("Sur Construcciones");
    expect(p.note).toContain("Empresa: Constructora Sur (ID 10)");
    expect(p.note).toContain("Etapa: interes (ID 25)");
  });

  it("marca de duplicado: se limpia si era entre ellos, se conserva si apunta a un tercero", () => {
    const flagged = { ...keep, duplicate_flag: true, duplicate_of: 25, duplicate_note: "con 25" };
    expect(planMerge(flagged, drop).patch).toMatchObject({ duplicate_flag: false, duplicate_of: null, duplicate_note: null });
    const third = { ...drop, duplicate_of: 99, duplicate_note: "con 99" };
    expect(planMerge(keep, third).patch).toMatchObject({ duplicate_flag: true, duplicate_of: 99, duplicate_note: "con 99" });
  });

  it("contactos idénticos: no hay nada que cambiar", () => {
    const p = planMerge(keep, { ...keep, id: 11 });
    expect(p.patch).toEqual({});
    expect(p.note).toBeNull();
    expect(p.conflicts + p.fills).toBe(0);
  });
});
