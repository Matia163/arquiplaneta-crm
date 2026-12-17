"use client";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, EyeOff, KeyRound } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AiConnector } from "@/components/ai-connector";
import { PageHeader } from "@/components/ui";
import { useMe, useTeam } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

const MIN = 8;

export default function CuentaPage() {
  return (
    <Suspense>
      <Cuenta />
    </Suspense>
  );
}

function Cuenta() {
  const qc = useQueryClient();
  const recovery = useSearchParams().get("recuperar") === "1";
  const { data: me } = useMe();
  const { data: team } = useTeam();
  const member = team?.find((t) => t.id === me?.memberId);

  const [current, setCurrent] = useState("");
  const [pwd, setPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const checks = [
    { ok: pwd.length >= MIN, label: `Al menos ${MIN} caracteres` },
    { ok: /[A-Za-z]/.test(pwd) && /\d/.test(pwd), label: "Letras y números" },
    { ok: pwd !== "" && pwd !== current && pwd !== "123456789", label: "Distinta de la actual y de la inicial" },
    { ok: pwd !== "" && pwd === confirm, label: "Las dos coinciden" },
  ];
  const valid = checks.every((c) => c.ok) && (recovery || current !== "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || !me?.email) return;
    setBusy(true);
    setError("");
    const sb = supabaseBrowser();
    if (!recovery) {
      const { error } = await sb.auth.signInWithPassword({ email: me.email, password: current });
      if (error) {
        setError("La contraseña actual no es correcta.");
        setBusy(false);
        return;
      }
    }
    const { error } = await sb.auth.updateUser({ password: pwd, data: { must_change_password: false } });
    setBusy(false);
    if (error) {
      setError(
        /different from the old/i.test(error.message)
          ? "La contraseña nueva tiene que ser distinta de la actual."
          : /weak|pwned|leaked/i.test(error.message)
            ? "Esa contraseña es demasiado débil o aparece en filtraciones conocidas. Elegí otra."
            : error.message,
      );
      return;
    }
    setDone(true);
    setCurrent("");
    setPwd("");
    setConfirm("");
    qc.invalidateQueries({ queryKey: ["me"] });
  }

  const input = (value: string, set: (v: string) => void, label: string, auto: string) => (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      <span className="relative mt-1 block">
        <input
          type={show ? "text" : "password"}
          autoComplete={auto}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            setDone(false);
          }}
          className="input w-full pr-10"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-slate-400 hover:text-slate-700"
          aria-label={show ? "Ocultar contraseñas" : "Mostrar contraseñas"}
          title={show ? "Ocultar" : "Mostrar"}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
    </label>
  );

  return (
    <>
      <PageHeader title="Mi cuenta" subtitle={member ? `${member.name} · ${me?.email}` : me?.email ?? ""} />
      <div className="grid max-w-3xl gap-6 md:grid-cols-[1fr_240px]">
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
            <KeyRound size={16} /> Cambiar contraseña
          </div>
          {recovery && (
            <p className="rounded-md bg-blue-50 p-3 text-sm text-blue-800">Entraste con un enlace de recuperación: elegí tu contraseña nueva.</p>
          )}
          {!recovery && input(current, setCurrent, "Contraseña actual", "current-password")}
          {input(pwd, setPwd, "Contraseña nueva", "new-password")}
          {input(confirm, setConfirm, "Repetir contraseña nueva", "new-password")}
          {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {done && (
            <div className="flex items-center gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
              <CheckCircle2 size={16} /> Contraseña actualizada.
            </div>
          )}
          <button className="btn-primary" disabled={!valid || busy}>
            {busy ? "Guardando…" : "Guardar contraseña"}
          </button>
        </form>
        <ul className="card h-fit space-y-2 p-4 text-sm" aria-label="Requisitos de la contraseña">
          {checks.map((c) => (
            <li key={c.label} className={`flex items-center gap-2 ${c.ok ? "text-ok" : "text-slate-400"}`}>
              <CheckCircle2 size={15} /> {c.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-6">
        <AiConnector />
      </div>
    </>
  );
}
