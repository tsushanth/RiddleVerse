// Runs the migration against a throwaway local Postgres: TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:<port>/<db> (needs psql).
// Skipped otherwise. Refuses anything that is not a local database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'TEST_DATABASE_URL not set';
if (URL_ && !/@(localhost|127\.0\.0\.1)[:/]/.test(URL_)) throw new Error('TEST_DATABASE_URL must be a local database');
const migration = fileURLToPath(new URL('../supabase/migrations/20261130140000_rate_counters.sql', import.meta.url));
const psql = (args) => execFileSync('psql', [URL_, '-X', '-At', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8' }).trim();

test('rv_rate_take: counts up to the limit, fractional costs, fresh window, never creates a row for an oversize cost', { skip }, () => {
    psql(['-c', 'drop schema public cascade; create schema public; do $$ begin if not exists (select 1 from pg_roles where rolname=\'service_role\') then create role service_role; end if; if not exists (select 1 from pg_roles where rolname=\'anon\') then create role anon; end if; if not exists (select 1 from pg_roles where rolname=\'authenticated\') then create role authenticated; end if; end $$;']);
    psql(['-f', migration]);
    const take = (scope, key, window, cost, limit) => psql(['-c', `select allowed from rv_rate_take('${scope}','${key}','${window}',${cost},${limit})`]);
    assert.deepEqual([1, 2, 3, 4].map(() => take('t', 'k', '2026-11-30T10:00:00Z', 1, 3)), ['t', 't', 't', 'f']);
    assert.equal(take('t', 'k', '2026-11-30T11:00:00Z', 1, 3), 't');
    assert.deepEqual([0.8, 0.8, 0.4].map((c) => take('usd', 'all', '2026-11-30T00:00:00Z', c, 1.25)), ['t', 'f', 't']);
    assert.equal(take('big', 'k', '2026-11-30T10:00:00Z', 5, 3), 'f');
    assert.equal(psql(['-c', "select count(*) from rv_rate_counters where scope='big'"]), '0');
});

test('rv_rate_take: separate connections share one count', { skip }, () => {
    const out = [];
    for (let i = 0; i < 12; i++) out.push(psql(['-c', "select allowed from rv_rate_take('par','k','2026-11-30T10:00:00Z',1,5)"]));
    assert.equal(out.filter((v) => v === 't').length, 5);
});

test('rv_rate_take: only the service role can execute it', { skip }, () => {
    const can = (role) => psql(['-c', `select has_function_privilege('${role}', 'public.rv_rate_take(text,text,timestamptz,numeric,numeric)', 'execute')`]);
    assert.equal(can('service_role'), 't');
    assert.equal(can('anon'), 'f');
    assert.equal(can('authenticated'), 'f');
});
