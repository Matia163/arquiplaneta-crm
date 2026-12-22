"use client";
import clsx from "clsx";
import { CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Link2, MapPin, Plus, RefreshCw, Rss, Unlink, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarFeeds } from "@/components/calendar-feeds";
import { useScope } from "@/components/providers";
import { todayISO } from "@/components/ui";
import { CAL_TZ, eventTitle, googleCalendarLink, type MeetingEvent } from "@/lib/calendar";
import {
  addDays, DOW_LETTER, DOW_SHORT, fmtRange, fmtTime, hourLabel, layoutDay, MONTHS, MONTHS_SHORT, onDay, parseISO, rangeTitle,
  shift, startOfWeek, visibleDays, type CalEvent, type View,
} from "@/lib/calendar-view";
import { STAGE_BY_KEY, STAGES } from "@/lib/domain/catalog";
import { useGoogleEvents, useMe, useMeetings, useSetGoogleCalendar, useTeam, useUpdateContact, type Meeting } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

const HOUR = 48; // px por hora
const COLOR = { crm: "#3f51b5", google: "#039be5" } as const;
const SOURCE_LABEL = { crm: "Reuniones del CRM", google: "Google Calendar" } as const;

function nowInTz() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: CAL_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

const longDate = (iso: string) =>
  parseISO(iso).toLocaleDateString("es-UY", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export default function CalendarioPage() {
  const today = todayISO();
  const { owner, openContact } = useScope();
  const { data: me } = useMe();
  const { data: team } = useTeam();
  const [view, setView] = useState<View>("week");
  const [anchor, setAnchor] = useState(today);
  const [show, setShow] = useState({ crm: true, google: true });
  const [creating, setCreating] = useState<{ date: string; time: string } | null>(null);
  const [pop, setPop] = useState<{ ev: CalEvent; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<"feeds" | "google" | null>(null);
  const [now, setNow] = useState(nowInTz);

  useEffect(() => {
    const v = localStorage.getItem("crm.calView");
    if (v === "day" || v === "week" || v === "month") setView(v);
    const t = setInterval(() => setNow(nowInTz()), 60_000);
    return () => clearInterval(t);
  }, []);
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem("crm.calView", v);
  };

  const days = useMemo(() => visibleDays(view, anchor), [view, anchor]);
  const from = days[0], to = days[days.length - 1];
  const meetings = useMeetings(from, to, owner || undefined);
  const google = useGoogleEvents(from, to, !!me?.googleCalendar && show.google);
  const ownerName = (id: string | null) => team?.find((t) => t.id === id)?.name ?? null;

  const events = useMemo(() => {
    const crm: CalEvent[] = show.crm
      ? (meetings.data ?? []).map((m) => {
          const t = m.meeting_time?.split(":").map(Number);
          const start = t ? t[0] * 60 + (t[1] || 0) : undefined;
          return {
            key: `crm-${m.id}`, source: "crm", title: m.full_name, subtitle: m.company ?? undefined,
            date: m.meeting_date, endDate: m.meeting_date, allDay: start == null, start, end: start == null ? undefined : Math.min(start + 60, 1440),
            contactId: m.id,
          };
        })
      : [];
    // Si una reunión del CRM ya se agregó a Google, no mostrarla dos veces.
    const crmTitles = new Set((meetings.data ?? []).map((m) => `${m.meeting_date}|${eventTitle(m)}`));
    const g: CalEvent[] = show.google
      ? (google.data?.events ?? [])
          .filter((e) => !(show.crm && crmTitles.has(`${e.date}|${e.title}`)))
          .map((e) => ({ ...e, key: `g-${e.id}`, source: "google" as const }))
      : [];
    return [...crm, ...g];
  }, [meetings.data, google.data, show]);

  const meetingById = useMemo(() => new Map((meetings.data ?? []).map((m) => [m.id, m])), [meetings.data]);
  const openEvent = (ev: CalEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setPop({ ev, x: r.right + 8 + 380 > window.innerWidth ? Math.max(8, r.left - 388) : r.right + 8, y: Math.min(r.top, window.innerHeight - 280) });
  };

  return (
    <div className="-mx-8 -my-6 flex h-screen flex-col bg-white">
      {/* Barra superior */}
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-2.5">
        <h1 className="mr-4 text-[22px] font-normal text-slate-700">Calendario</h1>
        <button className="rounded-full border border-slate-300 px-5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={() => setAnchor(today)}>
          Hoy
        </button>
        <div className="flex">
          <IconBtn label="Anterior" onClick={() => setAnchor((a) => shift(view, a, -1))}><ChevronLeft size={20} /></IconBtn>
          <IconBtn label="Siguiente" onClick={() => setAnchor((a) => shift(view, a, 1))}><ChevronRight size={20} /></IconBtn>
        </div>
        <h2 className="text-[22px] font-normal text-slate-800 first-letter:uppercase">{rangeTitle(view, anchor)}</h2>
        <div className="ml-auto flex items-center gap-2">
          {(meetings.isFetching || google.isFetching) && <RefreshCw size={15} className="animate-spin text-slate-400" />}
          <div className="relative">
            <select
              aria-label="Vista"
              value={view}
              onChange={(e) => changeView(e.target.value as View)}
              className="appearance-none rounded-full border border-slate-300 bg-white py-1.5 pl-4 pr-9 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none"
            >
              <option value="day">Día</option>
              <option value="week">Semana</option>
              <option value="month">Mes</option>
            </select>
            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-600" />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Panel izquierdo */}
        <aside className="w-64 shrink-0 overflow-y-auto px-3 py-4">
          <button
            className="flex items-center gap-3 rounded-2xl bg-white py-3.5 pl-4 pr-6 text-sm font-medium text-slate-700 shadow-[0_1px_3px_rgba(60,64,67,.3),0_4px_8px_3px_rgba(60,64,67,.15)] hover:bg-slate-50"
            onClick={() => setCreating({ date: anchor < today && view !== "day" ? today : anchor, time: "10:00" })}
          >
            <Plus size={22} className="text-navy-900" /> Crear
          </button>
          <MiniMonth selected={anchor} today={today} onPick={(d) => setAnchor(d)} />
          <h3 className="mt-6 px-2 text-sm font-medium text-slate-700">Mis calendarios</h3>
          <ul className="mt-1 space-y-0.5">
            <CalToggle color={COLOR.crm} label={`Reuniones del CRM${owner ? ` · ${ownerName(owner)}` : ""}`} checked={show.crm} onChange={(v) => setShow((s) => ({ ...s, crm: v }))} />
            {me?.googleCalendar ? (
              <CalToggle
                color={COLOR.google}
                label="Mi Google Calendar"
                checked={show.google}
                onChange={(v) => setShow((s) => ({ ...s, google: v }))}
                action={<button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Configurar conexión" onClick={() => setDialog("google")}><Link2 size={14} /></button>}
              />
            ) : (
              <li>
                <button className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm text-[#1a73e8] hover:bg-slate-50" onClick={() => setDialog("google")}>
                  <Link2 size={16} /> Conectar mi Google Calendar
                </button>
              </li>
            )}
          </ul>
          {google.data?.error && (
            <p className="mx-2 mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
              Google Calendar: {google.data.error} <button className="underline" onClick={() => setDialog("google")}>Revisar</button>
            </p>
          )}
          {google.error && <p className="mx-2 mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">{google.error.message}</p>}
          <button className="mt-4 flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm text-slate-600 hover:bg-slate-50" onClick={() => setDialog("feeds")}>
            <Rss size={16} /> Ver reuniones del CRM en Google
          </button>
        </aside>

        {/* Vista principal */}
        <section className="mb-3 mr-3 flex min-w-0 flex-1 flex-col overflow-hidden rounded-3xl border border-slate-200">
          {meetings.error && <p className="bg-red-50 px-4 py-2 text-sm text-red-700">{meetings.error.message}</p>}
          {view === "month" ? (
            <MonthGrid
              days={days} anchor={anchor} today={today} events={events}
              onDay={(d) => { setAnchor(d); changeView("day"); }}
              onCreate={(d) => setCreating({ date: d, time: "10:00" })}
              onEvent={openEvent}
            />
          ) : (
            <TimeGrid
              key={view}
              days={days} today={today} now={now} events={events}
              onDay={(d) => { setAnchor(d); changeView("day"); }}
              onSlot={(d, min) => setCreating({ date: d, time: `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}` })}
              onEvent={openEvent}
            />
          )}
        </section>
      </div>

      {pop && (
        <EventPopover
          pop={pop}
          meeting={pop.ev.contactId ? meetingById.get(pop.ev.contactId) : undefined}
          ownerName={ownerName}
          onClose={() => setPop(null)}
          onOpenContact={(id) => { setPop(null); openContact(id); }}
        />
      )}
      {creating && <NewMeeting date={creating.date} time={creating.time} onClose={() => setCreating(null)} />}
      {dialog === "feeds" && (
        <Modal onClose={() => setDialog(null)} wide>
          <CalendarFeeds />
        </Modal>
      )}
      {dialog === "google" && <GoogleConnect connected={!!me?.googleCalendar} onClose={() => setDialog(null)} />}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="grid h-9 w-9 place-items-center rounded-full text-slate-600 hover:bg-slate-100">
      {children}
    </button>
  );
}

function CalToggle({ color, label, checked, onChange, action }: { color: string; label: string; checked: boolean; onChange: (v: boolean) => void; action?: React.ReactNode }) {
  return (
    <li className="group flex items-center rounded-md hover:bg-slate-50">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-1.5 text-sm text-slate-700">
        <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-sm border-2" style={{ borderColor: color, background: checked ? color : "transparent" }}>
          {checked && <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-white"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>}
        </span>
        <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="truncate">{label}</span>
      </label>
      {action}
    </li>
  );
}

function MiniMonth({ selected, today, onPick }: { selected: string; today: string; onPick: (d: string) => void }) {
  const [month, setMonth] = useState(selected.slice(0, 8) + "01");
  useEffect(() => setMonth(selected.slice(0, 8) + "01"), [selected]);
  const days = visibleDays("month", month);
  const grid = days.length < 42 ? [...days, ...Array.from({ length: 42 - days.length }, (_, i) => addDays(days[days.length - 1], i + 1))] : days;
  const m = parseISO(month);
  const selWeek = startOfWeek(selected);
  return (
    <div className="mt-5 px-1">
      <div className="flex items-center justify-between pl-2">
        <span className="text-sm font-medium text-slate-700 first-letter:uppercase">{MONTHS[m.getUTCMonth()]} {m.getUTCFullYear()}</span>
        <div className="flex">
          <button aria-label="Mes anterior" className="grid h-7 w-7 place-items-center rounded-full text-slate-600 hover:bg-slate-100" onClick={() => setMonth(shift("month", month, -1))}><ChevronLeft size={16} /></button>
          <button aria-label="Mes siguiente" className="grid h-7 w-7 place-items-center rounded-full text-slate-600 hover:bg-slate-100" onClick={() => setMonth(shift("month", month, 1))}><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-[10px] font-medium text-slate-500">
        {DOW_LETTER.map((d) => <div key={d} className="py-1">{d}</div>)}
        {grid.map((d) => {
          const out = d.slice(0, 7) !== month.slice(0, 7);
          return (
            <button
              key={d}
              onClick={() => onPick(d)}
              className={clsx(
                "mx-auto my-px grid h-7 w-7 place-items-center rounded-full text-[11px]",
                d === today ? "bg-[#1a73e8] font-medium text-white" : d === selected ? "bg-[#c2e7ff] font-medium text-[#001d35]" : startOfWeek(d) === selWeek ? "text-slate-800 hover:bg-slate-100" : out ? "text-slate-400 hover:bg-slate-100" : "text-slate-700 hover:bg-slate-100",
              )}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EventChip({ ev, onClick, compact }: { ev: CalEvent; onClick: (el: HTMLElement) => void; compact?: boolean }) {
  const bg = COLOR[ev.source];
  if (!ev.allDay && compact) {
    return (
      <button onClick={(e) => { e.stopPropagation(); onClick(e.currentTarget); }} className="flex w-full items-center gap-1.5 truncate rounded px-1.5 py-px text-left text-xs text-slate-700 hover:bg-slate-100">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: bg }} />
        <span className="shrink-0">{fmtTime(ev.start!)}</span>
        <span className="truncate font-medium">{ev.title}</span>
      </button>
    );
  }
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick(e.currentTarget); }} className="block w-full truncate rounded px-2 py-px text-left text-xs font-medium text-white hover:brightness-95" style={{ background: bg }}>
      {ev.title}
    </button>
  );
}

function TimeGrid({
  days, today, now, events, onDay: goDay, onSlot, onEvent,
}: {
  days: string[]; today: string; now: { date: string; min: number }; events: CalEvent[];
  onDay: (d: string) => void; onSlot: (d: string, min: number) => void; onEvent: (ev: CalEvent, el: HTMLElement) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = days.includes(now.date) ? now.min - 120 : 7 * 60;
    scroller.current?.scrollTo({ top: (Math.max(0, target) / 60) * HOUR });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]]);
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;
  const allDay = days.map((d) => events.filter((e) => onDay(e, d) && (e.allDay || e.date !== e.endDate)));
  const hasAllDay = allDay.some((l) => l.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid border-b border-slate-200 pr-[10px]" style={{ gridTemplateColumns: cols }}>
        <div className="flex items-end justify-center pb-1 text-[10px] text-slate-500">GMT-03</div>
        {days.map((d, i) => (
          <div key={d} className="flex flex-col items-center pb-1 pt-2">
            <span className={clsx("text-[11px] font-medium", d === today ? "text-[#1a73e8]" : "text-slate-600")}>{DOW_SHORT[parseISO(d).getUTCDay()]}</span>
            <button
              onClick={() => goDay(d)}
              className={clsx("mt-0.5 grid h-11 w-11 place-items-center rounded-full text-2xl", d === today ? "bg-[#1a73e8] text-white" : "text-slate-700 hover:bg-slate-100")}
            >
              {Number(d.slice(8))}
            </button>
            {hasAllDay && (
              <div className="mt-1 w-full space-y-0.5 px-1">
                {allDay[i].slice(0, 3).map((e) => <EventChip key={e.key} ev={e} onClick={(el) => onEvent(e, el)} />)}
                {allDay[i].length > 3 && <div className="px-1 text-[11px] text-slate-500">+{allDay[i].length - 3} más</div>}
              </div>
            )}
          </div>
        ))}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-scroll">
        <div className="relative grid" style={{ gridTemplateColumns: cols, height: 24 * HOUR }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] text-slate-500" style={{ top: h * HOUR }}>{hourLabel(h)}</span>
            ))}
          </div>
          {days.map((d) => {
            const placed = layoutDay(events.filter((e) => e.date === d && e.date === e.endDate), HOUR);
            return (
              <div
                key={d}
                className="relative cursor-pointer border-l border-slate-200"
                style={{ backgroundImage: `repeating-linear-gradient(to bottom, #e2e8f0 0, #e2e8f0 1px, transparent 1px, transparent ${HOUR}px)` }}
                onClick={(e) => {
                  const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                  onSlot(d, Math.min(23 * 60 + 30, Math.floor((y / HOUR) * 2) * 30));
                }}
              >
                {placed.map((p) => {
                  const short = p.height < 34;
                  return (
                    <button
                      key={p.key}
                      onClick={(e) => { e.stopPropagation(); onEvent(p, e.currentTarget); }}
                      className="absolute overflow-hidden rounded-md border border-white px-1.5 text-left text-white shadow-sm hover:z-20 hover:brightness-95"
                      style={{
                        top: p.top + 1, height: p.height - 2, background: COLOR[p.source],
                        left: `calc(${(p.col / p.cols) * 100}% + 1px)`, width: `calc(${100 / p.cols}% - ${p.col === p.cols - 1 ? 10 : 2}px)`, zIndex: 10 + p.col,
                      }}
                    >
                      {short ? (
                        <div className="truncate text-[11px] leading-[16px]"><span className="font-medium">{p.title}</span>, {fmtTime(p.start!)}</div>
                      ) : (
                        <>
                          <div className="truncate pt-0.5 text-xs font-medium leading-4">{p.title}</div>
                          <div className="truncate text-[11px] leading-4 opacity-90">{fmtRange(p.start!, p.end ?? p.start! + 60)}</div>
                          {p.subtitle && p.height > 60 && <div className="truncate text-[11px] leading-4 opacity-90">{p.subtitle}</div>}
                        </>
                      )}
                    </button>
                  );
                })}
                {d === now.date && (
                  <div className="pointer-events-none absolute inset-x-0 z-30" style={{ top: (now.min / 60) * HOUR }}>
                    <div className="relative h-0.5 bg-[#ea4335]"><span className="absolute -left-1.5 -top-[5px] h-3 w-3 rounded-full bg-[#ea4335]" /></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthGrid({
  days, anchor, today, events, onDay: goDay, onCreate, onEvent,
}: {
  days: string[]; anchor: string; today: string; events: CalEvent[];
  onDay: (d: string) => void; onCreate: (d: string) => void; onEvent: (ev: CalEvent, el: HTMLElement) => void;
}) {
  const weeks = days.length / 7;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-7">
        {DOW_SHORT.map((d) => <div key={d} className="border-l border-slate-200 pt-1.5 text-center text-[11px] font-medium text-slate-600 first:border-l-0">{d}</div>)}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {days.map((d, i) => {
          const list = events
            .filter((e) => onDay(e, d))
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.start ?? 0) - (b.start ?? 0));
          const out = d.slice(0, 7) !== anchor.slice(0, 7);
          const day = Number(d.slice(8));
          return (
            <div key={d} className={clsx("min-h-0 cursor-pointer overflow-hidden border-l border-t border-slate-200 px-1 pb-1", i % 7 === 0 && "border-l-0")} onClick={() => onCreate(d)}>
              <div className="flex justify-center pt-1">
                <button
                  onClick={(e) => { e.stopPropagation(); goDay(d); }}
                  className={clsx("grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs font-medium", d === today ? "bg-[#1a73e8] text-white" : out ? "text-slate-400 hover:bg-slate-100" : "text-slate-700 hover:bg-slate-100")}
                >
                  {day === 1 ? `${day} ${MONTHS_SHORT[parseISO(d).getUTCMonth()]}` : day}
                </button>
              </div>
              <div className="mt-0.5 space-y-px">
                {list.slice(0, 3).map((e) => <EventChip key={e.key} ev={e} compact onClick={(el) => onEvent(e, el)} />)}
                {list.length > 3 && (
                  <button className="w-full rounded px-1.5 text-left text-xs font-medium text-slate-600 hover:bg-slate-100" onClick={(e) => { e.stopPropagation(); goDay(d); }}>
                    {list.length - 3} más
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EventPopover({
  pop, meeting, ownerName, onClose, onOpenContact,
}: {
  pop: { ev: CalEvent; x: number; y: number }; meeting?: Meeting; ownerName: (id: string | null) => string | null;
  onClose: () => void; onOpenContact: (id: number) => void;
}) {
  const { ev } = pop;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const when = `${longDate(ev.date)}${ev.endDate !== ev.date ? ` – ${longDate(ev.endDate)}` : ""}${ev.allDay ? "" : ` · ${fmtRange(ev.start!, ev.end ?? ev.start! + 60)}`}`;
  const meetingEvent: MeetingEvent | null = meeting
    ? { ...meeting, owner_name: ownerName(meeting.owner_id), stage_label: STAGE_BY_KEY[meeting.stage_key]?.label }
    : null;

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="fixed z-50 w-[380px] rounded-2xl bg-[#f0f4f9] p-2 shadow-[0_4px_8px_3px_rgba(60,64,67,.15),0_1px_3px_rgba(60,64,67,.3)]" style={{ left: pop.x, top: Math.max(8, pop.y) }}>
        <div className="flex justify-end">
          <button aria-label="Cerrar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-slate-600 hover:bg-slate-200"><X size={18} /></button>
        </div>
        <div className="space-y-3 px-4 pb-4">
          <div className="flex gap-4">
            <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded" style={{ background: COLOR[ev.source] }} />
            <div className="min-w-0">
              <div className="text-[22px] leading-7 text-slate-800">{ev.source === "crm" ? `Reunión: ${ev.title}` : ev.title}</div>
              <div className="mt-1 text-sm text-slate-600 first-letter:uppercase">{when}</div>
            </div>
          </div>
          {ev.source === "crm" && meeting && (
            <div className="space-y-1 pl-[34px] text-sm text-slate-700">
              {meeting.company && <div>{meeting.company}</div>}
              <div className="text-slate-500">{STAGE_BY_KEY[meeting.stage_key]?.label}{ownerName(meeting.owner_id) ? ` · ${ownerName(meeting.owner_id)}` : ""}</div>
              {meeting.next_action && <div className="text-slate-500">Próxima acción: {meeting.next_action}</div>}
            </div>
          )}
          {ev.location && (
            <div className="flex gap-4 text-sm text-slate-700"><MapPin size={16} className="mt-0.5 shrink-0 text-slate-500" /><span className="break-words">{ev.location}</span></div>
          )}
          {ev.description && <p className="line-clamp-6 whitespace-pre-wrap pl-[34px] text-sm text-slate-600">{ev.description}</p>}
          <div className="pl-[34px] text-xs text-slate-500">{SOURCE_LABEL[ev.source]}</div>
          {ev.source === "crm" && ev.contactId && (
            <div className="flex flex-wrap gap-2 pl-[34px]">
              <button className="rounded-full bg-[#0b57d0] px-4 py-2 text-sm font-medium text-white hover:bg-[#0a4fbf]" onClick={() => onOpenContact(ev.contactId!)}>
                Abrir contacto
              </button>
              {meetingEvent && (
                <a
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#0b57d0] hover:bg-slate-50"
                  href={googleCalendarLink(meetingEvent, `${window.location.origin}/calendario?contacto=${ev.contactId}`)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <CalendarPlus size={15} /> Agregar a Google
                </a>
              )}
            </div>
          )}
          {ev.source === "google" && (
            <a className="ml-[34px] inline-flex items-center gap-1 text-sm text-[#0b57d0] hover:underline" href={`https://calendar.google.com/calendar/r/day/${ev.date.replace(/-/g, "/")}`} target="_blank" rel="noreferrer">
              Abrir en Google Calendar <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>
    </>
  );
}

function Modal({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-4" onClick={onClose}>
      <div className={clsx("relative max-h-[90vh] w-full overflow-y-auto", wide ? "max-w-3xl" : "max-w-lg")} onClick={(e) => e.stopPropagation()}>
        <button aria-label="Cerrar" onClick={onClose} className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-white/80 text-slate-500 hover:bg-slate-100"><X size={16} /></button>
        {children}
      </div>
    </div>
  );
}

/** Conectar el Google Calendar propio pegando la "Dirección secreta en formato iCal". */
function GoogleConnect({ connected, onClose }: { connected: boolean; onClose: () => void }) {
  const save = useSetGoogleCalendar();
  const [url, setUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const valid = /^(https|webcal):\/\/calendar\.google\.com\/calendar\/ical\/[^/]+\/[^/]+\/[^/]+\.ics$/i.test(url.trim());

  return (
    <Modal onClose={onClose}>
      <div className="space-y-4 rounded-xl bg-white p-6 shadow-2xl">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-navy-900"><Link2 size={18} /> {connected ? "Tu Google Calendar está conectado" : "Conectar mi Google Calendar"}</h3>
        <p className="text-sm text-slate-600">
          Tus eventos de Google se muestran en este calendario (solo lectura, se actualizan solos cada pocos minutos). Solo los ves vos: cada integrante conecta el suyo.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>En la computadora, abrí <a className="text-[#0b57d0] underline" href="https://calendar.google.com/calendar/u/0/r/settings" target="_blank" rel="noreferrer">la configuración de Google Calendar</a>.</li>
          <li>A la izquierda, en <b>Configuración de mis calendarios</b>, tocá tu calendario (tu nombre).</li>
          <li>Bajá hasta <b>Integrar el calendario</b> y copiá la <b>Dirección secreta en formato iCal</b>.</li>
          <li>Pegala acá abajo.</li>
        </ol>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setErr(null);
            if (!valid) return setErr("Esa no parece la dirección secreta iCal de Google (empieza con https://calendar.google.com/calendar/ical/ y termina en .ics).");
            save.mutate(url.trim(), { onSuccess: onClose });
          }}
        >
          <input className="input w-full font-mono text-xs" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={url} onChange={(e) => setUrl(e.target.value)} />
          <p className="text-xs text-slate-500">Es privada como una contraseña: el CRM la guarda en tu usuario y no se la muestra a nadie. Si algún día la restablecés en Google, pegá la nueva acá.</p>
          {(err || save.error) && <p className="text-sm text-red-600">{err ?? save.error!.message}</p>}
          <div className="flex items-center justify-between gap-2 pt-1">
            {connected ? (
              <button type="button" className="btn text-red-600" disabled={save.isPending} onClick={() => save.mutate(null, { onSuccess: onClose })}>
                <Unlink size={14} /> Desconectar
              </button>
            ) : <span />}
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={onClose}>Cancelar</button>
              <button className="btn-primary" disabled={!url.trim() || save.isPending}>{save.isPending ? "Guardando…" : connected ? "Reemplazar dirección" : "Conectar"}</button>
            </div>
          </div>
        </form>
      </div>
    </Modal>
  );
}

type Found = { id: number; full_name: string; company: string | null; stage_key: string; stage_code: number; meeting_date: string | null };

/** Agendar una reunión: elegir contacto, fecha y hora (y opcionalmente pasarlo a etapa Reunión). */
function NewMeeting({ date, time: initialTime, onClose }: { date: string; time: string; onClose: () => void }) {
  const update = useUpdateContact();
  const { openContact } = useScope();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [day, setDay] = useState(date);
  const [time, setTime] = useState(initialTime);
  const [toStage, setToStage] = useState(true);
  const seq = useRef(0);

  const search = async (term: string) => {
    setQ(term);
    const t = term.trim().replace(/[%,()]/g, " ");
    const n = ++seq.current;
    if (t.length < 2) return setResults([]);
    const or = /^\d+$/.test(t) ? `id.eq.${t},full_name.ilike.%${t}%` : `full_name.ilike.%${t}%,company.ilike.%${t}%`;
    const r = await supabaseBrowser().from("v_contacts").select("id,full_name,company,stage_key,stage_code,meeting_date").or(or).order("full_name").limit(8);
    if (n === seq.current) setResults((r.data as Found[]) ?? []);
  };
  // Solo avanza etapas previas a Reunión (no toca presupuesto, ganado, perdido ni "no es prospecto").
  const advance = !!picked && picked.stage_code < 5;

  return (
    <Modal onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!picked) return;
          update.mutate(
            {
              id: picked.id,
              patch: {
                meeting_date: day,
                meeting_time: time || null,
                ...(toStage && advance ? { stage_key: "reunion" as const, priority: "caliente" as const } : {}),
              },
              note: `Reunión agendada para el ${day.split("-").reverse().join("/")}${time ? ` a las ${time}` : ""}.`,
            },
            { onSuccess: () => { onClose(); openContact(picked.id); } },
          );
        }}
        className="space-y-3 rounded-xl bg-white p-6 shadow-2xl"
      >
        <h3 className="text-lg font-semibold text-navy-900">Nueva reunión</h3>
        {picked ? (
          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate font-medium text-navy-900">{picked.full_name}</div>
              <div className="truncate text-xs text-slate-500">ID {picked.id} · {picked.company ?? "Sin empresa"} · {STAGES.find((s) => s.key === picked.stage_key)?.label}</div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setPicked(null)}>Cambiar</button>
          </div>
        ) : (
          <label className="block text-xs font-medium text-slate-500">
            Contacto
            <input autoFocus className="input mt-1 w-full" placeholder="Buscar por nombre, empresa o ID…" value={q} onChange={(e) => search(e.target.value)} />
            {results.length > 0 && (
              <ul className="mt-1 max-h-56 overflow-y-auto rounded-md border border-slate-200">
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => setPicked(r)}>
                      <span className="font-medium text-navy-900">{r.full_name}</span>{" "}
                      <span className="text-xs text-slate-500">· {r.company ?? "sin empresa"} · ID {r.id}</span>
                      {r.meeting_date && <span className="ml-1 text-xs text-amber-700">(ya tiene reunión el {r.meeting_date.split("-").reverse().join("/")})</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-slate-500">Fecha<input type="date" required className="input mt-1 w-full" value={day} onChange={(e) => setDay(e.target.value)} /></label>
          <label className="text-xs font-medium text-slate-500">Hora (vacío = todo el día)<input type="time" className="input mt-1 w-full" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
        {advance && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={toStage} onChange={(e) => setToStage(e.target.checked)} />
            Pasar a etapa “5 · Reunión agendada” y prioridad Caliente
          </label>
        )}
        {update.error && <p className="text-sm text-red-600">{update.error.message}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={!picked || update.isPending}>{update.isPending ? "Guardando…" : "Agendar"}</button>
        </div>
      </form>
    </Modal>
  );
}
