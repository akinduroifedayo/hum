# #1494, slice 8: before and after, a server with no engine, and imports that are undone

Never merge this branch. Every person, plant and record here is invented. Before is `main` at `d299033a6`. After is `c9f49c3b9` on `claude/automation-1494-integration`. Each ran from its own fresh copy and database, with the same sample people, in Chromium. Wide pictures are 1280 × 900 and narrow ones 390 × 844. In 01 to 03, the after copy also shows two notices, from the rules that had run there.

Nothing in Hum starts the rules yet (#1504). In 13 to 16 the server ran as it starts today, with nothing added. In the other pictures with runs or notices, a script outside the repo ran the engine.

## Before and after

| Picture | What it shows |
| --- | --- |
| 01-before, 01-after | A Manager's Settings, light. `Automation rules` is new |
| 02-before, 02-after | The same Settings list, narrow |
| 03-before, 03-after | The same Settings, dark |
| 04-before, 04-after | What each role may do, as an Admin. `Build, switch on and pause automation rules` is new |

## The page

| Picture | What it shows |
| --- | --- |
| 05-rules-light | A Planner's list of rules, light |
| 06-rules-narrow | The same list, narrow |
| 07-rules-dark | The same list, dark |
| 08-edit-and-preview | A rule being edited, with what it would have matched |
| 09-what-it-did | `Show what it did` |
| 10-paused | A paused rule, with who paused it and when |
| 11-remove | What Hum asks before it removes a rule |
| 12-one-list | One list of notices: an agent's mention with its badge and no name under it, and rules' notices from Hum |

## A server started the normal way, with no engine

| Picture | What it shows |
| --- | --- |
| 13-unwired-on-from-now | The Planner switches a rule on. Hum says `Line 3 breakdowns is on from now.` |
| 14-unwired-list-90s-later | 90 seconds after a matching work order: the rule is still on, with no count of runs |
| 15-unwired-what-it-did | `This rule hasn’t done anything yet.` |
| 16-unwired-nobody-told | The person it should tell has no notice |

## Imports that are undone

Two imports brought in Coil press, Coil pump and Quench fan, and the locations Paint bay and Paint booth. Coil pump was retired. Drive Motor and Line 3 were not imported. Right before the undo, each had a notice raised but not sent, and an event no rule had read.

| Picture | What it shows |
| --- | --- |
| 17-assets-import-undone | Quench fan is removed. Coil pump and Coil press are kept, hidden |
| 18-locations-import-undone | Both locations are removed |
| 19-before-undo-list | The rules before the undo |
| 20-after-undo-list | After it: two rules say their record is gone. The first two ran once more each, on Drive Motor and on Line 3 |
| 21-after-undo-location-gone | The rule on Paint bay says it was removed, and its preview is empty |
| 22-before-undo-notices | The notices before the undo |
| 23-after-undo-notices | After it: Coil press, Quench fan and Paint bay have left. Drive Motor and Line 3 have their later ones |
