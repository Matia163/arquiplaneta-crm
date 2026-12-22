"use client";
import { ArrowLeftRight, Merge } from "lucide-react";
import { useMemo, useState } from "react";
import { LINKEDIN_LABEL, PRIORITY_LABEL, STAGE_BY_KEY, VARIANT_LABEL, type LinkedinStatus, type Priority, type StageKey, type Variant } from "@/lib/domain/catalog";
import { defaultKeep, planMerge, type Side } from "@/lib/domain/merge";
import { useContact, useMergeContacts, useTeam, type Contact } from "@/lib/data";
import { useScope } from "./providers";
import { ErrorBox, fmtDate, fmtUsd, Loading } from "./ui";

const DATE_KEYS = new Set(["next_action_date", "last_message_date", "last_review_date", "dem_sent_date", "meeting_date", "quote_sent_date", "quote_followup_date", "created_on"]);

/** Compara dos contactos lado a lado y los une en uno. */
export function MergeDialog({ aId, bId, onClose }: { aId: number; bId: number; onClose: () => void }) {
  const a = useContact(aId);
  const b = useContact(bId);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-900/40 px-4" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {(a.isLoading || b.isLoading) && <Loading />}
        {(a.error || b.error) && <div className="p-4"><ErrorBox error={a.error ?? b.error} /></div>}
        {a.data && b.data && <Body a={a.data} b={b.data} onClose={onClose} />}
      </div>
    </div>
  );
}

function Body({ a, b, onClose }: { a: Contact; b: Contact; onClose: () => void }) {
  const { data: team } = useTeam();
  const { openContact } = useScope();
  const merge = useMergeContacts();
  const [initialKeep] = useState(() => defaultKeep(a, b)[0].id);
  const [keepId, setKeepId] = useState(initialKeep);
  const [picks, setPicks] = useState<Record<string, Side>>({});
  const [showSame, setShowSame] = useState(false);
  const keep = keepId === a.id ? a : b;
  const drop = keepId === a.id ? b : a;

  const fmt = (key: string, v: unknown): string => {
    if (v == null || v === "") return "—";
    if (key === "stage_key") return STAGE_BY_KEY[v as StageKey]?.label ?? String(v);
    if (key === "priority") return PRIORITY_LABEL[v as Priority] ?? String(v);
    if (key === "owner_id") return team?.find((t) => t.id === v)?.name ?? "?";
    if (key === "message_variant") return VARIANT_LABEL[v as Variant] ?? String(v);
    if (key === "linkedin_status") return LINKEDIN_LABEL[v as LinkedinStatus] ?? String(v);
    if (key.startsWith("amount_")) return fmtUsd(v as number);
    if (DATE_KEYS.has(key)) return fmtDate(String(v));
    return String(v);
  };

  const plan = useMemo(
    () => planMerge(keep as never, drop as never, picks, fmt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keep, drop, picks, team],
  );
  const swap = () => {
    setKeepId(drop.id);
    // Las elecciones se expresan por lado: al intercambiar, se invierten para mantener el mismo valor.
    setPicks((p) => Object.fromEntries(Object.entries(p).map(([k, s]) => [k, s === "keep" ? "drop" : "keep"])));
  };
  const visible = plan.rows.filter((r) => showSame || r.status !== "same");

  const head = (c: Contact, side: Side) => (
    <div className={`rounded-lg border p-3 ${side === "keep" ? "border-emerald-300 bg-emerald-50/60" : "border-red-200 bg-red-50/50"}`}>
      <div className={`text-[11px] font-semibold uppercase tracking-wide ${side === "keep" ? "text-emerald-700" : "text-red-700"}`}>
        {side === "keep" ? "Se conserva" : "Se elimina (sus notas pasan al otro)"}
      </div>
      <div className="mt-1 text-xs text-slate-400">ID {c.id}</div>
      <div className="truncate font-semibold text-navy-900">{c.full_name}</div>
      <div className="truncate text-sm text-slate-600">{c.company ?? "Sin empresa"}</div>
    </div>
  );

  const cell = (r: (typeof plan.rows)[number], side: Side) => {
    const v = side === "keep" ? r.keep : r.drop;
    const chosen = r.pick === side;
    if (r.status !== "conflict") {
      return (
        <td className={`td text-xs ${chosen && r.status === "fill" ? "font-medium text-emerald-800" : "text-slate-600"}`}>
          <span className="line-clamp-3 whitespace-pre-wrap">{fmt(r.key, v)}</span>
          {chosen && r.status === "fill" && <span className="ml-1 rounded bg-emerald-100 px-1 text-[10px] text-emerald-800">se completa</span>}
        </td>
      );
    }
    return (
      <td className="td text-xs">
        <label className={`flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1 ${chosen ? "border-navy-700 bg-slate-100 text-navy-900" : "border-transparent text-slate-500 hover:border-slate-300"}`}>
          <input type="radio" className="mt-0.5" name={r.key} checked={chosen} onChange={() => setPicks((p) => ({ ...p, [r.key]: side }))} />
          <span className="line-clamp-3 whitespace-pre-wrap">{fmt(r.key, v)}</span>
        </label>
      </td>
    );
  };

  return (
    <>
      <header className="border-b border-slate-200 px-6 py-4">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-navy-900"><Merge size={18} /> Unir contactos</h3>
        <p className="mt-1 text-sm text-slate-500">
          {plan.fills > 0 && <>{plan.fills} {plan.fills === 1 ? "campo se completa" : "campos se completan"} con datos del que se elimina. </>}
          {plan.conflicts > 0 ? <>En {plan.conflicts} {plan.conflicts === 1 ? "campo los valores son distintos" : "campos los valores son distintos"}: elegí cuál queda (ya hay una sugerencia).</> : "No hay valores en conflicto."}
        </p>
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          {head(keep, "keep")}
          <button className="btn btn-sm" onClick={swap} title="Conservar el otro ID"><ArrowLeftRight size={14} /> Intercambiar</button>
          {head(drop, "drop")}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-3">
        <table className="min-w-full table-fixed">
          <thead>
            <tr>
              <th className="th w-44">Campo</th>
              <th className="th">ID {keep.id}</th>
              <th className="th">ID {drop.id}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((r) => (
              <tr key={r.key} className="align-top">
                <td className="td text-xs font-medium text-slate-500">{r.label}</td>
                {cell(r, "keep")}
                {cell(r, "drop")}
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={3} className="p-6 text-center text-sm text-slate-500">Todos los campos son iguales.</td></tr>}
          </tbody>
        </table>
        <button className="mt-2 text-xs text-upcoming hover:underline" onClick={() => setShowSame((s) => !s)}>
          {showSame ? "Ocultar campos iguales o vacíos" : "Mostrar también los campos iguales o vacíos"}
        </button>
        {plan.note && (
          <p className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
            Los valores que no quedan se guardan en una nota del contacto, así no se pierde nada.
          </p>
        )}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3">
        <div className="text-xs text-red-600">{merge.error?.message}</div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-slate-500 sm:inline">El ID {drop.id} se elimina; no se puede deshacer.</span>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button
            className="btn-primary"
            disabled={merge.isPending}
            onClick={() =>
              merge.mutate(
                { keep: keep.id, drop: drop.id, patch: plan.patch, note: plan.note },
                { onSuccess: () => { onClose(); openContact(keep.id); } },
              )
            }
          >
            {merge.isPending ? "Uniendo…" : `Unir en ID ${keep.id}`}
          </button>
        </div>
      </footer>
    </>
  );
}
