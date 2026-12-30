# Web visual review: PR #1772, issue #1694

**Web: PASS.** Independent reviewer, model `claude-opus-5-6` (Claude Opus 5.6). Did not write the change.

- Head `cab2e14ede5f08bebafe0cd7a382652212f7babc`, base `93ab97a83ceb26b2695fed64fb212cb10d2b7ae9`; two separate verify-hum instances, `doctor` exit 0 on both.
- Headless Chromium on Linux. AI off. All people, plants and jobs are invented.
- References: DESIGN.md *Similar past fixes (#1461)*, **Order**, and the base build. The Paper boards could not be reached. DESIGN.md has no section called *Order of the record*.
- Phones not reviewed. CI suites not repeated.

## Carried to bd4f27d6

**Web: PASS on `bd4f27d6dacbce04605713ec53a068e1916621c2`, carried over.** Nothing was rebuilt or rerun: the builds ran on `cab2e14ede5f08bebafe0cd7a382652212f7babc`. Reviewer model `claude-opus-5-6`.

`bd4f27d6` is a direct child of `cab2e14e` (its only parent). It changes four files, all under `apps/mobile`: `src/work-orders/SimilarFixes.tsx`, `src/work-orders/similar-fixes.ts`, `test/similar-fixes-1516.test.ts`, `test/similar-summary-1520.test.ts`.

| Path | Git hash, the same at both commits |
| --- | --- |
| `apps/web` | `1a753c17c069c9146a52eb9a88d9bbd1837500b5` |
| `apps/server` | `11be8652fb4c3ff28b3cd89704106023d102961d` |
| `packages` | `4388eae4f01f4b701e0793515cb95c4acc6e18a3` |
| `scripts` | `cd5cb0120e1a2c4830c97ae1a05e7d93d5a78680` |
| `package.json` | `ff4c4b0c8f8b6fd2393ac634983d5f52c615b27c` |
| `pnpm-lock.yaml` | `884fc31550367044c6ffa94f2067cea5ac4d7bab` |

Every other root entry is the same too; under `apps`, only `apps/mobile` differs (`b04871f8` to `701c1bc4`). The web and server source, the web's Vite config and pages, the packages' source and `scripts/dev.mjs` hold no reference to `mobile/`, and `@hum/web` does not depend on `@hum/mobile`. Only tests and phone or lint scripts name it.

## Data

Made through the signed-in API, with no direct database writes. No default problem names a seal (the closest is `Leaking`), so Ada, the Admin, added `Seal leaking` to the Breakdown list. Codes are the same on both builds.

| Code | Job | Problem |
| --- | --- | --- |
| **WO-0005** | **P-101, oldest: the older seal repair** (guest assigned) | Seal leaking |
| WO-0006 | P-101, newer (guest assigned) | Noise or vibration |
| WO-0007 | P-101, newer | Overheating |
| WO-0008 | P-101, newest | Electrical fault |
| WO-0010 | P-202, another pump, newer than all of these | Seal leaking |
| WO-0009 | P-303, a third pump | Noise or vibration |
| WO-0012, 0013, 0017 | Open jobs on P-101 (matched pictures; guest; staff changes) | varies |

"Older" is by minutes: the product offers no backdating, so every row shows the same date.

## Order seen (page and API agreed every time)

| Recorded problem | Base, staff | Head, staff | Base, guest | Head, guest |
| --- | --- | --- | --- | --- |
| None | 0008 0007 0006 | 0008 0007 0006 | 0006 0005 | 0006 0005 |
| Seal leaking | 0008 0007 0006 | **0005** 0008 0007 | 0006 0005 | **0005** 0006 |
| Worn or broken part (no match) | not run | 0008 0007 0006 | not run | 0006 0005 |
| Other, "Seal leaking" typed | not run | 0008 0007 0006 | not run | 0006 0005 |
| Seal leaking again | not run | **0005** 0008 0007 | not run | **0005** 0006 |
| Cleared | 0008 0007 0006 | 0008 0007 0006 | 0006 0005 | 0006 0005 |

Open job on P-303 with a seal problem: 0009 0010 0008 on both builds. The seal repairs on other pumps are not lifted.

How it was changed: staff web saves a problem only through `Complete`, so Sam (Supervisor) used Complete, then `Back to In progress…`, with no reload after each change. To clear it, Ada made Problem optional for a while, and the page was reloaded before that step to pick the rule up. A guest changes it in place with `Save for later`. In the matched pictures of WO-0012 the problem was saved through the API as Dana, as her phone would.

## States

| State | Result | Evidence |
| --- | --- | --- |
| Desktop light 1440, before and after | Pass | `before/desktop-light.png`, `after/desktop-light.png` |
| Dark | Pass | `after/desktop-dark.png`, `after/guest-dark.png` |
| 390 px, light and dark | Pass, no sideways scroll, 44 px links | `after/390-*.png`, `after/guest-390.png` |
| 200% zoom | Pass. Emulated: 720 x 500 at 2x, not the browser's own zoom | `after/zoom200.png` |
| Long problem, title, cause, part | Pass, wraps, nothing cut | `after/long.png`, `after/long-390.png` |
| Empty | Pass | `after/empty.png` |
| Failed, then Try again | Pass, staff and guest | `states/failed.png` |
| Slow loading | Pass, one still skeleton, rest of page there | `states/slow-loading.png` |
| Reduced motion | Pass. The panel has no motion to reduce | `after/reduced-motion.png` |
| Changing the problem | Pass. Old rows give way to the skeleton, then the new list, about 0.03 to 0.3 s locally. Focus lands as on base. In Chromium the form stays put for a guest at 390 px, even with a 1.5 s delay | `server/staff-*.json`, `server/guest-*.json` |
| First link by mouse and keyboard, Back | Pass, opens WO-0005. Back returns to the same job and list. Focus: title (staff), Close out (guest). Scroll as on base | `server/navigation.json`, `states/keyboard-focus-*.png` |
| Guest sees only assigned work | Pass. Unassigned jobs and their lists answer 404 | `server/access.json` |
| Requester | Pass, refused on page and API (404) | `states/denied-owen.png` |
| Offline | Not run: web has no saved list. The blocked request covers a lost connection | |
| Text-only enlargement | Not run: sizes are in px, so a larger root size changed nothing. Zoom covers it | |
| Safari, Firefox, screen reader | Not run | |

## Findings

No blockers, and none caused by this PR.

Already in the base, same on both builds:

1. **Guest form is stale after `Save for later`.** Record `Seal leaking` as a guest and save. Expected: the form shows it. Observed: it shows the earlier value (`Choose…`), and following a link then asks `Discard your changes?` though everything is saved. `states/guest-stale-form-set.png`, `recordings/head-guest.mp4` at about 0:15. Suggested fix: remount the editor after the reload finishes, not before (`afterSave` in `GuestShell.tsx`).
2. Staff focus falls to the page body after `Complete`.
3. An open staff page does not notice a problem changed elsewhere until the job is read again. The list and the recorded problem stay consistent with each other.
4. A guest opening a job they aren't assigned reads `Hum couldn’t reach the server` instead of a refusal. Seen on head only; this PR does not touch that code.

## Recordings (H.264, pink dot is the pointer, added for the recording)

- `recordings/head-staff.mp4`: no problem 0:02, seal 0:08, changed 0:15, seal again 0:22, older job 0:24, Back 0:27, cleared 0:34.
- `recordings/head-guest.mp4`: no problem 0:01, seal 0:06, changed 0:10, cleared 0:14, false discard prompt 0:15, older job 0:16, Back 0:19.
