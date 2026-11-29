// Prints what a push campaign run WOULD do: exact audience size, hold-out split, waves, days to finish. Reads only: no
// write, no send, no Firebase. Usage (SUPABASE_URL and SUPABASE_SERVICE_KEY in the environment):
//   PUSH_CAMPAIGN_ID=<id> node scripts/pushCampaignDryRun.js
import { supabase } from '../config/database.js';
import { campaignConfig, dryRun } from '../services/pushCampaign.js';

const config = campaignConfig(process.env);
if (!config.campaignId) {
    console.error('Set PUSH_CAMPAIGN_ID to a campaign id ([a-z0-9_], at most 24 characters).');
    process.exit(2);
}
const out = await dryRun({ db: supabase, config });
console.log(JSON.stringify(out, null, 2));
