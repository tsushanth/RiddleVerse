# Image game pools (built 2026-12-23)

Checked, pre-built puzzles for the image games, served before the stored/live path. Code: `web/backend/services/imagePools.js`.
Data: `web/backend/data/imagePools/<type>.json`. Pictures: `web/backend/data/imagePools/images/<type>/` (served by the backend at
`https://puzzleverseai.com/pool-images/...`). Build scripts: `web/backend/scripts/imagePools/`.

| Game | Items | How checked |
|------|-------|-------------|
| Real or AI (`realorai`) | 65 pairs (36 easy, 22 medium, 7 hard), 35 distinct real photos | Every stored pair viewed blind (guess which is real), then compared with the key. Dropped: 4 pairs whose "real" side was a render or composite, 1 with no visible tell. Both images cut to the same 3:2 frame and re-encoded the same way (the stored AI images were 3 MB squares, the photos 200 KB landscapes). `answer.correctAnswer` names the REAL image ("Which one is the real photo?", as in Android 210). |
| Image Questions (`imagequestion`) | 384 scenes (152 easy, 138 medium, 94 hard), 2-3 questions each | Drawn vector scenes; every answer is computed from the drawing. All 420 generated scenes were viewed on contact sheets; 36 removed (5 flagged, plus every orange apple in an apple question and every yellow/orange sail question). |
| Image Match (`imagematch`, added 12-23 round 2) | 100 photos (69 easy, 31 medium), 1-3 questions each (71 have 3) | All 268 distinct photo+question sets in the stored rows were viewed with their questions. 37 photos rejected (unclear or off-topic). About 623 questions kept, 2 fixed, 168 dropped: invented "built in" dates, wrong places (a Vespa "built in Rome"), loose claims (bagpipes "from Scotland"), two correct options, placeholder options. One item per photo, questions de-duplicated. Photos copied from Pixabay into the pool (max 1024 px); photographer kept in `primaryImage.photographer`. |
| Odd One Out (`oddoneout`, added 12-23 round 2) | 114 items (92 easy, 19 medium, 3 hard) | All 275 stored rows checked: pictures viewed against their labels, the stated fact and the answer. 73 kept as is, 42 explanations fixed, 161 dropped (false facts such as "Cactus is not a succulent plant", more than one odd item, wrong or unclear pictures, one alcohol theme). Pictures stay on their Supabase URLs (permanent). |

## Serving

- Routes: `GET /fetch-next-puzzle-ios/:type`, `GET /api/daily-puzzle-cache/todays-puzzles/:type`, `POST /batch-fetch-puzzles`.
- Web index routes `GET /api/puzzle-pool/:type/:difficulty(/:index)` answer from the pool for these types (`source: image_pool`).
- Signed-in player: their own shuffled order; position kept in Supabase `puzzle_progress` (`puzzle_type = pool:<type>`), so no
  repeats until the pool is used up. Then Image Questions goes to the old path; Real or AI, Image Match and Odd One Out start a
  new round in a new order (`pool_repeat`), because their stored rows are unchecked. Real or AI uses one pool across levels (easy first; a pair that reuses a
  photo only after every photo's first pair). Guests: random items (no identity to track).
- Each pick logs `{"evt":"image_pool","result":"pool_hit"|"live_fallback",...}`. Counts since the machine started:
  `GET /api/image-pools`.
- Changing a pool's item list changes its version, which restarts every player's position in that pool.

## App changes

- Tap mapping in Find Object, Find It and Find Differences (taps measured against the image box, not the letterboxed picture):
  fixed in Android PR #383, for release 211 (not in 210). Needs a phone check of Find Differences zoomed in.
- Real or AI 209 and older: the question asks for the AI image but scoring wants the real one (fixed in 210). The pool keeps the
  210 meaning.
- Correction: the Android Image Match screen reads `primaryImage.url`, a permanent Supabase copy, so its pictures were not
  broken in the app. Only the `pixabay.com/get/...` links elsewhere in the rows expire. The pool copies the photos anyway.

## Not done: more Real or AI pairs (blocked on OpenAI credits)

- Goal: about 300 pairs (about 270 new AI images matched to free Pixabay photos), cap $5.
- `gpt-image-1-mini` (the backend default) was shut down on 2026-12-01 and `gpt-image-1` on 2026-10-23. The nearest current
  model, `gpt-image-2.5-flare` at medium quality, lists at $0.01029 per 1536x1024 image, so 270 images is about $2.80.
- The first test call returned 429 "You have no credits remaining". Spend so far: $0.
- Backend default since PR (12-23 follow-up): `OPENAI_IMAGE_MODEL` defaults to `gpt-image-2.5-flare` (`web/backend/utils/openaiImage.js`;
  OpenAI's deprecation page lists `gpt-image-2.6-flare`/`-sunburst` as the replacement, set the env var to use one). While the
  account has no credits, the first 429 `insufficient_quota` opens a 15 min breaker (`OPENAI_IMAGE_CREDIT_COOLDOWN_MS`): image calls
  fail at once and callers fall back. Players are not affected: serving reads only the pools and stored rows. Custom jigsaw
  puzzles use a Pixabay photo; an empty daily cache serves a stored row instead of "being generated".
- The job is ready to run on the Fly machine once credits are added: `web/backend/scripts/imagePools/realorai_ai_job.mjs` with
  `realorai_subjects.json` (275 subjects). It searches Pixabay, generates the image, stops at the cap and can resume; keys come
  from the machine env and are never written out. Its output still needs the blind check and a build into `realorai.json`.
