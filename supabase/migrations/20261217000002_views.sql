-- ARQUIPLANETA CRM · Vistas derivadas (todas security_invoker → respetan RLS)
-- Reglas espejo de src/lib/domain/{agenda,kpis}.ts, validadas contra el Excel v2.

create or replace view public.v_contacts with (security_invoker = true) as
with base as (
  select
    c.*,
    s.code as stage_code,
    s.label as stage_label,
    s.sort_order as stage_order,
    tm.name as owner_name,
    public.crm_today() as today
  from public.contacts c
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

-- KPIs del Tablero (misma definición que Excel: tasa = respuestas / activos)
create or replace view public.v_kpis with (security_invoker = true) as
select
  count(*) filter (where not is_excluded) as active,
  count(*) filter (where is_excluded) as excluded,
  count(*) filter (where is_response) as responses,
  round(count(*) filter (where is_response)::numeric / nullif(count(*) filter (where not is_excluded), 0), 4) as response_rate,
  count(*) filter (where is_opportunity) as opportunities,
  count(*) filter (where stage_code = 5) as meetings,
  count(*) filter (where stage_code = 7) as won,
  count(*) filter (where priority = 'caliente' and stage_code < 7) as hot,
  count(*) filter (where priority = 'caliente' and agenda_status in ('Vencida', 'Hoy')) as hot_due,
  count(*) filter (where agenda_status = 'Vencida') as overdue,
  count(*) filter (where agenda_status = 'Hoy') as due_today,
  coalesce(sum(amount_quoted_usd), 0) as quoted_usd,
  coalesce(sum(amount_contracted_usd), 0) as contracted_usd,
  coalesce(sum(amount_invoiced_usd), 0) as invoiced_usd
from public.v_contacts;

create or replace view public.v_funnel with (security_invoker = true) as
select s.key, s.code, s.label, s.sort_order, count(c.id) as contacts
from public.stages s
left join public.contacts c on c.stage_key = s.key
group by s.key, s.code, s.label, s.sort_order
order by s.sort_order;

create or replace view public.v_by_segment with (security_invoker = true) as
select segment,
  count(*) filter (where not is_excluded) as active,
  count(*) filter (where is_response) as responses,
  count(*) filter (where is_opportunity) as opportunities,
  round(count(*) filter (where is_response)::numeric / nullif(count(*) filter (where not is_excluded), 0), 4) as response_rate
from public.v_contacts group by segment order by active desc;

create or replace view public.v_by_country with (security_invoker = true) as
select country,
  count(*) filter (where not is_excluded) as active,
  count(*) filter (where is_response) as responses,
  count(*) filter (where is_opportunity) as opportunities,
  round(count(*) filter (where is_response)::numeric / nullif(count(*) filter (where not is_excluded), 0), 4) as response_rate
from public.v_contacts group by country order by active desc;

create or replace view public.v_by_variant with (security_invoker = true) as
select message_variant as variant,
  count(*) filter (where not is_excluded) as contacts,
  count(*) filter (where is_response) as responses,
  count(*) filter (where is_opportunity) as interested,
  round(count(*) filter (where is_response)::numeric / nullif(count(*) filter (where not is_excluded), 0), 4) as response_rate
from public.v_contacts where message_variant is not null
group by message_variant order by message_variant;

create or replace view public.v_by_owner with (security_invoker = true) as
select tm.id as owner_id, tm.name as owner_name, tm.daily_request_goal,
  count(c.id) filter (where not c.is_excluded) as active,
  count(c.id) filter (where c.agenda_status not in ('Cerrado')) as open_load,
  count(c.id) filter (where c.agenda_status = 'Vencida') as overdue,
  count(c.id) filter (where c.agenda_status = 'Hoy') as due_today,
  count(c.id) filter (where c.is_response) as responses,
  count(c.id) filter (where c.is_opportunity) as opportunities,
  round(count(c.id) filter (where c.agenda_status = 'Vencida')::numeric
        / nullif(count(c.id) filter (where c.agenda_status <> 'Cerrado'), 0), 4) as overdue_pct
from public.team_members tm
left join public.v_contacts c on c.owner_id = tm.id
where tm.active
group by tm.id, tm.name, tm.daily_request_goal
order by active desc;

create or replace view public.v_by_month with (security_invoker = true) as
select last_activity_month as month,
  count(*) filter (where not is_excluded) as active,
  count(*) filter (where is_response) as responses,
  count(*) filter (where is_opportunity) as opportunities
from public.v_contacts where last_activity_month is not null
group by last_activity_month order by last_activity_month;

create or replace view public.v_data_quality with (security_invoker = true) as
select
  count(*) filter (where stage_key = 'sin_etapa') as no_stage,
  count(*) filter (where country = 'Sin dato') as no_country,
  count(*) filter (where company is null or trim(company) = '') as no_company,
  count(*) filter (where next_action_date is null and stage_code < 7) as no_next_date,
  count(*) filter (where duplicate_flag) as duplicates,
  count(*) filter (where segment = 'Sin dato') as no_segment,
  count(*) filter (where owner_id is null) as no_owner
from public.v_contacts;

-- Control diario: por día y responsable + total equipo
create or replace view public.v_daily_logs with (security_invoker = true) as
select d.*, tm.name as member_name,
  round(d.new_requests::numeric / nullif(d.goal_snapshot, 0), 4) as goal_pct,
  d.new_requests >= d.goal_snapshot as goal_met
from public.daily_logs d join public.team_members tm on tm.id = d.member_id;

create or replace view public.v_daily_team with (security_invoker = true) as
select d.log_date,
  sum(d.new_requests) as new_requests,
  sum(d.replies_handled) as replies_handled,
  sum(d.followups_sent) as followups_sent,
  sum(d.critical_pending) as critical_pending,
  sum(d.overtime_hours) as overtime_hours,
  coalesce((select (value #>> '{}')::int from public.settings where key = 'team_daily_goal'), 80) as team_goal,
  round(sum(d.new_requests)::numeric /
    nullif(coalesce((select (value #>> '{}')::int from public.settings where key = 'team_daily_goal'), 80), 0), 4) as team_goal_pct,
  count(*) as members_reported
from public.daily_logs d group by d.log_date order by d.log_date desc;
