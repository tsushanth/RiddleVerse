// HTTP handlers for the update-nudge email: unsubscribe (page, link and RFC 8058 one-click POST), tracked update link and
// the provider's bounce/complaint webhook. Plain (req, res) functions so they can be tested without a server. Nothing
// here sends mail, and every handler keeps working while the kill switch is on (people must always be able to opt out).
import { verifyToken } from './tokens.js';
import { playLink } from './template.js';
import { verifySvix } from './resend.js';
import { ALLOWED_FROM_ADDRESS } from './pinned.js';
import { applyEvent, storeEvent, suppressHash, isHandled, SELFTEST } from './events.js';

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;line-height:1.5;color:#222;">${body}</body></html>`;
const PLAY_FALLBACK = playLink('direct', 'a');

export function createHandlers({ db, keys, config, now = () => new Date(), report = () => {} }) {
    const stamp = () => now().toISOString();

    const suppress = (hash, reason, campaign, keyId) => suppressHash(db, { hash, reason, campaign, keyId, at: stamp() });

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
                await suppress(t.hash, 'unsubscribe', t.campaign, t.keyId);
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

        /**
         * The provider's events. `req.body` is the raw body (Buffer). Without a webhook secret everything is refused. Every
         * verified event is stored; one that matches no ledger row yet (the mail is still being recorded) is kept and matched
         * later, never dropped.
         */
        async webhook(req, res) {
            if (!verifySvix({ secret: config.webhookSecret, headers: req.headers, rawBody: req.body, now: now() })) return res.status(401).send('invalid signature');
            let event;
            try { event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body)); } catch { return res.status(400).send('bad body'); }
            if (!event || typeof event.type !== 'string') return res.status(200).send('ok');
            const eventId = String(req.headers['svix-id']).slice(0, 120);
            const at = stamp();
            try {
                if (event.type === SELFTEST) {
                    await storeEvent(db, { event_id: eventId, event_type: event.type, selftest: true, matched: true, received_at: at });
                    return res.status(200).send('ok');
                }
                const messageId = event.data?.email_id;
                if (!messageId || typeof messageId !== 'string' || !isHandled(event.type)) return res.status(200).send('ok');
                const bounceType = String(event.data?.bounce?.type || '').slice(0, 40) || null;
                const found = await db.from('update_nudge_ledger').select('*').eq('provider_message_id', messageId).limit(1);
                if (found.error) throw new Error('ledger read failed');
                const row = found.data?.[0];
                if (row) await applyEvent({ db, row, type: event.type, bounceType, at, report });
                // Webhooks are account-wide: an event that names another sender and matches none of our mails is not ours, so it is not kept
                const from = event.data?.from;
                if (!row && typeof from === 'string' && from.trim() && !from.toLowerCase().includes(ALLOWED_FROM_ADDRESS)) return res.status(200).send('ok');
                await storeEvent(db, { event_id: eventId, event_type: event.type, email_id: messageId.slice(0, 120), bounce_type: bounceType, campaign_id: row ? row.campaign_id : null, selftest: false, matched: Boolean(row), received_at: at });
            } catch (err) {
                report('update_nudge_webhook', err, {});
                return res.status(500).send('retry');
            }
            return res.status(200).send('ok');
        },
    };
}
