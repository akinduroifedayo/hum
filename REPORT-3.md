# Webhooks, third step: `main` with program comments, the skipped list, DESIGN.md, Compose, a walkthrough

Branch `claude/1490-1499-webhook-integration`, on top of `d143aef26`. `REPORT.md` and `REPORT-2.md` are unchanged. Everything here is invented data on loopback receivers. No picture or recording is pushed.

| Commit | What it does |
| --- | --- |
| `3ab4d7f3f0e366ae1075afa06793509caf2b521c` | 1: merge of `main` at `dbe3572966ca63fe3748c7dc9a1ca8b7d19bccda` |
| `51c992ab5` | 2: program comments |
| `c89f06be3` | 3: the skipped count opens exactly what it counts |
| `73580f4edc8a1a8bd8ec41e16a0608e39f8e4775` | 4: DESIGN.md's own words. **Final** |

Parts 5 and 6 needed no change to the code. `main` had not moved when I finished.

## Results

All on the final commit, `73580f4ed`.

| Check | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| Whole suite | 21,370 pass, 0 fail, 5 skipped |
| `verify-sync-model --touches origin/main` | No covered code changed |
| `webhook-roles`, `-live`, `-payload`, `-skipped` | 5, 14, 43 and 11 pass |
| `webhook-export` (the canary), `-changes`, `-approvals` | 3, 3 and 10 pass |
| `webhook-delivery`, `-worker`, `-row`, `-admin`, `-routes`, `-setup` | 10, 8, 4, 13, 19 and 35 pass |
| `webhook-mail`, `-send`, `-address`, `-signature` | 1, 20, 8 and 2 pass |
| `full-export`, `full-export-records` | 45 and 3 pass |
| `agent-proposals` | 34 pass |
| `audit`, `audit-columns`, `audit-old-clients-1464` | 18, 2 and 12 pass |
| The walkthrough in the running app | 134 of 134 |
| The same script's inbox journey on `main`, `dbe357296` | 14 of 14 |

The suite by package: server 3,266, web 5,250, phone 9,630, session 2,457, database 344, tokens 131, sync 117, scripts 107, proofs 37, labels 22, i18n 9. Each ran by its own test command, in two groups side by side.

## 1. The merge

Two conflicts, the ones you named, resolved as you asked. `node scripts/api-docs.mjs` had nothing to rebuild. One inbox with a program's mention, a program's comment, a person's comment and a switched-off webhook shows each with its own name, badge and time: tested on the server, in the web model and in the phone model, and seen on the web.

## 2. Program comments

Two things were wrong, and both are fixed.

| Wrong | Now |
| --- | --- |
| A work order marked deleted was still sent for `work_commented`, `mentioned` and the PM summary | Nothing is sent. The change is `workOrderAt` in `webhook-payload.ts`, for that file's author to know. The cause is on `main` too: Hum's own route still answers a deleted work order. Nothing in Hum can delete one today |
| `comment_id` had no place in `CHANGE_POLICIES` | It is in: it names a comment the same reader can open. `returned_as` and `confirm_reached_at` stay out |

The rest was right, and now has tests.

| Checked | Found |
| --- | --- |
| Grant `commentOnWorkOrders`, given and removed | Only to Admin accounts at that site. The agent record in the payload shows it |
| Proposals `comment` and `comment_edit` | Made and decided are both sent. Every `closed_as` goes as it is: `comment_withdrawn`, `comment_edit_window`, `comment_changed`, `role_refused`, `mention_refused`. With `not_saved` the work order is gone, so nothing is sent |
| Proposed words and mentions | Never in `changes` |
| Agent or integration as author | Type, name and role are true, under the grant and when a person confirmed it. No key is named. A Requester or guest account gets none |
| Deleted, undone or at another site | Nothing for an asset or location that is deleted or undone, or a record at another site, on a first try, a retry and a resend. `readAuditEntry` doesn't check this itself: `proposalReadable` runs first and does |
| A work order whose own asset or location was undone | Hum's own read, its thread and its trail still answer it. The payload is sent and matches |
| Role lost between tries, and back before a resend | Nothing while it is lost. Sent on the resend, with what the role may see then |
| Export canary | No comment words, secret or address from the webhook tables in a package |

**Comment words, the proposal's own read against the trail entry:**

| Role | Proposal's own read (`commentView`) | Trail entry, and so the webhook |
| --- | --- | --- |
| Viewer, Technician, Planner | The words the comment has now | Nothing of the proposal's words. For `work_commented` and `mentioned`, only words still on the thread |
| Supervisor, Manager, Admin | All of them, with the history | The same |

So the entry never gives back what `commentView` hides.

## 3. The skipped count and its list

The count was right and the list was wrong, as you said. A test showed 5 rows for a count of 3 before the fix.

- **One rule:** `SKIPPED_SINCE_OFF` in `webhook-log.ts`. The row's count and the list both read it. The browser sends `skipped_since_off=true` with the webhook's ID and no time. With `result`, without a webhook, or with another value it is refused (400).
- **The chip** reads `Result: 2 events skipped`. Everything you listed for the menu, `×`, `Clear filters`, `Refresh`, paging, the sheet and a resend holds.
- **On, or off again, while it is open:** the server says which pause its answer belongs to. If an older page or the row names another one, the list loads again from the top. With no pause it is plain `Result: Skipped`.
- **The other two links** already opened exactly what they count. They have tests now.
- **Found on the way:** the log's paging kept milliseconds, so rows sharing one could be dropped between two pages. It keeps microseconds now.

Three choices, all easy to undo:

- Choosing in the `Webhook` chip, or its `×`, leaves plain `Result: Skipped`, because the count belonged to one webhook. The `Result` chip's `×` goes to `All`.
- An event counts from when Hum files it. One made in an earlier pause and filed in the next counts for the next.
- While the list loads, the chip shows the number on the row that was pressed.

**Guards I broke, to see them fail:**

| Broken | Result |
| --- | --- |
| The shared skipped rule, always true | 8 of 11 tests fail |
| `>` in place of `>=` at the pause | 1 fails: a restore at sub-millisecond times |
| Milliseconds in the paging cursor | 1 fails: more than two pages |
| Comment history shown to every role in `audit.ts` | 4 fail |
| Thread versions left unfiltered in `webhook-changes.ts` | 4 fail |
| `workOrderAt` without the reader's check | 1 fails |
| A request to an outside host, planted in a copy of the walkthrough | It is blocked, and the run exits 1 |

All were put back.

## 4. DESIGN.md

**`More filters (N)`: my table was wrong.** The code has it and always did. In the running app, at 390 in light and dark and at 200% zoom:

| Filters set | Shown |
| --- | --- |
| None | `More filters (2)` |
| One | Its chip, and `More filters (1)` |
| Both | Both chips |

That is line 6009: "Chips collapse to the active ones + `More filters (N)`". Nothing to change.

**Buttons that wait.** Every standard one on these screens has the fill, outline and words of line 888, with no fading, in light and dark. The walkthrough checks it in each picture. The one thing that fades is the `×` over a new secret, which is an icon button.

**Changed to DESIGN.md's words** in `73580f4ed`: `Tried about 10 times over 3 days.`, `Switched off` without a day, `No answer by 13:42.`, the webhook's own account as `Line board · Planner`, and no second heading over the list.

### For Ife

| | Exact words | Where | DESIGN.md now | Why it can't go | Picture that shows it |
| --- | --- | --- | --- | --- | --- |
| 1 | `Result: 2 events skipped` | The log's `Result` chip, opened from the count | 6037 to 6039: the count "opens them". 6078: filters are `Result` and `Webhook` | The list is narrower than `Skipped`. A chip that said `Skipped` would hide a filter | `skipped-04-those-two` |
| 2 | `Hum didn't answer, so 1 delivery may or may not have been sent again. Trying again won't send it twice.` with `Try again`. Then `1 delivery had already been sent again. Hum didn't send it twice.` | The log's foot, after a send with no answer | 6091 says how to send again, and nothing about a lost answer | Without it an Admin can't tell whether it went | `recovery-01-lost`, `recovery-03-settled` |
| 3 | `Hum is still sending 1 delivery, or stopped part way. Check again in a minute. If this stays, look at its tries before you send it again.` with `Check again` and `I've looked at the tries` | The same place | As above | A send that stopped part way holds up the others. The second button is the only way on | `recovery-04-unfinished` |
| 4 | The deliveries in question, as links: `Press board, Location created, 12:11` | Under 2 and 3 | As above | It is how the Admin finds the tries to look at | `recovery-01-lost` |
| 5 | `Hum hasn't settled the last send yet. Finish that one first.` | Beside `Send 1 again` | 6091 gives reasons for paused, off and read-only. 888: "The reason sits beside it" | The button waits, so it needs its reason | `recovery-02-waits` |
| 6 | `Hum didn't answer, so this test may or may not have been sent. Trying again won't send it twice.`, `Hum may have sent this test already. Send another if it didn't arrive.`, `Not sent. Hum can't use this address any more. Open Edit and save it to see why.` | Under the row, after a test | 6060 has three answers, and none of these | None of the three would be true | `recovery-05-test-lost` for the first. The others are in tests |
| 7 | `2 deliveries were sent again. 1 was accepted. 1 wasn't accepted.` · `Hum couldn't send 6 this time. You can send them again.` · `1 wasn't sent. What its webhook runs as may not see it, the webhook may have changed, or a try was already on its way.` · `1 result couldn't be loaded. Refresh to see it.` · `Nothing was sent.` and one reason: `A delivery is no longer in the log, or its webhook was removed. Refresh, then choose again.`, `A webhook is paused or switched off.`, `This workspace is read-only, so webhooks send nothing.`, `This version of Hum can't send it yet.` or `Try again in a minute.` | The log's foot, after a send | 6091 has only the line in the sheet | Pressing `Send 2 again` would say nothing | `skipped-11-sent`. The rest are in tests, and two in `screenshots-2/` |
| 8 | `Hum sends 100 at a time. Choose 100 or fewer.` | Beside `Send 120 again` | As row 5 | As row 5 | In tests |
| 9 | `Waiting to be sent` | `Result`, before the first try has ended | 6081 to 6086 have four results | `Trying again` would be untrue | `waiting-01` |
| 10 | `Webhook was removed`, `What the webhook runs as may not see this`, `Webhook no longer asks for this event`, `Webhook changed while this was being sent`, `Webhook's signing secret couldn't be used`, `Hum didn't send it` | `Skipped`, its reason | 6086 has three reasons | The log would give a false reason, or none | In tests |
| 11 | `This event was too large to send.`, `Hum can't send to this address.` | `Failed`, its reason | 6085: "The last answer, or the refusal's own words" | There was no answer, and no refusal in 6064 to 6071 fits | In tests |
| 12 | `What you typed for the webhook is kept.` with `Go back to it` | Under `Private addresses`, after its link was used | 6069 makes the sentence a link, and says nothing of the open sheet | What was typed would look lost | `private-02-kept` |
| 13 | `Add an address.` and `Edit`, in place of `Switch on and issue new secret` | A row after a restore that couldn't read its address | 6039 | The approved button could only fail there | `restored-01-row` |
| 14 | `New signing secret` waits: `This webhook is off. Switch it on first, then issue a new secret.` It isn't in the menu after a restore | `More` | 6058: it waits for 24 hours. 6039: after a restore the row's button does it | Hum refuses one while the webhook is off | In tests |
| 15 | `Only the person who asked for a report can open it, so nothing is sent for these.` | `Events`, under the report events | 6052 has a sentence for a role that can't see a record. Here no role can | The approved sentence would be untrue | `screenshots-2/43-picker-reports` |
| 16 | `Hum can't send to this kind of address. Use one that other computers can reach.`, `Nothing answered at this address. Check that the system there is running, then save again.` | Under `Address` | 6064 to 6071 have neither | An address can be refused for these two reasons, and no approved sentence is true of them | In tests |
| 17 | `This address is inside a private network.`, alone | Under `Address`, on an install that hasn't said what it is | 6068 and 6069 | Neither is true: it isn't Hum Cloud, and there is no `Private addresses` to go to | `screenshots-2/`, `unstated-1440-2-refused` |

For row 17 the Admin still isn't told what to do. My proposal, if Ife wants it: `This address is inside a private network. To allow it, whoever runs Hum must first set this install as self-hosted.`

**Dropped from the table,** because DESIGN.md settles it:

| Was in the table | Line |
| --- | --- |
| `More filters` on narrow screens | 6009, above |
| `Webhook delivery log` on the empty page | 6031: "`Webhook delivery log` is outlined beside a filled `Add webhook`" |
| `Edit` on a row whose account has no role | 6040 |
| The amber line, underlined | 6036: "The line opens those deliveries" |
| The reasons beside buttons for paused, off, read-only and unsaved | 6091: "it waits, with that reason"; 6060: "the button says which" |
| `Tries`, `Not tried yet.` | 6090: "each try with its time and answer" |
| `Couldn't load this delivery's tries.` | 3254, with its full stop beside a button |
| Messages under fields and above buttons | 886: "one sentence under it says what to do"; 6054: "A missing part is named under its field"; *Save fails* in the state table |
| The certificate sentences | 6067: "The first half names what is wrong" |
| Titles, `×` and `Cancel` of the dialogs | 890, and *Dialogs (web)* |
| `Agent proposals` as a group of events | 6052: "in groups by record" |
| `Paused` without a name, `Event` as a name | Nothing in Hum can show them today. They are there so that a gap is never blank |

## 5. Compose

I ran the built server (`apps/server/dist/index.js`, which the image runs) as an unprivileged user, on a fresh database with the owner and app roles that `compose.yml` makes.

| `HUM_AI_CONFIG` | What happened |
| --- | --- |
| Empty | Starts and `/health` answers. It prints `Webhooks: private addresses are refused until the HUM_AI_CONFIG file states "install": "self_host" or "cloud".` The setting isn't offered (`unstated`), and AI is off |
| A read-only file (`0444`) with `"install": "self_host"` | Starts with no such line. The setting is offered and starts at `refused`. AI is off |
| A path that is missing | Exits 1 with `AI settings: HUM_AI_CONFIG must name a readable JSON file`. The path isn't printed |
| A file that user can't read | The same |

**Not run: a container.** The `docker` command is here, but no daemon is, so there are no images either.

## 6. The walkthrough

In `walkthrough-3/`: `walkthrough.mjs`, two small helpers and `WALKTHROUGH.md`. The helpers are there because Hum refuses to send to this machine, so the server needs an invented DNS answer. That lives outside the product.

- **Web is affected.** So are **iOS and Android, by one inbox row**: every Admin of the site gets the notice, and the phone reads the same feed.
- The final script ran on a fresh Hum at the final commit: 134 checks, 85 pictures, 19 recordings, no request to another machine. The matched inbox Before ran on a fresh Hum at `main`.
- I looked at the pictures and at frames from the recordings. They stay in this session.

## Not run

- **On a phone.** The new row is covered by the phone's own model tests and by the feed it reads. No simulator, emulator or device was used.
- **On macOS.** The script uses nothing that only Linux has, but it ran on Linux alone, with Chromium in place of Google Chrome.
- **A container,** as above.
- **A real restore, in the running app.** The state after one was written to the throwaway database. A restore through Hum itself is in `full-export`.
- **Five script tests,** skipped because they start their own PostgreSQL and `DATABASE_URL` is set here.
- **The iPhone checks** inside the phone tests, which need a Mac.

## Failed on the way

- Nothing of Hum's failed on the final commit.
- The walkthrough failed several times while I wrote it, each time from a mistake in the script. The runs above are of the finished one.
- The first two starts of the throwaway Hum stuck at `pnpm install`, because my helper replaced this container's proxy certificate. It adds to it now.

## For the reviewer to look at

At 820 wide, a webhook name of 100 letters wraps to about ten lines in the log's column. DESIGN.md says a name wraps in the list (6105), and that names in the inherited log are cut with `…` (6008). I left it: `middle-02-log`.
