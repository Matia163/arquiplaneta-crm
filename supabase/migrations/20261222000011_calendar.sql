-- ARQUIPLANETA CRM · Calendario de reuniones + suscripción desde Google Calendar
-- 1. Hora de la reunión (opcional: sin hora, la reunión es de día completo).
-- 2. Enlaces de calendario (feed .ics de solo lectura). Como los enlaces de IA, se guarda solo el hash.

alter table public.contacts add column if not exists meeting_time time;
create index if not exists contacts_meeting_idx on public.contacts (meeting_date) where meeting_date is not null;

create table if not exists public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.team_members on delete cascade,
  -- mine: reuniones donde soy responsable · team: todas las del equipo
  scope text not null default 'mine' check (scope in ('mine', 'team')),
  token_hash text not null unique,
  token_hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists calendar_feeds_member_idx on public.calendar_feeds (member_id);

alter table public.calendar_feeds enable row level security;
drop policy if exists calendar_feeds_own_read on public.calendar_feeds;
drop policy if exists calendar_feeds_own_insert on public.calendar_feeds;
drop policy if exists calendar_feeds_own_update on public.calendar_feeds;
create policy calendar_feeds_own_read on public.calendar_feeds for select to authenticated
  using (member_id = (select public.current_member_id()));
create policy calendar_feeds_own_insert on public.calendar_feeds for insert to authenticated
  with check (member_id = (select public.current_member_id()));
create policy calendar_feeds_own_update on public.calendar_feeds for update to authenticated
  using (member_id = (select public.current_member_id()))
  with check (member_id = (select public.current_member_id()));
grant select, insert, update on public.calendar_feeds to authenticated;

-- Unir contactos: ahora toma las columnas de la tabla (incluye meeting_time)
create or replace function public.merge_contacts(p_keep bigint, p_drop bigint, p_patch jsonb default '{}', p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := coalesce(public.current_member_id(), public.request_actor_id());
  v_role text;
  v_keep public.contacts;
  v_drop public.contacts;
  v_cols text[];
  v_set text;
  v_notes int;
  v_events int;
  v_refs int;
begin
  -- Todas las columnas editables de contacts (así una columna nueva no requiere tocar esta función)
  select array_agg(column_name::text) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'contacts' and is_generated = 'NEVER'
     and column_name not in ('id', 'created_at', 'updated_at', 'import_batch_id');
  if v_actor is null then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then
    raise exception 'Elegí dos contactos distintos para unir' using errcode = '22023';
  end if;

  -- Bloqueo en orden de ID (evita interbloqueos si dos personas unen a la vez)
  perform 1 from public.contacts where id in (p_keep, p_drop) order by id for update;
  select * into v_keep from public.contacts where id = p_keep;
  select * into v_drop from public.contacts where id = p_drop;
  if v_keep.id is null then raise exception 'No existe el contacto ID %', p_keep using errcode = 'P0002'; end if;
  if v_drop.id is null then raise exception 'No existe el contacto ID % (¿ya se unió?)', p_drop using errcode = 'P0002'; end if;

  select role into v_role from public.team_members where id = v_actor;
  if coalesce(v_role, '') not in ('admin', 'ceo')
     and not (coalesce(v_keep.owner_id, v_actor) = v_actor and coalesce(v_drop.owner_id, v_actor) = v_actor) then
    raise exception 'Solo admin/CEO o el responsable de ambos contactos puede unirlos' using errcode = '42501';
  end if;

  -- 1. Valores elegidos
  p_patch := coalesce(p_patch, '{}'::jsonb) - 'id';
  if (p_patch ->> 'duplicate_of')::bigint in (p_keep, p_drop) then
    p_patch := jsonb_set(p_patch, '{duplicate_of}', 'null');
  end if;
  select string_agg(format('%I = r.%I', k, k), ', ') into v_set
  from jsonb_object_keys(p_patch) k where k = any (v_cols);
  if v_set is not null then
    execute format('update public.contacts c set %s from jsonb_populate_record(null::public.contacts, $1) r where c.id = $2', v_set)
      using p_patch, p_keep;
  end if;

  -- 2. Notas e historial (una sola "nota original" por contacto: la del duplicado pasa a nota común)
  update public.contact_notes
     set kind = 'manual', body = 'Nota original (Excel) del ID ' || p_drop || E':\n' || body
   where contact_id = p_drop and kind = 'import'
     and exists (select 1 from public.contact_notes where contact_id = p_keep and kind = 'import');
  update public.contact_notes set contact_id = p_keep where contact_id = p_drop;
  get diagnostics v_notes = row_count;
  update public.contact_events set contact_id = p_keep where contact_id = p_drop;
  get diagnostics v_events = row_count;

  -- 3. Referencias de duplicado
  update public.contacts set duplicate_of = p_keep where duplicate_of = p_drop and id <> p_keep;
  get diagnostics v_refs = row_count;
  update public.contacts set duplicate_of = null where id = p_keep and duplicate_of = p_drop;

  -- 4. Constancia
  insert into public.contact_notes (contact_id, author_id, kind, body)
  values (p_keep, v_actor, 'sistema',
    format('Unido con ID %s · %s%s. Se movieron %s notas.', p_drop, v_drop.full_name,
      coalesce(' (' || nullif(v_drop.company, '') || ')', ''), v_notes)
    || coalesce(E'\n' || nullif(trim(p_note), ''), ''));

  -- 5. Borrar el duplicado
  delete from public.contacts where id = p_drop;

  return jsonb_build_object('keep', p_keep, 'dropped', p_drop, 'notes_moved', v_notes, 'events_moved', v_events, 'refs_updated', v_refs);
end $$;

revoke all on function public.merge_contacts(bigint, bigint, jsonb, text) from public, anon;
grant execute on function public.merge_contacts(bigint, bigint, jsonb, text) to authenticated, service_role;

