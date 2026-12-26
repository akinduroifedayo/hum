# #1494, slice 6: pictures

Never merge this branch. Every person, plant and record here is invented. Hum ran from a fresh copy with its own database, the real API and the web page in Chromium. The rules ran from a script outside the repo, as nothing in Hum starts them yet (#1504).

The work is on `claude/automation-1494-integration`. `layouts/` and `26` show `e0a001f38`. `20` to `29` show the same page, before a rule's history said `Event` in place of `When`. `01` to `09` show `3eba0e742`, before the quote marks and the editor's bar were fixed.

## What happens

| Picture | What it shows |
| --- | --- |
| 01, 02 | Five rules with their quiet lines; `More` with `Show what it did` and `Remove` |
| 03, 04, 05 | What a rule did: five, then the rest, then a rule that has done nothing |
| 06, 21 | The remove dialog, with a long name and a short one |
| 07, 09 | A run opens its work order; the rule's name there opens the rule |
| 08 | Before the fix: a long name left its quote marks on lines of their own. After: `layouts/1280-light-7-activity` |
| 20 | A Planner who lost the role with the list, the editor, `Show what it did` and the remove dialog open |
| 22 | After `Remove`: the list closes up, with the author's new name |
| 23 | `Show what it did` chosen after the role went: refused, and nothing opens |
| 24 | A Viewer's Activity: plain text, no link |
| 25, 26 | A rule's own history: a new name under the author's old one; a rule added, in words |
| 27, 28, 29 | Off since the restore on 24 Dec; two on again; the notice gone with the last such rule |
| 30 | `264056b25`, by touch at 320, 390, 767 and 1024: a wrapped name lines up with its number, with and without a state after it. Before: `layouts/390-light-1-list`, where rule 3 starts 12 px too high |

## Layouts

`layouts/<size>-<theme>-<screen>`, seven sizes in light and dark, with a 100-character rule name and five rules. `zoom200` is a 1280 × 900 window at 200% zoom. Every picture was looked at.

| Screen | What was seen |
| --- | --- |
| 1-list | Names wrap whole. From 767 down the buttons sit under the words |
| 2-more | The menu stays in the window. At 200% zoom it scrolls a little to show all of `Remove` |
| 3-remove | The name wraps whole; from 767 down it is a sheet from the bottom |
| 4-did | Five lines and `Show more`; at 320 a line wraps after the time |
| 5-editor, 6-preview | The bar cuts a long name with `…`; the heading below has it whole. From 640 down the bar shows only the name, as in Asset types |
| 7-activity | The name wraps with its quote marks |
| 8-entry | The panel shows source, rule, author and role; at 200% zoom its middle scrolls |

No page scrolls sideways and nothing runs off the side. At 767, 390 and 320, by touch, every target is at least 44 px. At 200% zoom with a mouse, buttons are 32 px, as everywhere in Hum.
