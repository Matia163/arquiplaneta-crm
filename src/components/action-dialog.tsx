"use client";
import { useState } from "react";
import { STAGES, VARIANTS, type StageKey } from "@/lib/domain/catalog";
import { useUpdateContact, type Contact, type ContactPatch } from "@/lib/data";
import { addDaysISO, addWorkdaysISO, todayISO } from "./ui";

export type DialogMode = "complete" | "reschedule" | "accept-invite";

/**
 * Completar: registra lo hecho (nota), define próxima acción/fecha y opcionalmente cambia etapa.
 * Reprogramar: solo mueve la fecha (con motivo opcional).
 * Aceptar invitación: flujo APL CONNECT → conexión aceptada + primer mensaje para hoy.
 */
export function ActionDialog({ contact, mode, onClose }: { contact: Contact; mode: DialogMode; onClose: () => void }) {
  const today = todayISO();
  const update = useUpdateContact();
  const [note, setNote] = useState("");
  const [stage, setStage] = useState<StageKey>(contact.stage_key);
  const [variant, setVariant] = useState(contact.message_variant ?? "");
  const [nextAction, setNextAction] = useState(
    mode === "accept-invite"
      ? "APL CONNECT · enviar primer mensaje"
      : mode === "reschedule"
        ? contact.next_action ?? ""
        : "",
  );
  const [nextDate, setNextDate] = useState(mode === "accept-invite" ? today : mode === "reschedule" ? addDaysISO(today, 1) : addWorkdaysISO(today, 5));

  const quick = mode === "reschedule"
    ? [["Mañana", addDaysISO(today, 1)], ["+3 días", addDaysISO(today, 3)], ["+1 semana", addDaysISO(today, 7)], ["+1 mes", addDaysISO(today, 30)]]
    : [["+5 hábiles", addWorkdaysISO(today, 5)], ["+7 hábiles", addWorkdaysISO(today, 7)], ["+13 hábiles", addWorkdaysISO(today, 13)], ["+3 meses", addDaysISO(today, 91)]];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const patch: ContactPatch = { next_action: nextAction || null, next_action_date: nextDate || null };
    let n = note.trim();
    if (mode === "complete") {
      if (stage !== contact.stage_key) patch.stage_key = stage;
      patch.last_message_date = today;
      if (contact.next_action) n = `✓ ${contact.next_action}${n ? `\n${n}` : ""}`;
    }
    if (mode === "reschedule") {
      n = `Reprogramado ${contact.next_action_date ?? "sin fecha"} → ${nextDate}${n ? `: ${n}` : ""}`;
    }
    if (mode === "accept-invite") {
      patch.linkedin_status = "conexion_aceptada";
      if (contact.stage_code === 0) patch.stage_key = "sin_etapa";
      if (variant) patch.message_variant = variant as ContactPatch["message_variant"];
      n = `Invitación aceptada (APL CONNECT)${n ? `: ${n}` : ""}`;
    }
    update.mutate({ id: contact.id, patch, note: n }, { onSuccess: onClose });
  }

  const title = { complete: "Completar acción", reschedule: "Reprogramar", "accept-invite": "Invitación aceptada · APL CONNECT" }[mode];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 px-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-2xl">
        <div>
          <h3 className="text-lg font-semibold text-navy-900">{title}</h3>
          <p className="text-sm text-slate-500">
            {contact.full_name} · {contact.company ?? "sin empresa"}
          </p>
          {contact.next_action && mode !== "accept-invite" && (
            <p className="mt-2 rounded bg-slate-50 p-2 text-sm text-slate-700">{contact.next_action}</p>
          )}
        </div>

        {mode === "complete" && (
          <label className="block text-xs font-medium text-slate-500">
            Etapa resultante
            <select className="select mt-1 w-full" value={stage} onChange={(e) => setStage(e.target.value as StageKey)}>
              {STAGES.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </label>
        )}
        {mode === "accept-invite" && (
          <label className="block text-xs font-medium text-slate-500">
            Variante sugerida para el primer mensaje
            <select className="select mt-1 w-full" value={variant} onChange={(e) => setVariant(e.target.value)}>
              <option value="">— elegir —</option>
              {VARIANTS.filter((x) => x.key !== "previo").map((x) => (
                <option key={x.key} value={x.key}>{x.label}</option>
              ))}
            </select>
            <span className="mt-1 block font-normal text-slate-400">A: gestión técnica/proyectos/BIM/obras · B: dirección/propietarios · C: pregunta de proceso</span>
          </label>
        )}

        <label className="block text-xs font-medium text-slate-500">
          Próxima acción
          <input className="input mt-1 w-full" value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="Ej.: Seguimiento día 5 hábil" />
        </label>
        <div>
          <label className="block text-xs font-medium text-slate-500">
            Prox. vto.
            <input type="date" className="input mt-1 w-full" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {quick.map(([l, d]) => (
              <button type="button" key={l} className="btn btn-sm" onClick={() => setNextDate(d)}>{l}</button>
            ))}
          </div>
        </div>
        <label className="block text-xs font-medium text-slate-500">
          {mode === "complete" ? "Qué se hizo / respuesta (queda en el historial)" : "Nota (opcional)"}
          <textarea className="input mt-1 min-h-[70px] w-full" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {update.error && <p className="text-sm text-red-600">{update.error.message}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={update.isPending}>{update.isPending ? "Guardando…" : "Confirmar"}</button>
        </div>
      </form>
    </div>
  );
}
