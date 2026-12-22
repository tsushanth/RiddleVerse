// GET /api/image-puzzles/:difficulty          -> { success, count }             (distinct pictures in the pool)
// GET /api/image-puzzles/:difficulty/:index   -> { success, count, puzzleData } (the puzzle at that pool position)
// Read-only, no identity needed (like GET /api/puzzles/daily). The web image puzzle shuffles 0..count-1 on the device.
import express from 'express';
import { imagePuzzlePool as defaultPool, LEVELS } from '../services/imagePuzzlePool.js';

export function createImagePuzzlePoolRouter({ pool = defaultPool } = {}) {
    const router = express.Router();
    const level = (req, res) => {
        const d = String(req.params.difficulty || '').toLowerCase();
        if (!LEVELS.has(d)) { res.status(400).json({ success: false, error: 'difficulty must be easy, medium or hard' }); return null; }
        return d;
    };

    router.get('/:difficulty', async (req, res) => {
        const d = level(req, res); if (!d) return;
        try {
            res.json({ success: true, count: await pool.count(d) });
        } catch (err) {
            console.error('[ImagePuzzlePool]', err.message);
            res.status(503).json({ success: false, error: 'image puzzle pool unavailable' });
        }
    });

    router.get('/:difficulty/:index', async (req, res) => {
        const d = level(req, res); if (!d) return;
        if (!/^\d{1,6}$/.test(req.params.index)) return res.status(400).json({ success: false, error: 'index must be a whole number' });
        try {
            const { count, puzzle } = await pool.at(d, Number(req.params.index));
            if (!puzzle) return res.status(404).json({ success: false, count, error: 'no puzzle at that index' });
            res.json({ success: true, count, puzzleData: puzzle });
        } catch (err) {
            console.error('[ImagePuzzlePool]', err.message);
            res.status(503).json({ success: false, error: 'image puzzle pool unavailable' });
        }
    });

    return router;
}

export default createImagePuzzlePoolRouter();
