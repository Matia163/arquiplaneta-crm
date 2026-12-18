-- ARQUIPLANETA CRM · Enlace de equipo para el conector de IA
-- Un enlace de equipo no pertenece a nadie: la IA debe indicar en cada cambio quién lo hace (hecho_por).

alter table public.api_tokens alter column member_id drop not null;
alter table public.api_tokens add column is_team boolean not null default false;
alter table public.api_tokens add column created_by uuid references public.team_members on delete set null;
alter table public.api_tokens add constraint api_tokens_owner_chk
  check ((is_team and member_id is null) or (not is_team and member_id is not null));

-- Personales: cada uno los suyos. De equipo: los gestionan admin/CEO.
alter policy api_tokens_own_read on public.api_tokens
  using (member_id = (select public.current_member_id())
         or (is_team and (select public.current_member_role()) in ('admin', 'ceo')));
alter policy api_tokens_own_insert on public.api_tokens
  with check (
    (not is_team and member_id = (select public.current_member_id()))
    or (is_team and member_id is null and (select public.current_member_role()) in ('admin', 'ceo')));
alter policy api_tokens_own_update on public.api_tokens
  using (member_id = (select public.current_member_id())
         or (is_team and (select public.current_member_role()) in ('admin', 'ceo')))
  with check (member_id = (select public.current_member_id())
         or (is_team and (select public.current_member_role()) in ('admin', 'ceo')));
