-- Supabase project RiddleVerse (uujjodxicvifmiwlimob): pins search_path on the 32 public functions the security advisor flagged as
-- role-mutable (lint 0011). Already applied on 2026-12-18 with apply_migration (pin_function_search_path_20261218);
-- this file keeps the repo in step with the database.
-- Search path: public, extensions, pg_temp (the schemas the API roles already use, minus "$user"; pg_temp last so a
-- temp table cannot shadow a real one). Each body was checked: every bare name was matched against the catalog and the
-- few hits read by hand; bare names resolve in public, extensions or pg_catalog, other schemas are written out
-- (auth.uid()), and no flagged function is fired by an auth or storage trigger.
-- Skipped, left unpinned: none.
-- Metadata only, safe to run more than once. Undo: 20261218180000_pin_function_search_path.rollback.sql.

BEGIN;
ALTER FUNCTION public.add_purchased_coins(p_user_id text, p_amount integer, p_reason text, p_platform text, p_iap_transaction_id text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.auto_add_to_puzzle_path() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.build_puzzle_paths_batch(batch_offset integer, batch_size integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.build_puzzle_paths_simple(batch_offset integer, batch_size integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.complete_payout_request(p_request_id uuid, p_stripe_transfer_id text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.create_payout_request(p_creator_id text, p_coins_amount integer, p_usd_amount numeric, p_idempotency_key text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.defragment_all_broken_chains() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.defragment_puzzle_chains(puzzle_type text, puzzle_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.diagnose_missing_puzzle_paths() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.extract_questions_from_puzzle_set(puzzle_data jsonb) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.fail_payout_request(p_request_id uuid, p_reason text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.find_orphaned_chains() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.get_audience_counts() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.get_featured_puzzles(lookback_days integer, result_limit integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.get_random_crossword_words(difficulty text, count integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.get_random_words(min_freq integer, max_len integer, max_count integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.increment_user_limits(p_user_email text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.insert_puzzle_into_path(p_puzzle_id uuid, p_puzzle_type text, p_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.insert_puzzle_with_path(p_puzzle_id text, p_puzzle_type text, p_difficulty text, p_question text, p_answer text, p_hint text, p_options jsonb, p_source text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.lightweight_puzzle_path_cleanup() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.refresh_trending_scores() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_all_missing_paths_auto() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_all_missing_puzzle_paths() SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_large_collection(target_type text, target_difficulty text, batch_size integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_missing_paths_chain_end(target_type text, target_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_missing_paths_only(target_type text, target_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_puzzle_path(puzzle_type text, puzzle_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_puzzle_path_bulk(p_puzzle_type text, p_difficulty text, p_batch_size integer) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.repair_specific_puzzle_paths(target_type text, target_difficulty text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.spend_coins(p_user_id text, p_amount integer, p_reason text, p_game_id uuid, p_creator_id text, p_platform text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.try_jsonb(src text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public, extensions, pg_temp;
COMMIT;
