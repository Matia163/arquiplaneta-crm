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
  useEffect(() => {
    const sb = supabaseBrowser();
    const bump = (keys: string[][]) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => keys.forEach((k) => qc.invalidateQueries({ queryKey: k })), 250);
    };
    const ch = sb
      .channel("crm-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" }, () =>
        bump([["contacts"], ["view"]]),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "daily_logs" }, () => bump([["view"], ["daily"]]))
      .on("postgres_changes", { event: "*", schema: "public", table: "contact_notes" }, () => bump([["notes"]]))
      .subscribe();
    return () => {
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
