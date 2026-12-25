import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceTags, settleDeviceTags, isKnownRobotModel } from '../services/deviceTags.js';
import { validatePayload } from '../services/puzzleMonitoring.js';

const NOW = 1_800_000_000_000;
const ev = (extra = {}) => ({ type: 'start', puzzleType: 'sudoku', ...extra });

test('known robot models: exact or after the manufacturer, sdk-specific ones only on their sdk', () => {
    assert.equal(isKnownRobotModel('OnePlus8Pro', 30), true);
    assert.equal(isKnownRobotModel('OnePlus OnePlus8Pro', 30), true);
    assert.equal(isKnownRobotModel('OnePlus OnePlus8Pro', 33), false);
    assert.equal(isKnownRobotModel('IN2025', 30), true);
    assert.equal(isKnownRobotModel('Google Pixel 8 Pro', 35), true);
    assert.equal(isKnownRobotModel('Pixel 8 Pro', 34), false);
    assert.equal(isKnownRobotModel('HONOR HRY-LX1T', null), true);
    assert.equal(isKnownRobotModel('A0001', null), true);
    assert.equal(isKnownRobotModel('Google sdk_gphone64_arm64', 34), true);
    assert.equal(isKnownRobotModel('Android SDK built for x86', 28), true);
    assert.equal(isKnownRobotModel('samsung SM-S901U', 34), false);
    assert.equal(isKnownRobotModel(null, 30), false);
});

test('parse: malformed values are dropped, never thrown; strings for bools/sdk accepted', () => {
    assert.deepEqual(parseDeviceTags({ device_model: 'x'.repeat(65), sdk_int: 'abc', installer: 'bad installer!', is_test_lab: 'yes', prtest: {}, robot_suspect: 7 }), {});
    assert.deepEqual(parseDeviceTags({ device_model: ' samsung SM-S901U ', sdk_int: '34', installer: 'com.android.vending', is_test_lab: 'false', prtest: 0, robot_suspect: false }),
        { device_model: 'samsung SM-S901U', sdk_int: 34, installer: 'com.android.vending', is_test_lab: false, prtest: false, robot_suspect: false });
    assert.deepEqual(parseDeviceTags(null), {});
    assert.deepEqual(parseDeviceTags([1]), {});
});

test('settle: robot_suspect = client OR test lab OR non-Play installer OR known model; null when nothing known', () => {
    assert.deepEqual(settleDeviceTags({}, {}), {});
    assert.equal(settleDeviceTags({ robot_suspect: true }).robot_suspect, true);
    assert.equal(settleDeviceTags({ is_test_lab: true }).robot_suspect, true);
    assert.equal(settleDeviceTags({ installer: 'com.google.android.packageinstaller' }).robot_suspect, true);
    assert.equal(settleDeviceTags({ installer: 'com.android.vending', device_model: 'OnePlus OnePlus8Pro', sdk_int: 30 }).robot_suspect, true);
    assert.equal(settleDeviceTags({ installer: 'com.android.vending', device_model: 'samsung SM-S901U', sdk_int: 34 }).robot_suspect, false);
    assert.equal(settleDeviceTags({ prtest: true }).robot_suspect, undefined);
    assert.equal(settleDeviceTags({}, {}, { testLab: true }).robot_suspect, true);
    // per event wins over batch
    assert.equal(settleDeviceTags({ device_model: 'A0001' }, { device_model: 'samsung SM-S901U' }).device_model, 'samsung SM-S901U');
});

test('validatePayload: device keys at top level apply to every event, per-event keys win, old bodies unchanged', () => {
    const body = {
        installId: 'abc', platform: 'android', device_model: 'samsung SM-S901U', sdk_int: 34, installer: 'com.android.vending',
        is_test_lab: false, prtest: false, robot_suspect: false, robot_reason: null, app_version_code: 214,
        events: [ev(), ev({ device_model: 'OnePlus OnePlus8Pro', sdk_int: 30 })],
    };
    const v = validatePayload(body, NOW);
    assert.ok(v);
    assert.equal(v.events[0].device_model, 'samsung SM-S901U');
    assert.equal(v.events[0].robot_suspect, false);
    assert.equal(v.events[1].device_model, 'OnePlus OnePlus8Pro');
    assert.equal(v.events[1].robot_suspect, true);
    assert.ok(!('robot_reason' in v.events[0]) && !('app_version_code' in v.events[0]));

    const old = validatePayload({ installId: 'abc', platform: 'android', events: [ev()] }, NOW);
    for (const k of ['device_model', 'sdk_int', 'installer', 'is_test_lab', 'robot_suspect', 'prtest']) assert.ok(!(k in old.events[0]), k);

    const bad = validatePayload({ installId: 'abc', platform: 'android', sdk_int: 'x', device_model: 42, events: [ev()] }, NOW);
    assert.ok(bad);
    assert.ok(!('sdk_int' in bad.events[0]) && !('device_model' in bad.events[0]));
});
