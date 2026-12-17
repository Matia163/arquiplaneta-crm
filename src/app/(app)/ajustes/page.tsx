"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorBox, PageHeader } from "@/components/ui";
import { COUNTRIES } from "@/lib/domain/catalog";
import { useTeam, useTerritories, type TeamMember } from "@/lib/data";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function AjustesPage() {
  const sb = supabaseBrowser();
  const qc = useQueryClient();
  const { data: team } = useTeam();
  const { data: terr } = useTerritories();
  const teamGoal = useQuery({
    queryKey: ["settings", "team_daily_goal"],
    queryFn: async () => Number((await sb.from("settings").select("value").eq("key", "team_daily_goal").single()).data?.value ?? 80),
  });

  const save = useMutation({
    mutationFn: async (m: Partial<TeamMember> & { id?: string; territories?: string[] }) => {
      const { territories, ...fields } = m;
      let id = m.id;
      if (id) {
        const r = await sb.from("team_members").update(fields).eq("id", id);
        if (r.error) throw new Error(r.error.message);
      } else {
        const r = await sb.from("team_members").insert(fields).select("id").single();
        if (r.error) throw new Error(r.error.message);
        id = r.data.id;
      }
      if (territories) {
        const d = await sb.from("member_territories").delete().eq("member_id", id!);
        if (d.error) throw new Error(d.error.message);
        if (territories.length) {
          const i = await sb.from("member_territories").insert(territories.map((country) => ({ member_id: id, country })));
          if (i.error) throw new Error(i.error.message);
        }
      }
    },
    onSuccess: () => qc.invalidateQueries(),
  });
  const saveGoal = useMutation({
    mutationFn: async (v: number) => {
      const r = await sb.from("settings").upsert({ key: "team_daily_goal", value: v });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries(),
  });

  return (
    <>
      <PageHeader title="Equipo, metas y territorios" subtitle="Solo administradores pueden editar. El email debe coincidir con el usado para iniciar sesión." />
      {(save.error || saveGoal.error) && <div className="mb-4"><ErrorBox error={save.error ?? saveGoal.error} /></div>}
      <div className="card mb-6 flex items-center gap-3 p-4">
        <span className="text-sm font-medium text-slate-700">Meta diaria del equipo (solicitudes nuevas confirmadas)</span>
        {teamGoal.data != null && (
          <input
            type="number"
            min={0}
            defaultValue={teamGoal.data}
            className="input w-24"
            onBlur={(e) => Number(e.target.value) !== teamGoal.data && saveGoal.mutate(Number(e.target.value))}
          />
        )}
      </div>
      <div className="space-y-3">
        {team?.map((m) => (
          <MemberRow key={m.id} m={m} territories={terr?.filter((t) => t.member_id === m.id).map((t) => t.country) ?? []} onSave={(p) => save.mutate({ id: m.id, ...p })} />
        ))}
        <MemberRow key={`new-${team?.length}`} territories={[]} onSave={(p) => save.mutate(p)} />
      </div>
    </>
  );
}

function MemberRow({ m, territories, onSave }: { m?: TeamMember; territories: string[]; onSave: (p: Partial<TeamMember> & { territories?: string[] }) => void }) {
  const [f, setF] = useState({
    name: m?.name ?? "",
    email: m?.email ?? "",
    role: m?.role ?? "seller",
    daily_request_goal: m?.daily_request_goal ?? 15,
    active: m?.active ?? true,
    territories,
  });
  return (
    <form
      className="card grid grid-cols-2 items-end gap-3 p-4 lg:grid-cols-[1fr_1.4fr_auto_auto_2fr_auto_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...f, email: f.email || null });
      }}
    >
      <label className="text-xs font-medium text-slate-500">Nombre<input required className="input mt-1 w-full" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={m ? "" : "Nuevo integrante"} /></label>
      <label className="text-xs font-medium text-slate-500">Email<input type="email" className="input mt-1 w-full" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="text-xs font-medium text-slate-500">Rol
        <select className="select mt-1 block py-2" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as TeamMember["role"] })}>
          <option value="seller">Comercial</option><option value="ceo">CEO</option><option value="admin">Admin</option>
        </select>
      </label>
      <label className="text-xs font-medium text-slate-500">Meta/día<input type="number" min={0} className="input mt-1 w-20" value={f.daily_request_goal} onChange={(e) => setF({ ...f, daily_request_goal: Number(e.target.value) })} /></label>
      <fieldset className="text-xs font-medium text-slate-500">
        Territorios
        <div className="mt-1 flex flex-wrap gap-1">
          {COUNTRIES.filter((c) => c !== "Sin dato").map((c) => {
            const on = f.territories.includes(c);
            return (
              <button type="button" key={c} onClick={() => setF({ ...f, territories: on ? f.territories.filter((x) => x !== c) : [...f.territories, c] })}
                className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-navy-900 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}>
                {c}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Activo</label>
      <button className="btn-primary">{m ? "Guardar" : "Agregar"}</button>
    </form>
  );
}
