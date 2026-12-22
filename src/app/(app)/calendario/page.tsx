"use client";
import clsx from "clsx";
import { CalendarPlus, ChevronLeft, ChevronRight, Plus, Rss } from "lucide-react";
import { useMemo, useState } from "react";
import { CalendarFeeds } from "@/components/calendar-feeds";
import { useScope } from "@/components/providers";
import { ErrorBox, PageHeader, todayISO } from "@/components/ui";
import { googleCalendarLink, type MeetingEvent } from "@/lib/calendar";
import { STAGE_BY_KEY, STAGES } from "@/lib/domain/catalog";
import { useMeetings, useTeam, useUpdateContact, type Meeting } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

const DOW = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

/** 6 semanas (lunes a domingo) que cubren el mes. */
function monthGrid(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (first.getUTCDay() + 6) % 7; // lunes = 0
  return Array.from({ length: 42 }, (_, i) => iso(year, month, 1 - offset + i));
}

export default function CalendarioPage() {
  const today = todayISO();
  const [cursor, setCursor] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [creating, setCreating] = useState<string | null>(null);
  const [showFeeds, setShowFeeds] = useState(false);
  const { owner, openContact } = useScope();
  const { data: team } = useTeam();
  const days = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor]);
  const meetings = useMeetings(days[0], days[41], owner || undefined);
  const upcoming = useMeetings(today, iso(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) + 60), owner || undefined);

  const byDay = useMemo(() => {
    const m = new Map<string, Meeting[]>();
    for (const e of meetings.data ?? []) m.set(e.meeting_date, [...(m.get(e.meeting_date) ?? []), e]);
    return m;
  }, [meetings.data]);
  const ownerName = (id: string | null) => team?.find((t) => t.id === id)?.name ?? null;
  const toEvent = (e: Meeting): MeetingEvent => ({
    ...e,
    owner_name: ownerName(e.owner_id),
    stage_label: STAGE_BY_KEY[e.stage_key]?.label,
  });
  const crmUrl = (id: number) => `${window.location.origin}/calendario?contacto=${id}`;
  const move = (n: number) => setCursor((c) => ({ y: c.y + Math.floor((c.m + n) / 12), m: (((c.m + n) % 12) + 12) % 12 }));

  return (
    <>
      <PageHeader title="Calendario" subtitle="Reuniones con prospectos. Tocá un día para agendar; tocá una reunión para abrir el contacto.">
        <button className="btn" onClick={() => setShowFeeds((s) => !s)}>
          <Rss size={15} /> Ver en Google Calendar
        </button>
        <button className="btn-primary" onClick={() => setCreating(today)}>
          <Plus size={15} /> Nueva reunión
        </button>
      </PageHeader>

      {showFeeds && <div className="mb-4"><CalendarFeeds /></div>}
      {meetings.error && <ErrorBox error={meetings.error} />}

      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <div className="flex items-center gap-1">
              <button className="btn btn-sm" onClick={() => move(-1)} aria-label="Mes anterior"><ChevronLeft size={14} /></button>
              <button className="btn btn-sm" onClick={() => setCursor({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 })}>Hoy</button>
              <button className="btn btn-sm" onClick={() => move(1)} aria-label="Mes siguiente"><ChevronRight size={14} /></button>
            </div>
            <h2 className="text-base font-semibold capitalize text-navy-900">{MONTHS[cursor.m]} {cursor.y}</h2>
            <span className={clsx("text-xs text-slate-500", meetings.isFetching && "animate-pulse")}>
              {meetings.data ? `${meetings.data.filter((e) => e.meeting_date.slice(5, 7) === pad(cursor.m + 1)).length} reuniones en el mes` : "…"}
            </span>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-[11px] font-medium uppercase tracking-wide text-slate-500">
            {DOW.map((d) => <div key={d} className="py-1.5">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 grid-rows-6">
            {days.map((d) => {
              const inMonth = Number(d.slice(5, 7)) - 1 === cursor.m;
              const list = byDay.get(d) ?? [];
              return (
                <div
                  key={d}
                  className={clsx(
                    "group min-h-[104px] border-b border-r border-slate-100 p-1.5 text-left",
                    !inMonth && "bg-slate-50/60",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={clsx(
                        "grid h-6 w-6 place-items-center rounded-full text-xs",
                        d === today ? "bg-navy-900 font-semibold text-white" : inMonth ? "text-slate-700" : "text-slate-300",
                      )}
                    >
                      {Number(d.slice(8, 10))}
                    </span>
                    <button
                      className="rounded p-0.5 text-slate-400 opacity-0 hover:bg-slate-100 hover:text-navy-900 group-hover:opacity-100"
                      onClick={() => setCreating(d)}
                      aria-label={`Agendar reunión el ${d}`}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <ul className="mt-1 space-y-1">
                    {list.slice(0, 4).map((e) => (
                      <li key={e.id}>
                        <button
                          onClick={() => openContact(e.id)}
                          className="block w-full truncate rounded border-l-2 border-navy-700 bg-slate-100 px-1.5 py-0.5 text-left text-[11px] text-navy-900 hover:bg-slate-200"
                          title={`${hhmm(e.meeting_time) ?? "Todo el día"} · ${e.full_name}${e.company ? ` · ${e.company}` : ""}`}
                        >
                          <span className="font-semibold tabular-nums">{hhmm(e.meeting_time) ?? "Día"}</span> {e.full_name}
                        </button>
                      </li>
                    ))}
                    {list.length > 4 && <li className="px-1 text-[11px] text-slate-500">+{list.length - 4} más</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        <aside className="card h-fit p-4">
          <h3 className="text-sm font-semibold text-navy-900">Próximas reuniones</h3>
          <p className="text-xs text-slate-500">Próximos 60 días{owner ? ` · ${ownerName(owner)}` : " · todo el equipo"}</p>
          <ul className="mt-3 space-y-2">
            {upcoming.data?.map((e) => (
              <li key={e.id} className="rounded-md border border-slate-200 p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <button className="min-w-0 text-left" onClick={() => openContact(e.id)}>
                    <div className="text-xs font-medium text-slate-500">
                      {new Date(`${e.meeting_date}T12:00:00Z`).toLocaleDateString("es-UY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
                      {" · "}
                      {hhmm(e.meeting_time) ?? "todo el día"}
                    </div>
                    <div className="truncate text-sm font-medium text-navy-900 hover:underline">{e.full_name}</div>
                    <div className="truncate text-xs text-slate-500">{e.company ?? "Sin empresa"}{ownerName(e.owner_id) ? ` · ${ownerName(e.owner_id)}` : ""}</div>
                  </button>
                  <a
                    href={googleCalendarLink(toEvent(e), crmUrl(e.id))}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
                    title="Agregar a Google Calendar"
                  >
                    <CalendarPlus size={15} />
                  </a>
                </div>
              </li>
            ))}
            {upcoming.data && !upcoming.data.length && <li className="text-sm text-slate-500">No hay reuniones agendadas.</li>}
          </ul>
        </aside>
      </div>

      {creating && <NewMeeting date={creating} onClose={() => setCreating(null)} />}
    </>
  );
}

type Found = { id: number; full_name: string; company: string | null; stage_key: string; stage_code: number; meeting_date: string | null };

/** Agendar una reunión: elegir contacto, fecha y hora (y opcionalmente pasarlo a etapa Reunión). */
function NewMeeting({ date, onClose }: { date: string; onClose: () => void }) {
  const update = useUpdateContact();
  const { openContact } = useScope();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [day, setDay] = useState(date);
  const [time, setTime] = useState("10:00");
  const [toStage, setToStage] = useState(true);

  const search = async (term: string) => {
    setQ(term);
    const t = term.trim().replace(/[%,()]/g, " ");
    if (t.length < 2) return setResults([]);
    const or = /^\d+$/.test(t) ? `id.eq.${t},full_name.ilike.%${t}%` : `full_name.ilike.%${t}%,company.ilike.%${t}%`;
    const r = await supabaseBrowser().from("v_contacts").select("id,full_name,company,stage_key,stage_code,meeting_date").or(or).order("full_name").limit(8);
    setResults((r.data as Found[]) ?? []);
  };
  // Solo avanza etapas previas a Reunión (no toca presupuesto, ganado, perdido ni "no es prospecto").
  const advance = !!picked && picked.stage_code < 5;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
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
        className="w-full max-w-lg space-y-3 rounded-xl bg-white p-6 shadow-2xl"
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
    </div>
  );
}
