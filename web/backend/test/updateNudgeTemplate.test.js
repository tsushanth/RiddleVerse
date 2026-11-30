// The update-nudge email text, its headers, tracked links and the approval fingerprint. Nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VARIANTS, templateFingerprint, renderEmail, playLink, writePreview, PREVIEW_ADDRESS } from '../services/updateNudge/template.js';
import { deriveKeys, emailHash, verifyToken } from '../services/updateNudge/tokens.js';
import { nudgeConfig } from '../services/updateNudge/config.js';

const keys = deriveKeys('k'.repeat(40));
const config = nudgeConfig({ UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1', UPDATE_NUDGE_POSTAL_ADDRESS: 'Kreative Koala Solutions LLC, 1 Example Street, Austin, TX 00000', UPDATE_NUDGE_FROM: 'RiddleVerse <hello@mail.example.test>' });
const hash = emailHash('someone@example.test', keys);

test('two variants exist', () => {
    assert.deepEqual(Object.keys(VARIANTS).sort(), ['a', 'b']);
});

for (const variant of ['a', 'b']) {
    test(`variant ${variant}: ascii only, signed Sushanth, unsubscribe link, postal address`, () => {
        const m = renderEmail({ variant, hash, keys, config });
        for (const part of [m.subject, m.text, m.html]) {
            assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(part), 'non-ASCII character found');
        }
        assert.match(m.text, /\nSushanth\n/);
        assert.ok(!/Sushanthh|Tiruvaipati/.test(m.text + m.html));
        assert.ok(m.text.includes(m.links.unsubscribe) && m.html.includes(m.links.unsubscribe.replace(/&/g, '&amp;')));
        assert.ok(m.text.includes('Kreative Koala Solutions LLC, 1 Example Street'));
        assert.ok(m.html.includes('Kreative Koala Solutions LLC, 1 Example Street'));
        assert.ok(!/\{\{|\}\}/.test(m.text + m.html + m.subject), 'unfilled placeholder');
    });

    test(`variant ${variant}: no false urgency, no pressure words`, () => {
        const m = renderEmail({ variant, hash, keys, config });
        assert.ok(!/(last chance|hurry|expires|act now|urgent|don't miss|only \d+ left|limited time|immediately|!)/i.test(m.subject + m.text));
    });

    test(`variant ${variant}: one-click unsubscribe headers and a tracked update link`, () => {
        const m = renderEmail({ variant, hash, keys, config });
        assert.equal(m.headers['List-Unsubscribe'], `<${m.links.unsubscribe}>`);
        assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
        const click = verifyToken(keys, m.links.update.split('/go/')[1], 'c');
        assert.equal(click.campaign, 'update_nudge_1');
        assert.equal(click.variant, variant);
        assert.equal(click.hash, hash);
        const unsub = verifyToken(keys, m.links.unsubscribe.split('/unsubscribe/')[1], 'u');
        assert.equal(unsub.hash, hash);
        assert.ok(m.links.update.startsWith('https://puzzleverseai.com/api/update-nudge/go/'));
    });
}

test('the Play link carries a referrer with campaign and variant, and the package', () => {
    const link = playLink('update_nudge_1', 'b');
    const u = new URL(link);
    assert.equal(u.hostname, 'play.google.com');
    assert.equal(u.searchParams.get('id'), 'com.kreativekoala.riddleverse');
    const ref = new URLSearchParams(u.searchParams.get('referrer'));
    assert.equal(ref.get('utm_source'), 'riddleverse_email');
    assert.equal(ref.get('utm_medium'), 'email');
    assert.equal(ref.get('utm_campaign'), 'update_nudge_1');
    assert.equal(ref.get('utm_content'), 'b');
});

test('the rendered mail never contains a raw address', () => {
    const m = renderEmail({ variant: 'a', hash, keys, config });
    assert.ok(!(m.text + m.html + JSON.stringify(m.headers)).includes('someone@example.test'));
});

test('the fingerprint is stable, changes with any wording change, and is pinned for the draft text', () => {
    const f = templateFingerprint();
    assert.match(f, /^[0-9a-f]{64}$/);
    assert.equal(f, templateFingerprint());
    const changed = { ...VARIANTS, a: { ...VARIANTS.a, text: VARIANTS.a.text + ' ' } };
    assert.notEqual(f, templateFingerprint(changed));
    // Editing the wording changes this value: the new text must be shown to the owner again before it can be sent.
    assert.equal(f, PINNED_DRAFT_FINGERPRINT);
});

test('the preview writes placeholder data to files and nothing else', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nudge-preview-'));
    try {
        const out = writePreview(dir, config);
        assert.equal(out.length, 4);
        for (const f of out) {
            const body = fs.readFileSync(f, 'utf8');
            assert.ok(body.includes('PREVIEW'));
            assert.ok(!body.includes('@') || body.includes(PREVIEW_ADDRESS) || /hello@mail\.example\.test/.test(body));
        }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const PINNED_DRAFT_FINGERPRINT = 'fc7f9861c424c0a1dcb7fe89a19c2c1b789a0cd4375dac8bc8d1e559f5963f7a';
