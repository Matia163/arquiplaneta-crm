-- ARQUIPLANETA CRM · Conector de IA (MCP): enlaces personales y autoría de cambios

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.team_members on delete cascade,
  name text not null default 'Conector IA',
  token_hash text not null unique,          -- sha256 hex del token; el token en claro nunca se guarda
  token_hint text not null,                 -- últimos 4 caracteres, para reconocerlo en la lista
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_tokens_member_idx on public.api_tokens (member_id);

alter table public.api_tokens enable row level security;
-- Cada uno ve, crea y revoca solo sus propios enlaces.
create policy api_tokens_own_read on public.api_tokens for select to authenticated
  using (member_id = public.current_member_id());
create policy api_tokens_own_insert on public.api_tokens for insert to authenticated
  with check (member_id = public.current_member_id());
create policy api_tokens_own_update on public.api_tokens for update to authenticated
  using (member_id = public.current_member_id()) with check (member_id = public.current_member_id());

-- Autor de los cambios hechos por el conector: el servidor usa la service role y envía
-- el miembro en el encabezado x-crm-actor. Solo se confía en él si la petición es service_role.
create or replace function public.request_actor_id() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  hdrs jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v text;
begin
  if coalesce(claims ->> 'role', '') <> 'service_role' then return null; end if;
  v := hdrs ->> 'x-crm-actor';
  if v is null or v !~ '^[0-9a-f-]{36}$' then return null; end if;
  return (select id from public.team_members where id = v::uuid and active);
end $$;

create or replace function public.log_contact_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := coalesce(public.current_member_id(), public.request_actor_id());
  f text;
  o text;
  n text;
begin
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
