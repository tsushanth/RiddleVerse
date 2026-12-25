// Device fields for robot filtering (owner-approved 2026-12-25; privacy approval granted).
// Six optional keys an Android build may send: device_model, sdk_int, installer, is_test_lab, robot_suspect, prtest.
// Pure and lenient: a malformed value becomes null, never a rejection; unknown keys are not looked at.
// Same rule as the other backends (app-failure-reporter worker/src/deviceTags.ts, lifecycle is_robot_model,
// kreativekoala src/feedback.mjs); keep the model list in step with them.

export const DEVICE_TAG_KEYS = ['device_model', 'sdk_int', 'installer', 'is_test_lab', 'robot_suspect', 'prtest'];
export const PLAY_INSTALLER = 'com.android.vending';
const INSTALLER_RE = /^[A-Za-z0-9_.-]{1,100}$/;

function bool(v) {
    if (v === true || v === 1 || v === 'true' || v === '1') return true;
    if (v === false || v === 0 || v === 'false' || v === '0') return false;
    return null;
}

function model(v) {
    if (typeof v !== 'string') return null;
    // eslint-disable-next-line no-control-regex
    const s = v.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return s.length >= 1 && s.length <= 64 ? s : null;
}

function sdk(v) {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : NaN);
    return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

function installer(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    return INSTALLER_RE.test(s) ? s : null;
}

/** Known store robot models: exact Build.MODEL or after the manufacturer ("OnePlus OnePlus8Pro"). */
export function isKnownRobotModel(deviceModel, sdkInt) {
    if (typeof deviceModel !== 'string' || !deviceModel.trim()) return false;
    const m = deviceModel.trim().toLowerCase();
    return (sdkInt === 30 && /(^| )(oneplus8pro|in2025|in2023)$/.test(m))
        || ([30, 33, 35].includes(sdkInt) && /(^| )pixel 8 pro$/.test(m))
        || /(^| )(hry-lx1t|a0001)$/.test(m)
        || /(^| )(sdk_gphone|generic|qemu)/.test(m)
        || /emulator|android sdk built for|goldfish|ranchu/.test(m);
}

/**
 * Reads the six keys from one object. Returns only the keys that came with a usable value (so a row never references
 * a column the caller did not get), with robot_suspect recomputed:
 *   client value OR is_test_lab OR (installer present and not Play) OR known robot model.
 * robot_suspect is true on any robot sign, false when something about the device is known and none fires, absent otherwise.
 */
export function parseDeviceTags(src) {
    const out = {};
    if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
    const dm = model(src.device_model); if (dm != null) out.device_model = dm;
    const si = sdk(src.sdk_int); if (si != null) out.sdk_int = si;
    const ins = installer(src.installer); if (ins != null) out.installer = ins;
    const tl = bool(src.is_test_lab); if (tl != null) out.is_test_lab = tl;
    const pr = bool(src.prtest); if (pr != null) out.prtest = pr;
    const rs = bool(src.robot_suspect); if (rs != null) out.robot_suspect = rs;
    return out;
}

/** Merges per-event tags over batch tags and settles robot_suspect. Empty object when nothing usable was sent. */
export function settleDeviceTags(batchTags = {}, eventTags = {}, { testLab = false } = {}) {
    const t = { ...batchTags, ...eventTags };
    if (Object.keys(t).length === 0 && !testLab) return {};
    const robot = t.robot_suspect === true || t.is_test_lab === true || testLab === true
        || (t.installer != null && t.installer !== PLAY_INSTALLER)
        || isKnownRobotModel(t.device_model, t.sdk_int);
    if (robot) t.robot_suspect = true;
    else if (t.robot_suspect === false || t.device_model != null || t.installer != null || t.is_test_lab === false) t.robot_suspect = false;
    return t;
}
