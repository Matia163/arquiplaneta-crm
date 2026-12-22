-- ARQUIPLANETA CRM · Búsqueda de contactos sin importar tildes, mayúsculas ni orden de las palabras
-- crm_fold: minúsculas y sin tildes ("José Pérez" → "jose perez").
-- search_text: campo calculado de v_contacts (PostgREST lo expone como columna filtrable):
--   nombre + empresa + próxima acción + contacto (mail/tel) + LinkedIn + responsable, ya "plegado".
-- La app filtra cada palabra buscada con search_text ILIKE '%palabra%' (todas deben aparecer, en cualquier orden).

create or replace function public.crm_fold(s text) returns text
language sql immutable parallel safe as $$
  select translate(lower(coalesce(s, '')),
    'áéíóúàèìòùäëïöüâêîôûãõñç',
    'aeiouaeiouaeiouaeiouaonc');
$$;

create or replace function public.search_text(c public.v_contacts) returns text
language sql stable parallel safe as $$
  select public.crm_fold(concat_ws(' ', c.full_name, c.company, c.next_action, c.contact_info, c.linkedin_url, c.owner_name));
$$;

grant execute on function public.crm_fold(text) to authenticated, service_role;
grant execute on function public.search_text(public.v_contacts) to authenticated, service_role;
