// Update-nudge email: address hashes, signed tokens, the deterministic hold-out. Pure functions, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKeys, emailHash, signToken, verifyToken, isHoldout, variantFor } from '../services/updateNudge/tokens.js';

const keys = deriveKeys('s'.repeat(40));

test('the address hash is stable, case-insensitive and keyed', () => {
    const a = emailHash(' Person@Example.COM ', keys);
    assert.equal(a, emailHash('person@example.com', keys));
    assert.match(a, /^[0-9a-f]{32}$/);
    assert.notEqual(a, emailHash('person@example.com', deriveKeys('t'.repeat(40))));
    assert.ok(!a.includes('person'));
});

test('a short secret is refused', () => {
    assert.throws(() => deriveKeys('short'), /at least 32/);
    assert.throws(() => deriveKeys(undefined), /at least 32/);
});

test('tokens verify and carry no address', () => {
    const hash = emailHash('a@b.test', keys);
    const t = signToken(keys, { purpose: 'u', campaign: 'nudge_1', variant: 'a', hash });
    assert.ok(!t.includes('@'));
    assert.deepEqual(verifyToken(keys, t, 'u'), { purpose: 'u', campaign: 'nudge_1', variant: 'a', hash, keyId: 'k1' });
});

test('a changed, foreign or wrong-purpose token is rejected', () => {
    const hash = emailHash('a@b.test', keys);
    const t = signToken(keys, { purpose: 'u', campaign: 'nudge_1', variant: 'a', hash });
    assert.equal(verifyToken(keys, t, 'c'), null);
    assert.equal(verifyToken(keys, t.replace('nudge_1', 'nudge_2'), 'u'), null);
    assert.equal(verifyToken(keys, t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'), 'u'), null);
    assert.equal(verifyToken(deriveKeys('x'.repeat(40)), t, 'u'), null);
    assert.equal(verifyToken(keys, 'garbage', 'u'), null);
    assert.equal(verifyToken(keys, undefined, 'u'), null);
    assert.equal(verifyToken(keys, 'v1.u.a.b.c.d.e', 'u'), null);
});

test('signToken refuses ids that could break the format', () => {
    assert.throws(() => signToken(keys, { purpose: 'u', campaign: 'a.b', variant: 'a', hash: 'x' }));
    assert.throws(() => signToken(keys, { purpose: 'z', campaign: 'ab1', variant: 'a', hash: 'x' }));
});

test('the hold-out is deterministic and close to 10 percent', () => {
    let held = 0;
    for (let i = 0; i < 20000; i++) {
        const h = emailHash(`p${i}@x.test`, keys);
        const a = isHoldout('nudge_1', h, 10);
        assert.equal(a, isHoldout('nudge_1', h, 10));
        if (a) held++;
    }
    assert.ok(held > 1800 && held < 2200, `held ${held}`);
});

test('the hold-out differs per campaign and the variant split is balanced', () => {
    const hashes = Array.from({ length: 4000 }, (_, i) => emailHash(`p${i}@x.test`, keys));
    const sameArm = hashes.filter((h) => isHoldout('c_one', h, 10) === isHoldout('c_two', h, 10)).length;
    assert.ok(sameArm < 4000);
    const a = hashes.filter((h) => variantFor('c_one', h) === 'a').length;
    assert.ok(a > 1800 && a < 2200, `a ${a}`);
    assert.ok(hashes.every((h) => ['a', 'b'].includes(variantFor('c_one', h))));
});
