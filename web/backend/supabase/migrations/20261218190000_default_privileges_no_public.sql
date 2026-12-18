-- New functions in public: no EXECUTE for PUBLIC or anon (owner approval 2026-12-18). Existing functions keep their grants.
--
-- Postgres gives PUBLIC (and so anon) EXECUTE on every new function. A per-schema REVOKE cannot remove that built-in
-- grant, so it is revoked database-wide for functions postgres creates, then given back in every other schema postgres
-- can create in, so nothing changes outside public. (A schema created later gets no PUBLIC EXECUTE by default.)
-- In public, the default grant already omits anon and authenticated (backend only); it is left as it is.
-- From now on a function in public that anon or authenticated must call needs its own grant.
-- supabase_admin's defaults are not changed: postgres cannot alter them, and it only creates extension functions here.
--
-- Rollback: alter default privileges for role postgres grant execute on functions to public;
set local lock_timeout = '5s';

alter default privileges for role postgres revoke execute on functions from public;

do $$
declare s text;
begin
  for s in select nspname from pg_namespace
           where nspname <> 'public' and nspname not like 'pg\_%' and nspname <> 'information_schema'
             and has_schema_privilege('postgres', oid, 'CREATE')
  loop
    execute format('alter default privileges for role postgres in schema %I grant execute on functions to public', s);
  end loop;
end $$;

alter default privileges for role postgres in schema public grant execute on functions to service_role;
