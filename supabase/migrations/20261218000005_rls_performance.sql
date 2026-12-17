-- ARQUIPLANETA CRM · Rendimiento de RLS
-- Las políticas llamaban a current_member_id() una vez POR FILA (miles de veces en v_contacts) y la
-- consulta superaba el statement_timeout. Envolviendo la llamada en (select …) Postgres la evalúa una
-- sola vez por consulta (initPlan). Mismo criterio de acceso, mucho menos costo.

-- Lectura: miembro activo del equipo
do $$
declare t text;
begin
  foreach t in array array['stages','segments','countries','settings','team_members','member_territories',
                           'import_batches','contacts','contact_notes','contact_events','daily_logs'] loop
    execute format('alter policy %I on public.%I using ((select public.current_member_id()) is not null)', t || '_read', t);
  end loop;
  foreach t in array array['stages','segments','countries','settings','team_members','member_territories'] loop
    execute format($f$alter policy %I on public.%I
      using ((select public.current_member_role()) = 'admin') with check ((select public.current_member_role()) = 'admin')$f$,
      t || '_admin', t);
  end loop;
end $$;

alter policy contacts_insert on public.contacts with check ((select public.current_member_id()) is not null);
alter policy contacts_update on public.contacts
  using ((select public.current_member_role()) in ('admin', 'ceo') or owner_id = (select public.current_member_id()) or owner_id is null)
  with check ((select public.current_member_id()) is not null);
alter policy contacts_delete on public.contacts using ((select public.current_member_role()) = 'admin');

alter policy notes_insert on public.contact_notes
  with check ((select public.current_member_id()) is not null and (author_id is null or author_id = (select public.current_member_id())));
alter policy notes_delete on public.contact_notes
  using (author_id = (select public.current_member_id()) or (select public.current_member_role()) = 'admin');

alter policy daily_write on public.daily_logs
  using (member_id = (select public.current_member_id()) or (select public.current_member_role()) in ('admin', 'ceo'))
  with check (member_id = (select public.current_member_id()) or (select public.current_member_role()) in ('admin', 'ceo'));

alter policy import_insert on public.import_batches with check ((select public.current_member_role()) in ('admin', 'ceo'));
alter policy import_update on public.import_batches using ((select public.current_member_role()) in ('admin', 'ceo'));

alter policy api_tokens_own_read on public.api_tokens using (member_id = (select public.current_member_id()));
alter policy api_tokens_own_insert on public.api_tokens with check (member_id = (select public.current_member_id()));
alter policy api_tokens_own_update on public.api_tokens
  using (member_id = (select public.current_member_id())) with check (member_id = (select public.current_member_id()));

-- "Hoy" sin pasar por RLS de settings en cada fila
create or replace function public.crm_today() returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(
    (select value #>> '{}' from public.settings where key = 'timezone'), 'America/Montevideo'))::date;
$$;

-- v_contacts: calcula "hoy" una sola vez por consulta
create or replace view public.v_contacts with (security_invoker = true) as
with t as (select public.crm_today() as today),
base as (
  select
    c.*,
    s.code as stage_code,
    s.label as stage_label,
    s.sort_order as stage_order,
    tm.name as owner_name,
    t.today
  from public.contacts c
  cross join t
  join public.stages s on s.key = c.stage_key
  left join public.team_members tm on tm.id = c.owner_id
)
select
  b.*,
  case
    when b.stage_code >= 7 then 'Cerrado'
    when b.next_action_date is null then 'Sin fecha'
    when b.next_action_date < b.today then 'Vencida'
    when b.next_action_date = b.today then 'Hoy'
    when b.next_action_date <= b.today + 7 then 'Próximos 7 días'
    else 'Programada'
  end as agenda_status,
  case
    when b.stage_code >= 7 then 5
    when b.next_action_date is null then 4
    when b.next_action_date < b.today then 0
    when b.next_action_date = b.today then 1
    when b.next_action_date <= b.today + 7 then 2
    else 3
  end as urgency_rank,
  greatest(0, b.today - b.next_action_date) as days_overdue,
  case b.priority when 'caliente' then 0 when 'A' then 1 when 'B' then 2 when 'C' then 3 else 9 end as priority_rank,
  (b.stage_code <= 1 and coalesce(b.next_action, '') ~*
    '(revisar|verificar|esperar)\s+(la\s+)?aceptaci[oó]n|enviar\s+(la\s+)?(invitaci[oó]n|solicitud de conexi[oó]n)'
  ) as is_invite_check,
  b.stage_code between 3 and 7 as is_response,
  b.stage_code between 4 and 7 as is_opportunity,
  b.stage_code = 9 as is_excluded
from base b;
