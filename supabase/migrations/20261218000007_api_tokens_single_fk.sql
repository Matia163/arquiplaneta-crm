-- api_tokens.created_by es solo informativo: sin FK, para que api_tokens tenga una única relación
-- con team_members (member_id) y PostgREST no la considere ambigua al resolver el enlace del conector.
alter table public.api_tokens drop constraint if exists api_tokens_created_by_fkey;
