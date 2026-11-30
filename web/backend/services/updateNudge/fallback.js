// A durable, append-only record kept next to the process for the cases the database cannot take: a mail the provider
// accepted but the ledger could not record, and a halt that could not be written. One JSON object per line. It holds the
// provider message id and the address hash, never an address. A later run refuses to send while an entry is unreconciled.
import fs from 'node:fs';

export function appendFallback(file, entry) {
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { flag: 'a', mode: 0o600 });
}

/** Every readable entry; a missing file is empty and a damaged line is skipped. */
export function readFallback(file) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    const out = [];
    for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try { out.push(JSON.parse(line)); } catch { /* a half-written line is not an entry */ }
    }
    return out;
}

/** The entries of a campaign that no later `reconciled` line has closed. */
export function unreconciled(file, campaignId) {
    const entries = readFallback(file);
    const closed = new Set(entries.filter((e) => e.type === 'reconciled').map((e) => e.of));
    return entries.filter((e) => e.campaign === campaignId && (e.type === 'unconfirmed' || e.type === 'halt_unrecorded') && !closed.has(e.id));
}
