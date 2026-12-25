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
- `apps/web/src/ui/` holds BoardUI parts copied by hand (new copies from 8190cb4318307e7c3ed193e2a6bc6c18fcc73517, older ones from c87984b, as each header says), each starting with its MIT header. Never run the BoardUI CLI, `shadcn` or `animate-ui` in the repo. Tailwind (no Preflight) scans only this folder, so classes elsewhere do nothing. Import a part as `@/<file>`: the alias points at `src/ui/` only.
- Shipped screens import only the parts in `SHIPPED_PARTS` (`apps/web/test/ui-boundary-881.test.ts`), through their `SCREEN_PARTS` paths, styled by `src/parts.css`; a part-only package comes in only through those parts; `src/ui-proof/` and the motion package stay out. A screen that adopts another part adds it, and what it imports, to both lists and to `src/parts.css`. The parts show on the dev-only proof page: `ui-proof.html`, with `src/ui-proof/` behind it, served by the dev server at `/ui-proof.html`. `HUM_UI_PROOF=1 pnpm --filter @hum/web build` adds it to a build. A plain build ships `index.html` alone.

## Data safety and security

- Never edit an applied migration; add a new numbered file.
- A secret column goes in `hum_redacted_columns()` so the audit trail shows `[redacted]`. Store only a hash of any token or link. Sign-in and secret-bearing tables (`login`, `auth_session`, `site_ai_setting`, push keys) never go in `SYNC_REGISTRY`.
- `sync_epoch` is install identity. A restored or copied database never keeps it: give a copy a new one with `UPDATE sync_epoch SET id = gen_random_uuid()`.
- Only Ife approves force-pushes to shared branches, data deletion, destructive migrations, production secrets, and public or customer messages.

## Testing

- Prove a change a person could notice on a running Hum, with [verify-hum](.agents/skills/verify-hum/SKILL.md). If the change puts one of its guides out of date, fix the guide in the same PR. Run `/maintain-verification-skill` at the end of each milestone.
- Prefer `node:test` with behavior assertions, in each app's `test/` folder.
- Without `DATABASE_URL`, database tests start a throwaway cluster (needs `initdb` and `pg_ctl`; the test role needs `CREATEDB` and `CREATEROLE`). On macOS, if `initdb` fails with "could not create shared memory segment", stop leftover `postgres -D …/hum-pg-*/data` processes you started with `pg_ctl -D <dir> -m immediate stop`.

| Browser history rule | Regression check |
| --- | --- |
| Discard shows the page for the entry the browser is on, and Hum moves nothing for it. Later landings count separately ([#768](https://github.com/akinduroifedayo/hum/issues/768#issuecomment-7659792798)). | `apps/web/test/activity-return-768.test.ts` and a browser trace that checks both the final history index and visible heading on Priority and Request links. |

## Boundaries

- CI is the only pipeline. No deployment, macOS runners, cloud mobile builds or paid services, except Hum Cloud's deployment and the paid services `specs/hum-cloud.md` names, within its budget cap, each opened at the ticket that needs it.
- Don't add a LICENSE file yet. That waits for the pre-launch gate.
- Expo dependencies follow SDK 58. Move them only as a deliberate SDK upgrade, never one package at a time (`README.md`, "On your own phone, with a development build").
- Ask before adding a runtime dependency to an app. Approved with limits: `sharp` in `apps/server` for asset-picture renditions only (#349); `pdfjs-dist` in `apps/web`, loaded lazily, only for a safety procedure's approval view, at the phone's version (#173); `pdfjs-dist` in `apps/server`, only to read page text from technical documents, at 6.5.438, the version web and phone already use (Ife, 2026-12-13, #525); `@modelcontextprotocol/server` in `apps/server` only, at exactly 2.5.0, only for the MCP endpoint (Ife, 2026-12-13, #574); in `apps/web` only (Ife, 2026-12-11), within the scopes the design lead sets in `DESIGN.md`, *Component sources*: `tailwindcss` 4 with `@tailwindcss/vite`; `tailwind-merge`; `react-aria-components`; `motion` (on shipped screens, only uses marked Approved in `DESIGN.md`); then `@tanstack/react-table` 8 with the first table rebuild and `recharts` 3 with Reports and Home charts, not before. Base UI and `cmdk` are withdrawn; Remix Icon and Next are refused. Any other use needs its own approval.
- A screen follows its merged `DESIGN.md` section. A new screen, pattern or look that `DESIGN.md` doesn't settle needs Ife's approval before it's built.
- Exception (Ife, 2026-12-10): a fix that only makes an existing screen fit or stay readable, with no new look, is the design lead's call, listed for Ife afterwards.
- Design review happens once per milestone, before its work check, not on each PR. A new screen or pattern still needs its DESIGN.md section first (Ife, 2026-12-10).
- An exception to a lint or test goes on the offending line with a reason, an expiry date and Ife's approval.
- After a FAIL, the next verification round checks the fix only. Two FAILs of the same kind stop the rounds for `principle-attack-the-premise` (Ife, 2026-12-10).

## Merge authority

Merge authority: any agent that ships its own PR by the pstack Shipping playbook (`poteto-mode`, `playbooks/shipping.md`) may merge it to `main` after an independent Shipping PASS (Ife, 2026-12-11). A `DESIGN.md` correction, as defined below, needs no PASS while GitHub Actions is off.

### While GitHub Actions is off

Remove this section once CI runs again (Ife, 2026-12-13; docs-only, 2026-12-10; `DESIGN.md` corrections, 2026-12-23).

- **Ordinary PR.** Before merge: `pnpm lint`, `pnpm typecheck`, the tests for what changed and for code that depends on it, and one independent PASS. No full `pnpm check` on each head. Merge one PR at a time, bottom-up.
- **Risky PR:** anything that changes how offline sync, photo or file upload, or PM scheduling behaves. When unsure, it's risky. Before merge, with `main` merged in, the final version needs a full `pnpm check`, the [verify-sync-model](.agents/skills/verify-sync-model/SKILL.md) run and an independent PASS. Save the full run for that version.
- **Any PR that touches a file verify-sync-model covers:** compare the diff with the model and write the result on the PR. No effect: say why and don't rerun; the independent verifier confirms it. On a risky PR, still run the model for the area it changes, with its mutants and witnesses, even with no effect. Affects sync, media or PM: update the model in the same PR if needed, then rerun that model with its mutants and witnesses. Run `/maintain-formal-verification-skill` at the end of each milestone and before final QA.
- **Docs-only or test-only PR,** except a `DESIGN.md` correction: `pnpm lint`, `pnpm typecheck`, any tests it changes, and one short independent verdict.
- **`DESIGN.md` edits,** docs-only PRs included: run the tests that read it before merging. `git grep -lE '/DESIGN\.md"|/(glossary|design-md)\.ts"' -- '*.test.ts'` lists them.
- **`DESIGN.md` correction:** a PR that changes only `DESIGN.md`, and only to correct rules it already has, needs `pnpm lint` and the tests that read it. It needs no typecheck and no independent verdict (Ife, 2026-12-23). A `DESIGN.md` PR that adds a new screen or pattern isn't a correction: it follows the docs-only rule and keeps its one short independent verdict.
- **Batch run.** A batch is the code PRs merged since the last `main` commit that passed a full `pnpm check`; docs-only PRs don't count. Run one full `pnpm check` on a fixed copy of `main` at the first of these: the 4th code PR merges (the lane that merges it starts the run); 2 hours after the batch's first merge; the end of the day's work; the end of a milestone, before final QA, or before any release. Only one full run goes at a time. Other ordinary PRs may merge while it runs and count in the next batch.
- **Where a full `pnpm check` runs.** In a cloud thread, not on the shared build Mac. Two files under `apps/mobile/test` skip there because they need macOS (`push-sealed-box.test.ts`, `push-placeholders.test.ts`), and so do the throwaway-cluster tests in `scripts/postgres.test.mjs`, because the cloud sets `DATABASE_URL`. If a commit in the batch, or a risky PR, changes `apps/mobile/modules/hum-push/`, those two tests or their harnesses, `apps/server/src/push-sealed.ts`, a `scripts/*postgres*` file or `packages/db/src/testing.ts`, also run those three files on the Mac and say so with the result.
- **Record each batch run** as a comment on the exact commit it ran on: pass or fail, and the PRs it covers.
- **If a batch run fails,** every lane stops merging. Rerun only the failing test, to rule out a machine glitch. If it still fails, one lane finds the PR and fixes it quickly or reverts it with a normal revert PR, never a force-push. Merging restarts when another full run passes.
- **Reviews.** Every PR gets an independent verdict, except a `DESIGN.md` correction. Don't request or wait for the Codex review on GitHub.
- **On the shared build Mac,** lint and small test files that start no database, server or browser run without `slot`, one at a time per lane. Typecheck, database tests, builds, installs and full runs go through `slot`.
