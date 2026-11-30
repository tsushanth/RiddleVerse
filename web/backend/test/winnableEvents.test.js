import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload, CHANNEL_EVENT_TYPES, EVENT_TYPES } from '../services/puzzleMonitoring.js';

const NOW = 1_800_000_000_000;
const body = (events) => ({ installId: 'abc', platform: 'android', events });

test('winnable is an accepted channel event type', () => {
    assert.ok(CHANNEL_EVENT_TYPES.has('winnable'));
    assert.ok(EVENT_TYPES.has('winnable'));
});

test('winnable: arm label with the app placeholder is stored as a channel row', () => {
    const v = validatePayload(body([{ type: 'winnable', puzzleType: 'app', channel: 'arm_on', ts: NOW }]), NOW);
    assert.ok(v);
    assert.equal(v.events.length, 1);
    assert.equal(v.events[0].event_type, 'winnable');
    assert.equal(v.events[0].puzzle_type, 'app');
    assert.equal(v.events[0].channel, 'arm_on');
    assert.equal(v.events[0].difficulty, null);
    assert.equal(v.events[0].score, null);
});

test('winnable: a game type and a served-difficulty label are kept', () => {
    const v = validatePayload(body([{ type: 'winnable', puzzleType: 'signgrid', channel: 'daily_easy', difficulty: 'Hard', score: 9 }]), NOW);
    assert.ok(v);
    assert.equal(v.events[0].puzzle_type, 'signgrid');
    assert.equal(v.events[0].channel, 'daily_easy');
    assert.equal(v.events[0].difficulty, null); // nothing but the label is copied from the client
    assert.equal(v.events[0].score, null);
});

test('winnable: a label that breaks the rule is stored without it, not as free text', () => {
    const v = validatePayload(body([{ type: 'winnable', puzzleType: 'app', channel: 'Bad Label! with spaces and emails a@b.co', ts: NOW }]), NOW);
    assert.ok(v);
    assert.equal(v.events[0].channel, null);
});

test('the app placeholder stays reserved for ordinary events', () => {
    assert.equal(validatePayload(body([{ type: 'start', puzzleType: 'app' }]), NOW), null);
});
