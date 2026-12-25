// routes/dailyPuzzlesBulk.routes.js
// New GET /api/puzzles/daily endpoint — returns all daily puzzles for requested types.
// No Firebase, no Redis, no user tracking. Same date = same puzzles for everyone.

import express from 'express';
import {
  getDailyPuzzles,
  getDailyCacheStats,
  refreshDailyPuzzles,
  pendingDailyRefresh,
  shouldWaitForDailyFill,
} from '../services/dailyPuzzles.js';
import { normalizeDifficulty } from '../utils/puzzleUtils.js';
import { requireNotificationAdmin } from '../middleware/notificationAuth.js';

const router = express.Router();

/**
 * GET /api/puzzles/daily
 *
 * Query params:
 *   types      — comma-separated puzzle types (e.g. "anagram,trivia,wordsearch")
 *   difficulty — "easy" | "medium" | "hard"  (default: "easy")
 *   date       — YYYY-MM-DD (default: today UTC)
 *
 * Response:
 * {
 *   "date": "2026-03-28",
 *   "puzzles": {
 *     "anagram": [ ... ],
 *     "trivia": [ ... ]
 *   }
 * }
 */
let refreshPromise = null;

router.get('/daily', async (req, res) => {
  try {
    const { types, difficulty, date } = req.query;

    if (!types) {
      return res.status(400).json({
        success: false,
        error: 'Missing required query param: types (comma-separated list)',
      });
    }

    const typeList = types
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    if (typeList.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'types parameter must contain at least one puzzle type',
      });
    }

    // Expert / Master (and 4 / 5) read the hard set: there are no day sets above hard.
    const diff = normalizeDifficulty(difficulty || 'easy');

    // Check if cache has data for these types
    let result = getDailyPuzzles(typeList, diff, date || undefined, req.contentLang);
    const hasData = Object.values(result.puzzles).some(arr => arr.length > 0);

    if (shouldWaitForDailyFill({ hasData, date })) {
      // Today's fill has not finished on this machine (it just woke) — trigger it and wait (only one concurrent refresh).
      // Once it has, an empty set means the type has no day set and is answered at once.
      if (!refreshPromise) {
        console.log('[DailyPuzzlesBulk] Cache miss — triggering lazy refresh...');
        refreshPromise = refreshDailyPuzzles()
          .catch(err => console.error('[DailyPuzzlesBulk] Refresh failed:', err.message))
          .finally(() => { refreshPromise = null; });
      }
      await refreshPromise;
      result = getDailyPuzzles(typeList, diff, date || undefined, req.contentLang);
    }

    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[DailyPuzzlesBulk] Error:', error);
    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// The cache is in memory, so the request that wakes a stopped machine finds it empty. The monitor gives up after 20 s,
// and boot takes about 7 of them.
const STATS_WAIT_MS = 11_000;

/**
 * GET /api/puzzles/daily/stats
 * Returns cache statistics for monitoring, after waiting for a fill that is empty or under way.
 */
router.get('/daily/stats', async (req, res) => {
  try {
    const pending = getDailyCacheStats().todayEntries === 0 ? refreshDailyPuzzles() : pendingDailyRefresh();
    if (pending) {
      let timer;
      await Promise.race([pending.catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, STATS_WAIT_MS); })]);
      clearTimeout(timer);
    }
    const stats = getDailyCacheStats();
    return res.json({ success: true, ...stats });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/puzzles/daily/refresh
 * Manually trigger a cache refresh (admin use).
 */
router.post('/daily/refresh', requireNotificationAdmin, async (req, res) => {
  try {
    const result = await refreshDailyPuzzles();
    return res.json({ success: true, ...result });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
