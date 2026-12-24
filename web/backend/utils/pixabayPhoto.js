// A free Pixabay photo cut to a square, used when AI image generation is not available
// (for example OpenAI out of credits). Pixabay's licence allows this use; attribution is optional,
// but the photographer is returned so callers can show it.
import axios from 'axios';
import sharp from 'sharp';

async function defaultSearch(url) {
    const r = await axios.get(url, { timeout: 15000 });
    return r.data;
}

async function defaultDownload(url) {
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
    return Buffer.from(r.data);
}

/**
 * @param {object} p
 * @param {string} p.query          search words (a theme name or tags)
 * @param {number} [p.size]         output side in px (square), default 1024
 * @param {string} [p.key]          Pixabay key, default PIXABAY_API_KEY
 * @param {Function} [p.search]     injectable (url) => Pixabay JSON
 * @param {Function} [p.download]   injectable (url) => Buffer
 * @param {Function} [p.random]     injectable () => [0,1)
 * @returns {Promise<{buffer: Buffer, pixabayId: number, photographer: string|null, pageUrl: string|null}>}
 */
export async function fetchPixabaySquare({ query, size = 1024, key = process.env.PIXABAY_API_KEY, search = defaultSearch, download = defaultDownload, random = Math.random } = {}) {
    if (!key) throw new Error('PIXABAY_API_KEY not configured');
    const q = String(query || '').trim().slice(0, 100);
    if (!q) throw new Error('Photo query is required');
    const url = `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&image_type=photo&per_page=20&safesearch=true&min_width=1024&min_height=1024&order=popular`;
    const data = await search(url);
    const hits = (data?.hits || []).filter((h) => h.largeImageURL);
    if (!hits.length) throw new Error(`No Pixabay photo for "${q}"`);
    const hit = hits[Math.floor(random() * Math.min(hits.length, 10))];
    const raw = await download(hit.largeImageURL);
    const buffer = await sharp(raw).resize(size, size, { fit: 'cover', position: 'attention' }).jpeg({ quality: 85 }).toBuffer();
    return { buffer, pixabayId: hit.id, photographer: hit.user || null, pageUrl: hit.pageURL || null };
}
