// HTTP handlers for the update-nudge email: unsubscribe (page, link and RFC 8058 one-click POST), tracked update link and
// the provider's bounce/complaint webhook. Plain (req, res) functions so they can be tested without a server. Nothing
// here sends mail, and every handler keeps working while the kill switch is on (people must always be able to opt out).
import { verifyToken } from './tokens.js';
import { playLink } from './template.js';
import { verifySvix } from './resend.js';

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;line-height:1.5;color:#222;">${body}</body></html>`;
const PLAY_FALLBACK = playLink('direct', 'a');

export function createHandlers({ db, keys, config, now = () => new Date(), report = () => {} }) {
    const stamp = () => now().toISOString();

    async function suppress(hash, reason, campaign) {
        const res = await db.from('update_nudge_suppressions').insert({ email_hash: hash, reason, campaign_id: campaign, created_at: stamp() });
        if (res.error && res.error.code !== '23505') throw new Error('suppression write failed');
    }

    return {
        /** GET: a confirm page only, so link scanners and prefetching cannot unsubscribe anyone. */
        async unsubscribePage(req, res) {
            const t = verifyToken(keys, req.params?.token, 'u');
            if (!t) return res.status(400).type('html').send(page('Link not valid', '<p>This unsubscribe link is not valid.</p>'));
            return res.status(200).type('html').send(page('Unsubscribe', '<p>Stop RiddleVerse update notes to this address?</p><form method="post" action=""><button type="submit" style="font-size:16px;padding:10px 18px;">Unsubscribe</button></form>'));
        },

        /** POST: the one-click request from the mail app, or the confirm button. */
        async unsubscribeAction(req, res) {
            const t = verifyToken(keys, req.params?.token, 'u');
            if (!t) return res.status(400).type('html').send(page('Link not valid', '<p>This unsubscribe link is not valid.</p>'));
            try {
                await suppress(t.hash, 'unsubscribe', t.campaign);
                await db.from('update_nudge_ledger').update({ unsubscribed_at: stamp() }).eq('campaign_id', t.campaign).eq('email_hash', t.hash).is('unsubscribed_at', null);
            } catch (err) {
                report('update_nudge_unsubscribe', err, {});
                return res.status(500).type('html').send(page('Try again', '<p>Something went wrong. Please try the link again in a moment.</p>'));
            }
            return res.status(200).type('html').send(page('Unsubscribed', '<p>You are unsubscribed. You will not get more update notes from RiddleVerse.</p>'));
        },

        /** The tracked update link: counts the first click, then sends the person to the Play page. Never dead-ends. */
        async click(req, res) {
            const t = verifyToken(keys, req.params?.token, 'c');
            if (!t) return res.redirect(302, PLAY_FALLBACK);
            try {
                await db.from('update_nudge_ledger').update({ clicked_at: stamp() }).eq('campaign_id', t.campaign).eq('email_hash', t.hash).is('clicked_at', null);
            } catch { /* counting a click must never block the redirect */ }
            return res.redirect(302, playLink(t.campaign, t.variant));
        },

        /** The provider's events. `req.body` is the raw body (Buffer). Without a webhook secret everything is refused. */
        async webhook(req, res) {
            if (!verifySvix({ secret: config.webhookSecret, headers: req.headers, rawBody: req.body, now: now() })) return res.status(401).send('invalid signature');
            let event;
            try { event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body)); } catch { return res.status(400).send('bad body'); }
            const messageId = event?.data?.email_id;
            if (!messageId || typeof event.type !== 'string') return res.status(200).send('ok');
            const found = await db.from('update_nudge_ledger').select('*').eq('provider_message_id', messageId).limit(1);
            const row = found.data?.[0];
            if (!row) return res.status(200).send('ok'); // not one of ours, or not recorded: nothing to do, no retry wanted
            const where = (q) => q.eq('campaign_id', row.campaign_id).eq('email_hash', row.email_hash);
            try {
                if (event.type === 'email.delivered') {
                    await where(db.from('update_nudge_ledger').update({ delivered_at: stamp() }));
                } else if (event.type === 'email.bounced') {
                    await where(db.from('update_nudge_ledger').update({ state: 'bounced', bounced_at: stamp(), error_code: String(event.data?.bounce?.type || 'bounce').slice(0, 40) }));
                    if (String(event.data?.bounce?.type || '').toLowerCase() === 'permanent') await suppress(row.email_hash, 'bounce', row.campaign_id);
                } else if (event.type === 'email.complained') {
                    await where(db.from('update_nudge_ledger').update({ state: 'complained', complained_at: stamp() }));
                    await suppress(row.email_hash, 'complaint', row.campaign_id);
                    await db.from('update_nudge_campaigns').update({ state: 'halted', halted_reason: 'complaint', updated_at: stamp() }).eq('campaign_id', row.campaign_id);
                    report('update_nudge', new Error('campaign halted: complaint'), { campaign: row.campaign_id });
                }
            } catch (err) {
                report('update_nudge_webhook', err, {});
                return res.status(500).send('retry');
            }
            return res.status(200).send('ok');
        },
    };
}
