# #1487 web restore: report

- Code: `claude/1487-restore-first-run-web` at `b9eb1fda8dc0a7b06dbfe2b93299fafbf1dafa10`, on base `28ebf03d6aa76417cf0670264dd6997416576d94`. Only `apps/web` and `packages/i18n` files differ from the base.
- Real server used for the proof: `7f733677c3c4ada552be66becae77f312e5f9cc4`, in a local throwaway merge that was never pushed.
- Captures: `desktop/` is 1280x900 and `narrow/` is 390x844, both at 2x, with invented data. 01 to 25 are stubbed; 26 to 35 are from the real server.

## Checks at b9eb1fda

| Check | Result |
| --- | --- |
| `pnpm lint` | Pass |
| `pnpm typecheck` | Pass |
| `pnpm --filter @hum/web test` | 4,996 pass, 0 fail |
| Web `vite build` | Pass |
| `check.mjs --touches 28ebf03` | No covered code changed |
| `pnpm test:changed` | Exit 1: 18 server tests fail, every other package and proof passes |

### The 18 failures

All say `PostgreSQL binaries (initdb, pg_ctl) not found`. These files start their own cluster, and `findPostgresBin()` doesn't look in `/usr/lib/postgresql/16/bin`, where this container has the tools. The three files fail with the same error on 28ebf03. Run as the `postgres` user with `HUM_PG_BIN=/usr/lib/postgresql/16/bin`, all 19 of their tests pass at b9eb1fda.

- `apps/server/test/restore-load.test.ts`
  - the self-host login can read but cannot forge a restore marker
  - owner restore › hands the same app connection a quiet restore, including a named statement
  - owner restore › stages a genuine pre-change-sources schema, then applies the remaining migrations
  - owner restore › rechecks a stale preview for ended, deleted, invited, guest and site-only people
  - owner restore › rejects malformed shift rotations, asset fields and mismatched report owners
  - owner restore › preserves the README schema ACL
  - owner restore › keeps waiting app writers out of every holding table
  - owner restore › refuses non-owner, invalid credentials, nested transactions, grant drift and foreign objects
  - owner restore › a row under every public table name independently prevents staging
  - owner restore › serializes setup, migration and a competing loader during handoff
  - owner restore › setup first leaves a nonempty installation
  - owner restore › rolls back on a late refusal, changed source, consumer error, hook drift or abort, then retries
  - owner restore › survives a killed backend and resolves a lost COMMIT response on a fresh connection
  - owner restore › rejects checksummed hostile rows without disclosing data
- `apps/server/test/restore-states.test.ts`
  - settlement only changes pending work and active credentials
- `apps/server/test/restore-upload-load.test.ts`
  - restoring an uploaded export › reads the claimed file while the restore runs, keeps the app answering, and leaves no part
  - restoring an uploaded export › restores an older export, made before there were uploads
  - restoring an uploaded export › keeps the file through every way a restore can stop, and restores it in the end

## What changed in the last pass

- **A. Recheck, 0 of 0.** `Restoring an export` and `Checking the files` in both browsers. Polling has no limit.
- **B. Finishing.** Full bar, green rows and `Everything is copied. Finishing the restore`. No time is shown or invented.
- **C. Order of the kinds.** Real. Tables come back by name, so the audit trail was in while people still waited, and its row read `Next`. Each row now goes by its own counts. A kind reads as under way only once it has begun.
- **D. `Try again`** asks for progress first, and follows a restore that is going on or complete. Otherwise it goes back to step 3, or checks the kept file again after a reload.
- **E. 503 at confirm.** Already right; now proved on the real server.
- **Found by the real run.** After a proxy's 504, the sheet said `Waiting for the connection` until the second check was over. It now asks the server something short first, then says `Checking the files`.

The pass before (d7c174ee1): only `complete` opens Full export; a silent claim when Hum opens; the title takes focus only when its control is gone; the next file waits for a stop on its way; the server's password problem is shown; a busy part (429) is retried. A part sent again to compare files is also compared after a lost answer.

## Browser cases, all passed at 1280 and 390, two separate contexts

**Real server** (`createRestoreSetup`, `createRestoreJobs`, `createRestoreRunner`, PostgreSQL 16). Waits were added at the file read, the room check, the inserts and COMMIT, to hold each stage long enough to look at.

1. A long check, with a 504 on the first ask and one more ask. The front server made the 504; the check behind it was real.
2. No runner: 503 twice, step 3 and the password kept, nothing ordered.
3. Queued: 0 of 0 in both browsers. A plain holder of the runner's lock kept the order queued.
4. Runner away: stopped here, and the choice in the other browser.
5. `Try again` with the password in memory: the same order, no second one.
6. Copying, then the runner aborted: stopped, and the file kept.
7. `Try again`, then Restore: one new order.
8. Reload while stopped, then `Try again`: the same order, no check and no second order.
9. Finishing at 100% in both browsers.
10. The starter is signed in on Full export. The other browser gets sign-in, and signs in with the new password.
11. The other browser saw no company name at any stage. No file name, password or token was kept, and there were no page errors.

**Stubbed routes:** Start fresh, keyboard choice, no room, Stop, lost part answer, disconnect, SHA-256 of the stored bytes, Back, a missing Admin, offline and 503 at confirm, double press, reload while restoring, stopped (`no_room`, `interrupted`), each refusal of `/check` (changed, missing, newer, not Hum, already set up), resume after a reload, a delayed stop, a 429 part, both password problems, `idle` after confirm, `complete` on opening, focus after Stop, Change and the check, and the scroll position over two polls at a height of 420.

**Not run:** a multi-GB file, Safari, Firefox, dark theme, 200% text, a screen reader. Not seen in a browser: file gone or unreadable, `limit`, an Admin who can't be chosen, unknown room, newer without versions.

## Contract notes

- `/check` gives no count while it runs, so the line is `Checking the files`.
- `/check` is asked again after a lost answer. The real server joins the ask to the check under way.
- `/finish` sends no `device_id`. The server makes one.
- A signed-out visit asks for progress once. While it says `complete`, that visit also asks `/finish` once, and a refusal shows sign-in.
- A busy part shows `Waiting for the connection`, as a lost one does.
- `remaining_seconds` is still read if a server sends it. This one never does.
- The counts while restoring are of stored records, and Full export counts items. In the sample, assets read 35, then 1.

## Open decisions

1. While the runner is only away, the page says `The server restarted. Hum took everything out again`. The order may in fact go on by itself. Is other wording wanted?
2. 503 with no runner shows the general `Hum’s server didn’t answer`. Is a sentence about the restore process wanted?
3. A kind with nothing in it shows a green check and 0 from the start.
4. `DESIGN.md` still describes one kind under way at a time and `About 25 minutes left`. It has no words for the recheck or for finishing. It wasn't edited here.
