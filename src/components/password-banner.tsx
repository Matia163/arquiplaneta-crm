"use client";
import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMe } from "@/lib/data";

/** Recordatorio para reemplazar la contraseña inicial asignada por el administrador. */
export function PasswordBanner() {
  const { data: me } = useMe();
  const path = usePathname();
  if (!me?.mustChangePassword || path.startsWith("/cuenta")) return null;
  return (
    <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <span className="flex items-center gap-2">
        <ShieldAlert size={16} /> Estás usando la contraseña inicial. Cambiala por una propia.
      </span>
      <Link href="/cuenta" className="btn btn-sm border-amber-300 bg-white">
        Cambiar ahora
      </Link>
    </div>
  );
}
