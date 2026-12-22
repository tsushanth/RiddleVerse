// Music Match on the web (services/musicMatch.js). Metadata only: the browser streams each preview straight from Deezer or
// Apple. Read-only, no identity needed (like GET /api/puzzle-pool), behind the general rate limit.
// GET /api/music-match/round/:difficulty -> { success, puzzle }  (a stored phone puzzle with a fresh clip per track)
// GET /api/music-match/clip?deezerId=&itunesId=&title=&artist=&skip=deezer,itunes&fresh=1 -> { success, clip }  (one track
//     again, when the browser could not play its clip or the URL expired; clip is null when no source has one)
import express from 'express';
import { generalLimiter } from '../config/middleware.js';
import { musicMatch as defaultService, LEVELS } from '../services/musicMatch.js';

const SOURCES = new Set(['deezer', 'itunes']);
const idParam = (v) => (/^\d{1,15}$/.test(String(v ?? '')) ? String(v) : null);
const textParam = (v) => String(v ?? '').slice(0, 200).trim();

export function createMusicMatchRouter({ service = defaultService, limiter = generalLimiter } = {}) {
    const router = express.Router();
    router.use(limiter);

    router.get('/round/:difficulty', async (req, res) => {
        const level = String(req.params.difficulty || '').toLowerCase();
        if (!LEVELS.has(level)) return res.status(400).json({ success: false, error: 'difficulty must be easy, medium or hard' });
        try {
            const puzzle = await service.round(level);
            if (!puzzle) return res.status(503).json({ success: false, error: 'no playable music round right now' });
            res.set('Cache-Control', 'no-store');
            res.json({ success: true, puzzle });
        } catch (err) {
            console.error('[MusicMatch]', err.message);
            res.status(503).json({ success: false, error: 'music match unavailable' });
        }
    });

    router.get('/clip', async (req, res) => {
        const ref = {
            deezerId: idParam(req.query.deezerId),
            itunesId: idParam(req.query.itunesId),
            title: textParam(req.query.title),
            artist: textParam(req.query.artist),
        };
        if (!ref.deezerId && !ref.itunesId && !(ref.title && ref.artist)) {
            return res.status(400).json({ success: false, error: 'a track id, or title and artist, is needed' });
        }
        const skip = String(req.query.skip || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => SOURCES.has(s));
        try {
            const clip = await service.clipFor(ref, { skip, fresh: req.query.fresh === '1' });
            res.set('Cache-Control', 'no-store');
            res.json({ success: true, clip });
        } catch (err) {
            console.error('[MusicMatch]', err.message);
            res.status(503).json({ success: false, error: 'music match unavailable' });
        }
    });

    return router;
}

export default createMusicMatchRouter();
