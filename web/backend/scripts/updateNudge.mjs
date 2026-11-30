// Operator tool for the update-nudge email campaign. Prints counts only, never an address. The commands live in
// services/updateNudge/cli.js; this file only connects them to the real database, Firebase and mail provider.
//   node scripts/updateNudge.mjs fingerprint                  fingerprint of the draft wording (what the owner approves)
//   node scripts/updateNudge.mjs preview --out <dir>          renders both variants with placeholder data to files; no database, no send
//   node scripts/updateNudge.mjs dry-run                      audience counts and expected hold-out split; reads only
//   node scripts/updateNudge.mjs webhook-selftest             posts a signed test event to the public webhook (no mail); a first send needs one
//   node scripts/updateNudge.mjs send --wave N --size M [--resume] --confirm <fingerprint>
//                                                             the only command that sends; needs UPDATE_NUDGE_ENABLED=true, the
//                                                             approved fingerprint in UPDATE_NUDGE_APPROVED_FINGERPRINT and --confirm;
//                                                             --resume finishes a wave that stopped part-way (see docs/update-nudge.md)
//   node scripts/updateNudge.mjs report                       mailed vs held-out token refreshes, clicks, unsubscribes, bounces
//   node scripts/updateNudge.mjs kill                         marks the campaign killed in the ledger (fails loudly if there is no campaign row)
//   node scripts/updateNudge.mjs reconcile [--abandon-sending]  settles mails the ledger could not record (see docs/update-nudge.md)
//   node scripts/updateNudge.mjs rotate                       re-hashes stored rows under a rotated secret (see docs/update-nudge.md)
import { runCli } from '../services/updateNudge/cli.js';
import { createResendMailer } from '../services/updateNudge/resend.js';

const deps = {
    getDb: async () => (await import('../config/database.js')).supabase,
    getAuth: async () => { const { admin } = await import('../config/firebaseAdmin.js'); return { getUsers: (ids) => admin.auth().getUsers(ids) }; },
    createMailer: (config) => createResendMailer({ apiKey: config.resendApiKey, timeoutMs: config.requestTimeoutMs }),
    report: (...args) => { import('../utils/failureReporter.js').then((m) => m.reportFailure(...args)).catch(() => {}); },
    fetchImpl: globalThis.fetch,
    now: () => new Date(),
    log: console.log,
};
const code = await runCli(process.argv.slice(2), { env: process.env, deps, print: (o) => console.log(JSON.stringify(o, null, 2)), error: (m) => console.error(m) });
process.exit(code);
