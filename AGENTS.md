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
- Ask before adding a runtime dependency to an app. Approved with limits: `sharp` in `apps/server` for asset-picture renditions only (#349); `pdfjs-dist` in `apps/web`, loaded lazily, only for a safety procedure's approval view, at the phone's version (#173); in `apps/web` only (Ife, 2026-12-11), within the scopes the design lead sets in `DESIGN.md`, *Component sources*: `tailwindcss` 4 with `@tailwindcss/vite`; `tailwind-merge`; `react-aria-components`; `motion` (on shipped screens, only uses marked Approved in `DESIGN.md`); then `@tanstack/react-table` 8 with the first table rebuild and `recharts` 3 with Reports and Home charts, not before. Base UI and `cmdk` are withdrawn; Remix Icon and Next are refused. Any other use needs its own approval.
- A screen follows its merged `DESIGN.md` section. A new screen, pattern or look that `DESIGN.md` doesn't settle needs Ife's approval before it's built.
- Exception (Ife, 2026-12-10): a fix that only makes an existing screen fit or stay readable, with no new look, is the design lead's call, listed for Ife afterwards.
- Design review happens once per milestone, before its work check, not on each PR. A UI PR merges once both its independent PASS and Probe's web check have passed. The web check covers fit and readability at narrow width and 200% zoom. Probe starts at the same time as the verifier, not after its PASS, and the verifier checks code and tests only (Ife, 2026-12-10, reversing #852). A new screen or pattern still needs its DESIGN.md section first (Ife, 2026-12-10).
- An exception to a lint or test goes on the offending line with a reason, an expiry date and Ife's approval.
- What blocks a PR or joins M2 (Ife, 2026-12-10): it breaks an acceptance check; it's a functional bug, crash, data loss or regression; it fails accessibility. Look-and-feel findings go to milestone "After M2" for the #505 Pass 2 rollout. During M2 a ticket closes when its code is merged with an independent PASS and it passes a web check; iPhone and Android are checked once, in #179.
- Scripts, test data, fixtures and docs that never ship to users get one independent review round; it fails only if the tool could give a wrong answer about the product (Ife, 2026-12-10).
- Docs-only and test-data PRs run lint and typecheck before merging, not the full test suite (Ife, 2026-12-10).
- The independent verifier runs the change, parent against head, with dependencies installed. It fails a PR only on a defect it reproduced within the ticket's scope. A product bug that only might slip past a test, and behaviour main already has that the ticket isn't about, are notes for "After M2". After a FAIL, the next round checks the fix only. Two FAILs of the same kind stop the rounds for principle-attack-the-premise (Ife, 2026-12-10, after #838 and #841 took 12 rounds).

## Merge authority

Merge authority: whoever ships a change follows the pstack Shipping playbook (`poteto-mode`, `playbooks/shipping.md`), including its independent verification, and merges their own PR to `main` when it passes (Ife, 2026-12-11).

While GitHub Actions is off, run `pnpm check` on each PR head before merging. PRs that passed review may merge as a batch, followed by one `pnpm check` on `main`; if `main` is red, find the PR that broke it and fix `main` before the next merge. Remove this line once CI runs again (Ife, 2026-12-09; batching Ife, 2026-12-10).
