// The operator commands behind scripts/updateNudge.mjs, with every outside piece (database, Firebase, mail provider, clock,
// output) passed in, so each command can be tested without touching anything real. Prints counts only, never an address.
import crypto from 'node:crypto';
import { nudgeConfig, sendProblems } from './config.js';
import { keysFromConfig } from './tokens.js';
import { templateFingerprint, writePreview } from './template.js';
import { killCampaign, runWave } from './campaign.js';
import { signSvix } from './resend.js';
import { SELFTEST } from './events.js';

export const USAGE = [
    'fingerprint | preview --out <dir> | dry-run | report | kill | reconcile [--abandon-sending] | rotate | webhook-selftest',
    'send --wave N --size M [--resume] --confirm <fingerprint>',
].join('\n');

export async function runCli(argv, { env = process.env, deps, print, error }) {
    const [command = 'dry-run', ...rest] = argv;
    const flag = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : fallback; };
    const config = nudgeConfig(env);

    if (command === 'fingerprint') { print({ fingerprint: templateFingerprint() }); return 0; }
    if (command === 'preview') { print({ written: writePreview(flag('out', './update-nudge-preview'), config), note: 'placeholder data; nothing was sent' }); return 0; }

    // The send gate runs before anything else is opened.
    if (command === 'send' && flag('confirm') !== templateFingerprint()) {
        error('Refusing to send: --confirm must equal the fingerprint of the approved text (run the fingerprint command).');
        return 2;
    }

    // Kill needs the database and nothing else: not the secret, not the mail settings.
    if (command === 'kill') {
        const r = await killCampaign(await deps.getDb(), config.campaignId, new Date());
        if (!r.killed) { error(`kill failed: ${r.reason === 'no_campaign_row' ? `no campaign row exists for ${config.campaignId}, nothing was marked` : 'the database refused the update'}`); return 1; }
        print({ killed: true, campaign: config.campaignId });
        return 0;
    }

    const known = ['dry-run', 'report', 'send', 'reconcile', 'rotate', 'webhook-selftest'];
    if (!known.includes(command)) { error(`Unknown command: ${command}\n${USAGE}`); return 1; }

    if (command === 'webhook-selftest') {
        if (!config.webhookSecret) { error('UPDATE_NUDGE_WEBHOOK_SECRET is not set'); return 1; }
        const body = Buffer.from(JSON.stringify({ type: SELFTEST, data: {} }));
        const timestamp = Math.floor(deps.now().getTime() / 1000);
        const headers = { 'content-type': 'application/json', ...signSvix({ secret: config.webhookSecret, id: `selftest_${crypto.randomUUID()}`, timestamp, rawBody: body }) };
        const res = await deps.fetchImpl(`${config.publicBase}/api/update-nudge/webhook`, { method: 'POST', headers, body });
        print({ status: res.status });
        return res.status === 200 ? 0 : 1;
    }

    let keys;
    try { keys = keysFromConfig(config); } catch (err) { error(`Cannot start: ${err.message}`); return 1; }
    const db = await deps.getDb();

    if (command === 'dry-run') {
        const { dryRun } = await import('./audience.js');
        const { checkKeyring } = await import('./keyring.js');
        const keyring = await checkKeyring(db, keys);
        print({ campaign: config.campaignId, ...(await dryRun({ db, keys, config })), keyring, sendProblems: sendProblems(config), note: 'counts before the Firebase email-verification check, which runs at send time; nothing was sent or written' });
    } else if (command === 'report') {
        const { outcomeReport } = await import('./report.js');
        print(await outcomeReport({ db, keys, config }));
    } else if (command === 'reconcile') {
        const { reconcile } = await import('./reconcile.js');
        print({ campaign: config.campaignId, ...(await reconcile({ db, config, abandonSending: rest.includes('--abandon-sending'), report: deps.report })) });
    } else if (command === 'rotate') {
        const { rotateKeys } = await import('./keyring.js');
        print({ keyId: keys.id, ...(await rotateKeys({ db, keys })) });
    } else if (command === 'send') {
        const auth = await deps.getAuth();
        print(await runWave({
            db, keys, config, wave: Number.parseInt(flag('wave', '1'), 10), size: Number.parseInt(flag('size', '100'), 10), resume: rest.includes('--resume'), auth, mailer: deps.createMailer(config),
            isKilled: () => String(env.UPDATE_NUDGE_KILL || '').trim().toLowerCase() === 'true', report: deps.report, log: deps.log || (() => {}),
        }));
    }
    return 0;
}
