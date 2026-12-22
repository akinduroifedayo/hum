# Milestone 2 journey (#179 work check)

The whole milestone 2 journey in one sitting, on one disposable install of Northfield Foods, site **Dallas Plant 02 (D02)**. All data is synthetic. The [stage scripts](m2-journey/) drive the web part in the embedded browser (one `run_script` call each, under 200 steps and 60 seconds). They end in a top-level `return`, so they are script bodies, not modules, and Biome skips them. Phone-only parts are listed at the end.

## Start

1. Start the launcher with `HUM_FIXTURE=demo` and `HUM_DEV_FAKE_AI=1` in its environment. `pnpm dev:fixture` runs [dev-fixture-demo.mjs](../../../../scripts/dev-fixture-demo.mjs) after the base fixture. It adds:
   - the checklist template `Motor bearing check` (lock out and tag, Pass/Fail, required; bearing temperature after a 5 minute run, 20 to 80 °C, required; a note about the bearing or shaft);
   - the PDF `M-304 bearing replacement` on `Drive Motor M-304`, uploaded, verified and kept on phones;
   - the contractor's own job `M-304 coupling guard refit`, Scheduled on the next weekday's Day shift for Crew A, for the planner to invite the guest to.
2. The fixture prints `Demo at D02: … opens /q/<token> on the web app.` Copy that token. Web origin, API and database come from `run.json`.
3. Rerunning the demo step is safe: it keeps one template, one document and one guest job, and finishes a document upload that an earlier run left half done.

The stage scripts start with `const WEB = "http://127.0.0.1:<web port>"`. Set the port, and `TOKEN`, `SENT_AT` or `INVITE` where a script asks for them.

| Account | Role at D02 | Does |
| --- | --- | --- |
| no account | anyone with the QR label | reports the problem |
| priya.nair@example.test | Planner | triages, plans, adds the checklist, invites the guest to their own job |
| dana.reyes@example.test | Technician, lead | starts, records downtime, runs the checklist, closes out |
| kofi.mensah@example.test | Contractor guest (made in stage 4) | works and closes their own job: start, timer, comment, photo, typed close-out |
| sam.kim@example.test | Supervisor | closes both work orders |

The password is `password` in [dev-fixture.mjs](../../../../scripts/dev-fixture.mjs); the launcher redacts it from the fixture log. The guest sets their own (stage 6 uses `sample guest password 179 demo`).

## Stages

| # | Script | Who, where | Pass when | Timing target |
| --- | --- | --- | --- | --- |
| 1 | [01-planner-watch.js](m2-journey/01-planner-watch.js) | Priya, tab A | Requests is open, without the new problem yet; a page watcher notes when it first shows | |
| 2 | [02-qr-report.js](m2-journey/02-qr-report.js) | No account, tab B at `http://localhost:<web port>/q/<token>` (another origin, so nobody is signed in) | `Request sent` and a `/r/` link (no link fails); returns `sentAt` and `ms` | `ms` under 60 000 (Scope row "Requests") |
| 3 | [03-planner-sees.js](m2-journey/03-planner-sees.js) | Priya, tab A, never reloaded | The request showed in the open list, then the named work order opens with Urgency High, Status Approved and the request's words | `seenMs` (watcher time minus `sentAt`) under 5 000 |
| 4 | [04-plan.js](m2-journey/04-plan.js) | Priya, tab A | Planned, scheduled today on Day shift with Crew A and lead Dana; the template's 3 steps are on it; Kofi Mensah is invited to `M-304 coupling guard refit`; returns the invite link | |
| 5 | [05-start-downtime.js](m2-journey/05-start-downtime.js) | Dana, tab A | In progress; `Technical documents, 1` shows `M-304 bearing replacement` with `Keep on phones`; downtime stopped then restarted | |
| 6 | [06-guest.js](m2-journey/06-guest.js) | Kofi, tab C at `http://localhost:<web port>/invite/<code>` (another origin, so a separate session) | Guest access shows only the guard refit; Start work, timer; the comment shows in the activity; `Photo uploaded and verified`; typed close-out moves it to Complete | `guestCloseOutMs` reported |
| 7 | [07-checklist-closeout.js](m2-journey/07-checklist-closeout.js) | Dana, tab A | Checklist 3 of 3, signed off; 30 min logged; typed close-out (Noise or vibration, Wear, Replaced part, no parts) moves it to Complete | `closeOutMs` under 30 000 (typed close-out only, see below) |
| 8 | [08-close.js](m2-journey/08-close.js) | Sam, tab A | `Close work order` moves both to Status Closed | |

Run them in order; each one signs in its own person. Don't reload tab A between stages 1 and 3: the watcher lives in the page. Measuring by script call times instead adds the agent's own delay between calls (about 8 s in the dry run).

Historical dry run, 2026-12-10, fresh demo install at `aa5fa320` (scripts as fixed in that commit): all 8 stages passed. Stage 2 `ms` 13 159, stage 3 `seenMs` 2 479, stage 6 `guestCloseOutMs` 2 933, stage 7 `closeOutMs` 3 799. Readback matched every line below.

## Readback

With a token from `POST /api/auth/sign-in` (`{email, password, client:"phone", device_id}`, where `device_id` is a fresh UUID), as Sam:

- `GET /api/sites/<D02 id>/work-orders` : `M-304 squealing, hot housing` (made from the QR request; WO-0005 in the dry run) has `status` `closed`.
- `GET /api/work-orders/<id>` : `closeout.problem.key` `noise`, `closeout.cause.key` `wear`, `closeout.remedy.key` `replaced`; one `time` entry; one `media` photo with `verified_at` set.
- `GET /api/work-orders/<id>/labour` : one line for Dana, `ms` 1800000.
- `GET /api/work-orders/<id>/checklist` : three `results` and a `signoff`.
- Downtime has no read route outside sync. In the run's own database (`run.json` `endpoints.database`): `select stopped_at, restarted_at from asset_downtime where work_order_id = '<id>'` gives one row with both set.
- `GET /api/assets/<motor id>/documents` : `M-304 bearing replacement`, kept on phones.
- `M-304 coupling guard refit` (the guest's job, same work-order list) has `status` `closed`. On `GET /api/work-orders/<its id>`: a `closeout`, one `time` entry by Kofi, one `media` photo with `verified_at` set, and Kofi's comment `Guard bolts were seized, freed and refitted. (synthetic demo)` in the activity.

## Learned from the dry run

- The QR form keeps its URL after sending; wait for `Request sent`.
- Only the planner (or anyone with `buildChecklists`) can add template steps. A technician sees the checklist only once it has steps.
- The guest invite sits in the work order's `Assign and schedule…` dialog. The answer carries the link, so no mail is needed.
- Web close-out needs time logged first. Log it with `Add time` before `Complete`; with the close-out form open the time section is hidden.
- Open `Work orders` in the navigation, then choose `Requests` for triage or the `Work orders` list tab for orders. Confirm the selected view before continuing. The historical scripts use the list tab’s count in its accessible name (`Work orders , N`).
- The checklist reading field shows `Reading · °C`, but the browser reports its name as `Reading, °C`; stage 7 finds the input through its label's text instead of either name.
- Work-order numbers depend on the run; the scripts and the readback find orders by title.
- Status changes are in `Change status`. Its items are `menuitem`s that the snapshot leaves out; click them by their description text.

## Phone-only parts (iOS Simulator and Android Emulator)

The web has no recorder and no offline store, so these parts of the journey run on the phones (see [Sync and offline](sync-and-offline.md)):

- close-out with a photo and a spoken note, online and offline, under 30 seconds (Scope row "Field reliability");
- working the order offline: start, time, checklist steps, photos, then reconnect and see the server copy;
- opening `M-304 bearing replacement` offline (it is kept on phones);
- the hostile offline run (500 actions, 3 devices, forced conflicts).
