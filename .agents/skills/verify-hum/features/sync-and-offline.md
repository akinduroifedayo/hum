# Sync and offline

Phones queue changes locally and upload them on reconnect. A second client can verify exactly what reached Hum.

## Sub-features

Cache site records, save without signal, retain queued work across app restarts and reconcile it with the server after reconnect.

## How to get to it (user POV)

iPhone and Pixel: Priya opens the [motor](assets.md) on the Assets tab. The sync pill describes the device's current progress. Use a signed-in web browser at the same D02 site as the independent observer.

## Driving it with the native controls and browser

Preconditions: first sign in online and wait for the motor, its current Model and a Synced pill. Use a disposable phone and a way to cut only its connection to the Hum server while keeping the installed app launchable.

1. Disconnect the phone. Change the motor's Model to `Verification offline` and save. Capture the local value and outstanding sync state. Reopen the app while still disconnected. Verify the same local Model persists. From web, verify the server still has the original value.
2. Reconnect, foreground Hum and wait for Synced. Reopen the record from web and confirm the new Model. Check [the asset audit receipt](assets.md) for a single matching edit. Restore the original value and verify both clients converge.

### After a restore

Needs two PostgreSQL clusters: transaction IDs belong to a cluster, so a restore inside one server can't show every fault. Use disposable ones. Hum gets a new sync identity in both ways to restore:

- **A full export at first run.** Sync a phone with the original, [make an export](full-export.md), then restore it in a new, empty Hum (README, *Restore from an export at first run*). Only the Admin who restores has a password. Everyone else needs a reset link from `People & roles`.
- **A database copy.** Follow the README's *Restore into a new instance*. Passwords stay.

1. Before the export or copy, queue two edits on the phone with no signal and leave them there: one to a value the restored Hum has already, one to another value. Take a photo too.
2. Point the phone's address at the restored Hum and foreground the app. It asks the person to sign in again, and says that Hum was restored. Every call with the old session answers 401 `session_ended` with `restored: true`.
3. Sign in as the same person. The phone keeps its device ID, its queue and its photo. It downloads every site from the start before its first `POST /api/sync/push` or media call. Lose the signal between two pages and reopen the app: it goes on with the next page.
4. Once the queue is empty, the edit with another value is one open conflict and Hum's value stands. The edit with the same value made none. The photo opens from web.
5. Sync twice more with nothing changed. Each answer's `pages[].rows` is empty. Rows that come back on every sync after a database copy mean the new sync identity was set before the migrations: `SELECT base_seq FROM sync_epoch` shows 0.
6. Change the motor's Model from web and sync. The phone gets that change, and the next sync is empty again.

Repeat with a phone from before the app recorded the install on each queued change. Try both a push before the first pull and a push after a full redownload. Include a fresh edit on that old app, an unanswered photo and an edit whose version number was reused. After sign-in the whole push gets 409 `phone_update_required` if even one untagged change has no receipt for that person and device. A batch of their existing receipts still replays. On an install that never had a restore, the old app still syncs.

The old app shows its usual sync failure and queued count. Restart offline and check the original files and queue. Update in place and sign in as the same person. Each inherited change without an install sends `queued_install: null`, even with a current cursor. Check conflicts and refusals before trying a fresh edit against the downloaded copy. That edit sends the pull's `install_id` as `queued_install` and syncs normally. See `apps/server/test/phone-update-1487.test.ts` and the move cases in `import-refresh-undo-1506.test.ts`.

A pull with an old cursor answers 400 `cursor_refused` only when the phone sends no identity Hum can compare. That is an older app on a database copy, or an app updated since its last sync: its first pull after the sign-in is refused, and it downloads every site then.

A phone that calls the new Hum before the export is back gets 401 `signed_out`, as from any Hum without an organisation. The app shows `Sign in to <Organisation>`, never first run, and doesn't say that Hum was restored. No one can sign in until the restore is done. The phone keeps its queue, photos, document notes and device ID, and makes no more calls, also after a restart. After the restore, step 3 is the same.

`apps/server/test/restore-first-run-phones.test.ts` runs all of this but the web readback against a real export and both processes, with a second restore too. `apps/server/test/restore-copied-documents.test.ts` covers a PM's documents and a queued note. `apps/server/test/sync-restored-1487.test.ts` covers each kind of reader after a new identity, with photos and a write that commits late. `apps/server/test/sync-restored-values-1487.test.ts` has the table of which edits become conflicts.

## Gotchas

A development pill preview changes presentation only. A real disconnect must keep the phone's queued edit off the server until reconnect. Check that the normal app bundle can start offline before attempting restart proof. Web asset edits need a connection.
