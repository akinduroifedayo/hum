# Webhooks, second step: `main` merged, readings, install, controls, approvals, proposals

Branch `claude/1490-1499-webhook-integration`, on top of `6f986e132`. `REPORT.md` is the first report and is unchanged. Everything here is invented data on loopback receivers.

| What | Commit |
| --- | --- |
| Merge of `main` at `9269127379144d3cf212281c9d88b9df0dc44c90` | `29a357d0635dd460e42d0e51080f318af3805e21` |
| Merge of the proposal read at `33fc473da959c99ea58266e57adae079d53d5cfe` | `f134a74e58e366a66ecae5276f40a4d64d1c2189` |
| **Final** | `d143aef263a5f78584b8cc3920a96276297e4cf0` |

| Commit | What it does |
| --- | --- |
| `a369bcc5d` | 2: meter readings and their grant |
| `9d7d28b15` | 3: an install nobody stated allows no private address |
| `3551536b3` | 4: the `Since` filter goes. Alone in its commit, so a revert brings it back |
| `2f090276f` | 4: the other controls DESIGN.md doesn't have |
| `059f9fb05` | 7: a proposal of a kind or status Hum doesn't know isn't sent; nine kinds in the tests |
| `469fb130d` | 7: the picker's test covers every kind of proposal |
| `c1def03eb` | 6: approval events |
| `d143aef26` | One sentence in the verify-hum webhook guide: why the skipped list can be longer than its count |

## Results

All on the final commit, `d143aef26`, except the running app (part 5), which ran on `c1def03eb`, one guide sentence earlier. Speed, the byte comparison and the broken guards ran on the commits before it, as each part was built.

| Check | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `verify-sync-model --touches origin/main` | No covered code changed |
| Whole suite | 21,005 pass, 0 fail, 5 skipped |
| `webhook-roles` | 5 of 5 |
| `webhook-live` | 12 of 12 |
| `webhook-payload` | 35 of 35 |
| `webhook-export` (the canary) | 2 of 2 |
| `webhook-approvals` | 10 of 10 |
| `full-export` | 39 of 39 |
| `agent-proposals` | 34 of 34 |

The suite by package: server 3,022, web 5,212, phone 9,589, session 2,441, database 321, tokens 131, sync 117, scripts 104, proofs 37, labels 22, i18n 9. The five skipped are script tests that start their own PostgreSQL and don't run when `DATABASE_URL` is set, as it is here. Two iPhone checks inside the phone tests need a Mac and didn't run.

Each package ran by its own test command, in two groups side by side, rather than as one `pnpm test`.

## 1. The merge of `main`

Five conflicts, the ones you named. `agent-policy.test.ts`, `docs/full-export.md` and the imports of `full-export.test.ts` keep both sides. The two files in `apps/server/data/api/` were built again with `node scripts/api-docs.mjs`. No existing migration was edited.

## 2. The new grant and meter readings

| Checked | Found |
| --- | --- |
| `agents.detail()` and `meters.detail()` without `reads` | Both were wrong, as you thought. A `recordMeterReading` grant event showed a grant that its own agent record lacked, and a program's reading named the wrong source. Both now get every kind Hum has (`agentWrites`). I found no other call of that kind in the webhook code |
| `agent_proposal.meter_id` | Added to `CHANGE_POLICIES`: it names the meter the proposal is about, which the same reader can open |
| `agent_proposal.returned_as` | Stays out. It is a code for the person who decides |
| Who is sent a `meter_reading` proposal | Every role that reads the site; never a Requester, another site's webhook, or an account that lost its role |
| A program's own reading, and one a person confirmed | Actor, role and source are true in both. No key, hash or part of a key |
| An asset removed by an import undo | Nothing on a first try, a retry or a resend |
| Grant events for `recordMeterReading` | Only to an Admin account at that site |

Leaving `meter_id` out, or letting `returned_as` in, each fails a test.

## 3. An install nobody stated

`parseAiConfig` now also says what the file states (`statement.stated` is `self_host`, `cloud` or null). Webhooks read only that. AI and push still read `install`, with their old default.

| | Private address on save, send, test, resend, switch-on | The setting | The page |
| --- | --- | --- | --- |
| `self_host` stated | As before: only where the site allows it | As before | `Private addresses` panel |
| `cloud` stated | Refused | Refused, `cloud_install` | No panel, the Hum Cloud sentence |
| Not stated, or no file | Refused, whatever is stored | Refused, `install_unstated` | No panel, `This address is inside a private network.` |

At start the server prints one line, with no address or path:
`Webhooks: private addresses are refused until the HUM_AI_CONFIG file states "install": "self_host" or "cloud".`

- **Checked:** the server starts with a file of just `{ "install": "self_host" }`, and AI is off.
- **Breaking the guard** three ways failed 5, 3 and 2 tests.
- **One thing you didn't ask for.** The Compose set-up had no way to hand the container this file, so such a self-hoster could never have stated the install. `deploy/self-host/compose.yml` and `.env.example` now pass the existing `HUM_AI_CONFIG` through, read-only. Its test reads the files; **I didn't run it in Docker**.
- A stored `https` or `http` setting counts for nothing until the file states the install. Only development copies can hold one, as webhooks aren't on `main` yet.

**Proposed sentence for an unstated install**, for Ife: `This address is inside a private network. To allow it, whoever runs Hum must first set this install as self-hosted.`

## 4. Controls against DESIGN.md

**Removed:**

| Control | What does the job now |
| --- | --- |
| `Since 14:05` chip and the server's `since` parameter | The skipped link opens `Result: Skipped` and that webhook. **Cost:** the list can hold more than the count, because it also has skips from an earlier pause, and deliveries Hum was still trying again when the webhook was paused. So the two can differ on a first pause: in the app the row said `2 events skipped` and the list had 5. The filter is always shown |
| `Choose all shown` | Tick the rows |
| `Clear` beside `3 chosen` | Untick the rows |
| `Dismiss` on a settled notice | `Refresh`, or changing a filter, clears it |
| `Close` beside a secret that didn't arrive | The sheet's `×` |
| `Go to Private addresses` | The approved sentence is the link, as DESIGN.md says |

**What still differs.** "Now" is what DESIGN.md 6021-6117 says, or *Delivery log* from 5967. Nothing in DESIGN.md was edited.

### Controls

| On the page | Where | DESIGN.md now | Text to add | If Ife refuses |
| --- | --- | --- | --- | --- |
| `Try again` and `Check again` in the notice after a send with no answer | Log, above the rows | Nothing about a lost answer | `When Hum doesn’t answer a send, the log says it may or may not have gone and offers Try again, which never sends twice. While Hum is still sending, it offers Check again.` | The Admin can't tell whether it went, and may send it a second time |
| `I’ve looked at the tries` | The same notice, when a send stopped part way | Nothing | `A send that stopped part way keeps other sends waiting until the Admin presses I’ve looked at the tries.` | Either nothing can be sent by hand any more, or a second send becomes easy |
| `Deliveries to look at`, a list of links | The same notice | Nothing | `The notice lists the deliveries it is about, each a link to its sheet.` | The Admin can't tell which ones to check before sending again |
| `Go back to it`, after `What you typed for the webhook is kept.` | Page, after following the link to Private addresses | The sentence is a link. Nothing about the open sheet | `The link closes the sheet and keeps what was typed. A line above the list says so and has Go back to it.` | `Add webhook`, or that row's `Edit`, still opens it again, but nothing says it was kept, and opening another drops it |
| `Edit` on the row after a restore, while the address is missing | Row | `Switch on and issue new secret` | `While its address is missing the row says Add an address. and has Edit instead.` | The button shown can only fail. `More › Edit` still works |
| `Webhook delivery log` when there are no webhooks | Empty page | `Add webhook`, the only filled button | `The outlined Webhook delivery log button stays.` | After the last webhook is removed, 30 days of its deliveries can't be reached |
| `New signing secret` is disabled while a webhook is off, and isn't there after a restore | `More` | It waits for 24 hours after a new one | `It also waits while the webhook is switched off, and isn’t shown after a restore, where Switch on and issue new secret does it.` | It could be pressed and would be refused |
| `Edit` is a button on the row when the account has no role | Row | `Edit` | None: it matches | — |
| The amber trouble line is underlined | Row | `The line opens those deliveries` | `The line is underlined, as a link.` | It looks like plain text |
| No `More filters` on narrow screens | Log | Inherited: chips collapse to `More filters (N)` | `The two filters both stay in view on narrow screens.` | Two chips fold behind a third |

### Words

| On the page | Where | DESIGN.md now | Text to add | If Ife refuses |
| --- | --- | --- | --- | --- |
| `Tried 11 times over 3 days.` | Row, switched off | `Tried about 10 times over 3 days.` | `Tried 11 times over 3 days.` | Drop the exact count |
| `Switched off, 24 Dec` | Row | `Switched off` | `, with the day` | Drop the day |
| `Paused, 24 Dec` | Row, when who paused it isn't known | `Paused by Priya Natarajan, 22 Dec` | `Without a name when Hum doesn’t know who.` | Needs another word for that case |
| `No answer at 13:42.` | Row, in place of `Last answer: 503 at 13:42.` | Nothing | `No answer at 13:42. when nothing answered.` | The line would have no reason |
| `Waiting to be sent` | Log result, before the first try | Four results | `Waiting to be sent, clock icon, quiet text` | The row would have to say `Trying again` before any try |
| `Webhook was removed`, `What the webhook runs as may not see this`, `Webhook no longer asks for this event`, `Webhook changed while this was being sent`, `Webhook’s signing secret couldn’t be used`, `Hum didn’t send it` | Log, `Skipped` | Three reasons | These six, as they stand | The log would give a false reason, or none |
| `This event was too large to send.`, `Hum can’t send to this address.` | Log, `Failed` | The refusal's own words | These two | As above |
| `Event` as a name | Log, for a kind this version doesn't know | Nothing | `Event, when Hum doesn’t know the kind.` | An empty cell |
| `Hum couldn’t send 6 this time. You can send them again.` | Log, a send that ran out of time | Nothing | As it stands | The Admin isn't told that six are left |
| `1 wasn’t sent. What its webhook runs as may not see it, the webhook may have changed, or a try was already on its way.` | Log | Nothing | As it stands | Nothing says why |
| `2 deliveries were sent again. 1 was accepted. 1 wasn’t accepted.` and `1 delivery had already been sent again. Hum didn’t send it twice.` | Log | `Sent again by …` in the sheet | As they stand | No answer to the press |
| `Nothing was sent. …` (five endings) | Log, a refused send | Nothing | As they stand | One general sentence |
| `Hum sends 100 at a time. Choose 100 or fewer.` | Log, beside `Send 120 again` | Nothing | As it stands | The button waits without a reason |
| `Hum hasn’t settled the last send yet. Finish that one first.` | Log | Nothing | As it stands | As above |
| `Line board is paused. Resume it first.`, `Line board is switched off. Switch it on first.` | Log | `it waits, with that reason` | As they stand | Other words |
| `Not tried yet.`, `Next try 16:20.`, the heading `Tries` | Sheet | `each try with its time and answer` | As they stand | The sheet is less clear |
| `Couldn’t load this delivery’s tries.` with `Try again` | Sheet | Inherited pattern | As it stands | An empty sheet |
| `Hum didn’t answer, so this test may or may not have been sent. Trying again won’t send it twice.`, `Hum may have sent this test already. …`, `Not sent. Hum can’t use this address any more. …` | Test, on the row and in the sheet | Three answers | As they stand | A lost answer would read as not sent |
| `Resume it first, then test.`, `Switch it on first, then test.` | Test button | `the button says which` | As they stand | Other words |
| `Only the person who asked for a report can open it, so nothing is sent for these.` | Event list, `Reports` | Only the role's sentence | As it stands | The role's sentence would be false here |
| Group `Agent proposals` | Event list | `groups by record` | None: it is a record | — |
| `Its own, made for this webhook` | `Runs as` | `A new one for this webhook` | As it stands | The account a webhook already has shows no name |
| `Use a name of 200 characters or fewer.`, `Choose another role. A Requester sees only their own requests.`, `Hum doesn’t know one of these events any more. …`, `Hum can’t use this address. Use a full one, …` | Sheet, under a field | Four messages | As they stand | The save fails without a reason |
| `Hum can’t send to this kind of address. …`, `Nothing answered at this address. …` | Under `Address`, and the log | Six refusals | As they stand | As above |
| Certificate: expired, not valid yet, another name, an issuer Hum doesn't trust | As above | `The first half names what is wrong` | None: it follows the rule | — |
| `This address is inside a private network.` | Unstated install | Only Hum Cloud and self-host | The proposed sentence in part 3 | This first half stays |
| `Hum couldn’t do that. …`, `Hum may have done this already. …`, `This webhook is on already.`, `This webhook is off already.`, `This webhook was removed. …`, `Private addresses changed while this was saving. Try again.` and the rest of `web.webhooks.failure.*` | Above the sheet's buttons, or under the row | `the message sits above its buttons`, no words | As they stand | One general sentence |
| `Stop allowing private addresses?`, `Stop allowing plain http?` | Titles of the two dialogs | Body and buttons only | The two titles | A dialog needs a title for a screen reader |
| `Cancel` in `Send 14 deliveries again?` | Dialog | The question only | `with Cancel and Send 14 again` | Escape is the only way out |
| `This site’s webhooks` | The list's name, for a screen reader | Nothing | `The list is named This site’s webhooks.` | The list has no name |

## 5. The running app

Run on `c1def03eb`. The one commit after it changes a sentence in a guide, so the app is the same. The app ran with the real payload, a loopback receiver with a certificate made for the run, and two installs: one with no config file, one with a file of just `{ "install": "self_host" }`. The browser blocked every outside request; none was made and the console was clean in every journey but the sign-out one, which doesn't record either.

| Journey | Install | Widths | Checks passed |
| --- | --- | --- | --- |
| Add, test, trouble, pause, skipped, resume, send one again | Self-host | 1440 | 23 of 23 |
| Several at once, a lost answer, a reload, still sending, lost test, lost pause | Self-host | 1440 | 26 of 26 |
| Switched off after three days, the Inbox notice, the record's link, the other site, a restore | Not stated | 1440 | 18 of 18 |
| Role taken away and given back, agent events, reports | Not stated | 1440 | 15 of 15 |
| A resend that runs out of time; the Admin role lost in the middle of a send and of a test | Not stated | 1440 | 10 of 10 |
| Add, trouble, log, resend, restore, by keyboard in part | Not stated | 1024, 390 | 16 of 16 each |
| Other roles, and signing out with the log open | Not stated | 1440 | 7 of 7 |
| **An unstated install:** save, setting, test and event to a private address, with the setting already stored | Not stated | 1440, 1024, 390 | 14 of 14 each |
| The same install, stated: allow, save, test, switch off | Self-host | 1440, 1024, 390 | 13 of 13 each |
| **A `recordMeterReading` grant, a program's reading, a proposal and its decision** | Not stated | 1440, 1024, 390 | 16 of 16 each |

The start-up line was in the server's log on the unstated install.

What the last row showed:

- **Without the grant** the program's reading became a proposal, and the event named its meter.
- **The grant event** went to an Admin account only. Its agent record listed `recordMeterReading` too. A Viewer account got the proposal and the readings, not the grant. The other site's webhook got nothing.
- **With the grant** the reading had `source: "api"`, the program as its actor, and its role.
- **After a person confirmed the first one** the reading was still the program's, with `accepted.by_name` the person, and the decision's actor was that person, as Planner.
- No key, hash or key ending was in anything sent.

**Runs that failed first.** Every one was my script, and each was run again whole after the fix; no product code changed. The first script expected the skipped count to equal the list (the cost in part 4). Another kept its ticks after `Refresh`, which clears them. The readings script opened the proposal without saying it could read the new kind, then had an Admin confirm it, which only a planning role may do. It also expected the person to be the reading's actor, where Hum and its tests say the program is. Clean-up lines used SQL that Hum's own rules refuse.

Screenshots are in `screenshots-2/`: `01` to `49` at 1440, `w1024` and `w390`, then `unstated`, `self` and `readings` at each width. Every secret was replaced with `whsec_EXAMPLE_NOT_A_SECRET` before the capture, and I looked at every picture.

## 6. Approval events, for #1488's owner

Read at `db31f29a7` with `git show` only. Nothing of it was merged or copied. **Everything here was proved with invented events only**: neither the two tables nor the four kinds exist on this branch.

Your findings hold: four kinds, all about a work order; `approval_started_first` is for the sender alone; the people are in `payload`, which no event reader is handed; and `key-status.ts` removes `approval` from every work order a key reads. One addition: a guest passes Hum's own check for `readSiteRecords`, so the rule asks about guests separately.

**When rows go.** The event is one of the four exact kinds, about a work order. The account was just answered that same work order, reads the site under the roles the try began with and those it has now, and wasn't a guest at either time.

| Table | Sent |
| --- | --- |
| `work_order_approval` | `work_order_id`, `rule_id`, `rule_name`, `state`, `end_cause`, `approver_person_id`, `approver_role`, `backup_person_id` |
| `work_order_approval_decision` | `approval_id`, `work_order_id`, `decision` |

| Withheld | Why |
| --- | --- |
| `reason`, `estimated_cost` | Go only when the work order just answered has `approval.decided` with the same `approval_id` and that field, not null. No key's answer has it, so today they go to nobody, Admins included |
| `matched`, `decided_on` | The rule's copies of the work, with its cost |
| `own_request`, `forbid_own_request` | With who decided, they can tell who sent the request |
| `started_event_id`, `resubmitted_from`, `asked_order`, `decided_as` | Hum's own bookkeeping |
| Any other column | Nobody placed it |
| A state, end cause, decision or role Hum doesn't know, or a value of the wrong type | That value is dropped, whether it is the value before or after |
| A row that names another work order or site, a decision that names no work order, or the same row twice in one event | The whole row is dropped |

**When #1488 merges:**

1. `WEBHOOK_EVENTS` won't compile until the four kinds are there (checked by adding one). Each is `"record"`: the work order's own read decides. Never add `approval_started_first`.
2. The picker groups them under `Work orders` by itself, shown to every role but Requester. It uses the event list's own label. If one speaks to a single reader, give it other words in `ownWords` in `apps/web/src/webhook-events.ts`.
3. Add one of each to `webhook-roles`, and tests on the real tables: waiting, approved, rejected, reassigned, and approval submitted again.
4. Change the first test in `webhook-approvals.test.ts`, which says nothing is sent of them, and remove the lines that add the kinds for the test.
5. Add their words to the API reference.
6. New states or end causes need adding to `APPROVAL_VALUES`; until then they are dropped.
7. **A gap to know about.** A reassignment's row holds only the approver that changed, so it can't be checked against its work order from the event. It relies on the writer, `emitApprovalReassigned`. If you want it certain, look the approval up once the table is there.

The reason and the cost wait on a decision that isn't ours: whether a key may read an approval. When `key-status.ts` stops removing it, they follow with no change here.

I broke each guard once, 17 in all. A test failed every time.

## 7. The faster proposal read

Two conflicts, as you found. In `detail()` a kind the client can't read is `not_found` first, then `readerOf` decides. `earlier` does the same. `agent-proposals.test.ts` passes unchanged.

1. **Nine kinds.** `meter_reading` is in the parity, role, late, read-only and long-trail tests. The list lives in `webhook-proposals.ts` and is typed, so a new kind doesn't compile until it is there.
2. **It writes nothing.** With `default_transaction_read_only=on`, for all nine kinds made and decided, with an Undo overdue, and for agent, grant and key events. The test compares every table in the database before and after, not only the ones a decision could write.
3. **The same bytes.** `a369bcc5d` against the merged code on the same data: 29 events (nine kinds made, decided and still waiting, and grants) for 10 readers. All 290 answers were identical, 199 of them sent. The one difference is the one you expected:

   | A proposal whose location was removed since | Before | After |
   | --- | --- | --- |
   | Every role that reads the site | Sent | Nothing |

   **By the trail's own rule the old code was right.** The trail still shows a removed location's history to all of them, the proposal included (3 entries each). By the location's own page the new code is right, since a removed location is gone there. The new code does this on purpose and says so in its comment. It also matches your rule in part 2, that nothing is sent about an asset that is gone. I left it as its author wrote it.
4. **The picker matches**, for every kind. A proposal to create an asset or a location goes only to a Manager or an Admin. One to create a work order needs both planning rights and the whole site's trail, which no single role has.
5. **Unknowns stay out.** An unknown kind or status sent an envelope at first: nothing checked them. Fixed test-first in `059f9fb05`. The other cases already sent nothing.
6. **Speed**, on 200,000 invented audit entries, five times each (4-core Intel Xeon at 2.10 GHz, 16 GB, PostgreSQL 16):

   | | ms |
   | --- | --- |
   | Before | 29995, 31991, 31925, 29064, 27870 |
   | After | 118, 81, 76, 74, 71 |
7. **Broken once each:** the site check, the read rule and the entry-belongs-to-this-proposal check. A test failed each time.

**The trail's page** answers as before: 46 pages compared byte for byte between the two versions. They cover the whole site, a filter, a record that isn't there, a work order, an asset, a location and a request, for five roles and a Requester. A role that may not see the site's trail gets the same refusal.

**Correction to the first report.** It said a slow proposal read was the likely one to meet the 10 s limit on a build. That is no longer so: it takes under 0.2 s where it took about 30. The limit itself hasn't changed, and a late build still keeps its connection until it ends.

## Edits for the payload's author

In `webhook-payload.ts`:

- `agentAt` and the `meter_reading` read pass `agentWrites`.
- `proposalAt` returns null when the event names a kind or status Hum doesn't know, and reads `kind` with the rest of the entry.
- `webhookPayload` hands `changesFor` whether the account is, or was, a guest.

In `agent-proposals.ts`: `ProposalThen` has `kind`; `proposalReadable` answers `not_found` for a kind or status Hum doesn't know; `isProposalKind` and `isProposalStatus` are new.

In `webhook-changes.ts`: `meter_id` on proposals, and the `approval` rule with its two tables.

## Still open

- Ife: the table in part 4 and the sentence in part 3.
- The Compose change wasn't run in Docker.
- Whether a proposal about a removed location should go (part 7).
- The read-only workspace still has no source, so its notice can't be shown. iPhone and Android builds weren't run; this step changed nothing on the phone.
