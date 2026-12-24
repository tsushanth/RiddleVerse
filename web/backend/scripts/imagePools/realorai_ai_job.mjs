// Runs ON the Fly machine. Reads PIXABAY_API_KEY / OPENAI_API_KEY from the process env (never printed or written).
// usage: node realorai_ai_job.mjs <subjects.json> <outdir> <capUSD> <maxImages> [model]
// For each subject: one Pixabay photo (free) + one AI image (paid). Resumable: skips subjects already done.
// Spend is computed from the API's reported usage tokens and written to <outdir>/spend.json; stops at the cap.
import fs from 'node:fs';
import path from 'node:path';

const [subjectsFile, outDir, capArg, maxArg, modelArg] = process.argv.slice(2);
const CAP = Number(capArg), MAX = Number(maxArg), MODEL = modelArg || 'gpt-image-2.5-flare';
const PRICE = { textIn: 5 / 1e6, imageOut: 30 / 1e6, imageIn: 8 / 1e6 };  // OpenAI list prices, GPT-Image-2.5 family
const PIX = process.env.PIXABAY_API_KEY, OAI = process.env.OPENAI_API_KEY;
if (!PIX || !OAI) { console.log('missing key(s)'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const subjects = JSON.parse(fs.readFileSync(subjectsFile, 'utf8'));
const spendFile = path.join(outDir, 'spend.json'), metaFile = path.join(outDir, 'meta.jsonl');
const spend = fs.existsSync(spendFile) ? JSON.parse(fs.readFileSync(spendFile, 'utf8')) : { usd: 0, images: 0, failures: 0, calls: 0 };
const done = new Set(fs.existsSync(metaFile) ? fs.readFileSync(metaFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).idx) : []);
const usedPix = new Set(fs.existsSync(metaFile) ? fs.readFileSync(metaFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).pixabayId) : []);
const BAD = /\b(ai generated|ai-generated|generated|artificial intelligence|render|3d|illustration|digital art|composite|fantasy|manipulation|cgi|drawing|painting|cartoon|anime|surreal)\b/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = () => fs.writeFileSync(spendFile, JSON.stringify(spend));

async function pixabay(q) {
    const u = `https://pixabay.com/api/?key=${PIX}&q=${encodeURIComponent(q)}&image_type=photo&per_page=30&safesearch=true&min_width=1200&min_height=800&orientation=horizontal&order=popular`;
    const r = await fetch(u); if (!r.ok) throw new Error(`pixabay ${r.status}`);
    const j = await r.json();
    return (j.hits || []).find((h) => !usedPix.has(h.id) && !BAD.test(h.tags) && h.imageWidth >= h.imageHeight);
}

async function generate(prompt) {
    const r = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST', headers: { Authorization: `Bearer ${OAI}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, prompt, size: '1536x1024', quality: 'medium', n: 1 }),
    });
    spend.calls += 1;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`openai ${r.status}: ${(j.error && j.error.message || '').slice(0, 200)}`);
    const u = j.usage || {};
    const textIn = u.input_tokens_details?.text_tokens ?? u.input_tokens ?? 0;
    const out = u.output_tokens ?? 0;
    // no usage reported: count the list price of a 1024x1024 medium image (higher than 1536x1024), so the cap stays safe
    const cost = out ? textIn * PRICE.textIn + out * PRICE.imageOut : 0.0135;
    return { b64: j.data[0].b64_json, cost, usage: u };
}

let processed = 0;
for (let idx = 0; idx < subjects.length; idx++) {
    if (done.has(idx)) continue;
    if (spend.images >= MAX) { console.log('max images reached'); break; }
    if (spend.usd + 0.02 > CAP) { console.log(`cap reached: $${spend.usd.toFixed(4)}`); break; }
    const s = subjects[idx];
    try {
        const hit = await pixabay(s.query);
        await sleep(800);                                   // Pixabay: 100 requests a minute
        if (!hit) { console.log(idx, 'no photo', s.subject); continue; }
        const photo = Buffer.from(await (await fetch(hit.largeImageURL)).arrayBuffer());
        const tags = hit.tags.split(',').map((t) => t.trim()).slice(0, 5).join(', ');
        const prompt = `A realistic, natural photograph of ${s.subject} (${tags}). Landscape framing, natural light, ` +
            'ordinary camera, true-to-life colours and textures, no text, no watermark, no borders.';
        const g = await generate(prompt);
        spend.usd += g.cost; spend.images += 1; save();
        fs.writeFileSync(path.join(outDir, `${idx}_real.jpg`), photo);
        fs.writeFileSync(path.join(outDir, `${idx}_ai.png`), Buffer.from(g.b64, 'base64'));
        usedPix.add(hit.id);
        fs.appendFileSync(metaFile, JSON.stringify({ idx, subject: s.subject, category: s.category, pixabayId: hit.id, pageURL: hit.pageURL,
            photographer: hit.user, tags: hit.tags, prompt, model: MODEL, costUSD: g.cost, usage: g.usage }) + '\n');
        processed += 1;
        console.log(idx, 'ok', s.subject, `$${g.cost.toFixed(5)}`, `total $${spend.usd.toFixed(4)}`);
    } catch (e) {
        spend.failures += 1; save();
        console.log(idx, 'fail', s.subject, e.message);
        if (/openai 4(01|03|29)|billing|quota/i.test(e.message)) { await sleep(5000); if (spend.failures > 10) break; }
    }
}
save();
console.log('DONE', JSON.stringify(spend), 'processed', processed);
