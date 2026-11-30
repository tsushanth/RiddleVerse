# Update-nudge email: operator notes

Everything is off unless `UPDATE_NUDGE_ENABLED=true`. Nothing sends on deploy; a send is the `send` command below.

## Settings

| Setting | Meaning |
| --- | --- |
| `UPDATE_NUDGE_ENABLED` | Mounts the unsubscribe, click and webhook routes and allows `send`. |
| `UPDATE_NUDGE_SECRET` | 32+ characters. Hashes addresses and signs links. |
| `UPDATE_NUDGE_KEY_ID` | Name of the current secret (1 to 8 lower-case letters or digits, default `k1`). |
| `UPDATE_NUDGE_PREVIOUS_SECRETS` | `id:secret,id:secret` for earlier secrets (see Rotation). |
| `UPDATE_NUDGE_FROM` | Must be exactly the approved sender. |
| `UPDATE_NUDGE_REPLY_TO` | Optional; only the sender address is accepted. |
| `UPDATE_NUDGE_POSTAL_ADDRESS` | Must be exactly the approved company address. |
| `UPDATE_NUDGE_PUBLIC_BASE` | https on the company host. |
| `UPDATE_NUDGE_RESEND_API_KEY`, `UPDATE_NUDGE_WEBHOOK_SECRET` | Both required to send. |
| `UPDATE_NUDGE_APPROVED_FINGERPRINT` | Fingerprint of the approved wording (`fingerprint` command). |
| `UPDATE_NUDGE_FALLBACK_FILE` | Append-only file for mails the ledger could not record (default `./update-nudge-unconfirmed.jsonl`). Keep it on durable storage. |
| `UPDATE_NUDGE_DELIVERY_WAIT_HOURS`, `UPDATE_NUDGE_MIN_DELIVERED_SHARE` | How long to wait for delivery events and what share must have arrived. Can only be made stricter than the defaults (24 h, 50 percent). |
| `UPDATE_NUDGE_MAX_BOUNCE_RATE`, `UPDATE_NUDGE_HOLDOUT_PERCENT` | Can only be made stricter than the defaults (2 percent, 10 percent). |
| `UPDATE_NUDGE_PROVIDER_RPS` | Defaults to 2 requests a second (the provider's default limit). A higher value is used only when `UPDATE_NUDGE_PROVIDER_LIMIT_NOTE` says where the higher limit is documented. |

## Order of a campaign

1. `fingerprint`, `preview`, owner approval of the wording, then set `UPDATE_NUDGE_APPROVED_FINGERPRINT`.
2. Apply the migration, deploy with the flag on, then `webhook-selftest` (posts a signed test event to the public webhook; no mail). The first send is refused until a verified webhook event is on record.
3. `dry-run` (counts only; also reports key problems).
4. `send --wave 1 --size 100 --confirm <fingerprint>`.
5. Look at `report`. A later wave needs the previous one to be complete (it ran to its end), to be at least 24 hours old, to have no complaint, a bounce rate under 2 percent of delivered plus bounced, delivery events for at least half of its mails, and to have taken at least half of its cap (50, 250, 1,000 mails for waves 1, 2, 3) unless the audience ran out.

The ramp is enforced in code: wave 1 at most 100, wave 2 at most 500, wave 3 at most 2,000, every later wave at most 5,000. A bigger `--size` is cut to the cap.

Webhook events that match no mail in the ledger yet are kept waiting for it: delivered events for 7 days, bounce and complaint events for 60 days, then deleted. A campaign that stays halted for more than 60 days can therefore lose a complaint or bounce that arrived before its mail was recorded; reconcile such a campaign within 60 days.

## A wave that stopped part-way

Repeating the same `send` for a wave that already has rows in the ledger answers `wave_already_ran`, and the next wave answers `previous_wave_incomplete`. What happens next depends on why the wave stopped (the `stopped` field of the send output):

| Why it stopped | Campaign state | Way on |
| --- | --- | --- |
| `state_unreadable` (the campaign state could not be read 4 times in a row, see Stopping) | still `active`, nothing written | When the database answers again, run the same send with `--resume`. |
| `killed` through `UPDATE_NUDGE_KILL` | still `active` | Unset the variable and run the same send with `--resume`. |
| `ledger_unconfirmed` | `halted` | `reconcile`. It re-opens the campaign and closes the interrupted wave as partial: the wave is then complete and cannot be resumed, and if it holds less than half of its cap the next wave answers `previous_wave_too_small`. |
| `complaint`, `bounce_rate`, `send_errors`, `content_invalid`, `provider_auth`, `provider_rejected`, `provider_no_id`, `ledger_unavailable` | `halted` | Not lifted by `reconcile`, and `--resume` is refused while the campaign is halted. Find the cause first; only then set `state='active'` and `halted_reason=null` on the campaign row by hand and finish the wave with `--resume` (without `--resume` the wave stays `wave_already_ran`). |
| the `kill` command | `killed` | Final. |

`send --wave N --size M --resume --confirm <fingerprint>` finishes wave N. It draws only people who are not yet in the ledger (nobody is mailed twice, nobody held out is mailed), counts the mails already in that wave towards the cap and towards `--size`, and applies every gate of a normal send (wave N-1 must still be complete, settled, clean and confirmed by events). It answers `nothing_to_resume` (the wave has no rows), `wave_already_ran` (the wave is complete), `wave_unsettled` (a row is still `sending`: run `reconcile --abandon-sending` first), `wave_not_latest`, `wave_already_full` (the wave already holds `--size` people), `halted` or `killed`. Without `--resume` nothing changes.

A wave that is complete cannot be topped up, even if it is small. The way out is a new campaign id (`UPDATE_NUDGE_CAMPAIGN`): the 30-day and permanent exclusions carry over, and the ramp starts again at wave 1.

## When a mail was accepted but the ledger could not record it

The run stops, the campaign is halted (`ledger_unconfirmed`), and the provider message id is appended to the fallback file (the process log carries only a hash of it). No further send is possible in that campaign while the file has an unreconciled entry. Once the database is reachable:

    node scripts/updateNudge.mjs reconcile

It writes each entry to the ledger, closes it, applies webhook events that were waiting for the id, and re-opens the campaign only if it was halted for this reason and nothing is left unsettled. Rows still in `sending` (a crash between the ledger row and the mail) cannot be resolved automatically: `reconcile --abandon-sending` records them as `failed` with `unknown_outcome` (they still count as contacted for 30 days).

## Stopping

`kill` marks the campaign killed in the database; it needs no secret and fails with a message if no campaign row exists. A running send checks `UPDATE_NUDGE_KILL` and reads the campaign state from the database before every mail, so a kill or a halt (for example a complaint) is seen before the next mail goes out. A mail already handed to the provider cannot be recalled; a kill that lands after the read and before the send lets that one mail out, never a second. Complaints seen through the webhook halt the campaign the same way. A complaint that is only on a ledger row (the webhook's halt write failed) is seen at the next batch start (20 mails by default, at most 100).

If the campaign state cannot be read, the read is tried 4 times with pauses of 0.25, 1 and 3.5 seconds (4.75 seconds in all, plus the time each request takes). If every try fails the run stops with `stopped: state_unreadable`: nothing more is sent, the campaign is NOT halted and its row is not written, and the wave is finished later with `send --resume` (see "A wave that stopped part-way"). This costs nothing on a healthy database: the read is the same single select per mail as before and the pauses happen only after a failure.

A row that is missing, or has no usable state, is different: the database answered but what it said makes no sense, so the run halts the campaign with `ledger_unavailable` (and writes a fallback entry if even that halt cannot be recorded). That is not lifted by `reconcile`; someone has to look at the campaign row first.

## Rotating UPDATE_NUDGE_SECRET

Never replace the secret in place. Rotation keeps suppression, the 30-day window and old links working:

1. Choose a new key id, for example `k2`. Set `UPDATE_NUDGE_SECRET` to the new secret, `UPDATE_NUDGE_KEY_ID=k2`, and `UPDATE_NUDGE_PREVIOUS_SECRETS=k1:<old secret>`.
2. Deploy. New mail and new links use `k2`; unsubscribe and click links already mailed (signed with `k1`) still verify, and hashes stored under `k1` still match.
3. Run `rotate`. It re-hashes stored suppressions and ledger rows under `k2` using the addresses in the push-token tables, and prints counts. Rows whose address is no longer in those tables stay under `k1` and are reported as `unmatched`.
4. Keep the old secret in `UPDATE_NUDGE_PREVIOUS_SECRETS` for as long as old mail can still be clicked (unsubscribe links do not expire) or `unmatched` is above zero.

A send is refused when the same key id is used with a different secret, or when stored rows carry a key id that is not in the list.
