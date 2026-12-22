import crypto from 'crypto';
import cron from 'node-cron';
import { supabase } from '../config/database.js';
import { admin } from '../config/firebaseAdmin.js';
import { publicName } from '../utils/publicIdentity.js';
import { reportFailure } from '../utils/failureReporter.js';
import { sendEachInBatches, deactivateTokens } from './fcmBatch.js';
import { loadOptOuts, isOptedOut } from './pushOptOuts.js';

export const DIGEST_TYPE = 'remix_digest';

export const TOKEN_PAGE = 1000;
// Cap on devices per digest: the 1,000 freshest that have not opted out (push_opt_outs, POST /api/push-preferences/digest).
// Opted-out devices are skipped before the cap, so they never take a slot. Paging stays for when the cap is raised.
export const TOKEN_MAX = 1000;
// Guard on rows read per digest while skipping opt-outs (50 pages), so a huge opt-out list cannot make a run unbounded.
export const TOKEN_READ_MAX = 50000;

/**
 * Read active FCM tokens in pages of TOKEN_PAGE, freshest first (last_used desc, ties by token so pages never overlap
 * or skip), dropping rows for which skip(row) is true, until `max` rows are kept or `readMax` rows were read.
 * -> { rows, count, skipped, error }   (count: all active tokens; skipped: rows dropped by skip)
 */
export async function fetchActiveTokens(db, { page = TOKEN_PAGE, max = TOKEN_MAX, readMax = TOKEN_READ_MAX, skip = null } = {}) {
    const rows = [];
    let count = null;
    let skipped = 0;
    for (let from = 0; rows.length < max && from < readMax; from += page) {
        // Without a filter, never read past the cap (the last page is trimmed to it).
        const to = (skip ? Math.min(from + page, readMax) : Math.min(from + page, max)) - 1;
        const { data, error, count: c } = await db
            .from('user_notification_tokens')
            .select('fcm_token, user_id', { count: from === 0 ? 'exact' : undefined })
            .eq('is_active', true)
            // Freshest first: unordered, the first rows were mostly long-dead tokens (957 of 1,000 answered "not
            // registered" on 2026-11-30 and 2026-12-01).
            .order('last_used', { ascending: false, nullsFirst: false })
            .order('fcm_token', { ascending: true })
            .range(from, to);
        if (error) return { rows, count, skipped, error };
        if (from === 0) count = c ?? null;
        const got = data || [];
        for (const r of got) {
            if (skip && skip(r)) skipped++;
            else if (rows.length < max) rows.push(r);
        }
        if (got.length < to - from + 1) break;
    }
    return { rows, count, skipped, error: null };
}

/** One log row per UTC day: the fixed id lets only one machine (or one restart) claim, and so send, a day's digest. */
export function digestLogId(date) {
    const h = crypto.createHash('sha256').update(`${DIGEST_TYPE}:${date.toISOString().slice(0, 10)}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

class RemixDigestService {
    constructor() {
        this.scheduledTask = null;
        this.isRunning = false;
    }

    start(cronExpression = '0 18 * * *') { // 6 PM UTC daily
        if (this.scheduledTask) {
            console.log('Remix digest service already running');
            return;
        }

        this.scheduledTask = cron.schedule(cronExpression, () => {
            this.sendDigest();
        }, { scheduled: true, timezone: 'UTC' });

        console.log('Remix digest service started');
    }

    stop() {
        if (this.scheduledTask) {
            this.scheduledTask.stop();
            this.scheduledTask = null;
        }
    }

    async sendDigest({ db = supabase, messaging = () => admin.messaging(), now = new Date(), report = reportFailure } = {}) {
        if (this.isRunning) return;
        this.isRunning = true;

        try {
            const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

            const { data: newGames, error: gamesError } = await db
                .from('custom_games')
                .select('id, title, creator_name')
                .gte('created_at', since)
                .order('created_at', { ascending: false });

            if (gamesError) {
                console.error('Remix digest: failed to query games', gamesError.message);
                report('remix_digest', new Error('games query failed'));
                return;
            }

            if (!newGames || newGames.length === 0) {
                console.log('Remix digest: no new games in last 24h, skipping');
                return;
            }

            // Players who turned the digest off (by device or by account). Unreadable -> send nothing today: a player
            // who said no must never get it because a read failed.
            const optOuts = await loadOptOuts(db, DIGEST_TYPE);
            if (optOuts.error) {
                console.error('Remix digest: failed to read opt-outs, nothing sent', optOuts.error.message);
                report('remix_digest', new Error('opt-out query failed; digest not sent'));
                return;
            }

            // Active tokens, freshest first, opted-out ones skipped, up to TOKEN_MAX (read in pages: the API returns at
            // most 1,000 rows per request). `count` records how many active tokens exist so the gap stays visible in the log row.
            const { rows: tokenRows, count: activeTokens, skipped: optedOut, error: tokensError } = await fetchActiveTokens(db, {
                skip: optOuts.tokens.size || optOuts.users.size ? (r) => isOptedOut(optOuts, r) : null,
            });

            if (tokensError) {
                console.error('Remix digest: failed to query tokens', tokensError.message);
                report('remix_digest', new Error('token query failed'));
                return;
            }

            // A Set drops a token that two pages returned (a device registering mid-read can shift a page by one row).
            const tokens = [...new Set((tokenRows || [])
                .map(r => r.fcm_token)
                .filter(t => t && t.trim().length > 0))];

            if (tokens.length === 0) {
                console.log('Remix digest: no active tokens');
                return;
            }

            const count = newGames.length;
            const title = count === 1
                ? 'New Remix Puzzle!'
                : `${count} New Remix Puzzles!`;
            const body = count === 1
                ? `"${publicName(newGames[0].title)}" by ${publicName(newGames[0].creator_name)}. Head to Explore > Custom Games to play!`
                : `${count} new puzzles were created today. Head to Explore > Custom Games to play!`;

            const run = {
                new_games: count,
                active_tokens: activeTokens ?? null,
                targeted: tokens.length,
                opted_out_skipped: optedOut,
                machine: process.env.FLY_MACHINE_ID || null,
            };
            const id = digestLogId(now);
            const { error: claimError } = await db.from('notification_logs').insert({
                id, notification_type: DIGEST_TYPE, title, body, success: false,
                sent_at: now.toISOString(), data: { ...run, state: 'sending' },
            });
            if (claimError) {
                if (claimError.code === '23505') {
                    console.log('Remix digest: already claimed for today, skipping');
                    return;
                }
                console.error('Remix digest: cannot write the log row, nothing sent:', claimError.message);
                report('remix_digest', new Error('log insert failed; digest not sent'), { code: claimError.code || null });
                return;
            }

            const result = await sendEachInBatches(messaging(), { notification: { title, body } }, tokens);
            const sent = result.successCount;
            const failed = result.failureCount;
            const errorCodes = result.errorCodes;
            // Dead tokens were never deactivated here, so every digest went to the same dead devices again.
            const deactivated = result.deadTokens.length ? await deactivateTokens(db, result.deadTokens) : 0;

            const { error: updateError } = await db.from('notification_logs').update({
                success: sent > 0,
                error_message: sent > 0 ? null : 'no device accepted the message',
                data: { ...run, state: 'done' },
                fcm_response: { sent, failed, error_codes: errorCodes, deactivated },
            }).eq('id', id);
            if (updateError) {
                console.error('Remix digest: failed to record the result', updateError.message);
                report('remix_digest', new Error('log update failed'), { code: updateError.code || null });
            }
            if (sent === 0) report('remix_digest', new Error('digest delivered to no device'), { targeted: tokens.length });

            console.log(`Remix digest done: ${count} games, ${tokens.length} targeted of ${activeTokens ?? '?'} active (${optedOut} opted out skipped), ${sent} sent, ${failed} failed`);
        } catch (error) {
            console.error('Remix digest error:', error.message);
            report('remix_digest', error);
        } finally {
            this.isRunning = false;
        }
    }
}

export const remixDigestService = new RemixDigestService();
