// Image game pools (services/imagePools.js): served first, never repeated for a signed-in player, fallback when used up,
// and the shipped pool files are well formed (every answer is one of the options, every picture file exists).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createImagePools, loadPoolFile, playerIdOf } from '../services/imagePools.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function fakeProgress({ readFails = false, writeFails = false } = {}) {
    const rows = new Map();
    return {
        rows,
        async read(p, t, l, v) { if (readFails) return null; const r = rows.get(`${p}|${t}|${l}`); return r && r.v === v ? r.n : 0; },
        async write(p, t, l, v, n) { if (writeFails) return false; rows.set(`${p}|${t}|${l}`, { v, n }); return true; },
    };
}
const item = (id, difficulty, extra = {}) => ({ id, difficulty, round: 1, question: { puzzleId: id, imageUrl: `/pool-images/x/${id}.webp` }, answer: { a: 1 }, ...extra });
function pools(items, opts = {}) {
    const logs = [];
    const progress = opts.progress || fakeProgress();
    const p = createImagePools({ load: (t) => (items[t] ? { items: items[t] } : null), progress, baseUrl: 'https://example.test', log: (e) => logs.push(e), ...opts });
    return { p, logs, progress };
}

test('player ids: guests and placeholder strings are not players', () => {
    for (const v of [undefined, '', 'null', 'anonymous', ' guest ', 42, 'x'.repeat(129)]) assert.equal(playerIdOf(v), null);
    assert.equal(playerIdOf(' abc '), 'abc');
});

test('a signed-in player never gets the same item twice, then falls back', async () => {
    const items = { imagequestion: Array.from({ length: 5 }, (_, i) => item(`m${i}`, 'medium')).concat([item('e0', 'easy')]) };
    const { p, logs } = pools(items);
    const seen = [];
    for (let i = 0; i < 5; i++) {
        const [got] = await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u1', route: 't' });
        assert.equal(got.difficulty, 'medium');
        seen.push(got.id);
    }
    assert.equal(new Set(seen).size, 5);
    assert.deepEqual(await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u1' }), []);
    assert.equal(logs.at(-1).result, 'live_fallback');
    assert.equal(logs.at(-1).reason, 'exhausted');
    assert.equal(logs.filter((l) => l.result === 'pool_hit').length, 5);
    assert.equal(p.summary().served.pool_hit, 5);
    assert.equal(p.summary().served.live_fallback, 1);
});

test('batch picks advance the same position as single picks', async () => {
    const items = { imagequestion: Array.from({ length: 6 }, (_, i) => item(`m${i}`, 'medium')) };
    const { p } = pools(items);
    const a = await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u', count: 4 });
    const b = await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u', count: 4 });
    assert.equal(a.length, 4); assert.equal(b.length, 2);
    assert.equal(new Set([...a, ...b].map((x) => x.id)).size, 6);
});

test('two players get different orders; the same player gets a stable order', () => {
    const items = { imagequestion: Array.from({ length: 30 }, (_, i) => item(`m${i}`, 'medium')) };
    const { p } = pools(items);
    const o = (u) => p.orderFor('imagequestion', 'medium', u).map((i) => i.id).join(',');
    assert.equal(o('a'), o('a'));
    assert.notEqual(o('a'), o('b'));
});

test('Real or AI: one pool across levels, easy first, a reused photo only after every first pair', async () => {
    const items = { realorai: [
        item('h1', 'hard'), item('e1', 'easy'), item('m1', 'medium'), item('e2', 'easy', { round: 2 }), item('e3', 'easy'),
    ] };
    const { p } = pools(items);
    const order = p.orderFor('realorai', 'all', 'player').map((i) => i.id);
    assert.deepEqual(order.slice(0, 2).sort(), ['e1', 'e3']);
    assert.equal(order[2], 'm1'); assert.equal(order[3], 'h1'); assert.equal(order[4], 'e2');
    assert.equal(p.levelOf('realorai', 'hard'), 'all');
    // asking at another level does not restart the order
    const a = await p.pick({ type: 'realorai', difficulty: 'easy', userId: 'u' });
    const b = await p.pick({ type: 'realorai', difficulty: 'hard', userId: 'u' });
    assert.notEqual(a[0].id, b[0].id);
});

test('puzzle shape: JSON strings, absolute picture URLs, every id field the app reads', async () => {
    const { p } = pools({ imagequestion: [item('m0', 'medium')] });
    const [got] = await p.pick({ type: 'imagequestion', difficulty: 'medium' });
    assert.equal(got.puzzleId, 'm0'); assert.equal(got.puzzleid, 'm0'); assert.equal(got.id, 'm0');
    assert.equal(JSON.parse(got.question).imageUrl, 'https://example.test/pool-images/x/m0.webp');
    assert.deepEqual(JSON.parse(got.answer), { a: 1 });
});

test('guests get random items; unknown types and unreadable progress fall back', async () => {
    const { p, logs } = pools({ imagequestion: [item('m0', 'medium'), item('m1', 'medium')] }, { progress: fakeProgress({ readFails: true }) });
    assert.equal((await p.pick({ type: 'imagequestion', difficulty: 'medium', count: 5 })).length, 2);
    assert.equal(logs.at(-1).reason, 'guest');
    assert.deepEqual(await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u' }), []);
    assert.equal(logs.at(-1).reason, 'progress_unreadable');
    assert.equal(p.has('sudoku'), false);
    assert.deepEqual(await p.pick({ type: 'sudoku', userId: 'u' }), []);
});

test('a failed progress write serves nothing (never a possible repeat)', async () => {
    const { p, logs } = pools({ imagequestion: [item('m0', 'medium')] }, { progress: fakeProgress({ writeFails: true }) });
    assert.deepEqual(await p.pick({ type: 'imagequestion', difficulty: 'medium', userId: 'u' }), []);
    assert.equal(logs.at(-1).reason, 'progress_unwritable');
});

test('shipped pools: Real or AI pairs are well formed and their pictures exist', () => {
    const data = loadPoolFile('realorai');
    assert.ok(data.items.length >= 60);
    const ids = new Set();
    for (const it of data.items) {
        assert.ok(!ids.has(it.id)); ids.add(it.id);
        assert.ok(['easy', 'medium', 'hard'].includes(it.difficulty));
        assert.ok(['image_a', 'image_b'].includes(it.answer.correctAnswer));
        assert.equal(it.answer.imageDetails[it.answer.correctAnswer].type, 'real');
        assert.match(it.question.description, /real photo/);
        for (const k of ['imageA', 'imageB']) assert.ok(fs.existsSync(path.join(ROOT, 'data', 'imagePools', 'images', it.question[k].url.replace('/pool-images/', ''))), it.question[k].url);
        for (const k of ['puzzleId', 'category', 'displayCategory', 'subjectName', 'instructions', 'expertClues', 'timeLimit']) assert.ok(k in it.question, k);
        // the clues shown before answering must not name the answer side
        assert.doesNotMatch(JSON.stringify(it.question.expertClues), /Image [AB]/);
    }
    assert.ok(data.items.filter((i) => i.difficulty === 'easy').length >= 20);
});

test('shipped pools: every Image Questions answer is one of its options, exactly once, and the picture exists', () => {
    const data = loadPoolFile('imagequestion');
    assert.ok(data.items.length >= 300);
    for (const it of data.items) {
        assert.ok(fs.existsSync(path.join(ROOT, 'data', 'imagePools', 'images', it.question.imageUrl.replace('/pool-images/', ''))), it.question.imageUrl);
        assert.equal(it.question.totalQuestions, it.question.questions.length);
        for (const q of it.question.questions) {
            assert.equal(q.options.filter((o) => o === q.answer).length, 1, `${it.id}: ${q.question}`);
            assert.equal(new Set(q.options).size, q.options.length);
            // counting answers re-derived from the drawn scene
            const m = q.question.match(/^How many (\w+) (\w[\w ]*?) are there\?$/);
            if (q.type === 'count_color' && m) {
                const n = it.scene.filter((o) => o.color === m[1] && (o.type + 's' === m[2] || o.type === m[2] || (o.type === 'gift box' && m[2] === 'gift boxes'))).length;
                assert.equal(String(n), q.answer, `${it.id}: ${q.question}`);
            }
            if (q.type === 'total') assert.equal(q.answer, String(it.scene.length));
        }
    }
});

test('Real or AI / Image Match / Odd One Out: a used-up pool starts a new round in a new order (never the unchecked rows)', async () => {
    const items = { oddoneout: Array.from({ length: 4 }, (_, i) => item(`o${i}`, i ? 'medium' : 'easy')) };
    const { p, logs } = pools(items);
    const first = [];
    for (let i = 0; i < 4; i++) first.push((await p.pick({ type: 'oddoneout', difficulty: 'hard', userId: 'u' }))[0].id);
    assert.equal(new Set(first).size, 4);
    assert.equal(first[0], 'o0');                               // easy first, whatever level was asked
    const again = await p.pick({ type: 'oddoneout', difficulty: 'hard', userId: 'u', count: 4 });
    assert.equal(again.length, 4);
    assert.equal(new Set(again.map((x) => x.id)).size, 4);
    assert.equal(logs.at(-1).result, 'pool_repeat');
    assert.equal(logs.filter((l) => l.result === 'live_fallback').length, 0);
});

test('index clients (web /api/puzzle-pool) get a fixed list; picture URLs in primaryImage and images[] are absolute', () => {
    const { p } = pools({ imagematch: [
        { id: 'a', difficulty: 'easy', question: { primaryImage: { url: '/pool-images/imagematch/a.jpg' } }, answer: {} },
        { id: 'b', difficulty: 'medium', question: { images: [{ url: '/pool-images/x.jpg' }, { url: 'https://s.test/y.jpg' }] }, answer: {} },
    ] });
    const l = p.list('imagematch', 'hard');
    assert.deepEqual(l.map((x) => x.id), ['a', 'b']);
    assert.equal(JSON.parse(l[0].question).primaryImage.url, 'https://example.test/pool-images/imagematch/a.jpg');
    assert.deepEqual(JSON.parse(l[1].question).images.map((i) => i.url), ['https://example.test/pool-images/x.jpg', 'https://s.test/y.jpg']);
    assert.deepEqual(p.list('sudoku', 'easy'), []);
});

test('shipped pools: Image Match items have a copied photo and every answer among its options', () => {
    const data = loadPoolFile('imagematch');
    assert.ok(data.items.length >= 90);
    for (const it of data.items) {
        const u = it.question.primaryImage.url;
        assert.match(u, /^\/pool-images\/imagematch\//);
        assert.ok(fs.existsSync(path.join(ROOT, 'data', 'imagePools', 'images', u.replace('/pool-images/', ''))), u);
        assert.ok(it.question.questions.length >= 1 && it.question.questions.length <= 3);
        assert.equal(it.question.totalQuestions, it.question.questions.length);
        for (const q of it.question.questions) assert.equal(q.options.filter((o) => o === q.correctAnswer).length, 1, `${it.id}: ${q.question}`);
        assert.ok(it.question.primaryImage.photographer);
    }
});

test('shipped pools: Odd One Out items have exactly one odd picture matching the answer, and no known false fact', () => {
    const data = loadPoolFile('oddoneout');
    assert.ok(data.items.length >= 100);
    for (const it of data.items) {
        const odd = it.question.images.filter((i) => i.isOddOneOut);
        assert.equal(odd.length, 1, it.id);
        assert.equal(odd[0].item.name, it.answer.oddOneOut, it.id);
        assert.ok(it.question.images.every((i) => /^https:\/\//.test(i.url)));
    }
    assert.ok(!JSON.stringify(data).includes('Cactus is not a succulent'));
});
