"use client";
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

const ERRORS: Record<string, string> = {
  "Invalid login credentials": "Email o contraseña incorrectos.",
  "Email not confirmed": "Tu cuenta todavía no está confirmada.",
  "Email rate limit exceeded": "Se enviaron demasiados correos. Probá de nuevo en unos minutos.",
};
const tr = (m: string) => ERRORS[m] ?? m;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(tr(error.message));
      setBusy(false);
      return;
    }
    router.replace("/tablero");
    router.refresh();
  }

  async function forgot() {
    setError("");
    setInfo("");
    if (!email.trim()) {
      setError("Escribí tu email y volvé a tocar “¿Olvidaste tu contraseña?”.");
      return;
    }
    setBusy(true);
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/cuenta?recuperar=1")}`,
    });
    setBusy(false);
    if (error) setError(tr(error.message));
    else setInfo("Si el email pertenece al equipo, te llega un enlace para elegir una contraseña nueva.");
  }

  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-[1.1fr_1fr]">
      {/* Panel de marca */}
      <section className="relative hidden overflow-hidden bg-navy-950 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            maskImage: "radial-gradient(ellipse at 30% 40%, black 30%, transparent 75%)",
          }}
        />
        <div aria-hidden className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-blue-500/20 blur-3xl" />
        <div aria-hidden className="absolute -bottom-40 left-10 h-96 w-96 rounded-full bg-indigo-400/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <Logo />
          <div>
            <div className="text-[11px] font-semibold tracking-[0.3em] text-slate-400">ARQUIPLANETA</div>
            <div className="text-sm font-medium text-white">CRM Comercial</div>
          </div>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight text-white">
            Cada conversación,
            <br />
            <span className="bg-gradient-to-r from-blue-300 to-indigo-200 bg-clip-text text-transparent">en el momento justo.</span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-400">
            Prospección B2B para construcción, arquitectura e ingeniería: agenda diaria, seguimientos, invitaciones de LinkedIn y
            el pipeline del equipo en un solo lugar.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            {["Agenda priorizada por urgencia y temperatura del lead", "Tablero ejecutivo en tiempo real", "Test A/B/C de primer mensaje"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-blue-500/20 text-[10px] text-blue-300">✓</span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative text-xs text-slate-500">© {new Date().getFullYear()} ARQUIPLANETA</div>
      </section>

      {/* Formulario */}
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <Logo />
            <div>
              <div className="text-[11px] font-semibold tracking-[0.3em] text-slate-500">ARQUIPLANETA</div>
              <div className="text-sm font-medium text-navy-900">CRM Comercial</div>
            </div>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-navy-900">Bienvenido de nuevo</h1>
          <p className="mt-1.5 text-sm text-slate-500">Ingresá con tu cuenta del equipo comercial.</p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            <Field label="Email" icon={<Mail size={16} />}>
              <input
                type="email"
                autoComplete="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@empresa.com"
                className="w-full bg-transparent py-2.5 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
            </Field>

            <div>
              <Field label="Contraseña" icon={<Lock size={16} />}>
                <input
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="px-3 text-slate-400 hover:text-slate-700"
                  aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </Field>
              <div className="mt-2 text-right">
                <button type="button" onClick={forgot} className="text-xs font-medium text-upcoming hover:underline">
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
            </div>

            {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</div>}
            {info && <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm text-blue-800">{info}</div>}

            <button
              disabled={busy}
              className="group flex w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-navy-900/20 transition hover:bg-navy-800 disabled:opacity-60"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : null}
              {busy ? "Ingresando…" : "Ingresar"}
              {!busy && <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />}
            </button>
          </form>

          <p className="mt-10 text-center text-xs text-slate-400">¿No tenés acceso? Pedíselo a un administrador del equipo.</p>
        </div>
      </section>
    </main>
  );
}

function Field({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}</span>
      <span className="flex items-center rounded-lg border border-slate-300 bg-white shadow-sm transition focus-within:border-navy-700 focus-within:ring-4 focus-within:ring-navy-700/10">
        <span className="pl-3 pr-2 text-slate-400">{icon}</span>
        {children}
      </span>
    </label>
  );
}

function Logo() {
  return (
    <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-navy-700 shadow-lg shadow-blue-900/30">
      <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8" />
        <path d="M4 12h16M12 4c2.5 2.2 3.5 5 3.5 8s-1 5.8-3.5 8M12 4c-2.5 2.2-3.5 5-3.5 8s1 5.8 3.5 8" />
      </svg>
    </span>
  );
}
