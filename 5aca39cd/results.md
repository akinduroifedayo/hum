# PR #1785 web visual review, head 5aca39cd: stopped early, no verdict

- Head `5aca39cd92554c3589f4f62be26e4ec00035d2a9`. Merge base with main, used as Before: `3af94971afeeb11d6ae7d43b099a3a06ad3f43e1`.
- Stopped on request: engineering review blocked this head. **Not a PASS and not a FAIL.**
- Everything driven was at 1440 x 900, light, in headless Chromium, signed in as Priya Nair (Planner).
- Fixture: Northfield Foods, plus work orders and comments added through Hum's own signed-in API (`scripts/seed.mjs`, `seed2.mjs`). No database writes.
- Real answer for an unknown record, taken from both running servers: **404 `{"error":"not_found"}`**, the same for history, comments, work order detail, checklist and a comment POST (`data/seed-head.json`, `notFound`; reusable stub in `data/stub-not-found.json`).
- **Stubbed:** every refusal, 500, aborted and held read below. For "all gone", the work order was also filtered out of the list answer and its other panels' reads were refused.
- **No Before pictures and no recording exist.** The base was launched and seeded but no base case finished.

## Cases

| Case | State | Expected | Observed | File |
|---|---|---|---|---|
| 1 Refused after loading | Finished on head, not on base | Entries, count, comments and `All activity` go; one message | Met for history only, comments only, and all reads. With all refused and no draft, the page's own message replaces the record | `data/t1.json`, `screenshots/head-A-*-refused-*.png`, `head-1c-all-gone.png` |
| 2 Other Kind, older page | Not run | | | |
| 3 Draft | Partial | Words stay and copy; one message; no contradiction | (b) refresh refused: met. (a) POST refused: only with the reads still OK, see E | `head-3b-draft-*.png`, `data/t2-console.txt` |
| 4 Stale header | Partial, no base picture | Page doesn't mislead | No draft: header goes. With a draft: title, `To plan`, `Edit` and `Change status` stay. Finding 1 | `head-3b-draft-page.png` |
| 5 Reconnect | Partial | Gone: message. Still there: all back | Both met for one-sided refusals. Never-gone record not run | `data/t1.json` |
| 6 Offline, unreachable | Not run | | | |
| 7 Late replies | Not run | | | |
| 8 Recovery | Partial | Try again restores; no loop | Try again restores entries, count and comments. The ten-second request count, Back and reopening did not finish | `head-A-*-recovered.png` |
| 9 Asset and request | Not run | | | |
| 10 403 and 500 | Partial | Existing handling | A 500 after a refusal keeps the unavailable message (case A). A first 500, and any 403, not run | `data/t1.json` |
| A Mixed answers, Try again | Finished on head | Nothing old while pending, after an abort or after a 500; only success restores | Met in both directions. Sampled every 25 ms and on every DOM change, each read held 1.2 to 1.5 s. 0 samples with old content. The abort stands in for a timeout | `data/t1.json`, `head-A-*-try-*.png` |
| B Same by reconnect | Finished on head | As A | Met in both directions, 0 samples with old content | `data/t1.json`, `head-A-*-reconnect-*.png` |
| C Sending once gone | Partial | No POST; draft copyable; after recovery posts once | 0 POSTs from the button, Ctrl+Enter, Meta+Enter and a forced form submit. Attach, @ and Comment disabled. Words selected and copied in full. Posting after recovery not run | `data/t2-console.txt`, `head-3b-draft-close.png` |
| D Draft cleared | Finished on head | Page settles by itself | Not while the caret stays in the box (watched 5 s more). 380 ms after leaving the box: title, status and actions gone, message shown, focus on it | `head-F-emptied-caret-in-box.png`, `head-D-settled.png` |
| E POST refused | Partial | No "didn't reach Hum" beside the message | Reads OK: only `Your draft is kept.` Finding 2. With all reads gone: did not finish | `head-E-*.png` |
| F Emptying the box | Partial | Box, caret and undo survive | Cut: box and caret stay and Ctrl+Z restores, the same as on a live record. Backspace: box and caret stay; undo inconclusive (script fault, below) | `data/t2-console.txt`, `head-F-*.png` |
| G Full-page message | Partial | A way back | No `Try again` on it, as on main. Reconnect and reopening did not finish | `head-1c-all-gone.png` |
| Edit in progress when gone | Not run | | | |
| Coverage: 390, dark, 200%, long text, reduced motion, accessibility tree, contrast, targets | Not run | | | |

## Findings, observed

None was judged as a blocker or not: the base comparison never ran.

1. **Medium. The record still looks live above the message while a draft is held.** Steps: open a work order, press Comment, type, go offline, let every read of it answer 404, come back online. Expected: the page doesn't present the record as current. Observed: `This work order isn't at this site any more.` sits in Activity while the header keeps the title, `To plan`, `Edit` and `Change status`. Checklist and Parts say `Couldn't get the checklist.` and `Couldn't load required parts.`, each with its own Try again. `screenshots/head-3b-draft-page.png`. It ends once the box is emptied and left. Holding the page for a draft is deliberate in this PR. Suggested: turn off the record's actions while it is known gone. `WorkOrdersPage.tsx`, near `pageRead`.
2. **Low. A refused comment gives no reason when the reads still succeed.** Steps: type a comment, answer only the POST with 404, press Comment. Expected: words saying it wasn't posted. Observed: only `Your draft is kept.`, with Comment still enabled. `screenshots/head-E-post-refused-reads-ok.png`. This mix needs the record to vanish for the POST alone, so it should be rare. `comments/Thread.tsx`, the `failure === "not_found"` line.
3. **Low. Tab from the emptied box lands in the top bar.** Steps: as 1, empty the box, press Tab. Observed: the page message shows and focus is on `Command menu`, not on the message. Leaving the box by blur puts focus on the message. `screenshots/head-F-after-tab.png`. Possibly a focus wrap; cause not established.

**Not a finding:** the Backspace undo failure in `t2-console.txt`. The script pressed Ctrl+Z ten times, which can undo past the restored words to the empty box. Rerun with one press at a time.

## Delayed POST

**No browser evidence: not driven.** Suspected from code only, high severity if real. `confirmed()` in `record-availability.ts` rejects an answer only while its refusal is still held. Recovery deletes that entry, and `confirmed()` does not compare the ask with the newest one answered. So a comment POST sent before the refusal and answered after recovery looks accepted, and `write()` in `comments/Thread.tsx` puts its older rows over the newer ones. To drive it: hold the POST, refuse both reads, recover with a newer comment present, then release the POST.

## Reuse on the next head

- `scripts/launch.sh <name> <sha> <web> <server> <pg>`, then `seed.mjs head|base`, `seed2.mjs head|base`, `t1.mjs` (A and B, about 25 s) and `t2.mjs` (1, 3, C to G on both sides).
- `h.mjs` has the stubs, hold and release, and the DOM sampler. Fix before reuse: its list filter must ignore a page that is closing, which is what crashed `t2.mjs`.
- `seed2.mjs` prints `bad_request` once per work order for a field Hum doesn't accept there. Harmless.
- Several pictures in `screenshots/` are byte-identical, because the state did not change between them.
- No script holds a password. Sign-in reads the synthetic one from the checkout.
