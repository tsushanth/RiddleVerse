// Operator tool for the update-nudge email campaign. Prints counts only, never an address.
//   node scripts/updateNudge.mjs fingerprint                  fingerprint of the draft wording (what the owner approves)
//   node scripts/updateNudge.mjs preview --out <dir>          renders both variants with placeholder data to files; no database, no send
//   node scripts/updateNudge.mjs dry-run                      audience counts and expected hold-out split; reads only
//   node scripts/updateNudge.mjs send --wave N --size M --confirm <fingerprint>
//                                                             the only command that sends; needs UPDATE_NUDGE_ENABLED=true, the
//                                                             approved fingerprint in UPDATE_NUDGE_APPROVED_FINGERPRINT and --confirm
//   node scripts/updateNudge.mjs report                       mailed vs held-out token refreshes, clicks, unsubscribes, bounces
//   node scripts/updateNudge.mjs kill                         marks the campaign killed in the ledger; a running send stops at its next batch
import { nudgeConfig } from '../services/updateNudge/config.js';
import { deriveKeys } from '../services/updateNudge/tokens.js';
import { templateFingerprint, writePreview } from '../services/updateNudge/template.js';

const [command = 'dry-run', ...rest] = process.argv.slice(2);
const flag = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : fallback; };
const config = nudgeConfig();
const print = (o) => console.log(JSON.stringify(o, null, 2));

if (command === 'fingerprint') {
    print({ fingerprint: templateFingerprint() });
    process.exit(0);
}
if (command === 'preview') {
    const out = flag('out', './update-nudge-preview');
    print({ written: writePreview(out, config), note: 'placeholder data; nothing was sent' });
    process.exit(0);
}

if (command === 'send' && flag('confirm') !== templateFingerprint()) {
    console.error('Refusing to send: --confirm must equal the fingerprint of the approved text (run the fingerprint command).');
    process.exit(2);
}
const { supabase } = await import('../config/database.js');
const keys = deriveKeys(config.secret);

if (command === 'dry-run') {
    const { dryRun } = await import('../services/updateNudge/audience.js');
    print({ campaign: config.campaignId, ...(await dryRun({ db: supabase, keys, config })), note: 'counts before the Firebase email-verification check, which runs at send time; nothing was sent or written' });
} else if (command === 'report') {
    const { outcomeReport } = await import('../services/updateNudge/report.js');
    print(await outcomeReport({ db: supabase, keys, config }));
} else if (command === 'kill') {
    const r = await supabase.from('update_nudge_campaigns').update({ state: 'killed', halted_reason: 'operator', updated_at: new Date().toISOString() }).eq('campaign_id', config.campaignId);
    print({ killed: !r.error });
} else if (command === 'send') {
    const [{ runWave }, { createResendMailer }, { admin }, { reportFailure }] = await Promise.all([
        import('../services/updateNudge/campaign.js'), import('../services/updateNudge/resend.js'), import('../config/firebaseAdmin.js'), import('../utils/failureReporter.js'),
    ]);
    const result = await runWave({
        db: supabase, keys, config, wave: Number.parseInt(flag('wave', '1'), 10), size: Number.parseInt(flag('size', '100'), 10),
        auth: { getUsers: (ids) => admin.auth().getUsers(ids) }, mailer: createResendMailer({ apiKey: config.resendApiKey }),
        isKilled: () => String(process.env.UPDATE_NUDGE_KILL || '').toLowerCase() === 'true', report: reportFailure, log: console.log,
    });
    print(result);
} else {
    console.error(`Unknown command: ${command}`);
    process.exit(1);
}
process.exit(0);
