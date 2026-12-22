-- ARQUIPLANETA CRM · Quién cargó cada contacto, y Control diario contado por quien carga.
-- created_by se completa solo al crear: la persona con sesión en la app, o hecho_por / dueño del enlace en el conector IA.
-- Las filas que entran por importación de Excel no se le atribuyen a quien importa (quedan sin created_by).
-- Para contactos sin created_by (Excel e históricos) el Control diario usa el responsable como respaldo.
-- Sin FK a propósito: una segunda relación contacts → team_members volvería ambiguas las consultas de la API.

alter table public.contacts add column if not exists created_by uuid;

create or replace function public.set_contact_creator() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is null and new.import_batch_id is null then
    new.created_by := coalesce(public.current_member_id(), public.request_actor_id());
  end if;
  return new;
end $$;

drop trigger if exists contacts_set_creator on public.contacts;
create trigger contacts_set_creator before insert on public.contacts
  for each row execute function public.set_contact_creator();

drop index if exists public.contacts_created_on_owner_idx;
create index if not exists contacts_created_on_idx on public.contacts (created_on);

-- Mismas columnas que antes: solo cambia a quién se cuenta.
create or replace view public.v_daily_loaded with (security_invoker = true) as
select c.created_on as log_date, coalesce(c.created_by, c.owner_id) as member_id, count(*)::int as loaded
from public.contacts c
where c.created_on is not null and coalesce(c.created_by, c.owner_id) is not null
group by c.created_on, coalesce(c.created_by, c.owner_id);
