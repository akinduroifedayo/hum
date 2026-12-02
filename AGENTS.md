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
| Run locally (Postgres, server, web) | `pnpm dev` |
| Start, verify, stop (no leftovers) | `pnpm dev --check` or `HUM_DEV_EXIT_AFTER_READY=1 pnpm dev` |
| Phone app | `pnpm dev:mobile`, `pnpm dev:mobile:ios`, `pnpm dev:mobile:android` |
| Test one app or package | `pnpm --filter @hum/server test` (also `@hum/web`, `@hum/mobile`, `@hum/tokens`) |
| Test one file | `node --test apps/web/test/health.test.ts` |
| App and package tests | `pnpm test:apps` (runs `apps/*` and `packages/*`) |
| Proofs | `pnpm test:proofs` |
| Test everything | `pnpm test` |
| Lint and format check | `pnpm lint` |
| Apply format and lint fixes | `pnpm format` |
| Type check | `pnpm typecheck` (apps and packages) |
| Regenerate `tokens.css` after editing tokens | `pnpm --filter @hum/tokens generate` |
| Build | `pnpm build` |
| Bundle the phone app (no simulator) | `cd apps/mobile && CI=1 pnpm exec expo export --platform ios --platform android --output-dir dist` |

Tests run `.ts` files directly through Node's type stripping, so Node must be 22.18 or newer. Relative imports carry the `.ts` extension.

## Map

- `apps/server` (`@hum/server`): Hono HTTP server. `src/app.ts` builds routes from injected dependencies, `src/index.ts` wires env, Postgres and signals. `src/health.ts` is the `HealthResponse` contract that web and mobile import as a type.
- `apps/web` (`@hum/web`): React and Vite. Pure logic sits in `src/*.ts` with `node --test` tests, and components in `.tsx`. Vite proxies `/api` to the server.
- `apps/mobile` (`@hum/mobile`): Expo SDK 53. Entry is `index.ts`. Pure logic in `src/`, tested with `node --test`.
- `packages/tokens` (`@hum/tokens`): the one design token source (`src/tokens.ts`, values from `DESIGN.md`). It generates the web `tokens.css` (committed, checked for drift by a test) and the Expo `humTheme`. Tests compare it to `DESIGN.md`'s CSS, `theme.ts` and front matter, and check every contrast ratio in its matrix.
- `packages/`: other shared packages land here (data model #59, sync #63).
- Design token sample: web at `/tokens` (`apps/web/src/TokensSample.tsx`), phone from the `Design tokens` button on the home screen (`apps/mobile/src/TokensSample.tsx`).
- `scripts/`: `dev.mjs` (local runner), `postgres.mjs` (dev and throwaway test clusters), `dev-mobile.mjs`, `run-proofs.mjs`.
- `proofs/`: spec proofs. `offline-sync` and `pm-scheduling` are workspace packages; `import` and `parts-cost-ledger` have no dependencies.
- `.hum/`: local Postgres data and logs, gitignored. Delete it to reset the dev database.

## Conventions

- Keep route handlers pure: pass I/O in (copy `createApp({ checkDatabase })` in `apps/server/src/app.ts`) so tests use `app.request()` without a network.
- Put logic a UI needs in a plain `.ts` module and test that (copy `apps/web/src/health.ts`), rather than adding a browser test harness.
- Biome owns formatting and lint for code and JSON. It skips `proofs/`, Markdown and the generated `packages/tokens/tokens.css`.
- Colours, type, radius, spacing, shadow and motion come from `@hum/tokens` only: CSS custom properties on web (`var(--bg-sheet)`), `useHumAppearance()` on the phone (`apps/mobile/src/appearance.ts`), which follows the system light/dark and Reduce Motion settings. Never hard-code a hex in an app. Change a value in `DESIGN.md` and `src/tokens.ts` together, then regenerate.
- The server build emits with `rewriteRelativeImportExtensions`, so `.ts` imports become `.js` in `dist/`.

## Testing

- Prefer `node:test` with behavior assertions. Tests live in each app's `test/` folder.
- Server tests use `DATABASE_URL` when set (CI does this) and otherwise start a throwaway cluster through `scripts/postgres.mjs`. This needs `initdb` and `pg_ctl` installed locally.
- Before a PR: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` all pass. CI (`.github/workflows/ci.yml`) runs exactly these on Ubuntu with a Postgres 16 service.

## Deploy

Nothing deploys yet. CI is the only pipeline, with one Ubuntu job on GitHub's free allowance. Don't add macOS runners, cloud mobile builds or paid services.

## Boundaries

- Don't change test assertions or logic under `proofs/`.
- Don't add a LICENSE file yet. That waits for the pre-launch gate.
- Expo dependency versions follow SDK 53. Move them only as a deliberate SDK upgrade, never one package at a time.
- Ask before adding a new runtime dependency to an app.
- No PR merges while CI fails. Server-side branch protection isn't available for a private repo on GitHub Free, so this rule is enforced by people and not by GitHub.
- Merge authority: Granted by Ife on 2026-12-02 ("You have authority to merge. Please run the rest of the build autonomously"). Patch may merge verified PRs into `main` autonomously once ticket acceptance checks pass and pstack's independent verifier seat posts `PASS` or `PASS+NOTES`. Still pause and ask Ife for force-push to shared branches, data deletion, destructive migrations, production secrets, or public/customer messages.

## Keeping this file true

Update it in the same PR whenever a command, folder or convention changes. A wrong line here is worse than a missing one.
