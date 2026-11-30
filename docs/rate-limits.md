# Durable rate limits and client address

Code: `web/backend/services/clientAddress.js`, `services/durableLimits.js`, used by `middleware/generateRiddleGuard.js` and
`middleware/gameCreationGuard.js`. Migration (not applied): `web/backend/supabase/migrations/20261130140000_rate_counters.sql`
(rollback file beside it). Read-only report: `web/backend/supabase/rate-limits-report.sql`.

Nothing here reads or writes Firestore. The counters are in Supabase Postgres.

## What changed

- The per-machine in-memory limiters stay as the first layer. A second layer keeps the same hourly limits and the daily cap or USD budget
  in Postgres (`rv_rate_take`, one atomic statement), so a restart, a machine that stopped when idle, or a second machine does not give out
  a fresh allowance. Paid actions only (`/generate-riddle`, the spend-bearing `/api/game-creation` routes); telemetry ingest stays in memory.
- The limiter address is the player's, not the proxy's. `Fly-Client-IP` is set by Fly's proxy. Behind Cloudflare it is an edge address, and the
  player is `CF-Connecting-IP`, which is believed only when `Fly-Client-IP` is inside Cloudflare's published ranges (a direct `*.fly.dev` call can
  send any `CF-Connecting-IP`). `X-Forwarded-For` is never read. IPv6 is bucketed by /64. Applied to: generate-riddle, game creation and write
  limits, telemetry ingest, FCM token registration, page hits, coin purchase, subscription purchase and share mail.
- Stored keys are a keyed hash (`RATE_KEY_SECRET`, optional), not an address or uid, and rows are purged after 72 hours.

## Flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `RATE_STORE_MODE` | report | `off`; `report` (log `[RateStore] would refuse`, let the request through, store errors fail open); `enforce` (429 on refusal, 503 when the store cannot be read: paid actions fail closed) |
| `LLM_SPEND_DISABLED` | unset | `1` refuses every paid action behind these guards with 503, in any mode, without the store |
| `CLIENT_IP_SOURCE` | trusted | `legacy` restores `req.ip` |
| `RATE_KEY_SECRET` | built-in label | optional Fly secret (add only) to key the hash |

Existing limits keep their variables (`GENERATE_RIDDLE_*`, `GAME_CREATION_*`).

## Order

1. Apply the migration (a later, explicit step). Until then report mode logs a store error per paid request and lets it through.
2. Deploy with defaults. Read `[RateStore] would refuse` lines and `rate-limits-report.sql`.
3. Set `RATE_STORE_MODE=enforce`.

## Notes

- `req.ip` with `trust proxy 1` is not client-controlled through `X-Forwarded-For` (only the last hop is trusted), but behind Cloudflare it is
  a shared edge address. That is the issue the address change fixes.
- The same total is counted twice (memory and Postgres), so the stricter one wins; a refusal by the durable layer does not record in memory.
- A single request that passes the hourly layers and is then refused by the global layer has already used its per-user and per-address count.
- Not changed: the express-rate-limit instances in `config/middleware.js` that key on the default address, `services/trafficClass.js`
  (labels telemetry, prefers `CF-Connecting-IP`), the in-memory `/api/llm` limiter keyed on user id.
