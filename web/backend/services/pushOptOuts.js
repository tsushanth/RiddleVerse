// Server-side push opt-outs (table push_opt_outs, migrations/push_opt_outs.sql). A row keyed by a device token or by an
// account's user id means: do not send this notification type there.

export const OPT_OUT_TABLE = 'push_opt_outs';
export const OPT_OUT_TYPES = ['remix_digest'];
export const OPT_OUT_SOURCES = ['android', 'ios', 'web', 'admin'];
const PAGE = 1000;

/**
 * Every opt-out of one type, read in pages. -> { tokens: Set, users: Set, error }
 * On error the sets are incomplete: the caller must not send (fail closed, so a player who said no never gets it).
 */
export async function loadOptOuts(db, type) {
    const tokens = new Set();
    const users = new Set();
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
            .from(OPT_OUT_TABLE)
            .select('subject_kind, subject')
            .eq('notification_type', type)
            .order('subject_kind', { ascending: true })
            .order('subject', { ascending: true })
            .range(from, from + PAGE - 1);
        if (error) return { tokens, users, error };
        const rows = data || [];
        for (const r of rows) (r.subject_kind === 'user' ? users : tokens).add(r.subject);
        if (rows.length < PAGE) break;
    }
    return { tokens, users, error: null };
}

/** True when a token row ({ fcm_token, user_id }) is opted out by its token or by its account. */
export function isOptedOut(optOuts, row) {
    return optOuts.tokens.has(row.fcm_token) || Boolean(row.user_id && optOuts.users.has(row.user_id));
}

/** Opt a subject out (upsert; keeps the first opt-out time) or back in (delete). -> { error } */
export async function setOptOut(db, { type, kind, subject, source, optedOut }) {
    if (optedOut) {
        const { error } = await db.from(OPT_OUT_TABLE)
            .upsert({ notification_type: type, subject_kind: kind, subject, source },
                { onConflict: 'notification_type,subject_kind,subject', ignoreDuplicates: true });
        return { error };
    }
    const { error } = await db.from(OPT_OUT_TABLE).delete()
        .eq('notification_type', type).eq('subject_kind', kind).eq('subject', subject);
    return { error };
}
