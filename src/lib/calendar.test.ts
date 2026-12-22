import { describe, expect, it } from "vitest";
import { buildIcs, eventTimes, googleCalendarLink, type MeetingEvent } from "./calendar";

const ev: MeetingEvent = {
  id: 42, full_name: "Ana Pérez", company: "Constructora Sur, S.A.", meeting_date: "2026-12-30", meeting_time: "10:30:00",
  owner_name: "Florencia", stage_label: "5 · Reunión agendada", next_action: "Preparar propuesta; llevar portfolio",
  linkedin_url: "https://linkedin.com/in/ana", contact_info: null,
};

describe("calendario: horarios", () => {
  it("con hora: 1 h de duración", () => {
    expect(eventTimes(ev)).toEqual({ allDay: false, start: "20261230T103000", end: "20261230T113000" });
  });
  it("sin hora: día completo (fin exclusivo al día siguiente, cruza fin de año)", () => {
    expect(eventTimes({ meeting_date: "2026-12-31", meeting_time: null })).toEqual({ allDay: true, start: "20261231", end: "20270101" });
  });
  it("reunión a las 23:30 termina al día siguiente", () => {
    expect(eventTimes({ meeting_date: "2026-12-31", meeting_time: "23:30" })).toEqual({ allDay: false, start: "20261231T233000", end: "20270101T003000" });
  });
});

describe("calendario: feed .ics", () => {
  const ics = buildIcs([ev, { ...ev, id: 43, meeting_time: null, full_name: "Bruno", company: null }], {
    name: "Reuniones", host: "crm.example", crmUrl: (id) => `https://crm.example/calendario?contacto=${id}`, now: new Date("2026-12-22T15:00:00Z"),
  });
  const lines = ics.split("\r\n");

  it("estructura válida con CRLF y un evento por contacto", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("UID:reunion-42@crm.example");
    expect(ics).toContain("DTSTAMP:20261222T150000Z");
  });
  it("hora local de Uruguay y día completo", () => {
    expect(ics).toContain("DTSTART;TZID=America/Montevideo:20261230T103000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261230");
    expect(ics).toContain("DTEND;VALUE=DATE:20261231");
  });
  it("escapa comas, punto y coma y saltos de línea", () => {
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:Reunión: Ana Pérez · Constructora Sur\\, S.A.");
    expect(unfolded).toContain("Próxima acción: Preparar propuesta\\; llevar portfolio\\n");
  });
  it("ninguna línea pasa de 75 bytes (RFC 5545)", () => {
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
  });
});

describe("calendario: enlace de Google", () => {
  it("abre Google Calendar con título, horario y zona", () => {
    const u = new URL(googleCalendarLink(ev, "https://crm.example/calendario?contacto=42"));
    expect(u.host).toBe("calendar.google.com");
    expect(u.searchParams.get("action")).toBe("TEMPLATE");
    expect(u.searchParams.get("text")).toBe("Reunión: Ana Pérez · Constructora Sur, S.A.");
    expect(u.searchParams.get("dates")).toBe("20261230T103000/20261230T113000");
    expect(u.searchParams.get("ctz")).toBe("America/Montevideo");
    expect(u.searchParams.get("details")).toContain("Ficha en el CRM: https://crm.example/calendario?contacto=42");
  });
  it("día completo sin zona horaria", () => {
    const u = new URL(googleCalendarLink({ ...ev, meeting_time: null }));
    expect(u.searchParams.get("dates")).toBe("20261230/20261231");
    expect(u.searchParams.has("ctz")).toBe(false);
  });
});
