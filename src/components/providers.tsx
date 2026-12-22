"use client";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Filtro global "Responsable" (vacío = todo el equipo). */
const ScopeCtx = createContext<{ owner: string; setOwner: (v: string) => void; openContact: (id: number | null) => void; contactId: number | null }>({
  owner: "",
  setOwner: () => {},
  openContact: () => {},
  contactId: null,
});
export const useScope = () => useContext(ScopeCtx);

function RealtimeBridge() {
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(new Set<string>());
  useEffect(() => {
    const sb = supabaseBrowser();
    // Agrupa ráfagas de eventos (ej. una importación) en una sola recarga, sin perder ninguna clave.
    const bump = (...keys: string[]) => {
      keys.forEach((k) => pending.current.add(k));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const ks = [...pending.current];
        pending.current.clear();
        ks.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      }, 250);
    };
    const ch = sb
      .channel("crm-live")
      // El control diario cuenta contactos cargados: también depende de contacts.
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" }, () => bump("contacts", "view", "daily"))
      .on("postgres_changes", { event: "*", schema: "public", table: "daily_logs" }, () => bump("view", "daily"))
      .on("postgres_changes", { event: "*", schema: "public", table: "contact_notes" }, () => bump("notes"))
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      sb.removeChannel(ch);
    };
  }, [qc]);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: 1 } } }),
  );
  const [owner, setOwnerState] = useState("");
  const [contactId, setContactId] = useState<number | null>(null);
  useEffect(() => {
    setOwnerState(localStorage.getItem("crm.owner") ?? "");
    // Enlace directo a un contacto (p. ej. desde un evento de Google Calendar): ?contacto=123
    const id = Number(new URLSearchParams(window.location.search).get("contacto"));
    if (Number.isInteger(id) && id > 0) setContactId(id);
  }, []);
  const setOwner = (v: string) => {
    setOwnerState(v);
    localStorage.setItem("crm.owner", v);
  };
  return (
    <QueryClientProvider client={qc}>
      <ScopeCtx.Provider value={{ owner, setOwner, contactId, openContact: setContactId }}>
        <RealtimeBridge />
        {children}
      </ScopeCtx.Provider>
    </QueryClientProvider>
  );
}
