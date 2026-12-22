"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Plus, Rss, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMe } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

type Feed = { id: string; scope: "mine" | "team"; token_hint: string; created_at: string; last_used_at: string | null };

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" }) : "todavía no");
const SCOPE = { mine: "Mis reuniones", team: "Todo el equipo" } as const;

/** Enlaces de suscripción (.ics) para ver las reuniones del CRM en Google Calendar. */
export function CalendarFeeds() {
  const sb = supabaseBrowser();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const feeds = useQuery({
    queryKey: ["calendar_feeds"],
    queryFn: async () => {
      const r = await sb.from("calendar_feeds").select("id,scope,token_hint,created_at,last_used_at").is("revoked_at", null).order("created_at", { ascending: false });
      if (r.error) {
        if (/calendar_feeds/.test(r.error.message)) throw new Error("Falta correr el SQL de la migración 20261222000011_calendar.sql en Supabase.");
        throw new Error(r.error.message);
      }
      return r.data as Feed[];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const token = `cal_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
      const r = await sb.from("calendar_feeds").insert({ member_id: me!.memberId, scope, token_hash: await sha256hex(token), token_hint: token.slice(-4) });
      if (r.error) throw new Error(r.error.message);
      return `${window.location.origin}/api/calendar/${token}.ics`;
    },
    onSuccess: (url) => {
      setFresh(url);
      qc.invalidateQueries({ queryKey: ["calendar_feeds"] });
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const r = await sb.from("calendar_feeds").update({ revoked_at: new Date().toISOString() }).eq("id", id);
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["calendar_feeds"] }),
  });

  const err = feeds.error ?? create.error ?? revoke.error;

  return (
    <section className="card space-y-4 p-5">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Rss size={16} /> Ver las reuniones del CRM en Google Calendar</div>
        <p className="mt-1 text-sm text-slate-500">
          Generá un enlace y agregalo en Google Calendar: las reuniones del CRM aparecen como un calendario más y se actualizan solas.
          Google tarda en refrescarlo (normalmente unas horas); si necesitás una reunión ya mismo, usá el botón <b>Agregar a Google Calendar</b> de la reunión.
          El enlace muestra nombres y empresas: no lo compartas fuera del equipo.
        </p>
      </div>

      {fresh ? (
        <div className="space-y-3 rounded-lg border border-green-200 bg-green-50 p-4">
          <p className="text-sm font-medium text-green-900">Copiá el enlace ahora: por seguridad no se vuelve a mostrar.</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-800" title={fresh}>{fresh}</code>
            <button
              type="button"
              className="btn btn-sm shrink-0"
              onClick={async () => {
                await navigator.clipboard.writeText(fresh);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />} {copied ? "Copiado" : "Copiar"}
            </button>
          </div>
          <ol className="list-decimal space-y-0.5 pl-5 text-sm text-slate-700">
            <li>Abrí <a className="text-upcoming underline" href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl" target="_blank" rel="noreferrer">Google Calendar → Agregar calendario → Desde URL</a> (en la computadora).</li>
            <li>Pegá el enlace y tocá <b>Agregar calendario</b>.</li>
            <li>Listo: aparece en “Otros calendarios” y también en el celular.</li>
          </ol>
          <button className="btn btn-sm" onClick={() => setFresh(null)}>Listo, ya lo agregué</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-md border border-slate-200 text-sm" role="radiogroup" aria-label="Qué reuniones">
            {(["mine", "team"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scope === s}
                className={`px-3 py-1.5 ${scope === s ? "bg-navy-900 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                onClick={() => setScope(s)}
              >
                {SCOPE[s]}
              </button>
            ))}
          </div>
          <button className="btn-primary" disabled={!me?.memberId || create.isPending} onClick={() => create.mutate()}>
            <Plus size={15} /> Generar enlace
          </button>
        </div>
      )}
      {err && <p className="text-sm text-red-600">{err.message}</p>}

      {!!feeds.data?.length && (
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="th px-0">Mis enlaces</th>
              <th className="th">Creado</th>
              <th className="th">Google lo leyó</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {feeds.data.map((f) => (
              <tr key={f.id}>
                <td className="py-2 text-slate-800">{SCOPE[f.scope]} <span className="text-xs text-slate-400">…{f.token_hint}</span></td>
                <td className="td text-xs text-slate-500">{fmt(f.created_at)}</td>
                <td className="td text-xs text-slate-500">{fmt(f.last_used_at)}</td>
                <td className="td text-right">
                  <button className="btn btn-sm text-red-600" onClick={() => confirm("¿Revocar este enlace? Google Calendar dejará de mostrar las reuniones.") && revoke.mutate(f.id)}>
                    <Trash2 size={13} /> Revocar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
