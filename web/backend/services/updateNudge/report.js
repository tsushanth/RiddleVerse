// Outcome of a campaign, aggregates only: did the people who were mailed open the app (refresh their push token) more
// than the held-out people? The ledger holds address hashes, so the push-token table is hashed in memory to match.
import { emailHashes } from './tokens.js';
import { allRows } from './audience.js';
import { ledgerRows, summarize } from './campaign.js';

export async function outcomeReport({ db, keys, config }) {
    const rows = await ledgerRows(db, config.campaignId);
    const tokens = await allRows((a, b) => db.from('user_notification_tokens').select('user_email,last_used,platform', { count: 'exact' }).eq('platform', 'android').order('id', { ascending: true }).range(a, b), 'token');
    const lastUse = new Map();
    for (const t of tokens) {
        if (!t.user_email || !t.last_used) continue;
        // rows may be stored under any listed key
        for (const { hash } of emailHashes(t.user_email, keys)) {
            if (!lastUse.has(hash) || t.last_used > lastUse.get(hash)) lastUse.set(hash, t.last_used);
        }
    }
    // The hold-out has no send time: it is compared against the first send of its own wave.
    const waveStart = new Map();
    for (const r of rows) if (r.arm === 'send' && r.sent_at && (!waveStart.has(r.wave) || r.sent_at < waveStart.get(r.wave))) waveStart.set(r.wave, r.sent_at);
    const arm = (name) => {
        const mine = rows.filter((r) => r.arm === name);
        const refreshed = mine.filter((r) => {
            const since = r.sent_at || waveStart.get(r.wave);
            const last = lastUse.get(r.email_hash);
            return since && last && last > since;
        }).length;
        return { n: mine.length, refreshed, rate: mine.length ? refreshed / mine.length : 0, clicked: mine.filter((r) => r.clicked_at).length, unsubscribed: mine.filter((r) => r.unsubscribed_at).length, bounced: mine.filter((r) => r.state === 'bounced' || r.bounced_at).length, complained: mine.filter((r) => r.state === 'complained' || r.complained_at).length };
    };
    const send = arm('send');
    const holdout = arm('holdout');
    return { campaign: config.campaignId, send, holdout, liftPoints: (send.rate - holdout.rate) * 100, stats: summarize(rows) };
}
