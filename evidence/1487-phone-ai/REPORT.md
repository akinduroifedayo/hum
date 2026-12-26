# Report: the phone says when a local model must be set up again (#1487)

Product `ab623f861c1b840afabced21d959b0f1f62b4130`, one commit on `08d3bb493e10636d2c5cf57e80a4ceeefd253840`. No server or database code changed.

| Item | Result |
| --- | --- |
| 1. One shared rule | Pass. `awaitsSetup` moved unchanged from the web to `packages/session`, and both apps import it. |
| 2. The phone's banner | Pass. `AI provider must be set up again`, a new key, with the alert icon, the line about manual work and no `Try again`. |
| 3. Every other reason | Pass. Same title and `Try again` as before, for each one named. |
| 4. No automatic call | Pass. One read on opening and one on reconnecting, none in ten minutes between. On after Off sends nothing. |
| 5. Roles | Pass. Only an Admin gets the banner. A Manager's screen has no button but Back; the other roles and a guest get no AI row. |

## Checks, on the final commit with a clean tree

| Check | Result | Exit |
| --- | --- | --- |
| `pnpm lint`, `pnpm typecheck` | clean | 0, 0 |
| `pnpm test:changed 08d3bb493…` | 19,829 tests, 0 failed | 0 |
| All of `apps/mobile` | 9,631 tests, 0 failed | 0 |
| The web's AI and after-restore tests | 140 tests, 0 failed | 0 |
| sync-model `--touches 08d3bb493…` | no covered code | 0 |

The new screen tests draw the shipped screen from its source, with its own API client, on iPhone and Android. `red.txt` is those tests against the old banner (9 fail). `red-imports.txt` is the very first run, before the shared rule had moved.

## Choices to know

- The brief puts the rule in `ai.ts` beside `siteToggleRequest`. That function is in `ai-overview.ts`, so the rule is there. Both files are exported by the same package.
- A lost token on a server that is also no longer offered (`profile_removed`, nothing saved) keeps the old title and `Try again` on the phone, as item 3 asks. The web says `must be set up again` there, as it did before.
- `afterFeatureSave` carries an unreachable status over a feature save. If someone set the provider up on the web while the phone's screen was open, the next feature save made the phone say `couldn’t be reached`. The phone no longer carries it over from this case (`red-set-up-elsewhere.txt`). The web still has that narrow case, because it was to stay exactly as it is.

## Not done or not seen

- Nothing was seen on a phone, simulator or emulator. Words, buttons and requests were checked in the drawn screen.
- The repo has no check that bundles the phone's JavaScript, so none was run. Typecheck covers its imports.
