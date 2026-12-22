// Exportación de contactos a Excel (.xlsx) o CSV. Se abre igual en Excel y en Google Sheets.
// Los encabezados son los mismos que entiende el importador: el archivo exportado se puede volver a importar
// (y con la regla de "no pisar datos" no cambia nada de lo que ya está cargado).
import type * as XLSXType from "xlsx";
import { LINKEDIN_LABEL, PRIORITY_LABEL, STAGE_BY_KEY, VARIANT_LABEL } from "./domain/catalog";
import type { Contact, ExportNote } from "./data";

type XLSX = typeof XLSXType;
type Cell = string | number | null;
type Col = { header: string; width: number; date?: true; get: (c: Contact) => Cell };

const txt = (v: string | null | undefined): Cell => (v == null || v === "" ? null : v);
const num = (v: number | string | null | undefined): Cell => (v == null || v === "" ? null : Number(v));

/** 'AAAA-MM-DD' → número de serie de Excel (sin corrimiento por zona horaria). */
export function isoToSerial(iso: string | null | undefined): number | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569;
}

export const EXPORT_COLUMNS: Col[] = [
  { header: "ID", width: 7, get: (c) => c.id },
  { header: "Nombre", width: 28, get: (c) => c.full_name },
  { header: "Empresa", width: 26, get: (c) => txt(c.company) },
  { header: "Segmento", width: 15, get: (c) => c.segment },
  { header: "País", width: 14, get: (c) => c.country },
  { header: "Responsable", width: 12, get: (c) => txt(c.owner_name) },
  { header: "Etapa", width: 26, get: (c) => STAGE_BY_KEY[c.stage_key]?.label ?? c.stage_label },
  { header: "Prioridad", width: 11, get: (c) => (c.priority ? PRIORITY_LABEL[c.priority] : null) },
  { header: "Variante (TEST)", width: 26, get: (c) => (c.message_variant ? VARIANT_LABEL[c.message_variant] : null) },
  { header: "Estado LinkedIn", width: 20, get: (c) => (c.linkedin_status ? LINKEDIN_LABEL[c.linkedin_status] : null) },
  { header: "URL LinkedIn", width: 34, get: (c) => txt(c.linkedin_url) },
  { header: "Próxima acción", width: 40, get: (c) => txt(c.next_action) },
  { header: "Fecha próxima acción (Prox. vto.)", width: 14, date: true, get: (c) => isoToSerial(c.next_action_date) },
  { header: "Estado agenda [Auto]", width: 15, get: (c) => c.agenda_status },
  { header: "Fecha alta (carga)", width: 12, date: true, get: (c) => isoToSerial(c.created_on) },
  { header: "Mes última actividad", width: 11, get: (c) => txt(c.last_activity_month) },
  { header: "Fecha último msj", width: 12, date: true, get: (c) => isoToSerial(c.last_message_date) },
  { header: "Último en escribir", width: 12, get: (c) => txt(c.last_writer) },
  { header: "Contacto (mail / tel)", width: 24, get: (c) => txt(c.contact_info) },
  { header: "Mensaje sugerido", width: 40, get: (c) => txt(c.suggested_message) },
  { header: "Último mensaje LinkedIn", width: 40, get: (c) => txt(c.last_linkedin_message) },
  { header: "Fuente", width: 14, get: (c) => txt(c.source) },
  { header: "Estado operativo", width: 30, get: (c) => txt(c.operational_status) },
  { header: "Seguimientos realizados", width: 8, get: (c) => num(c.followups_done) },
  { header: "Tipo de seguimiento", width: 14, get: (c) => txt(c.followup_type) },
  { header: "Fecha reunión", width: 12, date: true, get: (c) => isoToSerial(c.meeting_date) },
  { header: "Fecha presupuesto", width: 12, date: true, get: (c) => isoToSerial(c.quote_sent_date) },
  { header: "Importe presupuestado (USD)", width: 12, get: (c) => num(c.amount_quoted_usd) },
  { header: "Importe contratado (USD)", width: 12, get: (c) => num(c.amount_contracted_usd) },
  { header: "Facturación real (USD)", width: 12, get: (c) => num(c.amount_invoiced_usd) },
  { header: "Motivo pérdida", width: 24, get: (c) => txt(c.loss_reason) },
  { header: "Control de datos", width: 24, get: (c) => txt(c.data_quality_note) },
  {
    header: "Posible duplicado",
    width: 24,
    get: (c) =>
      c.duplicate_flag ? (c.duplicate_note ?? (c.duplicate_of ? `Posible duplicado de ID ${c.duplicate_of}` : "Sí")) : null,
  },
];

const NOTE_KIND: Record<string, string> = { manual: "Manual", operativa: "Operativa", sistema: "Sistema", import: "Importada" };

function sheetFrom(X: XLSX, header: string[], rows: Cell[][], widths: number[], dateCols: number[], fmt: string) {
  const ws = X.utils.aoa_to_sheet([header, ...rows]);
  for (let r = 1; r <= rows.length; r++) {
    for (const c of dateCols) {
      const cell = ws[X.utils.encode_cell({ r, c })];
      if (cell && cell.t === "n") cell.z = fmt;
    }
  }
  ws["!cols"] = widths.map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: header.length - 1 } }) };
  return ws;
}

/** Libro con hoja "Contactos" (re-importable) y hoja "Notas" (historial de cada contacto). */
export function buildContactsWorkbook(X: XLSX, contacts: Contact[], notes: ExportNote[], memberName: (id: string | null) => string | null) {
  const wb = X.utils.book_new();
  const dateCols = EXPORT_COLUMNS.flatMap((c, i) => (c.date ? [i] : []));
  X.utils.book_append_sheet(
    wb,
    sheetFrom(
      X,
      EXPORT_COLUMNS.map((c) => c.header),
      contacts.map((c) => EXPORT_COLUMNS.map((col) => col.get(c))),
      EXPORT_COLUMNS.map((c) => c.width),
      dateCols,
      "dd/mm/yyyy",
    ),
    "Contactos",
  );
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const noteRows: Cell[][] = notes
    .filter((n) => byId.has(n.contact_id))
    .map((n) => {
      const d = new Date(n.created_at);
      const serial = isNaN(d.getTime()) ? null : d.getTime() / 86400000 + 25569 - d.getTimezoneOffset() / 1440;
      return [n.contact_id, byId.get(n.contact_id)!.full_name, serial, memberName(n.author_id), NOTE_KIND[n.kind] ?? n.kind, n.body];
    });
  X.utils.book_append_sheet(
    wb,
    sheetFrom(X, ["ID contacto", "Contacto", "Fecha", "Autor", "Tipo", "Nota"], noteRows, [9, 28, 16, 12, 11, 80], [2], "dd/mm/yyyy hh:mm"),
    "Notas",
  );
  return wb;
}

/** CSV de una sola hoja (sin notas), con fechas AAAA-MM-DD que Google Sheets y Excel reconocen. */
export function buildContactsCsv(X: XLSX, contacts: Contact[]) {
  const rows = contacts.map((c) =>
    EXPORT_COLUMNS.map((col) => {
      const v = col.get(c);
      if (col.date && typeof v === "number") {
        const d = new Date((v - 25569) * 86400000);
        return d.toISOString().slice(0, 10);
      }
      return v;
    }),
  );
  const ws = X.utils.aoa_to_sheet([EXPORT_COLUMNS.map((c) => c.header), ...rows]);
  // BOM para que Excel lea bien los acentos.
  return "\uFEFF" + X.utils.sheet_to_csv(ws);
}
