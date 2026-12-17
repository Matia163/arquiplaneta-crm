-- ARQUIPLANETA CRM · Permisos (RLS) y datos iniciales

alter table public.stages enable row level security;
alter table public.segments enable row level security;
alter table public.countries enable row level security;
alter table public.settings enable row level security;
alter table public.team_members enable row level security;
alter table public.member_territories enable row level security;
alter table public.import_batches enable row level security;
alter table public.contacts enable row level security;
alter table public.contact_notes enable row level security;
alter table public.contact_events enable row level security;
alter table public.daily_logs enable row level security;

-- Lectura: cualquier miembro activo del equipo.
do $$
declare t text;
begin
  foreach t in array array['stages','segments','countries','settings','team_members','member_territories',
                           'import_batches','contacts','contact_notes','contact_events','daily_logs'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.current_member_id() is not null)',
                   t || '_read', t);
  end loop;
end $$;

-- Catálogos/config/equipo: solo admin.
do $$
declare t text;
begin
  foreach t in array array['stages','segments','countries','settings','team_members','member_territories'] loop
    execute format($f$create policy %I on public.%I for all to authenticated
      using (public.current_member_role() = 'admin') with check (public.current_member_role() = 'admin')$f$,
      t || '_admin', t);
  end loop;
end $$;

-- Contactos: admin/ceo editan todo; vendedores editan los propios o sin responsable.
create policy contacts_insert on public.contacts for insert to authenticated
  with check (public.current_member_id() is not null);
create policy contacts_update on public.contacts for update to authenticated
  using (public.current_member_role() in ('admin', 'ceo') or owner_id = public.current_member_id() or owner_id is null)
  with check (public.current_member_id() is not null);
create policy contacts_delete on public.contacts for delete to authenticated
  using (public.current_member_role() = 'admin');

-- Notas: cualquier miembro agrega; solo el autor o admin borra.
create policy notes_insert on public.contact_notes for insert to authenticated
  with check (public.current_member_id() is not null and (author_id is null or author_id = public.current_member_id()));
create policy notes_delete on public.contact_notes for delete to authenticated
  using (author_id = public.current_member_id() or public.current_member_role() = 'admin');

-- Control diario: cada uno carga el suyo; admin/ceo cargan para cualquiera.
create policy daily_write on public.daily_logs for all to authenticated
  using (member_id = public.current_member_id() or public.current_member_role() in ('admin', 'ceo'))
  with check (member_id = public.current_member_id() or public.current_member_role() in ('admin', 'ceo'));

create policy import_insert on public.import_batches for insert to authenticated
  with check (public.current_member_role() in ('admin', 'ceo'));
create policy import_update on public.import_batches for update to authenticated
  using (public.current_member_role() in ('admin', 'ceo'));

-- ---------- Seed ----------
insert into public.stages (key, code, label, sort_order) values
  ('sin_etapa', 0, '0 · Sin etapa / Por contactar', 0),
  ('solicitud_enviada', 0, '0 · Solicitud enviada', 1),
  ('contactado', 1, '1 · Contactado', 2),
  ('seguimiento', 2, '2 · Seguimiento enviado', 3),
  ('respondio_frio', 3, '3 · Respondió, frío', 4),
  ('interes', 4, '4 · Interés / en conversación', 5),
  ('reunion', 5, '5 · Reunión agendada', 6),
  ('presupuesto', 6, '6 · Presupuesto enviado', 7),
  ('ganado', 7, '7 · Ganado', 8),
  ('perdido', 8, '8 · Perdido / descartado', 9),
  ('no_prospecto', 9, '9 · No es prospecto', 10);

insert into public.segments (name, sort_order) values
  ('Desarrolladora', 1), ('Constructora', 2), ('Estudio', 3), ('Ingeniería', 4), ('Empresa grande', 5),
  ('Retail', 6), ('Aliado', 7), ('Otros', 8), ('Sin dato', 9);

insert into public.countries (name, iso2, sort_order) values
  ('Argentina', 'AR', 1), ('Uruguay', 'UY', 2), ('Estados Unidos', 'US', 3), ('Chile', 'CL', 4),
  ('España', 'ES', 5), ('Paraguay', 'PY', 6), ('México', 'MX', 7), ('Perú', 'PE', 8),
  ('Colombia', 'CO', 9), ('Panamá', 'PA', 10), ('Otros países', null, 11), ('Sin dato', null, 12);

insert into public.settings (key, value) values
  ('team_daily_goal', '80'),
  ('timezone', '"America/Montevideo"'),
  ('working_days', '[1,2,3,4,5]');

-- Emails: completar con los reales antes de invitar usuarios (ver README).
insert into public.team_members (name, aliases, role, daily_request_goal, email) values
  ('Florencia', '{Flor}', 'admin', 50, null),
  ('Matías', '{Matias}', 'admin', 15, null),
  ('Rocío', '{Rocio}', 'admin', 15, null);

insert into public.member_territories (member_id, country)
select tm.id, t.country from public.team_members tm
join (values ('Florencia', 'Uruguay'), ('Florencia', 'Estados Unidos'), ('Matías', 'Argentina'),
             ('Rocío', 'Chile'), ('Rocío', 'España')) as t(name, country) on t.name = tm.name;
