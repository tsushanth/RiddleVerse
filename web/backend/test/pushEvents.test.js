// push_received / push_opened telemetry events: aggregate, anonymous, carry the campaign id in `channel`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload, EVENT_TYPES } from '../services/puzzleMonitoring.js';

const NOW = 1_800_000_000_000;
const body = (events) => ({ installId: 'abc12345', platform: 'android', events });

test('push_received and push_opened are accepted event types', () => {
    assert.ok(EVENT_TYPES.has('push_received'));
    assert.ok(EVENT_TYPES.has('push_opened'));
});

test('push_opened keeps the campaign id in channel and uses the reserved puzzle type app', () => {
    const v = validatePayload(body([{ type: 'push_opened', puzzleType: 'app', channel: 'c_launch1' }, { type: 'push_received', puzzleType: 'app', channel: 'c_launch1' }]), NOW);
    assert.ok(v);
    assert.deepEqual(v.events.map((e) => [e.event_type, e.puzzle_type, e.channel]), [['push_opened', 'app', 'c_launch1'], ['push_received', 'app', 'c_launch1']]);
});

test('a campaign id that is not a short slug is dropped, not stored', () => {
    for (const channel of ['Has Space', 'a@b.co', 'x'.repeat(25), '', 5, null, undefined]) {
        const v = validatePayload(body([{ type: 'push_opened', puzzleType: 'app', channel }]), NOW);
        assert.ok(v, String(channel));
        assert.equal(v.events[0].channel, null, String(channel));
    }
});

test('push events must be app level: a puzzle type other than app is rejected', () => {
    assert.equal(validatePayload(body([{ type: 'push_opened', puzzleType: 'sudoku', channel: 'c1' }]), NOW), null);
});

test('push events carry nothing else from the client', () => {
    const v = validatePayload(body([{ type: 'push_opened', puzzleType: 'app', channel: 'c1', errorMessage: 'a@b.co', score: 9, difficulty: 'hard', sessionId: 's1' }]), NOW);
    const e = v.events[0];
    assert.equal(e.error_message, null);
    assert.equal(e.score, null);
    assert.equal(e.difficulty, null);
});

test('web clients cannot send push events', () => {
    assert.equal(validatePayload({ installId: 'abc12345', platform: 'web', events: [{ type: 'push_opened', puzzleType: 'app', channel: 'c1' }] }, NOW), null);
});
