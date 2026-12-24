-- Undo 20261224120000_rv_firebase_fallback.sql. Drops the fallback tables (their rows are copies of Firestore data or of what the
-- phones keep locally) and the functions. Apps on a build with the fallback then just lose the fallback; nothing else breaks.
begin;
drop function if exists public.rv_seed_global_stats(text, text, integer, integer, integer);
drop function if exists public.rv_record_global_score(text, text, integer);
drop function if exists public.rv_breakpoints(integer, integer);
drop table if exists public.rv_global_puzzle_stats;
drop table if exists public.rv_fallback_rankings;
drop table if exists public.rv_fallback_topics;
drop function if exists public.rv_request_owner_key();
commit;
