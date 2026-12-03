# Hum

Hum is an open-source CMMS (maintenance management) for plant maintenance teams, private while in early development. It is a pnpm monorepo in strict TypeScript: a Node server (Hono and PostgreSQL), a React web app (Vite), and an Expo phone app (React Native, New Architecture).

## Start here

- Product spec: `specs/hum-v1.md`. Design system: `DESIGN.md`. Terms: `GLOSSARY.md`. Product framing: `PRODUCT.md`.
- `proofs/` holds four throwaway proofs that back spec rules. They must stay green, and nothing outside `proofs/` may import from them.
- Use invented sample data only. No real employer, plant or person names anywhere.

## Commands

Each was run and confirmed on macOS with Node 22.22 and pnpm 10.33.

| Task | Command |
| --- | --- |
| Install | `pnpm install` |
| Run locally (Postgres, migrations as the admin login, server as the `hum_app` login, web; a fresh database opens on first run) | `pnpm dev` |
| Start, verify, stop (no leftovers) | `pnpm dev --check` or `HUM_DEV_EXIT_AFTER_READY=1 pnpm dev` |
| Phone app | `pnpm dev:mobile`, `pnpm dev:mobile:ios`, `pnpm dev:mobile:android` |
| Test one app or package | `pnpm --filter @hum/server test` (also `@hum/web`, `@hum/mobile`, `@hum/db`, `@hum/tokens`, `@hum/sync`, `@hum/session`) |
| Hostile offline sync test (prints its numbers) | `node --test apps/server/test/sync-hostile.test.ts` |
| Test one file | `node --test apps/web/test/health.test.ts` |
| App and package tests | `pnpm test:apps` (runs `apps/*` and `packages/*`) |
| Apply database migrations | `DATABASE_URL=... pnpm db:migrate` (also runs the schema check) |
| Check every table has site, sync and audit fields | `DATABASE_URL=... pnpm db:check` |
| Rebuild the leaked-password list from SecLists (pinned commit) | `pnpm passwords:update` |
| Proofs | `pnpm test:proofs` |
| Test everything | `pnpm test` |
| Lint and format check | `pnpm lint` |
| Apply format and lint fixes | `pnpm format` |
| Type check | `pnpm typecheck` (apps and packages) |
| Regenerate `tokens.css` after editing tokens | `pnpm --filter @hum/tokens generate` |
| Build | `pnpm build` |
| Bundle the phone app (no simulator) | `cd apps/mobile && CI=1 pnpm exec expo export --platform ios --platform android --output-dir dist` |
| Check Expo dependencies and config match the SDK | `cd apps/mobile && pnpm exec expo install --check && pnpm dlx expo-doctor@latest` |

Tests run `.ts` files directly through Node's type stripping, so Node must be 22.18 or newer. Relative imports carry the `.ts` extension.

## Map

- `apps/server` (`@hum/server`): Hono HTTP server. `src/app.ts` builds routes from injected dependencies, `src/index.ts` wires env, Postgres and signals, and with `DATABASE_URL` set exits before serving when `src/database-login.ts` `databaseLoginProblem()` finds the login unsafe. `src/health.ts` is the `HealthResponse` contract that web and mobile import as a type. `src/sync.ts` is the sync service behind `POST /api/sync/push` and `POST /api/sync/pull`. `src/auth.ts` is first run, sign-in, sign-out and sessions (`GET`/`POST /api/setup`, `POST /api/auth/sign-in`, `POST /api/auth/sign-out`, `GET /api/session`); `src/passwords.ts` hashes passwords (scrypt) and holds the new-password rule, checked against `data/leaked-passwords.txt`. `src/sites.ts` is creating, editing and listing sites (`GET /api/sites`, `POST /api/sites`, `PATCH /api/sites/:id`, #65). `src/access.ts` decides every site and people permission: which sites a person sees (`siteVisibleTo`, shared with `GET /api/session`), the roles they hold at a site (`rolesAt`: `site_member.roles` plus the company role, none once access ended; #67 changes roles on it), `mayCreateSite` (a company-level Admin, Foundation rule 7), `mayEditSite` (any held Admin role), `mayManagePeople` (an Admin role at the site), `mayGiveCompanyRole` (a company-level Admin) `mayViewPerson` (open a person at a shared administered site, or anyone as a company Admin) and `mayActOn` (copy their link, end or restore access: the actor manages people at every site where the target has a role, and a target with a company role or none needs a company-level Admin). `src/people.ts` is people and links (#66): `GET /api/people?site=`, `GET /api/people/:id`, `POST /api/people`, `POST /api/people/:id/link`, `/end-access` and `/restore`, and with no session `GET`/`POST /api/links/:token` (an invite or reset link's state, with who added the person and their first site's roles when it works; then set the password, and from an invite their name, and sign in).
- `apps/web` (`@hum/web`): React and Vite. Pure logic sits in `src/*.ts` with `node --test` tests, and components in `.tsx`. Vite proxies `/api` to the server. Routes: `/` sign-in, first run and then the shell, `/invite/<token>` and `/reset/<token>` set a password from a link (`src/links.ts` `linkRoute`), `/tokens` the token sample, `/health` the health check (`src/tokens-sample.ts` `pageForPath`).
- Web shell: `apps/web/src/shell/` (`Shell.tsx` and its parts), `src/shell.css`, and `src/shell-model.ts`, which holds the modules, sync pill and every on-screen word (its test checks the glossary). In development builds `/?role=Technician` previews any built-in role with the sample session, no sign-in needed.
- Web sign-in: `apps/web/src/auth/` (`AuthApp.tsx` and the sheets), `src/auth.css`, `src/auth-model.ts` (one reducer for every auth screen), `src/auth-api.ts` (typed answers, including no connection), `src/auth-copy.ts` (every word, checked against the glossary), `src/device.ts` (device id and the last organisation, email and name in localStorage) and `src/site-fields.ts` (time zone and currency choices).
- Web sites (#65): `apps/web/src/shell/SiteSwitcher.tsx` (the dock badge's popover), `src/sites/` (`SitesPage.tsx` for Settings › Sites, `SiteForm.tsx` for New and Edit site), `src/auth/ChooseSiteSheet.tsx`, `src/sites.css`, `src/sites-api.ts` (typed answers on `src/api-call.ts`, which sign-in shares), `src/sites-model.ts` (the switcher filter and the site form's reducer) and `src/sites-copy.ts` (every word). The open site is remembered per browser by id (`hum.last_site` in `device.ts`), so editing its code keeps it open.
- Web people (#66): `apps/web/src/people/` (`PeoplePage.tsx` for Settings › People & roles, `PersonPage.tsx`, `AddPerson.tsx`, `CopyLink.tsx`), `src/people.css`, `src/people-api.ts` (typed answers on `src/api-call.ts`), `src/people-model.ts` (list filters and row lines, the person page's and add form's reducers, and the one map from a failed people call to what the page does), `src/people-copy.ts` (every word, checked against the glossary). The invite and reset screens are `src/auth/LinkSheet.tsx`, run by the `link` screen in `src/auth-model.ts`, on the links client in `src/links.ts` (which also builds the copied address).
- `apps/mobile` (`@hum/mobile`): Expo SDK 58, the SDK store Expo Go runs. Entry is `index.ts`. Pure logic in `src/`, tested with `node --test`. `src/sync/` is the phone's sync store: the expo-sqlite driver and `openPhoneStore(server, personId)`, one file per server and person (`hum-sync-<server hash>-<person id>.db`, Foundation rule 8).
- `apps/mobile/plugins/android-dialog-theme.cjs`: an Expo config plugin that themes Android system dialogs (React Native `Alert`) with colours it reads from `@hum/tokens` at prebuild (Node strips the types, so prebuild needs Node 22.18 or later): cobalt sentence-case buttons, 28dp corners. AppCompat resources only. It applies to standalone builds; Expo Go draws its own dialogs. `pnpm exec expo prebuild --platform android --no-install` in `apps/mobile` shows its output; `android/` and `ios/` are not committed.
- `apps/mobile/src/auth/`: sign-in and first run (#64). `machine.ts` is the app's top-level state machine, `api.ts` the typed client, `saved.ts` is what the phone keeps between launches: the token saved with its owner's person id and server (boot opens signed in only when they match the profile) and a pending sign-out sent once the server answers. `storage.ts` wires it to expo-secure-store (token, pending sign-out, device id) and `hum-profile.db` (profile). `server.ts` `mayCarryCredentials` is the rule that a release build sends a password or token only over https or to the phone itself. `hum-cloud.ts` is the one line naming the default server, strings in `copy.ts`. `src/SignedIn.tsx` opens the person's store, syncs once and checks the session, asking again on foreground and every minute (`session-check.ts`) while the server can't be reached. Open web and phone sessions separately poll `GET /api/session/status` (a passive check that preserves the idle timeout) every five seconds when visible or in the foreground; web reconnect and phone foreground also trigger a check.
- `apps/mobile/src/sites/` (#65): `api.ts` the sites client (on the auth client's `apiCaller`), `open.ts` `mayOpenSite` (a site this phone never pulled can't open with no connection), `list.ts` the Manage › Sites rows, read from the saved session so they work offline, `form.ts` the site form's reducer, `copy.ts` its words, and `SitesScreen.tsx`, `SiteForm.tsx`. Choose a site after sign-in is the `choose-site` state in `auth/machine.ts` (`auth/choose-site.ts`, `auth/ChooseSiteScreen.tsx`).
- `apps/mobile/src/shell/`: the phone shell (#62). Decisions in `.ts` (`tabs.ts`, `sheet.ts`, `layout.ts`, `session.ts`), the sync pill and preview states in `sync.ts`, every string it shows in `copy.ts`, components in `.tsx`. The role and sync-state switches, the server health line and the phone store line are the `Development` group at the bottom of the site & account sheet (`DevGroup.tsx`), held in `src/SignedIn.tsx` and shown only when `__DEV__`.
- `packages/db` (`@hum/db`): the data model. SQL migrations in `migrations/`, applied in name order by `src/migrate.ts`. `src/records.ts` is the one write path (`withActor`, `createRecord`, `updateRecord`, `removeRecord`, `restoreRecord`, `readAuditTrail`). `src/schema-contract.ts` is the check that every table carries its site, sync and audit fields.
- `packages/tokens` (`@hum/tokens`): the one design token source (`src/tokens.ts`, values from `DESIGN.md`). It generates the web `tokens.css` (committed, checked for drift by a test) and the Expo `humTheme`. Tests compare it to `DESIGN.md`'s CSS, `theme.ts` and front matter, and check every contrast ratio in its matrix.
- `packages/sync` (`@hum/sync`): the sync layer. `src/protocol.ts` is the wire protocol both sides share (parsed at the server boundary), `src/registry.ts` lists the synced tables. `@hum/sync/device` is the phone side: `DeviceStore` (SQLite, through a `SqlDriver`), `SyncEngine` and `httpTransport`. `@hum/sync/node-sqlite` is the Node driver for tests; `@hum/sync/testing` has `FaultInjectingTransport`.
- `packages/session` (`@hum/session`): the role table from `specs/hum-v1.md` (`can(role, action)`; `level(action)` marks company-level-only rows; tested cell by cell against the spec table), the sign-in API's shapes and parsers (`src/auth.ts`: `SessionView`, `setupProblem()`, `sessionFromView()`, which builds the shells' `Session`), the sites API's shapes and parsers (`src/sites.ts`: `SiteDetails`, `SitesView`, `SiteError`, `siteProblem()`, which first run reuses, and `siteDay()`, a day in the site's time zone), the people API's shapes and parsers (`src/people.ts`: `PeopleView`, `PersonRow`, `PersonDetail`, `PersonWithLink`, `IssuedLink`, `LinkInfo`, `PeopleError`, `LinkError`, `addPersonProblem()`, `personAccess()`, link tokens, `ADD_FORM_ROLES` and `ROLE_SUMMARIES`), and the invented sample session the development previews use.
- `packages/`: other shared packages land here.
- Design token sample: web at `/tokens` (`apps/web/src/TokensSample.tsx`), phone from `Design tokens` in the sheet's `Development` group (`apps/mobile/src/TokensSample.tsx`).
- `scripts/`: `dev.mjs` (local runner), `postgres.mjs` (dev and throwaway test clusters, and `ensureAppLogin()`, the one place that creates the app login and its grants for dev and tests), `dev-mobile.mjs`, `run-proofs.mjs`.
- `proofs/`: spec proofs. `offline-sync` and `pm-scheduling` are workspace packages; `import` and `parts-cost-ledger` have no dependencies.
- `.hum/`: local Postgres data and logs, gitignored. Delete it to reset the dev database.

## Conventions

- Keep route handlers pure: pass I/O in (copy `createApp({ checkDatabase })` in `apps/server/src/app.ts`) so tests use `app.request()` without a network.
- Put logic a UI needs in a plain `.ts` module and test that (copy `apps/web/src/health.ts`), rather than adding a browser test harness.
- Biome owns formatting and lint for code and JSON. It skips `proofs/`, Markdown and the generated `packages/tokens/tokens.css`.
- Colours, type, radius, spacing, shadow and motion come from `@hum/tokens` only: CSS custom properties on web (`var(--bg-sheet)`), `useHumAppearance()` on the phone (`apps/mobile/src/appearance.ts`), which follows the system light/dark and Reduce Motion settings. Never hard-code a hex in an app. Change a value in `DESIGN.md` and `src/tokens.ts` together, then regenerate.
- The server build emits with `rewriteRelativeImportExtensions`, so `.ts` imports become `.js` in `dist/`.

## Data model

- Every record table carries a scope (`site_id` referencing `site`, or `organisation_id` referencing `organisation` for organisation-wide tables), sync fields (`version`, `field_versions`, `sync_seq`, `sync_txid`, `deleted_at`) and audit fields (`created_at`, `created_by`, `updated_at`, `updated_by`). Copy the `site_member` table in `packages/db/migrations/0002_sync.sql` (0001's tables predate `sync_txid`) and end the migration with `SELECT hum_attach_record_table('<table>');`.
- Add-only tables (readings, movements, the audit trail) carry a scope, `sync_seq`, `sync_txid`, `created_at` and `created_by`, the `hum_add_only_no_change` triggers and the `hum_add_only_stamp` trigger (`0004_add_only_actor.sql`), which sets `created_by` to the actor, ignores any supplied value and refuses an insert with no actor. Copy `sync_change` in `0002_sync.sql`, whose defaults stamp `sync_seq` and `sync_txid`.
- `sync_txid` (`xid8`) is the transaction that last wrote the row; the triggers stamp it. A pull resumes from the oldest transaction still running when it last read, because `sync_seq` is taken at write time and can commit out of order.
- `packages/db/test/schema-contract.test.ts` fails CI when a table breaks these rules. Only `schema_migration` and `sync_epoch` are exempt.
- Change records only inside `withActor()`. Database triggers stamp the sync and audit fields and write the audit entry; a write with no actor, a `DELETE` and a `TRUNCATE` are refused. Remove a record with `removeRecord()`, which sets `deleted_at` (and any fields you pass, in the same audit entry).
- The actor is a person's id for their own writes. Server events with no person use a named system actor: `system:sign-in` (failed tries), `system:sessions` (idle expiry), `system:migration` (backfills in a migration).
- Secret columns never reach the audit trail: list them in `hum_redacted_columns()` (now `login.password_hash`, `login.link_hash`, `auth_session.token_hash`) and their before and after values show `[redacted]`. Columns in `hum_quiet_columns()` (now `auth_session.last_seen_at`) write no audit entry when they are the only change.
- `person`, `login` (email trimmed and lower-cased, unique in the organisation) and `auth_session` (only the SHA-256 of the token; ending one is `removeRecord` with `ended_reason`) are organisation-scoped record tables, never in `SYNC_REGISTRY`.
- People (`0007_people.sql`, #66): ending access sets `person.access_ended_at` and `access_ended_by` (never `deleted_at`: the person and their history stay), ends every open session with `ended_reason` `access_ended` and clears the link; restoring clears them and the password. `login.password_hash` is null until an invited or restored person uses their link. A login holds at most one live link (`link_hash`, the SHA-256 of the token; `link_kind` `invite` or `reset`; `link_expires_at`, 7 days or 24 hours); copying a new one overwrites it and using it clears it. Access is `ended`, else `invited` without a password, else `active` (`personAccess()`). `site_member.roles` is the person's built-in roles at that site. Every change to one person locks their `person` row first. `sign_in_failure` is add-only, and its insert trigger also writes an audit entry. Sign-in checks the pause, verifies the password and records a failed try in one transaction holding `pg_advisory_xact_lock` on the organisation and email, so one email's tries are judged one at a time across server processes.
- `organisation.units` is `us` or `metric` (default `us`, `0005_organisation_units.sql`), picked at first run (Foundation rule 12). The session view's `organisation.units` carries it, so starter asset types and label paper read it from there.
- Never edit an applied migration; add a new numbered file.
- The server must connect as a role that is not a superuser (a superuser can bypass the triggers). It needs `SELECT, INSERT, UPDATE` on the tables and `USAGE` on the sequences, nothing more. It refuses to start as a login that is a superuser, owns (or belongs to a role that owns) the `public` schema or anything in it, can create roles, or may set `session_replication_role`. Migrations run as the owner; `README.md` "Host Hum yourself" has the setup. `packages/db/test/app-login.test.ts` checks the app login can't switch the triggers off.

## Sync

- `site_member` (site, `person_id`) says who belongs to a site. Pull returns only member sites, and push checks membership when a change arrives, not when it was made.
- `sync_change` keeps every change a device sent, keyed by the device's `change_id`, with its receipt. A change sent again gets the stored receipt, so it applies once. Refused changes are kept too.
- `sync_conflict` is one open row per clashing field edit (WO rule 19: the field changed since the device's base version, to a different value), keeping base, server and client values. `route` is `conflict_inbox`; resolving is #76.
- Devices only read sites: the `site` entry has `ops: []` (Foundation rule 6), and sites change through the sites API. A push that edits a site is refused with `op_not_allowed`. Sync tests that need a table a device may update pass `WRITABLE_SITES` from `apps/server/test/sync-harness.ts` as the registry.
- To sync a record table: create it as a normal record table, then add an entry to `SYNC_REGISTRY` in `packages/sync/src/registry.ts` (its scope, the ops and fields a device may send). A site-scoped synced table also wants an index on `(site_id, sync_seq)`. Nothing else changes.
- On the device, a record's view is the server's copy plus its unsent and refused changes, and `recordSyncState()` gives one of the five glossary states. A refused change stays on the record as `needs_review` (WO rule 21), with its reason from `refusedChanges()`, until #76 resends or discards it. It never holds back later changes. A new edit's base is the field version under what the person sees. When a pull no longer lists a site, the device drops that site's records and its answered changes. Unsent ones stay until the server answers them. Each pull also drops a sent change once the pulled copy holds the version it wrote and every conflict it opened, so the outbox keeps only unsent changes, refused ones, changes waiting for their pull, and accepted changes after a refused one on the same record (dropping those would show the refused value again). `node --test apps/server/test/sync-hostile.test.ts` checks this.
- A pull cursor is the server's own text (`<epoch>:<txid floor>..` or `<epoch>:<txid floor>.<sync_seq>.<next floor>`), where `<epoch>` is the install's id in the one-row `sync_epoch` table (made when the install is migrated). A malformed cursor (including numbers past `xid8` or `int8`, or no epoch) is refused before any database work, and one with another install's epoch inside the pull transaction; either answers 400 `{ "error": "cursor_refused", "sites": [...] }` naming each such site. A site with no cursor pulls from the start.
- `sync_epoch` is install identity, not record data (exempt from the schema contract). A restore or a copy of the whole database must never carry it over: give a copied database a new one with `UPDATE sync_epoch SET id = gen_random_uuid()`.
- On `cursor_refused` the phone downloads each named site again (`DeviceStore.startRedownload`): it drops the cursor and keeps refused and unsent changes. Pages go to `redownload_record` and replace the site's copy in one step on the last page, so the old copy shows until then. Accepted changes are not sent again: the new copy replaces what they showed, so after a restore a change the old server confirmed past the export is not recovered (Restore rule 8). A site refused again in the same pull makes `pull()` throw, and the phone shows the sync error.
- Sync identity comes from the session only: the web's `hum_session` cookie or the phone's `Authorization: Bearer <token>`. The cookie is re-issued with a fresh 400-day Max-Age on every signed-in answer. The server acts as the session's person and device; no other header counts. No session, or one whose person is removed or whose access ended, answers 401 `{ "error": "signed_out" }`, and a session the server hasn't heard from for 30 days answers 401 `{ "error": "session_ended" }` once it is presented (Foundation rule 8). `last_seen_at` is touched at most once a minute, so the idle check allows 30 days plus that minute and never ends a session early. `httpTransport` takes a `token()` function, and its `TransportError` carries the status and error code.
- A change_id already stored for another person or device is refused with `change_id_taken`, never answered with that stored receipt.

## Testing

- Prefer `node:test` with behavior assertions. Tests live in each app's `test/` folder.
- Server and `@hum/db` tests use `DATABASE_URL` when set (CI does this) and otherwise start a throwaway cluster through `scripts/postgres.mjs`. This needs `initdb` and `pg_ctl` installed locally. `freshDatabase()` from `@hum/db/testing` creates and drops a database per test file, with `pool` (setup) and `appPool` (a throwaway non-superuser role from `ensureAppLogin()`, the way the app runs), so the test role needs `CREATEDB` and `CREATEROLE`.
- Server sync tests go through `apps/server/test/sync-harness.ts`: it sets up the organisation through first run, adds people with logins, and each device signs in and syncs with its own token.
- Before a PR: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` all pass. CI (`.github/workflows/ci.yml`) runs exactly these on Ubuntu with a Postgres 16 service.

## Deploy

Nothing deploys yet. CI is the only pipeline, with one Ubuntu job on GitHub's free allowance. Don't add macOS runners, cloud mobile builds or paid services.

## Boundaries

- Don't change test assertions or logic under `proofs/`.
- Don't add a LICENSE file yet. That waits for the pre-launch gate.
- Expo dependency versions follow SDK 58. Move them only as a deliberate SDK upgrade, never one package at a time (steps in `README.md`, "On your own phone, with Expo Go"). `pnpm-workspace.yaml` publicly hoists `@types/react` because React Native libraries import `react` in their type definitions without declaring it; keep it.
- Ask before adding a new runtime dependency to an app.
- No PR merges while CI fails. Server-side branch protection isn't available for a private repo on GitHub Free, so this rule is enforced by people and not by GitHub.
- Merge authority: Granted by Ife on 2026-12-02 ("You have authority to merge. Please run the rest of the build autonomously"). Patch may merge verified PRs into `main` autonomously once ticket acceptance checks pass and pstack's independent verifier seat posts `PASS` or `PASS+NOTES`. Still pause and ask Ife for force-push to shared branches, data deletion, destructive migrations, production secrets, or public/customer messages.
- Re-check before merge: any commit on the branch or on `main` after the verifier's pass, docs included, means bringing `main` in, re-running the full gate and a new verifier pass. Merge only the exact head it passed, with `main` unchanged since.

## Keeping this file true

Update it in the same PR whenever a command, folder or convention changes. A wrong line here is worse than a missing one.
