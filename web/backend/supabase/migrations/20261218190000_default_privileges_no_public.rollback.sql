-- Rollback of 20261218190000_default_privileges_no_public.sql
alter default privileges for role postgres grant execute on functions to public;
