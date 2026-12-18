"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Copy, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useMe } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

type TokenRow = { id: string; name: string; token_hint: string; created_at: string; last_used_at: string | null; revoked_at: string | null; is_team: boolean };

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" }) : "nunca");

export function AiConnector() {
  const sb = supabaseBrowser();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [name, setName] = useState("");
  const [isTeam, setIsTeam] = useState(false);
  const [fresh, setFresh] = useState<{ url: string; team: boolean } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const canTeam = me?.role === "admin" || me?.role === "ceo";

  const tokens = useQuery({
    queryKey: ["api_tokens"],
    queryFn: async () => {
      const r = await sb
        .from("api_tokens")
        .select("id,name,token_hint,created_at,last_used_at,revoked_at,is_team")
        .is("revoked_at", null)
        .order("is_team", { ascending: false })
        .order("created_at", { ascending: false });
      if (r.error) throw new Error(r.error.message);
      return r.data as TokenRow[];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const team = isTeam && canTeam;
      const token = `apl_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
      const r = await sb.from("api_tokens").insert({
        member_id: team ? null : me!.memberId,
        is_team: team,
        created_by: me!.memberId,
        name: name.trim() || (team ? "Enlace de equipo" : "Conector IA"),
        token_hash: await sha256hex(token),
        token_hint: token.slice(-4),
      });
      if (r.error) throw new Error(r.error.message);
      return { url: `${window.location.origin}/api/mcp/${token}`, team };
    },
    onSuccess: (f) => {
      setFresh(f);
      setName("");
      qc.invalidateQueries({ queryKey: ["api_tokens"] });
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const r = await sb.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id);
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api_tokens"] }),
  });

  const copy = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const claudeCmd = fresh ? `claude mcp add --transport http --scope user arquiplaneta-crm ${fresh.url}` : "";

  return (
    <section className="card max-w-3xl space-y-4 p-6">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
          <Bot size={16} /> Conectar con IA (Claude Code · ChatGPT)
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Generá un enlace para que la IA busque, cree (hasta 50 contactos de una vez) y actualice contactos con los comandos APL. Con un enlace personal, todo queda en el
          historial a tu nombre. Si comparten la misma cuenta de ChatGPT o Claude, usen un <b>enlace de equipo</b>: la IA pregunta al empezar quién está trabajando y
          registra cada cambio a nombre de esa persona. Tratalo como una contraseña: quien tenga el enlace puede modificar el CRM.
        </p>
      </div>

      {fresh ? (
        <div className="space-y-3 rounded-lg border border-green-200 bg-green-50 p-4">
          <p className="text-sm font-medium text-green-900">
            Copiá tu {fresh.team ? "enlace de equipo" : "enlace"} ahora: por seguridad no se vuelve a mostrar.
            {fresh.team && " Al empezar cada conversación, la IA va a preguntar quién está trabajando."}
          </p>
          <CopyRow value={fresh.url} onCopy={() => copy(fresh.url, "url")} done={copied === "url"} />
          <div className="grid gap-3 text-sm text-slate-700 md:grid-cols-2">
            <div className="rounded-md bg-white p-3">
              <div className="font-semibold text-navy-900">Claude Code</div>
              <p className="mt-1 text-xs text-slate-500">Pegá este comando en una terminal:</p>
              <CopyRow value={claudeCmd} onCopy={() => copy(claudeCmd, "cmd")} done={copied === "cmd"} small />
            </div>
            <div className="rounded-md bg-white p-3">
              <div className="font-semibold text-navy-900">ChatGPT</div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-slate-600">
                <li>Configuración → Aplicaciones y conectores → Configuración avanzada → activar <b>Modo desarrollador</b>.</li>
                <li>Crear conector: nombre “ARQUIPLANETA CRM”, URL del servidor MCP = el enlace de arriba, autenticación <b>Ninguna</b>.</li>
                <li>En un chat nuevo, activalo desde el menú “+” → Modo desarrollador.</li>
              </ol>
            </div>
          </div>
          <button className="btn btn-sm" onClick={() => setFresh(null)}>Listo, ya lo copié</button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <label className="text-xs font-medium text-slate-600">
            Nombre (para reconocerlo)
            <input className="input mt-1 w-64" placeholder="ej. Claude Code notebook, ChatGPT" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {canTeam && (
            <div className="flex overflow-hidden rounded-md border border-slate-200 text-sm" role="radiogroup" aria-label="Tipo de enlace">
              {[
                [false, "Personal"],
                [true, "De equipo"],
              ].map(([v, label]) => (
                <button
                  key={String(v)}
                  type="button"
                  role="radio"
                  aria-checked={isTeam === v}
                  className={`px-3 py-1.5 ${isTeam === v ? "bg-navy-900 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                  onClick={() => setIsTeam(v as boolean)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button className="btn-primary" disabled={!me?.memberId || create.isPending}>
            <Plus size={15} /> Generar enlace
          </button>
        </form>
      )}
      {(create.error || revoke.error) && <p className="text-sm text-red-600">{(create.error ?? revoke.error)!.message}</p>}

      {!!tokens.data?.length && (
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="th px-0">Enlace</th>
              <th className="th">Creado</th>
              <th className="th">Último uso</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tokens.data.map((t) => (
              <tr key={t.id}>
                <td className="py-2 text-slate-800">
                  {t.name} <span className="text-xs text-slate-400">…{t.token_hint}</span>
                  {t.is_team && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">Equipo</span>}
                </td>
                <td className="td text-xs text-slate-500">{fmt(t.created_at)}</td>
                <td className="td text-xs text-slate-500">{fmt(t.last_used_at)}</td>
                <td className="td text-right">
                  <button
                    className="btn btn-sm text-red-600"
                    onClick={() => confirm(`¿Revocar "${t.name}"? La IA que lo use dejará de tener acceso.`) && revoke.mutate(t.id)}
                  >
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

function CopyRow({ value, onCopy, done, small }: { value: string; onCopy: () => void; done: boolean; small?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <code className={`min-w-0 flex-1 truncate rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-slate-800 ${small ? "text-[11px]" : "text-xs"}`} title={value}>
        {value}
      </code>
      <button type="button" className="btn btn-sm shrink-0" onClick={onCopy}>
        {done ? <Check size={13} className="text-ok" /> : <Copy size={13} />} {done ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}
