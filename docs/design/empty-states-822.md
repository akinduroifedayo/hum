# Empty and calm states (#822)

Every empty or calm state on web and phone is one of the four cases in DESIGN.md › *Patterns on every screen* › *Quiet and empty states*, drawn with the anatomy in *Empty, Loading, Error and Offline* › *Empty*.

The mapping is the design lead's inventory, `EMPTY-STATE-INVENTORY-822.md` (Pass 2 visual review, 2026-12-11). It numbers each state W1–W30 (web) and P1–P15 (phone) and names its case. This page records what the code does for each one now. Where the two disagree, the inventory wins.

## The pieces

- **All done:** `QuietLine`, drawn as DESIGN.md's *The quiet line, measured*: the `check` at `20px` (`20pt`) in `--signal-clear-text`, a `10px` gap, the state's own title in Section title type, left on the section headers' edge and `18px` under what is above it. No card, tile, Plate, body, counts or button, no status role. Web `apps/web/src/shell/States.tsx` (each screen's CSS takes its own padding off the `18px`), phone `apps/mobile/src/shell/parts.tsx` (`spaceAbove`). The header keeps its own actions.
- **A way onwards from all done:** the screen's own list row under the line (Row title type, trailing chevron, the whole row one target), never a new part or a text link.
- **First use and permission-limited:** web `EmptyView`, phone `EmptyState` (or the screen's text anatomy). At most one action, the standard secondary, never a primary. Permission-limited has no action at all, never a disabled button.
- **Filtered to nothing:** text only, no art. The reset is the standard secondary; an offer such as `Flag “<query>”` is a second secondary under it.
- **Inside a section:** one `--text-secondary` line, no button.
- **Standard secondary:** web `hum-btn hum-btn--secondary`. Phone `SecondaryAction` (`apps/mobile/src/asset-types/ui.tsx`), and `EmptyState`'s action, which draws the same `buttonLook(…, "secondary")`.

## Web

| State | Case | What the code does now |
|---|---|---|
| W1 Work orders `All caught up` | All done | `QuietLine`. Body and `New work order` gone from the state; the header keeps `New work order`. Decided in `workOrdersEmptyOf` (`work-orders-model.ts`) |
| W1b `Nothing closed or cancelled yet` | First use | `EmptyView`, check-circle, title and body, no action. Unchanged |
| W1c Work orders search or filters | Filtered | Text only; `Clear search` or `Clear filters` secondary. `New work order` gone from the state |
| W2 `No work orders to show` | Permission | `doc` icon, title, body, no action. Unchanged |
| W3 Queue rail | Inside a section | One line; search's `Clear search` is the secondary |
| W4 Requests `No requests waiting` | All done | `QuietLine`. Tile, body and the `Approved · Merged · Rejected` line gone |
| W5 Requests queue list | Inside a section | One line; a search adds the secondary `Reset search` |
| W6 `Nothing to review` | All done | `QuietLine` |
| W7 `Nothing in the review queue` | All done | `QuietLine` |
| W8 Notifications | Named exception | Unchanged |
| W9 Flags `No flags waiting` | All done | `QuietLine`, only on the opening filters (`Status: Waiting`, `Location: All`). Plate, body and button gone. `Show added and dismissed flags` is a row of the sheet's flag table under the line. Decided in `flagsEmptyOf` (`flags-model.ts`) |
| W9b Flags with a place set or `Status: All` | Filtered | Text-only `EmptyView`: `No flags match these filters`, the chips' own words as the hint (`Status: Waiting · Location: Line 2`), secondary `Clear filters`, which puts both chips back. The chips stay as set until then |
| W10 Your flags | First use | Text line. Unchanged |
| W11 Locations and assets | First use / permission | Plate, title, body, one secondary: `Add location` for editors, else `New asset` for those who may add assets, else none |
| W12 Location contents | Inside a section | Unchanged |
| W13 Location tray search | Filtered | Text; secondary `Reset search`, then the flag offer as a secondary (the tonal style is gone) |
| W14 Tray assets | Inside a section | Unchanged |
| W15 Child assets | Inside a section | Unchanged |
| W16 Asset open work and history | Inside a section | Unchanged |
| W17 Audit trail | First use / filtered | Plate on a new ledger only; filtered is text with the secondary `Clear filters` |
| W18 Audit trail search | Filtered | Text; secondary `Clear search`. Unchanged |
| W19 Record activity by kind | Filtered | Filter tile gone; text and the secondary `Show all activity` |
| W20 Record activity, none | Inside a section | Unchanged |
| W21 Asset types, no custom types | First use | One secondary: `New asset type` for editors, else `Browse starter types`. No primary |
| W22 Asset types search | Filtered | Text; secondary `Reset search`, secondary `New type “q”`. Unchanged |
| W23 Type fields | Inside a section | Unchanged |
| W24 Planner week, no crews or shifts | First use | `Crews and shifts` is the real `hum-btn--secondary` (was the unstyled `hum-btn-secondary`) |
| W25 Planner backlog | All done / filtered | `Backlog is clear` is a `QuietLine`, body gone. Filtered: text and the real secondary `Reset search` |
| W26 Draft week `Nothing to draft` | Result panel | Text; `Dismiss` is the secondary. Unchanged |
| W27 Crews and shifts | First use | Dashed panel gone (`.sch-empty`); plain text anatomy, the Add button stays in the section head |
| W28 Delivery log | First use / filtered | Unchanged; filtered has the secondary `Clear filters` |
| W29 Meters on an asset | First use / permission | `Add meter` is the secondary in the empty; readers get the line and no control |
| W30 Meter readings | First use / filtered | Unchanged; filtered has the secondary `Show all readings` |
| Smaller text empties | Inside a section | Unchanged. Site switcher, Move and asset dialogs and People searches gained the secondary `Reset search`; People shows `Clear filters` only when a filter is set |

## Phone (iOS and Android)

| State | Case | What the code does now |
|---|---|---|
| P1 Work orders `All caught up` | All done | `QuietLine`. Closed view keeps `NoWorkOrders` with the check, title and body |
| P1b Work orders search | Filtered | Text only; `Clear search` is the `SecondaryAction` (was a text link) |
| P2 Today `Nothing on your list today` | Named exception until #820 | Unchanged |
| P3 Inbox conflicts | All done | `QuietLine` `Nothing to review`. Card and tile gone |
| P3b Inbox requests | All done | `QuietLine` with its own title `No requests waiting` |
| P4 Inbox feed | Named exception | Centered tray drawing (`art="inbox-tray"`); its button keeps the tonal look |
| P5 Flags `No flags waiting` | All done | `QuietLine`. Card and Plate gone; on the waiting view, `Show added and dismissed flags` is the screen's own row in an inset group under the line |
| P6 Your flags | First use | Unchanged |
| P7 Assets tab | First use / permission | Plate; `Add location` for editors draws the standard secondary; read-only has none |
| P8 Assets search | Filtered | Text only (`SearchEmpty`); `Reset search`, then `Flag “q”` as a second `SecondaryAction` |
| P9 Location level, child assets | Inside a section | Unchanged |
| P10 Audit trail | First use | Plate, no action. Unchanged |
| P10b Audit trail filters or search | Filtered | Text; `Clear filters` or `Clear search` is the centered `SecondaryAction` |
| P11 Asset types | First use / filtered | First use: one `SecondaryAction`, `New type` where allowed, else `Browse starter types`. Search: text only, `Reset search` and `New type “q”` as `SecondaryAction` |
| P12 Asset work | Inside a section | Unchanged |
| P13 Planner backlog | All done | `QuietLine` `Backlog is clear.` |
| P14 Draft week row | Result panel | `Dismiss` is the `SecondaryAction` (was a text link) |
| P15 My requests | First use | Unchanged |
| Smaller text empties | Inside a section | Unchanged. People search has the scope line and the secondary `Reset search`; Cost's `All` under an empty kind filter is the `SecondaryAction` |

## Left as gaps (each its own ticket)

- Phone comments thread draws nothing when empty; `mobile.comments.empty` is unused.
- Phone planner week has no "no crews or shifts" state.
- Web People says `No one matches these filters.` when an empty site has no filter set. Clear filters now shows only when a filter is set.
- Notifications empty ignores the selected filter on web and phone.

## Needs design

- **Requests `Decided today` row.** #147 shows decided-today counts under the empty. Neither app has a decided-today view for a row to open, so all done is the quiet line alone.
