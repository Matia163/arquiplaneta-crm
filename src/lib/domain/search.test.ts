import { describe, expect, it } from "vitest";
import { applySearch, foldText, searchWords } from "./search";

const fakeQuery = () => {
  const calls: [string, ...unknown[]][] = [];
  const q = {
    calls,
    or: (s: string) => (calls.push(["or", s]), q),
    ilike: (c: string, p: string) => (calls.push(["ilike", c, p]), q),
  };
  return q;
};

describe("búsqueda de contactos", () => {
  it("pliega tildes y mayúsculas", () => {
    expect(foldText("José PÉREZ Ñandú")).toBe("jose perez nandu");
  });
  it("separa palabras y quita comodines / caracteres del filtro", () => {
    expect(searchWords("  Benítez,  José (COPESA) 100% ")).toEqual(["benitez", "jose", "copesa", "100"]);
    expect(searchWords("")).toEqual([]);
    expect(searchWords(null)).toEqual([]);
    expect(searchWords("a_b*c\\d\"e")).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("cada palabra es un filtro (se combinan con Y)", () => {
    const q = fakeQuery();
    applySearch(q, "Benitez José");
    expect(q.calls).toEqual([["ilike", "search_text", "%benitez%"], ["ilike", "search_text", "%jose%"]]);
  });
  it("número solo: ID exacto o dentro del texto", () => {
    const q = fakeQuery();
    applySearch(q, " 1234 ");
    expect(q.calls).toEqual([["or", "id.eq.1234,search_text.ilike.%1234%"]]);
  });
  it("vacío no filtra", () => {
    const q = fakeQuery();
    applySearch(q, "   ");
    expect(q.calls).toEqual([]);
  });
});
