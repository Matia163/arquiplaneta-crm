-- ARQUIPLANETA CRM · Control diario: "Solicitudes nuevas" se cuenta sola.
-- = contactos cargados ese día (fecha de carga, created_on) cuyo responsable es esa persona.
-- Lo demás (respuestas, seguimientos, críticos, horas extra, observaciones) se sigue cargando a mano.
-- daily_logs.new_requests queda como dato manual histórico (manual_new_requests) y ya no se usa para la meta.

create index if not exists contacts_created_on_owner_idx on public.contacts (created_on, owner_id);

drop view if exists public.v_daily_team;
drop view if exists public.v_daily_logs;

create view public.v_daily_loaded with (security_invoker = true) as
select c.created_on as log_date, c.owner_id as member_id, count(*)::int as loaded
from public.contacts c
where c.created_on is not null and c.owner_id is not null
group by c.created_on, c.owner_id;

create view public.v_daily_logs with (security_invoker = true) as
with k as (
  select log_date, member_id from public.daily_logs
  union
  select log_date, member_id from public.v_daily_loaded
)
select
  d.id,
  k.log_date,
  k.member_id,
  tm.name as member_name,
  coalesce(a.loaded, 0) as new_requests,
  d.new_requests as manual_new_requests,
  coalesce(d.replies_handled, 0) as replies_handled,
  coalesce(d.followups_sent, 0) as followups_sent,
  coalesce(d.critical_pending, 0) as critical_pending,
  coalesce(d.overtime_hours, 0) as overtime_hours,
  d.notes,
  coalesce(d.goal_snapshot, tm.daily_request_goal) as goal_snapshot,
  round(coalesce(a.loaded, 0)::numeric / nullif(coalesce(d.goal_snapshot, tm.daily_request_goal), 0), 4) as goal_pct,
  coalesce(a.loaded, 0) >= coalesce(d.goal_snapshot, tm.daily_request_goal) as goal_met,
  d.id is not null as reported
from k
join public.team_members tm on tm.id = k.member_id
left join public.daily_logs d on d.log_date = k.log_date and d.member_id = k.member_id
left join public.v_daily_loaded a on a.log_date = k.log_date and a.member_id = k.member_id;

create view public.v_daily_team with (security_invoker = true) as
select l.log_date,
  sum(l.new_requests) as new_requests,
  sum(l.replies_handled) as replies_handled,
  sum(l.followups_sent) as followups_sent,
  sum(l.critical_pending) as critical_pending,
  sum(l.overtime_hours) as overtime_hours,
  coalesce((select (value #>> '{}')::int from public.settings where key = 'team_daily_goal'), 80) as team_goal,
  round(sum(l.new_requests)::numeric /
    nullif(coalesce((select (value #>> '{}')::int from public.settings where key = 'team_daily_goal'), 80), 0), 4) as team_goal_pct,
  count(*) filter (where l.reported) as members_reported
from public.v_daily_logs l
group by l.log_date
order by l.log_date desc;

grant select on public.v_daily_loaded, public.v_daily_logs, public.v_daily_team to authenticated;
