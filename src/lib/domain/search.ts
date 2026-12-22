// Búsqueda de contactos: palabra por palabra, sin tildes ni mayúsculas, en cualquier orden.
// Se apoya en el campo calculado search_text de v_contacts (migración 20261222000012_search.sql).

/** Igual que crm_fold() en SQL: minúsculas y sin tildes. */
export const foldText = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Palabras a buscar (sin comodines de SQL ni caracteres que rompen el filtro). */
export function searchWords(raw: string | null | undefined): string[] {
  return foldText(raw ?? "")
    .replace(/[%_*\\(),"]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = any;

/**
 * Aplica la búsqueda a una consulta de v_contacts.
 * - Solo un número → ese ID, o el número dentro del texto (p. ej. un teléfono).
 * - Texto → cada palabra tiene que aparecer en nombre, empresa, próxima acción, contacto, LinkedIn o responsable.
 */
export function applySearch(q: Q, raw: string | null | undefined): Q {
  const words = searchWords(raw);
  if (!words.length) return q;
  if (words.length === 1 && /^\d+$/.test(words[0])) return q.or(`id.eq.${words[0]},search_text.ilike.%${words[0]}%`);
  for (const w of words) q = q.ilike("search_text", `%${w}%`);
  return q;
}
