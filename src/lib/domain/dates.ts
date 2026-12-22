// Fechas de calendario como 'AAAA-MM-DD', sin horas ni zonas (el "hoy" se toma en Montevideo).
const TIMEZONE = "America/Montevideo";

/** "Hoy" en Montevideo (coincide con crm_today() en la base). */
export const todayISO = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(now);

// Mediodía UTC: sumar días nunca cruza de fecha por horario de verano.
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

export function addDaysISO(iso: string, days: number): string {
  const d = at(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Suma días hábiles (lun–vie). Con 0 devuelve la misma fecha aunque caiga en fin de semana. */
export function addWorkdaysISO(iso: string, days: number): string {
  const d = at(iso);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6 !== 0) left--;
  }
  return d.toISOString().slice(0, 10);
}
