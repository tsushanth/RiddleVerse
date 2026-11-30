// The update-nudge email: two plain, benefit-led variants (DRAFT TEXT, awaiting the owner's approval), the headers, the
// tracked links and the fingerprint of the wording. A real send is refused unless the fingerprint of this text equals
// UPDATE_NUDGE_APPROVED_FINGERPRINT, so no wording change can go out without being approved again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { signToken, deriveKeys, emailHash } from './tokens.js';
import { PLAY_PACKAGE } from './config.js';

export const TEMPLATE_VERSION = 1;
export const PREVIEW_ADDRESS = 'preview.person@example.invalid';

const htmlOf = (lines) => `<!doctype html><html><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#222;">${lines}</body></html>`;
const footerHtml = '<p style="font-size:13px;color:#666;margin-top:28px;">You got this note because you signed in to RiddleVerse with this address. To stop update notes, <a href="{{unsubscribeLink}}">unsubscribe here</a>.<br>{{postalAddress}}</p>';
const footerText = 'You got this note because you signed in to RiddleVerse with this address.\nTo stop update notes, unsubscribe here: {{unsubscribeLink}}\n{{postalAddress}}';

export const VARIANTS = {
    a: {
        name: 'new games',
        subject: 'New puzzle games in RiddleVerse',
        text: [
            'Hi,',
            '',
            'If RiddleVerse on your phone has not updated yet, the latest version is on Google Play. It adds:',
            '',
            '- Three new puzzle games: Trail, Crowns and Linkup',
            '- 300 riddles',
            '- A daily puzzle that takes a couple of minutes',
            '- The app in 29 languages',
            '',
            'Update here:',
            '{{updateLink}}',
            '',
            'If you already have the latest version, you can ignore this note.',
            '',
            'Sushanth',
            '',
            footerText,
            '',
        ].join('\n'),
        html: htmlOf([
            '<p>Hi,</p>',
            '<p>If RiddleVerse on your phone has not updated yet, the latest version is on Google Play. It adds:</p>',
            '<ul><li>Three new puzzle games: Trail, Crowns and Linkup</li><li>300 riddles</li><li>A daily puzzle that takes a couple of minutes</li><li>The app in 29 languages</li></ul>',
            '<p><a href="{{updateLink}}">Update RiddleVerse on Google Play</a></p>',
            '<p>If you already have the latest version, you can ignore this note.</p>',
            '<p>Sushanth</p>',
            footerHtml,
        ].join('')),
    },
    b: {
        name: 'daily puzzle',
        subject: 'A short puzzle for your day',
        text: [
            'Hi,',
            '',
            'RiddleVerse now has a daily puzzle you can finish in a couple of minutes, and you can share your result with a friend. The newest version also has optional daily reminders and streak freezes.',
            '',
            'You can get the latest version on Google Play:',
            '{{updateLink}}',
            '',
            'If you already have it, you can ignore this note.',
            '',
            'Sushanth',
            '',
            footerText,
            '',
        ].join('\n'),
        html: htmlOf([
            '<p>Hi,</p>',
            '<p>RiddleVerse now has a daily puzzle you can finish in a couple of minutes, and you can share your result with a friend. The newest version also has optional daily reminders and streak freezes.</p>',
            '<p><a href="{{updateLink}}">Get the latest version on Google Play</a></p>',
            '<p>If you already have it, you can ignore this note.</p>',
            '<p>Sushanth</p>',
            footerHtml,
        ].join('')),
    },
};

/** SHA-256 over the wording (before any personal value is filled in). */
export function templateFingerprint(variants = VARIANTS) {
    const canon = JSON.stringify({ v: TEMPLATE_VERSION, variants: Object.keys(variants).sort().map((k) => [k, variants[k].subject, variants[k].text, variants[k].html]) });
    return crypto.createHash('sha256').update(canon).digest('hex');
}

/** Google Play page of the app; the referrer carries the campaign so installs can be attributed (Play passes it on first installs). */
export function playLink(campaign, variant) {
    const referrer = new URLSearchParams({ utm_source: 'riddleverse_email', utm_medium: 'email', utm_campaign: campaign, utm_content: variant }).toString();
    return `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}&referrer=${encodeURIComponent(referrer)}`;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fill = (tpl, values, escape) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`unknown placeholder ${k}`);
    return escape ? escapeHtml(values[k]) : values[k];
});

/** Subject, text, html, headers and links for one person (identified by their address hash). */
export function renderEmail({ variant, hash, keys, config }) {
    const v = VARIANTS[variant];
    if (!v) throw new Error('unknown variant');
    const click = signToken(keys, { purpose: 'c', campaign: config.campaignId, variant, hash });
    const unsub = signToken(keys, { purpose: 'u', campaign: config.campaignId, variant, hash });
    const links = {
        update: `${config.publicBase}/api/update-nudge/go/${click}`,
        unsubscribe: `${config.publicBase}/api/update-nudge/unsubscribe/${unsub}`,
    };
    const values = { updateLink: links.update, unsubscribeLink: links.unsubscribe, postalAddress: config.postalAddress || '' };
    return {
        subject: v.subject,
        text: fill(v.text, values, false),
        html: fill(v.html, values, true),
        headers: { 'List-Unsubscribe': `<${links.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        links,
    };
}

/** Writes every variant, rendered with placeholder data, to `dir`. Returns the file paths. */
export function writePreview(dir, config) {
    fs.mkdirSync(dir, { recursive: true });
    const keys = deriveKeys('preview-only-secret-not-used-for-sending');
    const hash = emailHash(PREVIEW_ADDRESS, keys);
    const cfg = { ...config, postalAddress: config.postalAddress || '[postal address from UPDATE_NUDGE_POSTAL_ADDRESS]' };
    const files = [];
    for (const variant of Object.keys(VARIANTS)) {
        const m = renderEmail({ variant, hash, keys, config: cfg });
        const head = [`PREVIEW (placeholder data, nothing was sent) - variant ${variant}: ${VARIANTS[variant].name}`, `From: ${cfg.from || '[UPDATE_NUDGE_FROM]'}`, `To: ${PREVIEW_ADDRESS}`, `Subject: ${m.subject}`, ...Object.entries(m.headers).map(([k, val]) => `${k}: ${val}`)];
        const textFile = path.join(dir, `preview-${variant}.txt`);
        const htmlFile = path.join(dir, `preview-${variant}.html`);
        fs.writeFileSync(textFile, `${head.join('\n')}\n\n${m.text}`);
        fs.writeFileSync(htmlFile, m.html.replace('<body', `<body data-preview="1"`).replace(/<body([^>]*)>/, `<body$1><p style="background:#fff3cd;padding:8px;font-size:13px;">${escapeHtml(head[0])}</p>`));
        files.push(textFile, htmlFile);
    }
    return files;
}
