// GET /api/puzzle-pool/:type/:difficulty          -> { success, count }             (distinct puzzles in the pool)
// GET /api/puzzle-pool/:type/:difficulty/:index   -> { success, count, puzzleData } (the puzzle at that pool position)
// Read-only, no identity needed (like GET /api/puzzles/daily). The web page shuffles 0..count-1 on the device.
import express from 'express';
import { puzzlePool as defaultPool, LEVELS, POOL_TYPES } from '../services/puzzlePool.js';
import { imagePools as defaultImagePools } from '../services/imagePools.js';

// Image games with a checked pool (services/imagePools.js) answer from it instead of the puzzle_pool table.
export function createPuzzlePoolRouter({ pool = defaultPool, imagePools = defaultImagePools } = {}) {
    const router = express.Router();
    const params = (req, res) => {
        const type = String(req.params.type || '').toLowerCase();
        const d = String(req.params.difficulty || '').toLowerCase();
        if (!POOL_TYPES.has(type) && !imagePools.has(type)) { res.status(404).json({ success: false, error: 'no pool for that puzzle type' }); return null; }
        if (!LEVELS.has(d)) { res.status(400).json({ success: false, error: 'difficulty must be easy, medium or hard' }); return null; }
        return { type, d };
    };

    router.get('/:type/:difficulty', async (req, res) => {
        const p = params(req, res); if (!p) return;
        if (imagePools.has(p.type)) return res.json({ success: true, count: imagePools.list(p.type, p.d).length, source: 'image_pool' });
        try {
            res.json({ success: true, count: await pool.count(p.type, p.d) });
        } catch (err) {
            console.error('[PuzzlePool]', err.message);
            res.status(503).json({ success: false, error: 'puzzle pool unavailable' });
        }
    });

    router.get('/:type/:difficulty/:index', async (req, res) => {
        const p = params(req, res); if (!p) return;
        if (!/^\d{1,6}$/.test(req.params.index)) return res.status(400).json({ success: false, error: 'index must be a whole number' });
        if (imagePools.has(p.type)) {
            const items = imagePools.list(p.type, p.d);
            const puzzle = items[Number(req.params.index)];
            if (!puzzle) return res.status(404).json({ success: false, count: items.length, error: 'no puzzle at that index' });
            return res.json({ success: true, count: items.length, puzzleData: puzzle, source: 'image_pool' });
        }
        try {
            const { count, puzzle } = await pool.at(p.type, p.d, Number(req.params.index));
            if (!puzzle) return res.status(404).json({ success: false, count, error: 'no puzzle at that index' });
            res.json({ success: true, count, puzzleData: puzzle });
        } catch (err) {
            console.error('[PuzzlePool]', err.message);
            res.status(503).json({ success: false, error: 'puzzle pool unavailable' });
        }
    });

    return router;
}

export default createPuzzlePoolRouter();
