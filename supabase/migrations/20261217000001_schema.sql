-- ARQUIPLANETA CRM · Esquema base (gen_random_uuid es nativo en Postgres 13+)

-- ---------- Catálogos ----------
create table public.stages (
  key text primary key,
  code smallint not null check (code between 0 and 9),
  label text not null unique,
  sort_order smallint not null unique
);

create table public.segments (name text primary key, sort_order smallint not null default 0);
create table public.countries (name text primary key, iso2 char(2), sort_order smallint not null default 0);

create type public.priority as enum ('caliente', 'A', 'B', 'C');
create type public.msg_variant as enum ('test_a', 'test_b', 'test_c', 'previo');
create type public.linkedin_status as enum (
  'solicitud_enviada', 'invitacion_pendiente', 'esperando_aceptacion', 'conexion_aceptada',
  'primer_mensaje_enviado', 'seguimiento_enviado', 'respondio', 'cierre_enviado'
);

create table public.settings (key text primary key, value jsonb not null);

-- ---------- Equipo ----------
create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users on delete set null,
  email text unique,
  name text not null unique,
  aliases text[] not null default '{}',
  role text not null default 'seller' check (role in ('admin', 'ceo', 'seller')),
  daily_request_goal int not null default 15 check (daily_request_goal >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.member_territories (
  member_id uuid not null references public.team_members on delete cascade,
  country text not null references public.countries on update cascade,
  primary key (member_id, country)
);

-- ---------- Importaciones ----------
create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text,
  imported_by uuid references public.team_members,
  rows_total int not null default 0,
  rows_inserted int not null default 0,
  rows_updated int not null default 0,
  stats jsonb,
  warnings jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Contactos ----------
create sequence public.contacts_id_seq;

create table public.contacts (
  id bigint primary key default nextval('public.contacts_id_seq'),
  full_name text not null,
  company text,
  segment text not null default 'Sin dato' references public.segments on update cascade,
  segment_raw text,
  country text not null default 'Sin dato' references public.countries on update cascade,
  country_raw text,
  owner_id uuid references public.team_members on delete set null,
  priority public.priority,
  priority_raw text,
  stage_key text not null default 'sin_etapa' references public.stages on update cascade,
  stage_raw text,
  message_variant public.msg_variant,
  linkedin_status public.linkedin_status,
  linkedin_status_raw text,
  linkedin_url text,
  operational_status text,
  next_action text,
  next_action_date date,
  last_message_date date,
  last_activity_month char(7) check (last_activity_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  last_writer text,
  contact_info text,
  suggested_message text,
  last_linkedin_message text,
  source text,
  last_review_date date,
  followups_done int not null default 0,
  followup_type text,
  last_dem text,
  dem_sent_date date,
  meeting_date date,
  quote_sent_date date,
  quote_followup_date date,
  amount_quoted_usd numeric(12, 2),
  amount_contracted_usd numeric(12, 2),
  amount_invoiced_usd numeric(12, 2),
  loss_reason text,
  data_quality_note text,
  duplicate_flag boolean not null default false,
  duplicate_note text,
  duplicate_of bigint references public.contacts on delete set null,
  created_on date,
  import_batch_id uuid references public.import_batches on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    to_tsvector('simple', coalesce(full_name, '') || ' ' || coalesce(company, '') || ' ' || coalesce(next_action, ''))
  ) stored
);
alter sequence public.contacts_id_seq owned by public.contacts.id;

create index contacts_owner_idx on public.contacts (owner_id);
create index contacts_stage_idx on public.contacts (stage_key);
create index contacts_next_date_idx on public.contacts (next_action_date);
create index contacts_priority_idx on public.contacts (priority);
create index contacts_country_idx on public.contacts (country);
create index contacts_segment_idx on public.contacts (segment);
create index contacts_search_idx on public.contacts using gin (search);
create index contacts_name_company_idx on public.contacts (lower(full_name), lower(coalesce(company, '')));

-- Ajusta la secuencia después de importar IDs del Excel.
create or replace function public.sync_contacts_id_seq() returns void
language sql security definer set search_path = public as $$
  select setval('public.contacts_id_seq', greatest((select coalesce(max(id), 0) from public.contacts), 1));
$$;

-- ---------- Notas e historial ----------
create table public.contact_notes (
  id bigserial primary key,
  contact_id bigint not null references public.contacts on delete cascade,
  author_id uuid references public.team_members on delete set null,
  body text not null check (length(trim(body)) > 0),
  kind text not null default 'manual' check (kind in ('manual', 'operativa', 'sistema', 'import')),
  created_at timestamptz not null default now()
);
create index contact_notes_contact_idx on public.contact_notes (contact_id, created_at desc);
-- Una sola nota de import por contacto: re-importar no duplica.
create unique index contact_notes_import_once on public.contact_notes (contact_id) where kind = 'import';

create table public.contact_events (
  id bigserial primary key,
  contact_id bigint not null references public.contacts on delete cascade,
  actor_id uuid references public.team_members on delete set null,
  field text not null,
  old_value text,
  new_value text,
  created_at timestamptz not null default now()
);
create index contact_events_contact_idx on public.contact_events (contact_id, created_at desc);
create index contact_events_field_idx on public.contact_events (field, created_at);

-- ---------- Control diario ----------
create table public.daily_logs (
  id bigserial primary key,
  log_date date not null,
  member_id uuid not null references public.team_members on delete cascade,
  new_requests int not null default 0 check (new_requests >= 0),
  replies_handled int not null default 0 check (replies_handled >= 0),
  followups_sent int not null default 0 check (followups_sent >= 0),
  critical_pending int not null default 0 check (critical_pending >= 0),
  overtime_hours numeric(4, 1) not null default 0 check (overtime_hours >= 0),
  notes text,
  goal_snapshot int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (log_date, member_id)
);

-- ---------- Helpers ----------
create or replace function public.crm_today() returns date
language sql stable as $$
  select (now() at time zone coalesce(
    (select value #>> '{}' from public.settings where key = 'timezone'), 'America/Montevideo'))::date;
$$;

create or replace function public.current_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.team_members
  where active and (auth_user_id = auth.uid() or lower(email) = lower(auth.jwt() ->> 'email'))
  limit 1;
$$;

create or replace function public.current_member_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.team_members where id = public.current_member_id();
$$;

-- updated_at
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger contacts_touch before update on public.contacts for each row execute function public.touch_updated_at();
create trigger daily_logs_touch before update on public.daily_logs for each row execute function public.touch_updated_at();

-- goal_snapshot por defecto = meta vigente del responsable
create or replace function public.daily_logs_goal() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.goal_snapshot is null then
    select daily_request_goal into new.goal_snapshot from public.team_members where id = new.member_id;
  end if;
  return new;
end $$;
create trigger daily_logs_goal before insert on public.daily_logs for each row execute function public.daily_logs_goal();

-- Auditoría de cambios en campos comerciales clave
create or replace function public.log_contact_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := public.current_member_id();
  f text;
  o text;
  n text;
begin
  -- Las re-importaciones quedan registradas en import_batches, no campo por campo.
  if new.import_batch_id is distinct from old.import_batch_id then return null; end if;
  foreach f in array array['stage_key','priority','owner_id','next_action','next_action_date',
                           'linkedin_status','message_variant','amount_quoted_usd',
                           'amount_contracted_usd','amount_invoiced_usd'] loop
    execute format('select ($1).%I::text, ($2).%I::text', f, f) into o, n using old, new;
    if o is distinct from n then
      insert into public.contact_events (contact_id, actor_id, field, old_value, new_value)
      values (new.id, actor, f, o, n);
    end if;
  end loop;
  return null;
end $$;
create trigger contacts_audit after update on public.contacts
  for each row when (old.* is distinct from new.*) execute function public.log_contact_changes();

create or replace function public.bump_activity_month() returns trigger language plpgsql as $$
begin
  -- No pisar el mes que trae una importación
  if new.import_batch_id is distinct from old.import_batch_id then return new; end if;
  if new.stage_key is distinct from old.stage_key or new.last_message_date is distinct from old.last_message_date then
    new.last_activity_month := to_char(coalesce(new.last_message_date, public.crm_today()), 'YYYY-MM');
  end if;
  return new;
end $$;
create trigger contacts_activity before update on public.contacts
  for each row execute function public.bump_activity_month();

-- Altas desde la app: fecha de alta y mes de actividad por defecto (las importaciones traen import_batch_id)
create or replace function public.contacts_insert_defaults() returns trigger language plpgsql as $$
begin
  if new.import_batch_id is null then
    new.created_on := coalesce(new.created_on, public.crm_today());
    new.last_activity_month := coalesce(new.last_activity_month, to_char(public.crm_today(), 'YYYY-MM'));
  end if;
  return new;
end $$;
create trigger contacts_insert_defaults before insert on public.contacts
  for each row execute function public.contacts_insert_defaults();

-- Realtime
alter publication supabase_realtime add table public.contacts;
alter publication supabase_realtime add table public.daily_logs;
alter publication supabase_realtime add table public.contact_notes;
