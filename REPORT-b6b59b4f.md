# Web visual review, PR #1774, head b6b59b4fdb74a13038b13758e3b1511e57fd5f96

Verdict: PASS. Invented fixture data only. Files `30-*` are from b6b59b4f; `21-look-*`, `21-old-head-*` and `21-slowall-*` are from 030bd0ee; `21-BASE-*` are from main at 93ab97a8.

| Check | Result |
| --- | --- |
| Restart, delayed reconnect, asset page and work order page | Save stays off from the drop until the newest read answers; no request from Enter; corrected start shown, typed end kept; one request, one stop. `30-main-*` |
| Quick flips, answers out of order | Only the newest read turns Save on. Late answers with the old start change nothing. `30-flips-*` |
| Newest read fails; corrected start later than typed end | Held or refused with a true reason; both recoverable. `30-fail-*`, `30-later-*` |
| Same replay on 030bd0ee | Old fault: Save on with the old start for about 350 ms before any new read answered. `21-old-head-*` |
| Draft, lost answer, close, slow save | Pass. `30-draft-*`, `30-lost-*`, `30-slow-save-*` |
| Same stop corrected by a Supervisor | Pass. `30-same-stop-*` |
| Permission or assignment lost mid-form | Pass, with the BASE problem below. `30-removed-*`, `30-assignment-*` |
| 768 to 900 px | Pass at normal text. At 200% text the table fits from 768 to 899. `30-width-*` |
| List reads | No repeated reads when idle; load failure recovers; switching assets never shows the first one's stops. |

Known, not blocking:
- BASE has it too: on the work order page, if the assignment is lost across a drop and the machine has no stop, the open form disappears. `21-BASE-*`
- At 900 to about 930 px with text alone at 200%, the last column runs up to 54 px past the panel; the pane scrolls sideways to it. `30-over-*`

`30-all-results.txt` holds the raw results. In it, unit numbers are shifted between runs. The 200% text was made by doubling font sizes in the page, not with a browser setting.
