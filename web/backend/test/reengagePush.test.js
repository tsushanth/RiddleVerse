import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectAudience, validateSpec, textsHash, textLanguage, groupByText, buildMessage, MAX_TITLE, MAX_BODY } from '../services/reengagePush.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const since = '2026-09-19T00:00:00Z';
const row = (o) => ({ is_active: true, platform: 'android', fcm_token: 'tok', last_used: '2026-12-01T00:00:00Z', language: 'en', user_email: 'a@x.test', user_id: null, firebase_uid: 'u1', ...o });

test('audience: recent token or recent play, Android only, active only, no opt-outs, one per token', () => {
    const rows = [
        row({ fcm_token: 'recent' }),
        row({ fcm_token: 'old-but-played', last_used: '2025-01-01T00:00:00Z', firebase_uid: 'player' }),
        row({ fcm_token: 'old-idle', last_used: '2025-01-01T00:00:00Z', firebase_uid: 'idle' }),
        row({ fcm_token: 'ios', platform: 'ios' }),
        row({ fcm_token: 'inactive', is_active: false }),
        row({ fcm_token: 'opted-out', user_email: 'No@X.test' }),
        row({ fcm_token: 'recent' }),
        row({ fcm_token: '  ' }),
        row({ fcm_token: 'uid-from-user_id', last_used: null, firebase_uid: null, user_id: 'player' }),
    ];
    const out = selectAudience({ rows, activeUserIds: new Set(['player']), optedOutEmails: new Set(['no@x.test']), since });
    assert.deepEqual(out.map((a) => [a.token, a.reason]), [['recent', 'token_recent'], ['old-but-played', 'played'], ['uid-from-user_id', 'played']]);
});

test('language: base code, fallback to English', () => {
    const texts = { en: {}, hi: {}, pt: {} };
    assert.equal(textLanguage('hi', texts), 'hi');
    assert.equal(textLanguage('pt-BR', texts), 'pt');
    assert.equal(textLanguage(null, texts), 'en');
    assert.equal(textLanguage('de', texts), 'en');
    const groups = groupByText([{ token: 'a', lang: 'hi' }, { token: 'b', lang: null }, { token: 'c', lang: 'de' }], texts);
    assert.deepEqual(Object.fromEntries(groups), { hi: ['a'], en: ['b', 'c'] });
});

test('spec validation and the approval hash', () => {
    const spec = { pushId: 'p_1', texts: { en: { title: 'T', body: 'B' } } };
    assert.equal(validateSpec(spec), spec);
    assert.throws(() => validateSpec({ pushId: 'p', texts: { hi: { title: 'T', body: 'B' } } }), /English/);
    assert.throws(() => validateSpec({ pushId: 'P-1', texts: spec.texts }), /pushId/);
    assert.throws(() => validateSpec({ pushId: 'p', texts: { en: { title: 'x'.repeat(MAX_TITLE + 1), body: 'B' } } }), /title/);
    const h = textsHash(spec);
    assert.match(h, /^[0-9a-f]{12}$/);
    assert.notEqual(textsHash({ ...spec, texts: { en: { title: 'T', body: 'B.' } } }), h, 'any edit changes the hash');
});

test('message: notification text, generic type, Android channel and tag', () => {
    const m = buildMessage({ pushId: 'p_1' }, { title: 'T', body: 'B' });
    assert.deepEqual(m.notification, { title: 'T', body: 'B' });
    assert.equal(m.data.type, 'reengage');
    assert.equal(m.android.notification.channelId, 'puzzle_notifications');
    assert.equal(m.android.notification.tag, 'p_1');
    assert.ok(!('tokens' in m));
});

test('the committed draft texts are valid and within length limits', () => {
    const spec = JSON.parse(fs.readFileSync(path.join(here, '..', 'scripts', 'reengage-push-texts.json'), 'utf8'));
    validateSpec(spec);
    for (const t of Object.values(spec.texts)) assert.ok(t.title.length <= MAX_TITLE && t.body.length <= MAX_BODY);
    assert.ok(['en', 'hi', 'ar', 'ur'].every((l) => spec.texts[l]), 'English plus the top languages of the audience');
});
