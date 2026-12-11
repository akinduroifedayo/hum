# Empty and calm states (#822)

One idiom for empty and calm screens on web and phone, per DESIGN.md *Pass 2 look* › *Quiet and empty states* and *Empty, Loading, Error and Offline* › *Empty (whole view)*.

## The idiom

- **Calm screen:** one flat quiet line on the wash, the green check and one sentence (`Nothing needs you right now`). No card, no button. Phone: `QuietLine` in `apps/mobile/src/shell/parts.tsx`.
- **Whole-view empty:** web `EmptyView` (`apps/web/src/shell/States.tsx`), phone `EmptyState` (`apps/mobile/src/shell/parts.tsx`). The Plate scene, or a named variant's feature icon. The phone Inbox feed draws its tray (`art="inbox-tray"`). Then a title, a body and the standard secondary.
- **Search with no hits:** text only, no panel or art. Then a secondary `Reset search` (or the screen's named reset). Phone: `SearchEmpty` in `apps/mobile/src/asset-types/ui.tsx`.
- **Next place:** a plain list row, `Label · N open ›`, never a text link. Phone Today uses `Section` with `InfoRow`.
- **Standard secondary:** web `hum-btn hum-btn--secondary`. Phone `SecondaryAction` (`apps/mobile/src/asset-types/ui.tsx`), or `EmptyState`'s own tonal button inside its panel.

## Inventory

Idiom key: **Calm** quiet line, **Whole** whole-view empty, **Search** text-only search empty, **Line** a one-line list empty inside a populated screen, **Next** next-place row.

### Web

| File | Case | Idiom now | #822 change |
|---|---|---|---|
| `work-orders/WorkOrdersPage.tsx` | List, no rows in a view | Whole, check-circle icon (#144 named variant) | Now `EmptyView`; `+ New work order` secondary on Open when allowed |
| `work-orders/WorkOrdersPage.tsx` | List, filters left no rows | Whole, text only | `Clear filters` secondary first, then `+ New work order` |
| `work-orders/WorkOrdersPage.tsx` | List, search left no rows | Search | `Clear search` secondary |
| `work-orders/WorkOrdersPage.tsx` | Queue rail, search left no rows | Search | `.audit-link` became a secondary `Clear search` |
| `planner/PlannerWeekPage.tsx` | Week and rail empties | Whole and Line | `hum-btn-secondary` (no CSS rule, drew the primary fill) became `hum-btn--secondary` |
| `labour/TimeSheetExportDialog.tsx` | Search left no people | Search | `.audit-link` became a secondary `Reset search` |
| `meters/MeterScreens.tsx` | Asset with no meters | Whole | `Add meter` ghost became secondary in the empty only |
| `people/PeoplePage.tsx` | Search left no people | Search | Scope line `Searching people at {site}.` and a secondary `Reset search` |
| `people/PeoplePage.tsx` | Filters left no people | Whole, text only | Secondary `Clear filters` |
| `asset-types/AssetTypesPage.tsx` | Custom filter, no custom types | Whole | `Browse starter types` secondary first, then `+ New asset type` secondary (was primary) |
| `requests/TriagePage.tsx` | Search left no requests | Search | Secondary `Reset search` |
| `requests/TriagePage.tsx` | Nothing to triage | Whole, check-circle (#147) | None |
| `shell/SiteSwitcher.tsx` | Search left no sites | Search | Secondary `Reset search`; focus stays in the search |
| `locations/MoveDialog.tsx` | Move target search, no hits | Search | Secondary `Reset search` (the field has no clear button) |
| `locations/AssetDialogs.tsx` | Asset move search, no hits | Search | Secondary `Reset search` when there is a query (the field has no clear button) |
| `flags/FlagsUI.tsx` | No flags | Whole, Plate | None |
| `shell/WorkSheet.tsx` | Site with no assets | Whole, Plate | None |
| `audit/AuditTrailPage.tsx` | No trail entries | Whole, Plate | None |
| `conflicts/ConflictInboxPage.tsx` | Nothing to review | Whole, check-circle | None |
| `notifications/NotificationList.tsx` | No notifications | Whole, bell icon | None |

### Phone (iOS and Android)

| File | Case | Idiom now | #822 change |
|---|---|---|---|
| `work-orders/TodayScreen.tsx` | All done | Calm, then Next | `Nothing needs you right now`, then `All work orders · N open ›` |
| `work-orders/TodayScreen.tsx` | Nothing assigned | Whole, then Next | `Start a Breakdown now` is `SecondaryAction`; `All work orders` text button became the next-place row |
| `work-orders/WorkOrdersScreen.tsx` | List, no rows in a view | Whole, flat check icon (#144 named variant) | `NoWorkOrders` draws its action as a centered `SecondaryAction` |
| `work-orders/WorkOrdersScreen.tsx` | List, search left no rows | Search | Secondary `Clear search` |
| `shell/PhoneShell.tsx` | Today tab with no read access | Whole, flat today icon (`NoWorkOrders`) | Inherits the secondary |
| `inbox/NotificationFeed.tsx` | No notifications | Whole, Inbox tray | Bell icon became the tray, 128×79pt, 88×55pt at large text |
| `inbox/InboxTab.tsx` | Requests list empty | Whole, check icon | Own copy (`No requests waiting`), no longer the conflicts body |
| `inbox/InboxTab.tsx` | Conflicts list empty | Whole, check icon | None |
| `flags/FlagsScreen.tsx` | No flags waiting or handled | Whole, Plate | `Show handled` / `Show waiting` is the empty's action; the loose text button is gone |
| `asset-types/AssetTypesScreen.tsx` | Search left no types | Search | Tile dropped; `Reset search` and `New “q”` are `SecondaryAction` |
| `asset-types/AssetTypesScreen.tsx` | Custom, archived, load failed | Whole, type tile | Actions are `SecondaryAction` |
| `locations/AssetsTab.tsx` | Search left no assets | Search | Panel became `SearchEmpty`; `Flag “q”` is `SecondaryAction` |
| `locations/AssetsTab.tsx` | Site with no assets | Whole, Plate | None |
| `people/PeopleScreen.tsx` | Search left no people | Search | Scope line `Searching people at {site}.` and a secondary `Reset search` |
| `cost/CostReadout.tsx` | Kind filter left no lines | Line | `All` sits under the empty line as `SecondaryAction`; with lines it stays in the chip row |
| `cost/AssetCostRollup.tsx` | Kind filter left no lines | Line | `All` under the empty line as `SecondaryAction` |
| `audit/AuditTrailScreen.tsx` | No trail entries | Whole, Plate | None |
| `documents/DocumentsEntry.tsx` | Record with no documents | Line, title only | None: DESIGN.md gives only the title (*Needs design*) |

## Needs design

- **Phone work order list, open view empty.** The Empty row asks for the Plate and a pointer to `+`. DESIGN.md #144 names the muted check variant instead, and `+` means a new work order or a Breakdown depending on role. There are no words for the pointer.
- **Phone documents empty.** DESIGN.md gives `No technical documents yet` with no body.
- **Asset types action order.** The *Asset types* section (Empty, `54-13`) lists `+ New asset type` before `Browse starter types`. The Empty row leads with the reset. Web follows the Empty row; phone keeps its order.
- **Phone Requests empty card.** #147 also shows a `Decided today` summary under the empty. The phone has no such card.
