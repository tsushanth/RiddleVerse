// A small in-memory stand-in for the supabase-js query builder (select, insert, upsert, update, delete, filters, order,
// range), shared by tests that must never touch a database. Records every call so tests can prove that a path wrote
// nothing. No network.
//
// Options:
//   pk / uniqueKeys   unique key columns per table ({ table: ['col', ...] }, the two names are the same thing); a repeated
//                     key on insert answers 23505, on upsert it merges (or is skipped with ignoreDuplicates). A table with
//                     no declared key is never checked.
//   failOn            { 'op table': error | (callNumber, row) => error|null } fails matching calls.
//   rpc               { name: (args) => data } answers rpc calls.
//   maxRows           most rows one select may hold, like PostgREST max_rows (default: no limit).
//   tamper            (table, rows) => rows, applied to select results.
//   defaults          column defaults per table, filled in when a row lacks the column.
//   noCount           answers carry no row count.
//   shuffleTies       rows that tie on every order() column come back in a random order on each query, like an unordered
//                     tie in Postgres (paging then needs a unique key).
export function fakeSupabase(tables = {}, { pk = {}, uniqueKeys = {}, failOn = {}, rpc = {}, maxRows = Infinity, tamper = null, defaults = {}, noCount = false, shuffleTies = false } = {}) {
    const store = {};
    for (const [name, rows] of Object.entries(tables)) store[name] = rows.map((r) => ({ ...r }));
    const calls = [];
    const callCount = {};
    const table = (name) => (store[name] ||= []);
    return {
        store,
        calls,
        failOn,
        writes: () => calls.filter((c) => /^(insert|update|upsert|delete) /.test(c)),
        async rpc(name, args) {
            calls.push(`rpc ${name}`);
            if (failOn[`rpc ${name}`]) return { data: null, error: failOn[`rpc ${name}`] };
            const fn = rpc[name];
            return fn ? { data: fn(args), error: null } : { data: null, error: { message: `no rpc ${name}` } };
        },
        from(name) {
            const q = { filters: [], op: 'select', limit: Infinity, from: 0, count: false, head: false, returning: false, orders: [] };
            const matches = (row) => q.filters.every((f) => f(row));
            const keys = uniqueKeys[name] || pk[name];
            const keyOf = (row) => keys.map((k) => row[k]).join('|');
            const run = () => {
                calls.push(`${q.op} ${name}`);
                const key = `${q.op} ${name}`;
                callCount[key] = (callCount[key] || 0) + 1;
                const failSpec = failOn[key];
                const fail = typeof failSpec === 'function' ? failSpec(callCount[key], q.row) : failSpec;
                if (fail) return { data: null, error: fail };
                const rows = table(name);
                if (defaults[name]) for (const r of rows) for (const [k, v] of Object.entries(defaults[name])) if (r[k] === undefined) r[k] = v;
                if (q.op === 'insert' || q.op === 'upsert') {
                    const list = Array.isArray(q.row) ? q.row : [q.row];
                    const inserted = [];
                    for (const r of list) {
                        const dup = keys ? rows.some((x) => keyOf(x) === keyOf(r)) : false;
                        if (dup && q.op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate key' } };
                        if (dup && q.opts?.ignoreDuplicates) continue;
                        // like PostgREST: an upsert WITHOUT ignoreDuplicates answers with the rows it updated as well
                        if (dup) { const row = rows.find((x) => keyOf(x) === keyOf(r)); Object.assign(row, r); inserted.push({ ...row }); continue; }
                        rows.push({ ...r });
                        inserted.push({ ...r });
                    }
                    return { data: q.returning ? inserted : null, error: null };
                }
                if (q.op === 'update') {
                    const hit = rows.filter(matches);
                    hit.forEach((r) => Object.assign(r, q.row));
                    return { data: q.returning ? hit.map((r) => ({ ...r })) : null, error: null };
                }
                if (q.op === 'delete') {
                    const hit = rows.filter(matches);
                    store[name] = rows.filter((r) => !hit.includes(r));
                    return { data: q.returning ? hit.map((r) => ({ ...r })) : null, error: null };
                }
                let found = rows.filter(matches);
                const count = found.length;
                if (shuffleTies) found = [...found].sort(() => Math.random() - 0.5);
                if (q.orders.length) {
                    found = [...found].sort((a, b) => {
                        for (const { col, asc } of q.orders) {
                            const c = String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0;
                            if (c) return c * (asc ? 1 : -1);
                        }
                        return 0;
                    });
                }
                if (q.head) return { data: null, error: null, count: q.count && !noCount ? count : null };
                let page = found.slice(q.from, q.from + Math.min(q.limit, maxRows)).map((r) => ({ ...r }));
                if (tamper) page = tamper(name, page);
                return { data: page, error: null, count: q.count && !noCount ? count : null };
            };
            const api = {
                select(_cols, opts) {
                    if (q.op === 'select') { q.count = opts?.count === 'exact'; q.head = opts?.head === true; } else q.returning = true;
                    return api;
                },
                delete() { q.op = 'delete'; return api; },
                insert(row) { q.op = 'insert'; q.row = row; return api; },
                upsert(row, opts) { q.op = 'upsert'; q.row = row; q.opts = opts; return api; },
                update(row) { q.op = 'update'; q.row = row; return api; },
                eq(col, v) { q.filters.push((r) => r[col] === v); return api; },
                neq(col, v) { q.filters.push((r) => r[col] !== v); return api; },
                gte(col, v) { q.filters.push((r) => r[col] != null && String(r[col]) >= String(v)); return api; },
                lte(col, v) { q.filters.push((r) => r[col] != null && String(r[col]) <= String(v)); return api; },
                lt(col, v) { q.filters.push((r) => r[col] != null && String(r[col]) < String(v)); return api; },
                in(col, list) { q.filters.push((r) => list.includes(r[col])); return api; },
                is(col, v) { q.filters.push((r) => (v === null ? r[col] == null : r[col] === v)); return api; },
                not(col, op, v) { q.filters.push((r) => (op === 'is' && v === null ? r[col] != null : r[col] !== v)); return api; },
                order(col, o) { q.orders.push({ col, asc: o?.ascending !== false }); return api; },
                limit(n) { q.limit = n; return api; },
                range(a, b) { q.from = a; q.limit = b - a + 1; return api; },
                then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
            };
            return api;
        },
    };
}

/** A messaging double with the firebase-admin 13 surface: sendEachForMulticast only (sendMulticast does not exist). */
export function fakeMessaging({ failToken = () => null, throwAll = null } = {}) {
    const batches = [];
    const dryRuns = [];
    return {
        batches,
        dryRuns,
        messaging: () => ({
            async sendEachForMulticast(msg, dryRun) {
                if (throwAll) throw Object.assign(new Error('down'), { code: throwAll });
                (dryRun ? dryRuns : batches).push(msg);
                const responses = msg.tokens.map((t) => {
                    const code = failToken(t);
                    return code ? { success: false, error: { code } } : { success: true, messageId: 'm' };
                });
                const successCount = responses.filter((r) => r.success).length;
                return { responses, successCount, failureCount: responses.length - successCount };
            },
        }),
    };
}
