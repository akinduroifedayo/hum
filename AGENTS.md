# Hum

Hum is an open-source CMMS (maintenance management) for plant maintenance teams, private while in early development. It is a pnpm monorepo in strict TypeScript: a Node server (Hono and PostgreSQL), a React web app (Vite), and an Expo phone app (React Native, New Architecture).

## Start here

- Product spec: `specs/hum-v1.md`. Design system: `DESIGN.md`. Terms: `GLOSSARY.md`. Product framing: `PRODUCT.md`. Setup and commands: `README.md`.
- Checks: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`pnpm check` runs all four). Lint and test failures name the fix; follow them.
- `proofs/` holds throwaway proofs that back spec rules. Don't change their test assertions or logic.
- Use invented sample data only: no real employer, plant or person names in code, tests, fixtures, docs or staging. Hum Cloud pilot companies may enter their own real data into their own hosted copy (`specs/hum-cloud.md`).

## Conventions

- Keep route handlers pure: pass I/O in (copy `createApp({ checkDatabase })` in `apps/server/src/app.ts`) so tests use `app.request()` without a network.
- Put logic a UI needs in a plain `.ts` module and test that (copy `apps/web/src/health.ts`), rather than adding a browser test harness.
- Words a person reads go through `@hum/i18n`. Give changed words a new key. The server renders a reader's text inside `inLocale(locale, render)`. `node scripts/i18n-extract.mjs <file>...` moves words from code into the catalog.
- A phone text clamp that keeps one line at large text sizes (a count, code, chip or bar item) says why on the line above.
- Catalog keys stored beside Hum-authored text (reasons, starter names) stay on rollback: removing them loses rename history.
- To sync a record table, add its entry to `SYNC_REGISTRY` in `packages/sync/src/registry.ts`; a site-scoped synced table also needs an index on `(site_id, sync_seq)`.
- Server sync tests go through `apps/server/test/sync-harness.ts` (`readyToSchedule()`, `noCloseOutRequired()`, `WRITABLE_SITES`).

## Data safety and security

- Never edit an applied migration; add a new numbered file.
- A secret column goes in `hum_redacted_columns()` so the audit trail shows `[redacted]`. Store only a hash of any token or link. Sign-in and secret-bearing tables (`login`, `auth_session`, `site_ai_setting`, push keys) never go in `SYNC_REGISTRY`.
- `sync_epoch` is install identity. A restored or copied database never keeps it: give a copy a new one with `UPDATE sync_epoch SET id = gen_random_uuid()`.
- Only Ife approves force-pushes to shared branches, data deletion, destructive migrations, production secrets, and public or customer messages.

## Testing

- Prefer `node:test` with behavior assertions, in each app's `test/` folder.
- Without `DATABASE_URL`, database tests start a throwaway cluster (needs `initdb` and `pg_ctl`; the test role needs `CREATEDB` and `CREATEROLE`). On macOS, if `initdb` fails with "could not create shared memory segment", stop leftover `postgres -D …/hum-pg-*/data` processes you started with `pg_ctl -D <dir> -m immediate stop`.

## Boundaries

- CI is the only pipeline. No deployment, macOS runners, cloud mobile builds or paid services, except Hum Cloud's deployment and the paid services `specs/hum-cloud.md` names, within its budget cap, each opened at the ticket that needs it.
- Don't add a LICENSE file yet. That waits for the pre-launch gate.
- Expo dependencies follow SDK 58. Move them only as a deliberate SDK upgrade, never one package at a time (`README.md`, "On your own phone, with a development build").
- Ask before adding a runtime dependency to an app. Approved with limits: `sharp` in `apps/server` for asset-picture renditions only (#349); `pdfjs-dist` in `apps/web`, loaded lazily, only for a safety procedure's approval view, at the phone's version (#173). Any other use needs its own approval.
- A screen follows its merged `DESIGN.md` section. A new screen, pattern or look that `DESIGN.md` doesn't settle needs Ife's approval before it's built.
- An exception to a lint or test goes on the offending line with a reason, an expiry date and Ife's approval.
- What blocks a PR during M2 (Ife, 2026-12-09): it breaks an acceptance check; it's a functional bug, crash, data loss or regression; it fails accessibility; it breaks a rule Ife locked; on a `DESIGN.md` PR, it contradicts `DESIGN.md` on main or can't be built as written; it blocks the M2 final design review or work check. Everything else is a note, filed in milestone "After M2", never M2.

## Phones, milestones and releases

- Logic-only PRs get no phone pass. Phone-facing tickets merge on `pnpm check` plus an independent verifier. One batched iPhone Simulator verify-hum session covers every 3–4 merged phone-facing tickets (or what is left before the milestone check), started by the product lead or the builder; failures land as fix-forward PRs. Pixel runs once per milestone (Ife, 2026-12-06).
- At each milestone end, before the milestone check: run pstack `maintain-verification-skill`, and `maintain-formal-verification-skill` for covered code that changed without a re-check; run the full verify-hum pass on web, iPhone and Pixel as a swarm; the design lead runs one full design review of the milestone's screens on web, iPhone and Pixel, light and dark, against `DESIGN.md`, with fixes landing as follow-up PRs before the milestone closes; then the QA lead runs the milestone check against the spec's acceptance criteria.
- The QA lead runs release checks (physical phones, spoken screen readers, store builds) when the product lead calls them (Ife, 2026-12-07).
- A PR that changes screens names, in its description, the `DESIGN.md` sections it follows and the `main` commit it read them at: `Design: DESIGN.md <section> @ <sha>`. Before a verdict, the verifier runs `git diff <sha>..origin/main -- DESIGN.md`; if a named section changed, the PR is brought up to date before merge (Ife, 2026-12-08).

## Merge authority

Merge authority: the builder may merge PRs to `main` after an independent PASS (Ife, 2026-12-02).

While GitHub Actions is off, whoever merges runs `pnpm check` on the PR head before merging and on `main` right after; if `main` is red, fix it before the next merge. Remove this line once CI runs again (Ife, 2026-12-09).
