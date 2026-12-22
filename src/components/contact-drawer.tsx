"use client";
import { AlertTriangle, CalendarDays, CalendarPlus, ExternalLink, Merge, X } from "lucide-react";
import { googleCalendarLink } from "@/lib/calendar";
import { useEffect, useState } from "react";
import {
  COUNTRIES,
  LINKEDIN_LABEL,
  LINKEDIN_STATUSES,
  PRIORITIES,
  SEGMENTS,
  STAGES,
  VARIANTS,
} from "@/lib/domain/catalog";
import { useAddNote, useContact, useNotes, usePossibleDuplicates, useTeam, useUpdateContact, type Contact, type ContactPatch } from "@/lib/data";
import { MergeDialog } from "./merge-dialog";
import { useScope } from "./providers";
import { AgendaBadge, ErrorBox, fmtDate, Loading, PriorityBadge, StageBadge } from "./ui";

const FIELD_LABEL: Record<string, string> = {
  stage_key: "Etapa",
  priority: "Prioridad",
  owner_id: "Responsable",
  next_action: "Próxima acción",
  next_action_date: "Prox. vto.",
  linkedin_status: "Estado LinkedIn",
  message_variant: "Variante",
  amount_quoted_usd: "Presupuestado USD",
  amount_contracted_usd: "Contratado USD",
  amount_invoiced_usd: "Facturado USD",
};

export function ContactDrawer() {
  const { contactId, openContact } = useScope();
  const { data: c, isLoading, error } = useContact(contactId);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openContact(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openContact]);
  if (contactId == null) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/30" onClick={() => openContact(null)} />
      <div className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl">
        {isLoading && <Loading />}
        {error && <div className="p-4"><ErrorBox error={error} /></div>}
        {c && <DrawerBody key={`${c.id}-${c.updated_at}`} c={c} onClose={() => openContact(null)} />}
      </div>
    </div>
  );
}

function DrawerBody({ c, onClose }: { c: Contact; onClose: () => void }) {
  const { data: team } = useTeam();
  const { openContact } = useScope();
  const update = useUpdateContact();
  const [form, setForm] = useState<ContactPatch>({});
  const v = <K extends keyof ContactPatch>(k: K) => (k in form ? form[k] : (c as unknown as ContactPatch)[k]) as ContactPatch[K];
  const set = <K extends keyof ContactPatch>(k: K, val: ContactPatch[K]) => setForm((f) => ({ ...f, [k]: val }));
  const dirty = Object.keys(form).length > 0;
  const dups = usePossibleDuplicates(c);
  const [mergeWith, setMergeWith] = useState<number | null>(null);
  const [mergeById, setMergeById] = useState("");

  const txt = (k: keyof ContactPatch, label: string, type = "text") => (
    <label className="block text-xs font-medium text-slate-500">
      {label}
      <input
        type={type}
        className="input mt-1 w-full"
        value={(v(k) as string | number | null) ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          set(k, (type === "number" ? (raw === "" ? null : Number(raw)) : raw === "" ? null : raw) as never);
        }}
      />
    </label>
  );
  const sel = (k: keyof ContactPatch, label: string, opts: { value: string; label: string }[], allowEmpty = true) => (
    <label className="block text-xs font-medium text-slate-500">
      {label}
      <select className="select mt-1 w-full" value={(v(k) as string | null) ?? ""} onChange={(e) => set(k, (e.target.value || null) as never)}>
        {allowEmpty && <option value="">—</option>}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
        <div className="min-w-0">
          <div className="text-xs text-slate-400">ID {c.id}</div>
          <h2 className="truncate text-lg font-semibold text-navy-900">{c.full_name}</h2>
          <div className="truncate text-sm text-slate-600">{c.company ?? "Sin empresa"}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <StageBadge code={c.stage_code} label={c.stage_label} />
            <PriorityBadge p={c.priority} />
            <AgendaBadge status={c.agenda_status} days={c.days_overdue} />
            {c.linkedin_url && (
              <a href={c.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-upcoming hover:underline">
                LinkedIn <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
        <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Cerrar">
          <X size={18} />
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
        {(c.duplicate_flag || (dups.data?.length ?? 0) > 0) && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
            <div className="flex items-center gap-2 font-medium text-amber-800">
              <AlertTriangle size={15} /> Posible duplicado
            </div>
            {c.duplicate_note && <p className="mt-1 text-amber-800">{c.duplicate_note}</p>}
            {dups.data && dups.data.length > 0 && (
              <ul className="mt-2 space-y-1">
                {dups.data.map((d) => (
                  <li key={d.id} className="flex items-start justify-between gap-2">
                    <button className="text-left text-amber-900 hover:underline" onClick={() => openContact(d.id)}>
                      ID {d.id} · {d.full_name} — {d.company ?? "sin empresa"} · {d.stage_label} · {d.owner_name ?? "sin responsable"}
                    </button>
                    <button
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                      onClick={() => setMergeWith(d.id)}
                    >
                      <Merge size={12} /> Unir
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3">
          {sel("stage_key", "Etapa", STAGES.map((s) => ({ value: s.key, label: s.label })), false)}
          {sel("priority", "Prioridad", PRIORITIES.map((p) => ({ value: p.key, label: p.label })))}
          {sel("owner_id", "Responsable", (team ?? []).map((t) => ({ value: t.id, label: t.name })))}
          {sel("message_variant", "Variante primer mensaje", VARIANTS.map((x) => ({ value: x.key, label: x.label })))}
          <div className="col-span-2">{txt("next_action", "Próxima acción")}</div>
          {txt("next_action_date", "Prox. vto.", "date")}
          {sel("linkedin_status", "Estado LinkedIn", LINKEDIN_STATUSES.map((x) => ({ value: x.key, label: x.label })))}
          {txt("last_message_date", "Fecha último mensaje", "date")}
          {txt("followups_done", "Seguimientos realizados", "number")}
        </section>

        <details className="group" open={c.stage_code >= 4}>
          <summary className="cursor-pointer text-sm font-semibold text-navy-900">Pipeline USD</summary>
          <section className="mt-3 grid grid-cols-3 gap-3">
            {txt("amount_quoted_usd", "Presupuestado", "number")}
            {txt("amount_contracted_usd", "Contratado", "number")}
            {txt("amount_invoiced_usd", "Facturado", "number")}
            {txt("quote_sent_date", "Fecha presupuesto", "date")}
            <div className="col-span-2">{txt("loss_reason", "Motivo pérdida")}</div>
          </section>
        </details>

        <section className="rounded-md border border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-navy-900"><CalendarDays size={15} /> Reunión</h3>
            {v("meeting_date") && (
              <a
                className="inline-flex items-center gap-1 text-xs text-upcoming hover:underline"
                target="_blank"
                rel="noreferrer"
                href={googleCalendarLink(
                  {
                    ...c,
                    meeting_date: v("meeting_date") as string,
                    meeting_time: (v("meeting_time") as string | null) ?? null,
                    stage_label: c.stage_label,
                  },
                  `${typeof window !== "undefined" ? window.location.origin : ""}/calendario?contacto=${c.id}`,
                )}
              >
                <CalendarPlus size={13} /> Agregar a Google Calendar
              </a>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {txt("meeting_date", "Fecha", "date")}
            <label className="block text-xs font-medium text-slate-500">
              Hora (vacío = todo el día)
              <input
                type="time"
                className="input mt-1 w-full"
                value={((v("meeting_time") as string | null) ?? "").slice(0, 5)}
                onChange={(e) => set("meeting_time", e.target.value || null)}
              />
            </label>
          </div>
        </section>

        <details>
          <summary className="cursor-pointer text-sm font-semibold text-navy-900">Datos de la cuenta</summary>
          <section className="mt-3 grid grid-cols-2 gap-3">
            {txt("full_name", "Nombre")}
            {txt("company", "Empresa")}
            {sel("segment", "Segmento", SEGMENTS.map((s) => ({ value: s, label: s })), false)}
            {sel("country", "País", COUNTRIES.map((s) => ({ value: s, label: s })), false)}
            {txt("contact_info", "Contacto (mail / tel)")}
            {txt("linkedin_url", "URL LinkedIn")}
            <div className="col-span-2">{txt("operational_status", "Estado operativo")}</div>
          </section>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
            <dt>Segmento original</dt><dd className="text-slate-700">{c.segment_raw ?? "—"}</dd>
            <dt>País original</dt><dd className="text-slate-700">{c.country_raw ?? "—"}</dd>
            <dt>Etapa original (Excel)</dt><dd className="text-slate-700">{c.stage_raw ?? "—"}</dd>
            <dt>Fuente</dt><dd className="text-slate-700">{c.source ?? "—"}</dd>
            <dt>Mes última actividad</dt><dd className="text-slate-700">{c.last_activity_month ?? "—"}</dd>
            <dt>Fecha (carga)</dt><dd className="text-slate-700">{fmtDate(c.created_on)}</dd>
            <dt>Tipo de seguimiento</dt><dd className="text-slate-700">{c.followup_type ?? "—"}</dd>
          </dl>
          <form
            className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500"
            onSubmit={(e) => {
              e.preventDefault();
              const id = Number(mergeById);
              if (Number.isInteger(id) && id > 0 && id !== c.id) setMergeWith(id);
            }}
          >
            <Merge size={13} />
            <span>¿Es la misma persona que otro contacto? Unir con el ID</span>
            <input className="input w-24 py-1 text-xs" inputMode="numeric" value={mergeById} onChange={(e) => setMergeById(e.target.value.replace(/\D/g, ""))} />
            <button className="btn btn-sm" disabled={!mergeById || Number(mergeById) === c.id}>Comparar</button>
          </form>
        </details>

        {(c.last_linkedin_message || c.suggested_message) && (
          <section className="space-y-2 text-sm">
            {c.last_linkedin_message && (
              <div>
                <div className="text-xs font-medium text-slate-500">Último mensaje LinkedIn</div>
                <p className="mt-1 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-slate-700">{c.last_linkedin_message}</p>
              </div>
            )}
            {c.suggested_message && (
              <div>
                <div className="text-xs font-medium text-slate-500">Mensaje sugerido</div>
                <p className="mt-1 whitespace-pre-wrap rounded-md bg-blue-50/50 p-3 text-slate-700">{c.suggested_message}</p>
              </div>
            )}
          </section>
        )}

        <NotesTimeline contactId={c.id} />
      </div>
      {mergeWith != null && <MergeDialog aId={c.id} bId={mergeWith} onClose={() => setMergeWith(null)} />}

      <footer className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3">
        <div className="text-xs text-red-600">{update.error?.message}</div>
        <div className="flex gap-2">
          <button className="btn" disabled={!dirty} onClick={() => setForm({})}>
            Descartar
          </button>
          <button
            className="btn-primary"
            disabled={!dirty || update.isPending}
            onClick={() => update.mutate({ id: c.id, patch: form }, { onSuccess: () => setForm({}) })}
          >
            {update.isPending ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </footer>
    </>
  );
}

function NotesTimeline({ contactId }: { contactId: number }) {
  const { data, isLoading } = useNotes(contactId);
  const { data: team } = useTeam();
  const add = useAddNote();
  const [body, setBody] = useState("");
  const who = (id: string | null) => team?.find((t) => t.id === id)?.name ?? (id ? "?" : "Sistema");
  const fmtValue = (field: string, val: string | null) => {
    if (val == null) return "—";
    if (field === "stage_key") return STAGES.find((s) => s.key === val)?.label ?? val;
    if (field === "owner_id") return who(val);
    if (field === "linkedin_status") return LINKEDIN_LABEL[val as keyof typeof LINKEDIN_LABEL] ?? val;
    if (field === "next_action_date") return fmtDate(val);
    return val;
  };

  const items = [
    ...(data?.notes ?? []).map((n) => ({ t: n.created_at, kind: "note" as const, n })),
    ...(data?.events ?? []).map((e) => ({ t: e.created_at, kind: "event" as const, e })),
  ].sort((a, b) => b.t.localeCompare(a.t));

  return (
    <section>
      <h3 className="text-sm font-semibold text-navy-900">Notas e historial</h3>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) add.mutate({ contactId, body: body.trim() }, { onSuccess: () => setBody("") });
        }}
      >
        <textarea className="input min-h-[60px] flex-1" placeholder="Agregar nota…" value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="btn-primary self-end" disabled={!body.trim() || add.isPending}>
          Agregar
        </button>
      </form>
      {isLoading && <Loading />}
      <ol className="mt-3 space-y-3">
        {items.map((it) =>
          it.kind === "note" ? (
            <li key={`n${it.n.id}`} className="rounded-md border border-slate-200 p-3">
              <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                <span>
                  {it.n.kind === "import" ? "Nota original (Excel)" : `${who(it.n.author_id)} · ${it.n.kind}`}
                </span>
                <span>{new Date(it.n.created_at).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm text-slate-700">{it.n.body}</p>
            </li>
          ) : (
            <li key={`e${it.e.id}`} className="pl-3 text-xs text-slate-500">
              {new Date(it.e.created_at).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" })} · {who(it.e.actor_id)} cambió{" "}
              <b>{FIELD_LABEL[it.e.field] ?? it.e.field}</b>: {fmtValue(it.e.field, it.e.old_value)} → {fmtValue(it.e.field, it.e.new_value)}
            </li>
          ),
        )}
      </ol>
    </section>
  );
}
