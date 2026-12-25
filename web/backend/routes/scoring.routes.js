// routes/scoring.routes.js - Score and leaderboard endpoints
import express from 'express';
import { supabase } from '../config/database.js';
import { createAndroidUpdateScoreHandler } from '../services/androidScore.js';
import { chosenNamesFor, nameKey } from '../services/leaderboardNames.js';
import { DEFAULT_PLAYER_NAME } from '../services/leaderboardScore.js';
import { publicUserId, publicName, ownRowMarker } from '../utils/publicIdentity.js';
import { requireAdminKey } from '../middleware/requireAdminKey.js';

const router = express.Router();

/**
 * Update user score (Android). Token required from 215 on; tokenless requests from older builds are accepted, logged and
 * counted until TOKENLESS_ALLOWED_UNTIL. See services/androidScore.js.
 */
router.post('/update-score', createAndroidUpdateScoreHandler());

/**
 * Get user score
 */
router.get('/get-score', async (req, res) => {
    const { userId } = req.query;

    if (!userId) {
        return res.status(400).json({ error: 'Missing userId parameter' });
    }

    try {
        const { data, error } = await supabase
            .from('leaderboard')
            .select('name, score, last_updated')
            .eq('user_id', userId)
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({ message: 'User not found in leaderboard' });
        }

        res.json({
            userId: userId,
            name: publicName(data.name),
            score: data.score,
            lastUpdated: data.last_updated
        });
    } catch (error) {
        console.error('❌ Error fetching score:', error);
        res.status(500).json({ error: 'Failed to retrieve score' });
    }
});

/**
 * Delete user score
 */
router.post('/delete-score', requireAdminKey, async (req, res) => {
    const { name } = req.body;

    if (!name) {
        return res.status(400).json({ error: "Missing required parameter: name" });
    }

    try {
        const { data: existing, error: fetchError } = await supabase
            .from('leaderboard')
            .select('user_id')
            .eq('name', name);

        if (fetchError) throw fetchError;
        if (!existing || existing.length === 0) {
            return res.status(404).json({ error: "User not found in leaderboard." });
        }

        const { error: deleteError } = await supabase
            .from('leaderboard')
            .delete()
            .eq('name', name);

        if (deleteError) throw deleteError;

        res.json({ message: `✅ User ${name} removed from leaderboard.` });

    } catch (error) {
        console.error("❌ Error deleting user from leaderboard:", error);
        res.status(500).json({ error: "Failed to remove user from leaderboard." });
    }
});

/**
 * Get leaderboard
 */
router.get('/leaderboard', async (req, res, next) => {
    // The same path is a page of the web app: a browser asking for HTML falls through to it; the apps (no Accept or */*) get JSON.
    res.vary('Accept');
    if (req.accepts(['json', 'html']) === 'html') return next('router');
    try {
        const { data, error } = await supabase
            .from('leaderboard')
            .select('user_id, name, score, last_updated')
            .order('score', { ascending: false })
            .limit(10);

        if (error) throw error;

        const markOwn = await ownRowMarker(req);
        const chosen = await chosenNamesFor(supabase, data.map(row => row.user_id)); // "Leaderboard name" picked by the player
        const leaderboard = data.map(row => ({
            userId: publicUserId(row.user_id),
            name: publicName(chosen.get(nameKey(row.user_id)) || (row.name === 'web-user' ? DEFAULT_PLAYER_NAME : row.name)),
            score: row.score,
            lastUpdated: row.last_updated,
            ...markOwn(row.user_id)
        }));
        res.json({ success: true, leaderboard });
    } catch (error) {
        console.error('Error fetching leaderboard:', error);
        res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
});

export default router;
