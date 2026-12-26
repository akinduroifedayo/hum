# After-restore page (#1487): report

Base `551b19f73a77f950780ece1cdadc027fe476fd16`, product `98539d9a284e3f92ffd7f6410925032607ff7c20`, two commits. `cloud/1487-restore-loader` moved to `bdebb9b8` after the work began, and isn't merged in.

## Results

All 50 driver checks pass. `results.json` has each value.

| | Check | Result |
|---|---|---|
| a | Focus goes to the title after its line goes and after `Close this list`. A refresh 10 seconds later leaves it in the search box | Pass |
| b | Ada takes Mei's company role away through the real API with Mei's list open: list, badge and row go. The read that learns of it is answered 404, and none follows in 13 seconds | Pass |
| b, late | The same for Marco, with a read held that Hum had already allowed. Its late 200, with a list, changes nothing, and no request follows in 12 seconds | Pass |
| c | Switching site keeps the counts, makes no request, and the next refresh keeps its time | Pass |
| d | Each `Open` lands on its screen. Webhooks and Automation rules have none | Pass |
| e | A Planner and an Admin of one site see no row and send no request | Pass |
| f | A close answered 404 for a changed ID shows the new list, with no error | Pass |
| g | `localStorage`, `sessionStorage`, IndexedDB and Cache Storage hold no restore data | Pass |

## Changed in this round

The driver found one defect. At 390 px a company name with one word wider than the page ran past its edge and was cut off. `98539d9a` wraps it, with a test that failed first. Two early driver runs also failed for reasons of the driver's own: it didn't answer `Choose a site`, and it expected the tab `Agents` where Hum says `Agents & integrations`.

## How role loss reaches the page

Hum reads the session again when the server refuses something. Until then, a person who lost the role keeps the list they already had: up to 10 seconds with the page open and in view. In the late case the refusal came from People, which the person opened while the read waited.

## Needed from other owners

1. **Site IDs for mail and AI.** The contract gives counts only, so `Open` goes to the open site's page, which may not be the one left to set up. A list of site IDs for each would fix it.
2. **Filters in People.** `DESIGN.md` has `Open` lead to People filtered to the agents, the invitations, and `No password since the restore`. Those filters aren't on this base, so it opens the plain lists.
3. **Webhooks and Automation rules.** Their lines show when the count isn't zero, without `Open`. When the pages exist, add them to `openRestored` in `Shell.tsx`.
4. **The endpoints.** The route and shape are as agreed. A 404 in any form means there is no list. Any other failure on the first read shows `Try again` in place of the export panel, so a restore is never hidden.

## Choices worth a look

- A restore that leaves nothing to do goes straight to the normal page, so `… is back` never shows. `DESIGN.md` says the page returns after the last line, and doesn't cover this case.
- `Full export` was missing from the settings menu on six pages of the base (AI, Priority, Hold reasons, Close-out, Request links, Crews & shifts). The row now comes from a tray context, as `Import` does, so those pages show it without a change of their own.
- Times follow the open site's time zone, as on the rest of the page, so they change with the site.
- `Finished on 24 Dec at 10:05.`, the offline note and the close error are my words. `DESIGN.md` gives none.

## Not run

Real restore data end to end, a real touch screen, a screen reader, Safari and Firefox, and the browser's own zoom control.
