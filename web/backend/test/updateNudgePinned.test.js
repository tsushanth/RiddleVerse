// Values that come from the environment are pinned at send time: the approved footer address, the one allowed sender,
// an https public base on the company host, printable ASCII everywhere, and the signature "Sushanth" only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendProblems } from '../services/updateNudge/config.js';
import { renderEmail } from '../services/updateNudge/template.js';
import { publicBaseOk } from '../services/updateNudge/pinned.js';
import { keys, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

const bad = (extra) => sendProblems(cfg(extra));

test('the approved configuration has no problems', () => {
    assert.deepEqual(sendProblems(cfg()), []);
});

test('the postal address must be exactly the approved Kreative Koala address', () => {
    for (const address of [
        'Kreative Koala Solutions LLC — 5900 Balcones Drive, Ste 100, Austin, TX 78731',
        'Kreative Koala Solutions LLC, 1 Example Street, Austin, TX 00000',
        'Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731.',
        ' Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731',
        'kreative koala solutions llc, 5900 balcones drive, ste 100, austin, tx 78731',
    ]) assert.ok(bad({ UPDATE_NUDGE_POSTAL_ADDRESS: address }).length > 0, address);
});

test('the sender must be exactly the one allowed name and address', () => {
    for (const from of [
        'RiddleVerse <hello@send.kreativekoala.llc>',
        'RiddleVerse <updates@puzzleverseai.com>',
        'RiddleVerse <updates@send.puzzleverseai.com>',
        'RiddleVerse <updates@evil.example>',
        'Riddle’Verse <updates@send.kreativekoala.llc>',
        'RiddleVerse Team <updates@send.kreativekoala.llc>',
        'Sushanth <updates@send.kreativekoala.llc>',
        'updates@send.kreativekoala.llc',
        'RiddleVerse <updates@send.kreativekoala.llc>, Other <x@y.test>',
        'RiddleVerse <updates@send.kreativekoala.llc.evil.example>',
        'RiddleVerse <Updates@send.kreativekoala.llc>',
        'RiddleVerse <updates@send.kreativekoala.llc>\r\nBcc: someone@y.test',
    ]) assert.ok(bad({ UPDATE_NUDGE_FROM: from }).length > 0, from);
});

test('a reply-to, when set, can only be the sender address', () => {
    assert.deepEqual(bad({ UPDATE_NUDGE_REPLY_TO: 'updates@send.kreativekoala.llc' }), []);
    assert.ok(bad({ UPDATE_NUDGE_REPLY_TO: 'someone@y.test' }).length > 0);
    assert.ok(bad({ UPDATE_NUDGE_REPLY_TO: 'updates@send.kreativekoala.lлc' }).length > 0);
});

test('the public base must be https on the company host, with nothing else in it', () => {
    for (const base of ['http://puzzleverseai.com', 'https://evil.example', 'https://puzzleverseai.com.evil.example', 'https://puzzleverseai.com/x', 'https://puzzleverseai.com:8443', 'https://user:pw@puzzleverseai.com', 'https://puzzleverseai.com?a=1', 'https://puzzleverseai.com?', 'https://puzzleverseai.com#x', 'puzzleverseai.com', 'https://puzzleverseai.com—x']) {
        assert.ok(bad({ UPDATE_NUDGE_PUBLIC_BASE: base }).length > 0, base);
    }
    assert.deepEqual(bad({ UPDATE_NUDGE_PUBLIC_BASE: 'https://puzzleverseai.com/' }), []);
    assert.deepEqual(bad({ UPDATE_NUDGE_PUBLIC_BASE: 'https://www.puzzleverseai.com' }), []);
});

test('problems name the setting, never the value', () => {
    const text = JSON.stringify(bad({ UPDATE_NUDGE_POSTAL_ADDRESS: 'Secret Street 1', UPDATE_NUDGE_FROM: 'Evil <x@y.test>', UPDATE_NUDGE_PUBLIC_BASE: 'http://leak.example' }));
    assert.ok(!/Secret Street|x@y\.test|leak\.example/.test(text));
});

test('nothing is sent while a pinned value is wrong', async () => {
    for (const extra of [
        { UPDATE_NUDGE_POSTAL_ADDRESS: 'Kreative Koala Solutions LLC — 5900 Balcones Drive' },
        { UPDATE_NUDGE_FROM: 'Riddle’Verse <updates@send.kreativekoala.llc>' },
        { UPDATE_NUDGE_PUBLIC_BASE: 'http://puzzleverseai.com' },
    ]) {
        const w = world(50);
        const mailer = fakeMailer();
        const r = await run(w, { mailer, config: cfg(extra) });
        assert.equal(r.skipped, 'not_configured');
        assert.equal(mailer.sent.length, 0);
        assert.equal(w.db.store.update_nudge_ledger.length, 0);
    }
});

test('every real mail is printable ASCII end to end, with https links and one plain signature', async () => {
    const w = world(60);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 40 });
    assert.ok(mailer.sent.length > 0);
    for (const m of mailer.sent) {
        const all = [m.subject, m.text, m.html, m.from, m.replyTo || '', ...Object.entries(m.headers).flat()].join('\n');
        assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(all), 'non-ASCII character in a mail');
        assert.ok(!/[—–‘’“”]/.test(all));
        assert.equal(m.text.split('\n').filter((l) => l === 'Sushanth').length, 1);
        assert.ok(!/Sushanth\S/.test(m.text) && !/Sushanth [A-Z]/.test(m.text));
        assert.ok(m.text.trimEnd().endsWith('Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731'));
        assert.ok(/https:\/\/puzzleverseai\.com\/api\/update-nudge\/go\//.test(m.text));
        assert.ok(!/http:\/\//.test(all));
    }
});

test('the rendered variants carry the approved wording unchanged', () => {
    const a = renderEmail({ variant: 'a', hash: 'a'.repeat(32), keys, config: cfg() });
    assert.equal(a.subject, 'New puzzle games in RiddleVerse');
    assert.ok(a.text.includes('- The app in 29 languages'));
    assert.ok(a.text.includes('Sushanth'));
});

test('the public base is lower-cased and trimmed, so links never go out in odd spelling', async () => {
    for (const spelled of ['https://PUZZLEVERSEAI.COM', 'HTTPS://puzzleverseai.com', ' https://puzzleverseai.com ', 'https://Puzzleverseai.com/']) {
        const config = cfg({ UPDATE_NUDGE_PUBLIC_BASE: spelled });
        assert.equal(config.publicBase, 'https://puzzleverseai.com', spelled);
        assert.deepEqual(sendProblems(config), [], spelled);
    }
    const w = world(300);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 5, config: cfg({ UPDATE_NUDGE_PUBLIC_BASE: 'HTTPS://PuzzleVerseAI.com' }) });
    assert.equal(mailer.sent.length, 5);
    for (const m of mailer.sent) for (const url of (m.text + m.html).match(/https?:\/\/[^\s"'<>)]+/g)) assert.ok(url.startsWith('https://puzzleverseai.com/'), url);
});

test('publicBaseOk itself refuses a base that is not already lower-case', () => {
    assert.equal(publicBaseOk('https://puzzleverseai.com'), true);
    for (const base of ['https://PUZZLEVERSEAI.COM', 'HTTPS://puzzleverseai.com', 'https://Puzzleverseai.com', ' https://puzzleverseai.com', 'https://puzzleverseai.com ']) assert.equal(publicBaseOk(base), false, JSON.stringify(base));
});
