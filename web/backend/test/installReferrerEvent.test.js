import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload, EVENT_TYPES, CHANNEL_EVENT_TYPES } from '../services/puzzleMonitoring.js';

const NOW = 1_800_000_000_000;
const body = (events) => ({ installId: 'inst-1', platform: 'android', appVersion: '1.9', events });

test('install_referrer: accepted from the app with puzzle_type app and a channel label', () => {
    assert.ok(EVENT_TYPES.has('install_referrer'));
    assert.ok(CHANNEL_EVENT_TYPES.has('install_referrer'));
    const r = validatePayload(body([{ type: 'install_referrer', puzzleType: 'app', channel: 'telegram', ts: NOW }]), NOW);
    assert.ok(r);
    assert.equal(r.events.length, 1);
    const e = r.events[0];
    assert.equal(e.event_type, 'install_referrer');
    assert.equal(e.puzzle_type, 'app');
    assert.equal(e.channel, 'telegram');
});

test('install_referrer: a bad channel label is dropped (null), extra client fields are not copied', () => {
    const r = validatePayload(body([{ type: 'install_referrer', puzzleType: 'app', channel: 'Bad Label!', gameId: 'x', errorMessage: 'y' }]), NOW);
    assert.equal(r.events[0].channel, null);
    assert.equal(r.events[0].error_message, null);
    assert.ok(!('gameId' in r.events[0]));
});

test('share_open, share_play_started, share_install_click and share_report are written by the server only: clients cannot send them', () => {
    for (const t of ['share_open', 'share_play_started', 'share_install_click', 'share_report']) {
        assert.equal(validatePayload(body([{ type: t, puzzleType: 'custom', channel: 'telegram' }]), NOW), null, t);
    }
});

test('share_sent from the app for a custom game is still accepted (unchanged)', () => {
    const r = validatePayload(body([{ type: 'share_sent', puzzleType: 'custom', channel: 'whatsapp' }]), NOW);
    assert.equal(r.events[0].channel, 'whatsapp');
});
