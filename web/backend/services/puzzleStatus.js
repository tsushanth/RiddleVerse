// Rows of public.puzzles marked status = 'retired' are kept (nothing is deleted) but never served. Every other status,
// including null (almost every row), is servable. The pool function (refresh_puzzle_pool) applies the same rule in SQL.
// First used 2026-12-24 for Word Prefixes rows whose word list held too few real words (backup:
// public.puzzles_wordprefix_backup_20261224).
export const RETIRED = 'retired';

/** PostgREST filter for .or(): status is null or not 'retired' (a plain neq would also drop the null rows). */
export const SERVABLE_FILTER = `status.is.null,status.neq.${RETIRED}`;

/** Adds the servable filter to a supabase-js select on the puzzles table. */
export const servable = (query) => query.or(SERVABLE_FILTER);
