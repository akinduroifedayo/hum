# Web visual review, PR #1778

- Verdict: **PASS**, Web only, on `58fd5b8f398dae156842114d9bfd8b2906aae132`
- Reviewer: independent, did not build the PR. Model: Claude Opus 5.6. Session: https://claude.ai/code/session_0164NbrVMcPqYRthsdv9NhSs
- Platform: headless Chromium 1243 (Playwright) on Linux, against `verify-hum` dev launches on fresh throwaway databases
- Before: merge base `072fc00cd55851abc50f02f50d362d6e7b89f06e`, same import. All data is invented.
- Names: `<head|base>-<width>-<theme>-<state>.png`. `head` is After. `1440zoom200` is 200% zoom of 1440 x 900, emulated as a 720 x 450 viewport at 2x density. `reduced` is reduced motion. Heights: 1440x900, 1024x768, 390x844, 320x640.
- Base cannot hold an exception, so exception shots are **Previews**. Compare them with a flag and a meter blocking the same import, and a Model edit with the same words.

## Recording: `web-1440-light-all-surfaces.webm`

| Time | What |
|:--|:--|
| 0:12 | `Undo Import 1` is blocked; 0:15 the row opens; 0:17 Escape; 0:18 reopened, then `Close` |
| 0:22 | Audit trail; 0:24 withdrawn, 0:27 added, 0:30 reason changed, each closed with Escape |
| 0:37 | Depanner DP-7 Activity; 0:43 Shrink Wrapper SW-2 Activity |
| 0:47 | Between screens, the fixture's `off` step withdraws the exception outside the browser |
| 0:51 | `Undo Import 1?` is offered; 0:53 `Keep it` |
| 0:56 | Audit trail shows the new withdrawal; 0:59 its entry |

## Steps and results

1. Undo dialog: blocked, row opened, Escape, Close, 1 and 2 exceptions, offered after `off`, `Keep it`. Pass.
2. Audit trail as Admin and Manager: list and withdrawn, changed and added entries. Pass.
3. Activity as Admin, Supervisor, Technician and (titles only) Manager. Entries show their detail in place; none opens on web. Pass.
4. Loading (`Checking`), failed, retried, empty search and offline (Activity). Pass.
5. Keyboard only on Undo and Audit trail at 1440: all reachable, focus visible. Focus return: see base problems.
6. No horizontal page scroll at any size, including a 500-character reason with a 70-digit string.
7. axe-core (WCAG A and AA) at 1440: no violations on the four views, head light and dark, base light. Lowest contrast measured in new text: 5.05:1 light, 6.77:1 dark.

## Findings (none block)

- Low: a mixed import's dialog says `Move or remove what depends on these assets and locations, then try again.` No web screen can withdraw an exception and an Admin may not. The sentence is the base's.
- Low: `withdrawn` shows `No` to `Yes` with no label, so the value alone can read backwards. The title is clear. The server's shared removal rule makes it.
- Low: at 1440 with an entry open, all three titles cut to `PM coverage exceptio…`. The open entry and the accessible name have the full title.

## Already on the base

- Closing the Undo dialog puts focus on the page heading, not on `Undo Import 1`.
- Closing an entry with its `×`, or in the overlay layout, drops focus to the page body.
- `Open AST-…` is missing from an asset's entry until Assets has been opened in that visit.
- React logs duplicate-key errors on the Assets page.

No screen reader was run. Accessibility results come from the accessibility tree and axe-core.
