// A small in-memory stand-in for the supabase-js query builder (select, insert, update, filters, range), shared by
// tests that must never touch a database. Primary keys are declared per table; a repeated key answers 23505.
// Options: pk (primary key columns per table), failOn ({ 'op table': error | (callNumber) => error|null }), maxRows (the
// noCount (answers carry no row count), most rows one response may hold, like PostgREST max_rows; defaults (column defaults per table, filled in when a row lacks the column); a failOn function gets (callNumber, row)), tamper ((table, rows) => rows, applied to select results).
export function fakeSupabase(tables = {}, { pk = {}, failOn = {}, maxRows = Infinity, tamper = null, defaults = {}, noCount = false } = {}) {
    const store = {};
    for (const [name, rows] of Object.entries(tables)) store[name] = rows.map((r) => ({ ...r }));
    const calls = [];
    const callCount = {};
    const table = (name) => (store[name] ||= []);
    return {
        store,
        calls,
        failOn,
        from(name) {
            const q = { filters: [], op: 'select', limit: Infinity, from: 0, count: false, head: false, returning: false, order: null };
            const matches = (row) => q.filters.every((f) => f(row));
            const run = () => {
                calls.push(`${q.op} ${name}`);
                const key = `${q.op} ${name}`;
                callCount[key] = (callCount[key] || 0) + 1;
                const failSpec = failOn[key];
                const fail = typeof failSpec === 'function' ? failSpec(callCount[key], q.row) : failSpec;
                if (fail) return { data: null, error: fail };
                const rows = table(name);
                if (defaults[name]) for (const r of rows) for (const [k, v] of Object.entries(defaults[name])) if (r[k] === undefined) r[k] = v;
                if (q.op === 'insert') {
                    const keys = pk[name];
                    if (keys && rows.some((r) => keys.every((k) => r[k] === q.row[k]))) {
                        return { data: null, error: { code: '23505', message: 'duplicate key' } };
                    }
                    rows.push({ ...q.row });
                    return { data: null, error: null };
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
                if (q.order) {
                    const { col, ascending } = q.order;
                    found = [...found].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (ascending ? 1 : -1));
                }
                if (q.head) return { data: null, error: null, count: q.count && !noCount ? count : null };
                let page = found.slice(q.from, q.from + Math.min(q.limit, maxRows)).map((r) => ({ ...r }));
                if (tamper) page = tamper(name, page);
                return { data: page, error: null, count: q.count && !noCount ? count : null };
            };
            const api = {
                select(_cols, opts) { q.count = opts?.count === 'exact'; q.head = opts?.head === true; if (q.op !== 'select') q.returning = true; return api; },
                delete() { q.op = 'delete'; return api; },
                insert(row) { q.op = 'insert'; q.row = row; return api; },
                update(row) { q.op = 'update'; q.row = row; return api; },
                eq(col, v) { q.filters.push((r) => r[col] === v); return api; },
                neq(col, v) { q.filters.push((r) => r[col] !== v); return api; },
                gte(col, v) { q.filters.push((r) => r[col] != null && String(r[col]) >= v); return api; },
                lte(col, v) { q.filters.push((r) => r[col] != null && String(r[col]) <= v); return api; },
                in(col, list) { q.filters.push((r) => list.includes(r[col])); return api; },
                is(col, v) { q.filters.push((r) => (v === null ? r[col] == null : r[col] === v)); return api; },
                order(col, opts) { q.order = { col, ascending: opts?.ascending !== false }; return api; },
                range(a, b) { q.from = a; q.limit = b - a + 1; return api; },
                limit(n) { q.limit = n; return api; },
                then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
            };
            return api;
        },
    };
}
