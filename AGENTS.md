# Hum

Hum is an open-source CMMS (maintenance management) for plant maintenance teams, in early development. The repo is public (Ife, 2026-12-25). It is a pnpm monorepo in strict TypeScript: a Node server (Hono and PostgreSQL), a React web app (Vite), and an Expo phone app (React Native, New Architecture).

## Start here

- Product spec: `specs/hum-v1.md`. Design system: `DESIGN.md`. Terms: `GLOSSARY.md`. Product framing: `PRODUCT.md`. Setup and commands: `README.md`.
- `DESIGN.md` is too long to read whole. List its sections with `grep -nE '^#{2,4} ' DESIGN.md`, then read the ones for your screen by line range. *Hum's look (2026-12-22)* wins where an older section differs. When a decision replaces a rule there, delete the old rule and its history in the same PR; git keeps them.
- Work in the cloud first: tests, web checks and Android builds run there. Keep the shared Mac for what needs one, such as iPhone builds.
- Checks: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`pnpm check` runs all four). `pnpm test:changed` runs only the tests that import or read what your branch changed. Lint and test failures name the fix; follow them.
- `proofs/` holds throwaway proofs that back spec rules. Don't change their test assertions or logic.
- Use invented sample data only: no real employer, plant or person names in code, tests, fixtures, docs or staging. Hum Cloud pilot companies may enter their own real data into their own hosted copy (`specs/hum-cloud.md`).

## Conventions

- Keep route handlers pure: pass I/O in (copy `createApp({ checkDatabase })` in `apps/server/src/app.ts`) so tests use `app.request()` without a network.
- Put logic a UI needs in a plain `.ts` module and test that (copy `apps/web/src/health.ts`), rather than adding a browser test harness.
- Words a person reads go through `@hum/i18n`. Give changed words a new key. The server renders a reader's text inside `inLocale(locale, render)`. `node scripts/i18n-extract.mjs <file>...` moves words from code into the catalog.
- A phone text clamp that keeps one line at large text sizes (a count, code, chip or bar item) says why on the line above.
- Catalog keys stored beside Hum-authored text (reasons, starter names) stay on rollback: removing them loses rename history.
- A call an agent's key can make, an MCP tool or an event name goes in the API reference in the same PR: add its words to `scripts/api-docs/words.mjs` and run `node scripts/api-docs.mjs`, which also rebuilds after a changed answer type and settles a merge conflict in `apps/server/data/api/`. Note a removal or a change in `docs/api-changelog.md`, 90 days ahead.
- To sync a record table, add its entry to `SYNC_REGISTRY` in `packages/sync/src/registry.ts`; a site-scoped synced table also needs an index on `(site_id, sync_seq)`.
- Server sync tests go through `apps/server/test/sync-harness.ts` (`readyToSchedule()`, `noCloseOutRequired()`, `WRITABLE_SITES`).
- `apps/web/src/ui/` holds BoardUI parts copied by hand (new copies from 8190cb4318307e7c3ed193e2a6bc6c18fcc73517, older ones from c87984b, as each header says), each starting with its MIT header. Never run the BoardUI CLI, `shadcn` or `animate-ui` in the repo. Tailwind (no Preflight) scans only this folder, so classes elsewhere do nothing. Import a part as `@/<file>`: the alias points at `src/ui/` only.
- Shipped screens import only the parts in `SHIPPED_PARTS` (`apps/web/test/ui-boundary-881.test.ts`), through their `SCREEN_PARTS` paths, styled by `src/parts.css`; a part-only package comes in only through those parts; `src/ui-proof/` and the motion package stay out. A screen that adopts another part adds it, and what it imports, to both lists and to `src/parts.css`. The parts show on the dev-only proof page: `ui-proof.html`, with `src/ui-proof/` behind it, served by the dev server at `/ui-proof.html`. `HUM_UI_PROOF=1 pnpm --filter @hum/web build` adds it to a build. A plain build ships `index.html` alone.

## Data safety and security

- Never edit an applied migration; add a new numbered file.
- A secret column goes in `hum_redacted_columns()` so the audit trail shows `[redacted]`. Store only a hash of any token or link. Sign-in and secret-bearing tables (`login`, `auth_session`, `site_ai_setting`, push keys) never go in `SYNC_REGISTRY`.
- `sync_epoch` is install identity. A restored or copied database never keeps it: give a copy a new one with `UPDATE sync_epoch SET id = gen_random_uuid()`. Do it with Hum stopped, once the rows, `hum_sync_seq` and the migrations are in place: it also marks the rows a phone downloads only once.
- Only Ife approves force-pushes to shared branches, data deletion, destructive migrations, production secrets, and public or customer messages.

## Testing

- Prove a change a person could notice on a running Hum, with [verify-hum](.agents/skills/verify-hum/SKILL.md). If the change puts one of its guides out of date, fix the guide in the same PR. Run `/maintain-verification-skill` at the end of each milestone.
- Prefer `node:test` with behavior assertions, in each app's `test/` folder.
- Without `DATABASE_URL`, `pnpm test` starts one throwaway cluster for each package's database tests, and a test file you run directly starts its own. To run several files, share one: `node scripts/with-test-postgres.mjs node --test --test-concurrency=4 <files>`. A throwaway cluster needs `initdb` and `pg_ctl`; the test role needs `CREATEDB` and `CREATEROLE`. On macOS, if `initdb` fails with "could not create shared memory segment", stop leftover `postgres -D …/hum-pg-*/data` processes you started with `pg_ctl -D <dir> -m immediate stop`.
- In a Claude cloud session, run `service postgresql start` before database tests. `DATABASE_URL` is already set there, but PostgreSQL is off when a session starts.

| Browser history rule | Regression check |
| --- | --- |
| Discard shows the page for the entry the browser is on, and Hum moves nothing for it. Later landings count separately ([#768](https://github.com/akinduroifedayo/hum/issues/768#issuecomment-7659792798)). | `apps/web/test/activity-return-768.test.ts` and a browser trace that checks both the final history index and visible heading on Priority and Request links. |

## Boundaries

- CI is the only pipeline. GitHub's standard macOS runners are allowed for iPhone builds and checks while the repo is public, because they are free (Ife, 2026-12-25). No deployment, hosted mobile build services or paid services, except Hum Cloud's deployment and the paid services `specs/hum-cloud.md` names, within its budget cap, each opened at the ticket that needs it.
- Don't add a LICENSE file yet. That waits for the pre-launch gate.
- Expo dependencies follow SDK 58. Move them only as a deliberate SDK upgrade, never one package at a time (`README.md`, "On your own phone, with a development build").
- Ask before adding a runtime dependency to an app. Approved with limits: `sharp` in `apps/server` for asset-picture renditions only (#349); `pdfjs-dist` in `apps/web`, loaded lazily, only for a safety procedure's approval view, at the phone's version (#173); `pdfjs-dist` in `apps/server`, only to read page text from technical documents, at 6.5.438, the version web and phone already use (Ife, 2026-12-13, #525); `@modelcontextprotocol/server` in `apps/server` only, at exactly 2.5.0, only for the MCP endpoint (Ife, 2026-12-13, #574); `@zip.js/zip.js` in `apps/server` only, at exactly 2.29.0, only for full exports, restores and ZIP-based imports (Ife, 2026-12-25, #1466); `read-excel-file` in `apps/server` only, at exactly 9.3.32, only for server-side Excel imports (Ife, 2026-12-26, #1479); in `apps/web` only (Ife, 2026-12-11), within the scopes set in `DESIGN.md`, *Component sources*: `tailwindcss` 4 with `@tailwindcss/vite`; `tailwind-merge`; `react-aria-components`; `motion` (on shipped screens, only uses marked Approved in `DESIGN.md`); `@tanstack/react-table` 8; `recharts` 3. Base UI and `cmdk` are withdrawn; Remix Icon and Next are refused. Any other use needs its own approval.
- A screen follows its merged `DESIGN.md` section. A new screen, pattern or look that `DESIGN.md` doesn't settle needs Ife's approval before it's built.
- Exception (Ife, 2026-12-10): a fix that only makes an existing screen fit or stay readable, with no new look, needs no approval first; list it on the PR for Ife.
- From M6, every lane follows [visual review](.agents/skills/verify-hum/references/visual-review.md) for new screens, components, interactions, navigation and material UI changes on web, iOS and Android. Before building, compare the merged design, available Paper boards and existing Hum components. Keep the milestone design review before the work check, including the [M6 backlog](docs/design/m6-visual-review.md).
- An exception to a lint or test goes on the offending line with a reason.
- After a FAIL, the next verification round checks the fix only. Two FAILs of the same kind stop the rounds for `principle-attack-the-premise` (Ife, 2026-12-10).

## Merge authority

An agent that ships its own PR by the pstack Shipping playbook (`poteto-mode`, `playbooks/shipping.md`) may merge a small fix to `main` once CI and an independent Shipping PASS cover its final version. Anything else also needs Ife's go-ahead, for that PR or as a standing one (Ife, 2026-12-25).

### Before you merge

CI runs all of `pnpm check` on every pull request, merged with its base branch as it was at your last push. When a stacked PR's base changes to `main`, merge `main` in and push, so CI runs again. While you work, `pnpm lint`, `pnpm typecheck` and `pnpm test:changed` are enough. Neither you nor the reviewer repeats a full run that CI has done. If CI can't run, run `pnpm check` yourself.

- **Every PR:** CI passes on the final version, and one independent PASS. Merge one PR at a time, bottom-up. For a docs-only or test-only PR the verdict can be short.
- **Visual gate (M6 onward):** Classify every PR in its description. For each affected platform require a separate visual PASS from a fresh GPT-6.3 Astra or Claude Opus 5.6 reviewer on the final head. Follow the linked guide even on branches cut before this rule. The Shipping reviewer must verify scope, independence and evidence, including any claim of no UI impact. Missing evidence, unresolved blockers or an unavailable reviewer hold the merge. CI and engineering review remain required.
- **Risky PR:** anything that changes how offline sync, photo or file upload, or PM scheduling behaves. When unsure, it's risky. Merge the latest `main` in before the final CI run and the PASS.
- **Any PR that touches a file verify-sync-model covers** (`node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main` lists them): compare the diff with the [model](.agents/skills/verify-sync-model/SKILL.md) and write the result on the PR, for the independent verifier to confirm. If a modelled step changes and the model doesn't hold it yet, update the model in the same PR. Run the model, with its mutants and witnesses, only when the PR changes the model or its script: it never reads Hum's code, so an unchanged model gives the same answer. Run `/maintain-formal-verification-skill` at the end of each milestone and before final QA.
- **If CI fails on `main`,** every lane stops merging. Rerun only the failing test, to rule out a machine glitch. If it still fails, one lane finds the PR and fixes it quickly or reverts it with a normal revert PR, never a force-push. Merging restarts when CI passes on `main`.
- **Reviews.** Don't request or wait for the Codex review on GitHub.
- **On the shared build Mac,** lint and small test files that start no database, server or browser run without `slot`, one at a time per lane. Typecheck, database tests, builds, installs and full runs go through `slot`.

## Agent skills

### Issue tracker

Track approved ticket splits and native dependencies in GitHub Issues. See [issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the five default triage labels alongside Hum's work-type labels. See [triage labels](docs/agents/triage-labels.md).

### Domain docs

Use one root glossary and the relevant architecture decisions. See [domain docs](docs/agents/domain.md).
