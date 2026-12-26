# Automation rules: states for a visual review

Named states of rules that raise work from meter readings (#1502), for a reviewer who didn't build them. Follow [visual review](../references/visual-review.md): it says who may review, what evidence each platform needs and how to report. This page only says how to reach each state. The journeys are in [Automation rules](automation-rules.md). [dev-fixture-automation.mjs](../../../../scripts/dev-fixture-automation.mjs) builds the states.

## Build them

Start the launcher with `HUM_FIXTURE=automation`. Against a running local Hum whose database is new:

```sh
HUM_FIXTURE=automation HUM_URL=<api> DATABASE_URL=<database> pnpm dev:fixture
```

It takes about ten seconds. It refuses any `HUM_URL` or `DATABASE_URL` that isn't on this computer, and any database but the fixture company's. Run it again and it adds only what is missing. It prints the code of each work order a rule raised. Everything is dated today, because a preview counts the events Hum itself recorded.

## Task and platforms

The task: a Planner makes a rule that raises work when a reading passes a limit, sees what it would have done, switches it on, and a Technician can tell from the work order why it is there.

| Platform | Affected | Why |
|---|---|---|
| Web | Yes | The list, the editor and its preview, `Raised by rule` on a work order, Activity, the Inbox and `Manage` |
| iOS, Android | Yes, each on its own | The Inbox shows two new notices, from a rule and from Hum pausing one, with a new icon. A notice about a location or a PM opens that record. Work Hum raised syncs to the phone with no person as its creator. The app draws no rules page, and nothing about the rule on a work order: `apps/mobile` doesn't read `raised_by_rule` |

Each affected platform gets its own review, and a narrow browser can't stand in for a phone. For the phones, start with [ios.md](../references/ios.md) and [android.md](../references/android.md).

References, to compare with a shipped screen: `DESIGN.md` › *Automation rules (#412)*, which has no boards; the shipped *Work order approvals* settings page for the rows, and a request's origin on a work order for `Raised by rule`.

## States

Priya opens the rules by `Manage`, then `Manage` at the top of the page. They have no address of their own. Ada chooses a site after signing in. All are at D02 unless the row says otherwise. For Before, run the plain fixture on `main`: `Check cooling fan F-304 vibration` and `Manage` are in both. The rules pages and `Raised by rule` are new, so label those shots Preview. For every row: light and dark, 1440, 900 and 390 wide, and 200% page zoom.

| State | Account | Open | Expect |
|---|---|---|---|
| Rule for one meter, limit changed since | Priya | `Hot bearing on M-304`, then the order `Check the hot bearing on M-304` | The rule says `over 95 °C`; the order still says `limit 90 °C`, and `Matched again at 97 °C` |
| Rule for a kind of meter | Priya | `Air pressure too high` | `any counter over 6 bar` |
| Matched once | Dana | The order on Case Erector CE-1 | The reading that raised it and no `Matched again` |
| Matched again once, three times | Dana | The orders on Tray Sealer TS-4 and Bag Sealer BS-4 | One line, then three; no button |
| Matched again more than three times | Dana | The order on Ribbon Mixer MX-2 | Three lines and `Show all 5` |
| Emergency work | Dana | `Find and stop the ammonia leak` | `Priority 1`, and the rule as its origin |
| Fills, raises and tells | Priya | `Labeller breakdowns` | The breakdown has Crew B. The order the rule raised names the rule and no reading. Dana has one notice |
| Flagged reading waiting | Sam | Assets › `Readings to check` › Glue Pot GP-1 › `Meters` › `Glue temperature` | 120 °C waits and `Glue pot too cold` has raised nothing. Confirm it: one order within a few seconds. This uses the state up |
| Preview, no matches | Priya | `Preview: no matches` | `Would not have matched anything.` with what to do |
| Preview, a few, one voided since | Priya | `Preview: a few, one voided since` | Four matches; 88 °C says `voided since` |
| Preview, more than 100 in one hour | Priya | `Preview: more than 100 in one hour` | Amber: `Would have run 130 times in one hour on <today>. Hum pauses a rule at 100.` `Switch on` works. Type 2.385 as the limit for 101 and 2.395 for 100: the line goes, and nothing else moves out of place |
| Meter gone | Priya | `Gearbox oil too hot` | On the row and under the field, amber: it was removed, choose another |
| Asset taken back by an import undo | Priya | `Tray washer changed` | Amber: `Tray Washer TW-9 was retired or removed. Choose another asset.` No matches |
| Paused by a person | Priya | `Warm motor, night shift` | `Paused by Priya Nair`, the switch off |
| Paused by Hum | Priya | `Conveyor vibration`; also from the notice | `Paused by Hum`, why, and `Review and resume` |
| Long names | Priya, Dana | `Combustion air blower RTO-2…` and its order | Everything wraps. Only the page’s path is cut short, over the whole name in the heading |
| Can't build rules | Dana | `Manage`; any raised order | No `Automation rules`; the rule’s name is plain text |
| Site with no meters, no rules | Ada, at Waco Depot 1 | The list, then `Add the first rule` with a `Reading` | `No automation rules yet`; the meter list says `No results` |
| Notice on a phone | Dana, Priya | The Inbox on iPhone and Pixel | `Work order created · rule “Labeller breakdowns”` for Dana; `Hum paused “Conveyor vibration”…` for Priya |

## Other conditions

| Condition | How |
|---|---|
| Loading | Delay `GET /api/sites/*/automation-rules`: still rows. Delay `POST …/preview`: the last answer stays, with `Working it out…` |
| Failure and recovery | Fail the list: `Couldn’t load the automation rules` and `Try again`. Fail the preview: `Couldn’t work this out` and `Try again`; `Switch on` waits and `Save rule` doesn't |
| Offline | Go offline in the editor: the words stay, the foot says why it can't save. Come back: it can |
| Permission lost | Do this last: it pauses the rules Priya built. As Ada, change Priya from Planner to Technician while Priya has a change unsaved. Nothing moves until Priya presses `Save rule`: then the list shows, with `You can’t build rules here`, and the change isn't saved. Make Priya a Planner again and load the page: the rules say `Paused by Hum`, why, and `Review and resume` |
| Keyboard | Tab goes field by field, then `Close` and `Switch on`. On an order, Enter on the rule's name opens the rules; browser Back puts focus on the name again |
| Screen reader | The answer and the amber line are one polite region: a change to either reads both |
| Reduced motion | Nothing in the preview moves. Check the lists and menus |
| Touch | On web below 768 the rule's name on an order is 44px tall, so its line is taller |

Doesn't apply: a rules page on phones, which isn't built; an order waiting for approval (#1481), which isn't on `main`; and a date other than today in the amber line, which only time brings.
