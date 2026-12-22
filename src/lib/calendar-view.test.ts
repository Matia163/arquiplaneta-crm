import { describe, expect, it } from "vitest";
import { addMonths, fmtRange, fmtTime, hourLabel, layoutDay, rangeTitle, shift, visibleDays, type CalEvent } from "./calendar-view";
import { eventsFromIcs, normalizeGoogleIcalUrl } from "./google-ical";

const ev = (key: string, start: number, end: number): CalEvent => ({ key, source: "crm", title: key, date: "2026-12-22", endDate: "2026-12-22", allDay: false, start, end });

describe("vista de calendario", () => {
  it("semana de domingo a sábado y mes con semanas completas", () => {
    expect(visibleDays("week", "2026-12-22")).toEqual(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    const dec = visibleDays("month", "2026-12-22");
    expect(dec[0]).toBe("2026-11-29");
    expect(dec).toHaveLength(35);
    expect(dec.at(-1)).toBe("2027-01-02");
    expect(visibleDays("month", "2026-08-10")).toHaveLength(42); // agosto 2026 empieza sábado
  });
  it("navegar: mes con días que no existen (31 → 28 feb)", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(shift("week", "2026-12-29", 1)).toBe("2027-01-05");
    expect(shift("day", "2026-12-31", 1)).toBe("2027-01-01");
  });
  it("títulos como Google", () => {
    expect(rangeTitle("day", "2026-12-22")).toBe("22 diciembre 2026");
    expect(rangeTitle("month", "2026-12-22")).toBe("diciembre 2026");
    expect(rangeTitle("week", "2026-12-29")).toBe("dic 2026 – ene 2027");
    expect(rangeTitle("week", "2026-12-22")).toBe("diciembre 2026");
  });
  it("horas", () => {
    expect(fmtTime(600)).toBe("10am");
    expect(fmtTime(630)).toBe("10:30am");
    expect(fmtTime(720)).toBe("12pm");
    expect(fmtTime(0)).toBe("12am");
    expect(fmtRange(870, 930)).toBe("2:30 – 3:30pm");
    expect(fmtRange(630, 780)).toBe("10:30am – 1pm");
    expect(hourLabel(0)).toBe("");
    expect(hourLabel(13)).toBe("1 PM");
  });
  it("eventos superpuestos se reparten en columnas; los separados ocupan todo el ancho", () => {
    const p = layoutDay([ev("a", 600, 660), ev("b", 630, 690), ev("c", 720, 780), ev("d", 640, 650)], 48);
    const by = Object.fromEntries(p.map((x) => [x.key, x]));
    expect(by.a).toMatchObject({ col: 0, cols: 3, top: 480 });
    expect(by.b).toMatchObject({ col: 1, cols: 3 });
    expect(by.d).toMatchObject({ col: 2, cols: 3 });
    expect(by.c).toMatchObject({ col: 0, cols: 1, height: 48 });
    // Muy corto: altura mínima legible
    expect(layoutDay([ev("x", 600, 605)], 48)[0].height).toBeGreaterThanOrEqual(18);
  });
});

describe("Google Calendar (dirección secreta iCal)", () => {
  it("solo acepta direcciones iCal de calendar.google.com", () => {
    const ok = "https://calendar.google.com/calendar/ical/flor%40gmail.com/private-abc123/basic.ics";
    expect(normalizeGoogleIcalUrl(ok)).toBe(ok);
    expect(normalizeGoogleIcalUrl(ok.replace("https", "webcal"))).toBe(ok);
    expect(normalizeGoogleIcalUrl(`${ok}?x=1`)).toBe(ok);
    for (const bad of [
      "http://calendar.google.com/calendar/ical/a/b/basic.ics",
      "https://calendar.google.com.evil.com/calendar/ical/a/b/basic.ics",
      "https://evil.com/calendar/ical/a/b/basic.ics",
      "https://user@calendar.google.com/calendar/ical/a/b/basic.ics",
      "https://calendar.google.com:8080/calendar/ical/a/b/basic.ics",
      "https://calendar.google.com/calendar/embed?src=a",
      "https://169.254.169.254/latest/meta-data",
      "",
      null,
    ]) expect(normalizeGoogleIcalUrl(bad)).toBeNull();
  });

  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:a@google.com", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261226", "SUMMARY:Feriado", "END:VEVENT",
    "BEGIN:VEVENT", "UID:b@google.com", "DTSTART:20261222T130000Z", "DTEND:20261222T140000Z", "SUMMARY:Reunión inicial", "LOCATION:Google Meet", "END:VEVENT",
    "BEGIN:VEVENT", "UID:c@google.com", "DTSTART;TZID=America/Argentina/Buenos_Aires:20261201T090000", "DTEND;TZID=America/Argentina/Buenos_Aires:20261201T093000",
    "RRULE:FREQ=WEEKLY;BYDAY=TU", "EXDATE;TZID=America/Argentina/Buenos_Aires:20261215T090000", "SUMMARY:Semanal", "END:VEVENT",
    "BEGIN:VEVENT", "UID:c@google.com", "RECURRENCE-ID;TZID=America/Argentina/Buenos_Aires:20261222T090000",
    "DTSTART;TZID=America/Argentina/Buenos_Aires:20261222T110000", "DTEND;TZID=America/Argentina/Buenos_Aires:20261222T113000", "SUMMARY:Semanal movida", "END:VEVENT",
    "BEGIN:VEVENT", "UID:d@google.com", "DTSTART:20261223T150000Z", "DTEND:20261223T160000Z", "STATUS:CANCELLED", "SUMMARY:Cancelado", "END:VEVENT",
    "BEGIN:VEVENT", "UID:e@google.com", "DTSTART:20261223T020000Z", "DTEND:20261223T030000Z", "SUMMARY:Noche", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("lee eventos en hora de Uruguay: todo el día, con hora, repetidos, excepciones y cancelados", () => {
    const evs = eventsFromIcs(ics, "2026-12-20", "2026-12-26");
    const t = (title: string) => evs.filter((e) => e.title === title);
    expect(t("Feriado")).toEqual([expect.objectContaining({ date: "2026-12-24", endDate: "2026-12-25", allDay: true })]);
    expect(t("Reunión inicial")).toEqual([expect.objectContaining({ date: "2026-12-22", start: 600, end: 660, allDay: false, location: "Google Meet" })]);
    // La del 22 se movió a las 11; la del 15 está excluida y queda fuera del rango
    expect(t("Semanal")).toHaveLength(0);
    expect(t("Semanal movida")).toEqual([expect.objectContaining({ date: "2026-12-22", start: 660, end: 690 })]);
    expect(t("Cancelado")).toHaveLength(0);
    // 02:00 UTC del 23 = 23:00 del 22 en Uruguay
    expect(t("Noche")).toEqual([expect.objectContaining({ date: "2026-12-22", start: 1380, end: 1440 })]);
  });

  it("repeticiones dentro del rango y sin la fecha excluida", () => {
    const evs = eventsFromIcs(ics, "2026-12-01", "2026-12-31").filter((e) => e.title.startsWith("Semanal"));
    expect(evs.map((e) => `${e.date} ${e.start}`)).toEqual(["2026-12-01 540", "2026-12-08 540", "2026-12-22 660", "2026-12-29 540"]);
  });
});
