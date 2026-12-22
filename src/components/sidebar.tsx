"use client";
import clsx from "clsx";
import {
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Flame,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Repeat,
  Settings,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMe, useTeam } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useScope } from "./providers";

const NAV = [
  { href: "/tablero", label: "Tablero", icon: LayoutDashboard },
  { href: "/prioridades", label: "Prioridades CEO", icon: Flame },
  { href: "/agenda", label: "Agenda de hoy", icon: CalendarCheck },
  { href: "/calendario", label: "Calendario", icon: CalendarDays },
  { href: "/seguimientos", label: "Seguimientos", icon: Repeat },
  { href: "/invitaciones", label: "Invitaciones", icon: UserPlus },
  { href: "/contactos", label: "Contactos", icon: Users },
  { href: "/control-diario", label: "Control diario", icon: ClipboardList },
];
const ADMIN = [
  { href: "/importar", label: "Importar Excel", icon: Upload },
  { href: "/ajustes", label: "Equipo y metas", icon: Settings },
];

export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const { data: team } = useTeam();
  const { data: me } = useMe();
  const { owner, setOwner } = useScope();
  const member = team?.find((t) => t.id === me?.memberId);

  const link = (n: (typeof NAV)[number]) => (
    <Link
      key={n.href}
      href={n.href}
      className={clsx(
        "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm",
        path.startsWith(n.href) ? "bg-white/10 font-medium text-white" : "text-slate-300 hover:bg-white/5 hover:text-white",
      )}
    >
      <n.icon size={16} strokeWidth={1.8} />
      {n.label}
    </Link>
  );

  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-navy-900 px-3 py-5">
      <div className="px-3">
        <div className="text-[10px] font-semibold tracking-[0.25em] text-slate-400">ARQUIPLANETA</div>
        <div className="text-base font-semibold text-white">CRM Comercial</div>
      </div>
      <label className="mx-3 mt-5 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
        Responsable
        <select
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          className="mt-1 w-full rounded-md border border-white/10 bg-navy-800 px-2 py-1.5 text-sm normal-case tracking-normal text-white outline-none"
        >
          <option value="">Todo el equipo</option>
          {team?.filter((t) => t.active).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <nav className="mt-4 space-y-0.5">{NAV.map(link)}</nav>
      {(member?.role === "admin" || member?.role === "ceo") && (
        <nav className="mt-4 space-y-0.5 border-t border-white/10 pt-4">{ADMIN.map(link)}</nav>
      )}
      <div className="mt-auto border-t border-white/10 px-3 pt-4 text-xs text-slate-400">
        <div className="truncate text-slate-200">{member?.name ?? me?.email ?? "…"}</div>
        {me && !me.memberId && <div className="mt-1 text-amber-300">Tu email no está en el equipo: pedí acceso a un admin.</div>}
        <Link href="/cuenta" className={clsx("mt-2 flex items-center gap-1.5 hover:text-white", path.startsWith("/cuenta") && "text-white")}>
          <KeyRound size={13} /> Mi cuenta
        </Link>
        <button
          onClick={async () => {
            await supabaseBrowser().auth.signOut();
            router.replace("/login");
          }}
          className="mt-2 inline-flex items-center gap-1.5 hover:text-white"
        >
          <LogOut size={13} /> Salir
        </button>
      </div>
    </aside>
  );
}
