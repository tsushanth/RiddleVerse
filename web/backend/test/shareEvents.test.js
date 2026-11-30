import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload, EVENT_TYPES, CHANNEL_EVENT_TYPES } from '../services/puzzleMonitoring.js';

const NOW = 1_800_000_000_000;
const body = (events) => ({ installId: 'inst-1', platform: 'android', appVersion: '1.9', events });

test('share_open, share_play_started, share_install_click and share_report are written by the server only: clients cannot send them', () => {
    for (const t of ['share_open', 'share_play_started', 'share_install_click', 'share_report']) {
        assert.equal(validatePayload(body([{ type: t, puzzleType: 'custom', channel: 'telegram' }]), NOW), null, t);
        assert.ok(!EVENT_TYPES.has(t), t);
    }
});

test('share_sent from the app for a custom game is still accepted (unchanged)', () => {
    const r = validatePayload(body([{ type: 'share_sent', puzzleType: 'custom', channel: 'whatsapp' }]), NOW);
    assert.equal(r.events[0].channel, 'whatsapp');
    assert.ok(CHANNEL_EVENT_TYPES.has('share_sent'));
});
