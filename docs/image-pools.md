# Image game pools (built 2026-12-23)

Checked, pre-built puzzles for the image games, served before the stored/live path. Code: `web/backend/services/imagePools.js`.
Data: `web/backend/data/imagePools/<type>.json`. Pictures: `web/backend/data/imagePools/images/<type>/` (served by the backend at
`https://puzzleverseai.com/pool-images/...`). Build scripts: `web/backend/scripts/imagePools/`.

| Game | Items | How checked |
|------|-------|-------------|
| Real or AI (`realorai`) | 65 pairs (36 easy, 22 medium, 7 hard), 35 distinct real photos | Every stored pair viewed blind (guess which is real), then compared with the key. Dropped: 4 pairs whose "real" side was a render or composite, 1 with no visible tell. Both images cut to the same 3:2 frame and re-encoded the same way (the stored AI images were 3 MB squares, the photos 200 KB landscapes). `answer.correctAnswer` names the REAL image ("Which one is the real photo?", as in Android 210). |
| Image Questions (`imagequestion`) | 384 scenes (152 easy, 138 medium, 94 hard), 2-3 questions each | Drawn vector scenes; every answer is computed from the drawing. All 420 generated scenes were viewed on contact sheets; 36 removed (5 flagged, plus every orange apple in an apple question and every yellow/orange sail question). |

## Serving

- Routes: `GET /fetch-next-puzzle-ios/:type`, `GET /api/daily-puzzle-cache/todays-puzzles/:type`, `POST /batch-fetch-puzzles`.
- Signed-in player: their own shuffled order; position kept in Supabase `puzzle_progress` (`puzzle_type = pool:<type>`), so no
  repeats until the pool is used up, then the old path. Real or AI uses one pool across levels (easy first; a pair that reuses a
  photo only after every photo's first pair). Guests: random items (no identity to track).
- Each pick logs `{"evt":"image_pool","result":"pool_hit"|"live_fallback",...}`. Counts since the machine started:
  `GET /api/image-pools`.
- Changing a pool's item list changes its version, which restarts every player's position in that pool.

## App changes needed (not made; Android 210 untouched)

- Find Object: taps are measured against the whole image box, but the picture is drawn with `ContentScale.Fit` inside it, so on
  any screen whose box shape differs from the picture the tap percentages are off. The very large tolerances (15-25% plus a 3x3
  grid neighbourhood) hide this but also accept wrong taps. A pool with exact coordinates is pointless until taps are mapped to
  the drawn image rectangle. Same check needed for Find It (waldo) and Find Differences.
- Real or AI 209 and older: the question asks for the AI image but scoring wants the real one (fixed in 210). The pool keeps the
  210 meaning.

## Not done, and what it would take

- More Real or AI pairs need new AI images (paid). For 300 pairs: about 235 new pairs, about 270 images allowing for QA drops.
  At the current settings (`gpt-image-1-mini`, quality medium, 1024x1024) that is roughly $3; with `gpt-image-1` medium roughly
  $11 (OpenAI list prices; check before spending). Real photos come from Pixabay (free key on Fly).
- Stored Image Match items link to `pixabay.com/get/...` URLs, which expire, so their pictures break. Stored Odd One Out items
  include at least one false fact ("Cactus is not a succulent plant"). Both games are hidden or barely played; not pooled yet.
