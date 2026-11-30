// Mounts the update-nudge routes. Nothing is mounted (and no key is derived) unless UPDATE_NUDGE_ENABLED=true and there is a
// database; a bad secret leaves the routes off and the server up. Nothing here sends mail.
import { nudgeConfig } from '../services/updateNudge/config.js';
import { keysFromConfig } from '../services/updateNudge/tokens.js';
import { createUpdateNudgeRouter } from './updateNudge.routes.js';

export function mountUpdateNudge({ app, supabase, env = process.env, report, log = console.error }) {
    const nudge = nudgeConfig(env);
    if (!nudge.enabled || !supabase) return false;
    try {
        app.use('/api/update-nudge', createUpdateNudgeRouter({ db: supabase, keys: keysFromConfig(nudge), config: nudge, report }));
        return true;
    } catch (error) {
        log('Update nudge routes not mounted:', error.message);
        return false;
    }
}
