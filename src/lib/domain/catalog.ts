// Catálogos del CRM. Mantener en sincronía con supabase/migrations/0001_schema.sql (tabla stages, enums).

export const STAGES = [
  { key: "sin_etapa", code: 0, label: "0 · Sin etapa / Por contactar" },
  { key: "solicitud_enviada", code: 0, label: "0 · Solicitud enviada" },
  { key: "contactado", code: 1, label: "1 · Contactado" },
  { key: "seguimiento", code: 2, label: "2 · Seguimiento enviado" },
  { key: "respondio_frio", code: 3, label: "3 · Respondió, frío" },
  { key: "interes", code: 4, label: "4 · Interés / en conversación" },
  { key: "reunion", code: 5, label: "5 · Reunión agendada" },
  { key: "presupuesto", code: 6, label: "6 · Presupuesto enviado" },
  { key: "ganado", code: 7, label: "7 · Ganado" },
  { key: "perdido", code: 8, label: "8 · Perdido / descartado" },
  { key: "no_prospecto", code: 9, label: "9 · No es prospecto" },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<
  StageKey,
  (typeof STAGES)[number]
>;
export const stageCode = (k: StageKey) => STAGE_BY_KEY[k].code;
export const isResponse = (k: StageKey) => stageCode(k) >= 3 && stageCode(k) <= 7;
export const isOpportunity = (k: StageKey) => stageCode(k) >= 4 && stageCode(k) <= 7;
export const isClosed = (k: StageKey) => stageCode(k) >= 7;
export const isExcluded = (k: StageKey) => stageCode(k) === 9;

export const PRIORITIES = [
  { key: "caliente", label: "🔥 Caliente", rank: 0 },
  { key: "A", label: "A", rank: 1 },
  { key: "B", label: "B", rank: 2 },
  { key: "C", label: "C", rank: 3 },
] as const;
export type Priority = (typeof PRIORITIES)[number]["key"];
export const PRIORITY_LABEL: Record<Priority, string> = Object.fromEntries(
  PRIORITIES.map((p) => [p.key, p.label]),
) as Record<Priority, string>;
export const priorityRank = (p: Priority | null | undefined) =>
  p ? PRIORITIES.find((x) => x.key === p)!.rank : 9;

export const VARIANTS = [
  { key: "test_a", label: "TEST A — Dolor operativo" },
  { key: "test_b", label: "TEST B — Beneficio directo" },
  { key: "test_c", label: "TEST C — Pregunta estratégica" },
  { key: "previo", label: "Previo al test" },
] as const;
export type Variant = (typeof VARIANTS)[number]["key"];
export const VARIANT_LABEL = Object.fromEntries(VARIANTS.map((v) => [v.key, v.label])) as Record<
  Variant,
  string
>;

export const LINKEDIN_STATUSES = [
  { key: "solicitud_enviada", label: "Solicitud enviada" },
  { key: "invitacion_pendiente", label: "Invitación pendiente" },
  { key: "esperando_aceptacion", label: "Esperando aceptación" },
  { key: "conexion_aceptada", label: "Conexión aceptada" },
  { key: "primer_mensaje_enviado", label: "Primer mensaje enviado" },
  { key: "seguimiento_enviado", label: "Seguimiento enviado" },
  { key: "respondio", label: "Respondió" },
  { key: "cierre_enviado", label: "Cierre enviado" },
] as const;
export type LinkedinStatus = (typeof LINKEDIN_STATUSES)[number]["key"];
export const LINKEDIN_LABEL = Object.fromEntries(
  LINKEDIN_STATUSES.map((v) => [v.key, v.label]),
) as Record<LinkedinStatus, string>;

export const SEGMENTS = [
  "Desarrolladora",
  "Constructora",
  "Estudio",
  "Ingeniería",
  "Empresa grande",
  "Retail",
  "Aliado",
  "Otros",
  "Sin dato",
] as const;
export type Segment = (typeof SEGMENTS)[number];

export const COUNTRIES = [
  "Argentina",
  "Uruguay",
  "Estados Unidos",
  "Chile",
  "España",
  "Paraguay",
  "México",
  "Perú",
  "Colombia",
  "Panamá",
  "Otros países",
  "Sin dato",
] as const;
export type Country = (typeof COUNTRIES)[number];

export const AGENDA_STATUSES = [
  "Vencida",
  "Hoy",
  "Próximos 7 días",
  "Programada",
  "Sin fecha",
  "Cerrado",
] as const;
export type AgendaStatus = (typeof AGENDA_STATUSES)[number];

export const TIMEZONE = "America/Montevideo";
