# Milestone 5 checks for Reports and Home

Launch a scratch checkout, wait for `HUM_VERIFY_READY` and pass `doctor` as [SKILL.md](../SKILL.md) describes, then use the [fixture accounts](README.md) at D02. Record the revision, surface, starting state, action, result and signed-in readback for each run. These are steps to run, not results. A path you didn't drive is unverified.

| Need | Setup |
| --- | --- |
| Manager, Requester | Base fixture: `mei.tanaka@example.test`, `owen.clarke@example.test` |
| Viewer, seeded PMs | Start the launcher with `HUM_FIXTURE=pms`. It adds `hana.kowalczyk@example.test` ([dev-fixture-pms.mjs](../../../../scripts/dev-fixture-pms.mjs)). |
| Dated Backlog history | A fresh fixture has one observed date. Check the missing-history state there, and earlier periods in the [server tests](#local-server-checks). |
| Ask Hum, AI drafts | For record questions and linked follow-up proposals, see [Ask Hum](#ask-hum). Builder and formula drafts need a working provider. Without one check their AI-off states. |
| Report email | A test mail service. Never send to a real address. |

## Who sees what

| Person | Expect |
| --- | --- |
| Any D02 role except Requester | Reports, custom reports shared with them, and Ask Hum |
| Requester only | No Reports. Home shows My requests. |
| Planner | Also PM recovery planning and Ask Hum follow-up drafts |
| Company Admin | Also **Reports without an owner** and **Report activity** in **Views** |
| Report owner | Rename, **Sharing**, schedules and **Delete report** |
| Report editor | Edit, publish and **Versions**, but no rename |
| Report viewer | No **Edit report** |

## Web Reports

Sign in as Priya and open **Reports**. The tabs are **Overview**, **PM compliance**, **Cost** and **Backlog**. **Back to Home** shows only when Reports was opened from Home.

1. **Overview.** Record **Open backlog**, **Priority 1**, **PM compliance** and **Labour to clear**. It opens on **Last 30 days** beside the 30 before, with **Now** and its time apart from **PM cycles due** and its dates. Choose **Last 12 weeks**, then an asset, and check that the charts and the **Open work** and **PM cycles due** records follow. Press **Choose dates**, turn the comparison off and reload: both stay. A Home pin or saved view still opens its own dates. Choose a priority: PM compliance moves to the end under **Not filtered by priority**, and the figures left show no site target. Open a row, then press **Reports** to go back. The same row, position and focus return.
2. **Missing history.** On a fresh fixture, expect "Backlog records start on {date}. Earlier dates are left blank, not counted as zero." A blank must not read as zero or as no change.
3. **Edit the overview.** Press **Edit report**, change a chart and leave Reports. Hum asks first. **Save changes** says "Layout saved" and survives a reload. The layout belongs to one person at one site, so Sam's is unchanged. Save from two windows: the second says the layout "was saved somewhere else", and saving again replaces it.
4. **Backlog.** Use **Filter Backlog**, then **Headline**, **Priority bars** and **Table**. Check the count, known hours and **Show missing estimates** against the readback. With a filter on, the site judgement gives way to "Targets apply to the whole site". Set limits with the [Sites recipe](sites.md). Open an order and return with **Backlog**.
5. **PM compliance.** Sign in as Sam, a Supervisor. The page has two figures that are never combined: **Due work done on time**, for its dates, and **Machines with no active PM**, now.
   - **Scope.** Pick an asset, then a location: both cards, both lists, every tab count and **Not counted** follow, and the target gives way to "Targets apply to the whole site". **Crew and PM** and the dates change due work only. **Search machines** narrows both lists and changes no figure.
   - **Show the N.** Press it in each card from another tab, with a search typed. The search clears, the right tab opens with exactly N rows, the first row has focus and the rows stay marked for 2 seconds. Past 25 rows they are all there, with no **Show all** left.
   - **Machines now.** Each machine without a PM says why, such as **Imported PM not switched on** or **No PM, not on a route**. Nothing is switched on from here. Open a machine, then press the browser's Back: the same tab, place and row return.
   - **Document exception.** Save with no reason: it asks for one. Save one, **Edit** it, then **Withdraw** it: the counts move each time, and `GET /api/sites/:siteId/pms` shows no PM changed. Change the same exception in two windows: the second names who changed it and when, and keeps what was typed. Priya and Mei see no such buttons.
   - **Due work.** Check **Missed**, **On time**, **Left out** and **All** against the cycles readback. **By week** puts each mark under the week of its due date, and the current week says **so far**. Open a mark, then its work order, and go back with **PM compliance**: the sheet reopens.
   - **More on due work** opens **How this is counted**, **Cycles in range** (with the timeline and comparison), **By crew**, **By asset** and **PMs switched off**. **More** beside the filters has **Views**, **Export CSV** and **PM work needing attention**.
   - **By keyboard.** **Show all** puts focus on the first new row and scrolls nothing. After a save or **Withdraw**, focus is on the row in the old one's place, or the tab when the list is empty. After **Cancel** it is on the button that opened the form. A refusal shows by the form's buttons.
   - **Lost access.** With the exception form open and words typed, have Ada take the Supervisor role away. Once Hum reads that, the form closes, and it stays closed when the role returns. Focus lands on the **Machines with no active PM** heading and stays there as coverage loads, so Space and Enter open nothing. Any other role added or removed leaves the form open with its words, and its button waits for Hum's answer. A lost connection leaves it open.
   - With nothing due, expect "No PM cycles fell due", no doughnut and no 0%.
   - **A failed refresh.** Make `GET /pm-coverage` fail, then hold the next one and press **Try again**. While it waits, no coverage figure, row or exception button shows. They come back only with a good answer.
6. **Offline.** Loaded figures stay with their time. With nothing loaded, expect "Connect to Hum to load Backlog." or "Connect to Hum to load PM compliance." PM compliance also takes coverage off the page at once: "Coverage is live, so it needs a connection." **Machines now** and its buttons go, while due work stays with the time it loaded. An exception form that was open stays with its words. Back online, nothing of coverage shows until Hum answers.

Read back `GET /api/sites/:siteId/backlog`, `/backlog/change`, `/pm-compliance` or `/pm-compliance/cycles` with the same filters and dates, and `/pm-coverage`, which takes none. Retest PM compliance with `pm-page-1709.test.ts` in `apps/web/test` and in `packages/session/test`. Wiring: [ReportViews.tsx](../../../../apps/web/src/reports/ReportViews.tsx), [Shell.tsx](../../../../apps/web/src/shell/Shell.tsx).

### Cost

Cost needs charges on known dates. Post them through the real routes, then move their dates in the disposable database, as [cost-page-1730.test.ts](../../../../apps/server/test/cost-page-1730.test.ts) does. A good sample has two assets, a part return sent twice with one key, one charge in another currency and one charge straight to an asset.

1. **The same total everywhere.** As Ada, open **Reports** > **Cost** and choose the dates. The headline, both lists, **What changed**, the opened charges, **Export CSV** and `GET /api/sites/:siteId/cost-report?from=…&to=…` all give one total, and the return counts once.
2. **Lined up.** In **Where it went**, each column's right edge is its table column's right edge wherever the table shows, as at 1440 and 1280. Under the table's width the page has the phone's lists; 1024 may show either. Nothing scrolls sideways at 768, 390 or 200% zoom.
3. **Open and close.** Open an asset, then a work type in **What changed**: one is open at a time. Escape closes it and focus stays on its control. **Show** and the earlier dates swaps the charges: by keyboard and by mouse, at 1440 and 390, focus stays on that control both ways and Escape still closes. In **Where it went** at 1440 the earlier dates show under a heading that names them, and going back puts focus on the row. Open a charge's record and press the browser's Back: the same row, view and focus return. Reload: the address keeps them.
4. **Another currency.** With $100 and €900 now against $150 before, expect "$50 less in US dollars", with the €900 named beside the total. Put the €900 in the earlier dates: the same words, with the €900 named for those dates. Nothing on the page or in the file may say that spending fell.
5. **Without labour.** As Sam, a Supervisor, expect **Excluding labour**, one **Not shown**, and no comparison. Add a job that has only labour: nothing in Sam's page, file or API answer changes.
6. **No rate.** As Ada, with hours that have no rate, expect **known so far**, the hours with a link, and no comparison. Mei, a Manager without the Admin's right to know, never has a comparison: in place of the change, **What changed** and the file say "Not compared with …, because only an Admin can see whether every hour has a rate." Read Mei's page, opened charges, file and API answer, then add hours with no rate in these dates, in the earlier ones and in both: nothing changes but `as_of`. Open labour cost to the site: Sam gets what Mei gets.
7. **Access.** With Cost open, take Mei's Manager role away: the next read leaves labour out. End her site access: "You can’t open Cost here", with no figure left.
8. **A tab nobody touches.** As Ada, open labour cost to everyone who can read the site (**Manage** > **Labour**), and leave Sam's tab on Cost with an asset open. In another browser, as Ada, close it. Don't click, focus or move over Sam's tab: within about 5 seconds the labour, the open asset and the filters go, and **Excluding labour** is read. Open it again: the labour is read again by itself. In the network list the only repeated request is `GET /api/session/status?site=…`, a 204 with `x-hum-labour` and `x-hum-cost-access`. While nothing changes there is no Cost read and nothing redraws. On **Backlog** the same check names no site and has no such header. Block the Cost read and close labour again: the page says Cost didn't load, and no labour comes back.
9. **Access taken away.** With labour closed and Sam's Cost untouched, as Ada, take Sam's roles at the site away (**People**), after pressing **Export CSV** in Sam's tab with the Cost read held back. Within about 5 seconds every figure, place name and filter goes and the page says **You can’t open Cost here**. Let the held read answer: no file is saved and nothing comes back. The check's answer is `x-hum-labour: refused` alone, as for a site that doesn't exist. Give Sam the role again: the page reads by itself within about 5 seconds, no filter is set, and the old file still isn't saved. Take it away and give it back between two checks: the figures go and are read again. Do that once more with an export, a refresh and the next check all held back, then let the refresh, the check and the export answer in that order: the page reads again and the file is asked for again, never saved from the held answer.

Retest: `cost-labour-1730.test.ts`, `cost-orders-1730.test.ts` (every order of questions and answers) and `session-check-1730.test.ts` in `apps/web/test`, `session-labour-1730.test.ts` in `apps/server/test`, `cost-page-1730.test.ts` in `packages/session/test` and `apps/server/test`, and `cost-report-1730.test.ts` in `apps/web/test` and `apps/mobile/test`. Wiring: [cost/](../../../../apps/web/src/reports/cost), [cost-page.ts](../../../../packages/session/src/cost-page.ts), [CostScreen.tsx](../../../../apps/mobile/src/reports/CostScreen.tsx).

### The Work report

On **Overview**, press **Work that came in and went out** under the trend. The page is **Work**, and its dates, filters, kind of move and chosen row are in the address (`/?page=work-report&site=…`).

1. Read the headline, the sum, each table figure and the jobs list. Start plus new and returned, less finished and cancelled, is the end. Open every figure: the list's count is the figure. The table's last column has no list.
2. Move an end by dragging, with the arrow keys, from its menu and by typing in **From** or **To**. All four give the same address and figures. While dragging, only the words by the grip and the date field change. Escape puts the date back.
3. Reload, then use Back and Forward: the dates, filters and row return. Open a job, then go back: the row, scroll position and focus return. Check a row past the first 10, one past the first 100 and one in the drawer. Closing the drawer after that returns focus to the figure that opened it. Go Forward and Back again, three times, and once after a reload on the job: the same row returns each time, and `navigation.currentEntry.index` and `history.length` don't change. With the jobs held back by a slow network, reload on the job and go Back, then reload the report itself, for row 10, one past 100 and one in the drawer: the loading state stays until the row shows at its place, and nothing jumps after that, the page behind the drawer too. Scroll while it waits: the page shows where you are and stays there (Ife, 2027-01-01, #1786). Raise 110 jobs while the job is open: with none of the report in view, Back finds the same row further down, at the same place on screen, with every other job that showed. Then do what would move one that shows, each on its own: raise a job with the top of the list in view, reopen or finish one between two that show, give one a title that takes another line, make the counts wrap with focus on **Close** (`Not known` at 390 wide does it), and take the opened job out of the list. Each time the rows stay exactly where they were, focus too, with "This list has changed." and **Refresh list**. A job that has gone keeps its row until then, and opening it says what Hum says of it now. Do the same to the figures beside them at `1440`: a job in a week that had none adds a row to the table, and a much larger total takes another line. Figures and jobs both stay as they were, with the same words and button. Refresh list, a filter, dates or a kind then bring all of it in. A new number that fits where the old one was comes in by itself, also while the jobs are held. Scroll until none of the report shows, and newer jobs above come in by themselves with nothing moving. Under `1200` with the drawer closed, go offline and back: the words and button are at the foot of the page, and focus goes to **Work** after **Refresh list**. Nothing else changes as the bar comes and goes: with a mouse plugged in, so that scrollbars take room, try window heights where the page only just fits. Scroll to the end with it there, on the page and in the drawer: the last control shows whole and can be pressed. A wheel or finger on the bar scrolls what is under it. Make the report fail while the bar shows, then press the report's **Try again**: the bar stays while that fails, each failure is said, and when it works the new figures and jobs come in together. Make the jobs fail, on arrival and then for newly chosen dates, and go Back with larger totals: the figures stay, with one **Refresh list** at the foot of the page, or of the drawer at `1024`. It brings in figures and jobs, with focus on the jobs' heading, and **Try again** still reads the jobs while it waits. Answer the jobs of newly chosen dates with `figures_changed`: the figures you chose stay when Hum's second read would move them (Ife, 2027-01-01, #1786). Press a job, by mouse and finger, as the new list lands, some of them low on the page where the bar comes: it opens that job or nothing (Ife, 2026-12-31, #1786). Hold Enter on a kind of job, then Space, while another range's answer lands, and let go after it: the kind, the address and the list stay, nothing looks pressed, and the next press works once. With no change it chooses the kind once. Hold the reads back with a slow network, go Back again, and before the new list lands go to **Close** with Tab, or press between two rows: what is on screen doesn't move when it lands, and focus stays. Do it again and scroll first, with a wheel, Page Up, End, a finger and the scrollbar, 3 and 110 newer jobs, 20 times or more: the rows stay with their words in grey, nothing moves when the new ones are in, and "This list has changed." shows over them with **Refresh list** and `R`. Scroll to both ends: it stays in view and covers neither the focused row nor **Show more**. From rows 1, 10, 100 and 210 Tab goes to **Refresh list** and then to the next row, and Shift+Tab goes back the same way. `R` on a job moves focus there, reads nothing and moves nothing. Enter shows the new rows with focus on the list's heading. Ctrl+R, a held `R`, and `R` in a field, on **Close** or on the kinds do nothing of Hum's. With no newer job the grey clears by itself. Refuse the moves with 401, 403 or 404 while the rows stay, with the figures answered and with them held back: the rows go at once (Ife, 2026-12-31, #1786). Do it at 1440 × 800 after scrolling to the foot of the page, with the figures held back: **Work** and the jobs' heading are both out of view, so the page moves just enough to show the whole jobs' heading and its ring, and focus is on it. With focus on a figure or **Export CSV** instead, or after selecting words or clicking a blank part so nothing has focus, neither moves, also when the jobs read first answers `figures_changed` or `records_changed` and is refused after that. Do it again without touching anything after Back: focus goes to the jobs' heading, which shows, and the page stays. Under `1200`, scroll the report, open the drawer from a week, open a job, switch to another tab, go Back from there with `history.back()` and refuse the jobs, then show the tab: the report behind the drawer is where it was, and nothing moves then or as the drawer closes. **Export CSV** looks disabled while the figures are read, keeps focus and saves nothing. Sign out in another tab and take the role away: the sign-in form or the refused page has focus, and keeps it (Ife, 2027-01-01, #1786). Go Forward to the job: its **Work** link is there and goes back, three times over and after a page load. Hold Enter on the drawer's **Close**, and on **Work** on the job's page: each acts once, and nothing that gets focus after it is pressed. With a drawer that Back opened again, make the window wider than `1200`, then narrow: focus goes to the figure that opened it, and stays there. Do it with that figure in view, half hidden and far off: the page moves only when some of the figure or its ring is hidden, and just enough to show it (Ife, 2027-01-01, #1786). With the browser slowed, choose **This week** and press a row of the table before the figures change: it opens that row or nothing, never the one that came there.
4. From 1200 px the jobs sit beside the report. Below that a figure opens a drawer, and closing it returns focus to the figure. Pick, remove and clear filters by keyboard: focus never drops to the page.
5. With an install's records starting inside the dates, expect **Not known** at the start, no signs in the sum and **No record** on the chart. A week that is part recorded says **Not known** where nothing of a kind was recorded.
6. In a list longer than 100, change a job between two pages, then press **Show more**: the rows stay, **Work changed while loading.** takes the button's place, and focus is on **Refresh list**. It reads the figures and the list again and puts focus on the list's heading. Press **Show more** until it goes: focus is on the first new job. Press **All dates** on a chosen week: focus is on the jobs' heading. Make the jobs read fail, then the figures read, and press **Try again** by mouse, Enter and Space: it keeps focus while it reads and when it fails again, and after it works focus is on the jobs' heading for the jobs and on **Work** for the figures. Do each again and move focus, or let it go, while it reads: it stays as you left it (Ife, 2027-01-01, #1786).
7. Open a link to a site the reader can't see: **You can’t see Work at this site**.
8. Choose **Today** with the site's clock before 04:00, at 390 and 1440: no figure sits beyond the other end's line. At 320 no name, figure or **No record** touches a line. Drag the start to just after the records begin: **No record** is still there. Then keep one chart on the page and change the period, drag an end, set and clear a filter and cross 560 px of chart width: each label is there once, no two overlap, and the console has no duplicate-key warning.

### Work for selected dates, by API

The Work report reads these. Read `GET /api/sites/:siteId/work-movement?from=…&to=…` as Priya, and `/work-movement/jobs` with the same query.

1. In `current`, `opening` + `new` + `returned` − `finished` − `cancelled` is `closing`. `jobs.finished` counts a work order once, however often it finished.
2. Start, complete, move back and complete one order through the real routes: two finishes, one return, one work order. Sign it off: nothing changes but `now.awaiting_sign_off`.
3. A fresh fixture's records start today, so dates that start today or earlier answer `incomplete` with `opening` null. To see a known opening, backdate the disposable database's `audit_entry` and `work_order_event` rows as `on()` does in `apps/server/test/work-movement-1707.test.ts`, and say so in the verdict.
4. As Owen, a Requester, these reads and `/work-movement/moves` answer 404.
5. Add `limit=2` to `/jobs` and send each `next_cursor` back as `cursor` until it is null. The pages join up to the list read with `limit=500`, and each has the same `total` and `current`. Finish an order in the list between two pages: the next page answers 409 `records_changed`. Send the cursor with other dates or filters: 400 `cursor_invalid`.
6. Approve a request an agent raised, keeping its words as the title, so the job has `title_by`. Rename that agent between two pages: 409 `records_changed`, whichever page the job is on. Renaming an agent no title quotes changes nothing.
7. Import a Closed work order completed the day before it was created. Dates that start before the import answer `incomplete` with `unknown_dates`, and `jobs.unplaced` counts it. Dates that start after the import are known.
8. Add `series=day,week&quiet_days=7`. Each bucket's counts and `closing` are what a separate read of its `from` and `to` answers, and each `closing` is the next bucket's opening. Everything outside `series` is the same as without it. Today's bucket is `running`, and nothing comes after today. Days before the first record are null, not 0.
9. Open a bucket with `/work-movement/moves?from=…&to=…&as_of=…&version=…`, taking `from`, `to` and `version` from the bucket and `as_of` from the answer. `totals` are the bucket's counts, and the pages hold one row for each move. Finish an order today and open today's bucket again with the same values: 409 `figures_changed`. A bucket from last week still opens.

## Custom reports on web

### Build, publish and drill

1. As Priya: **Reports** > **Edit report** > **Build a custom report** > **Add chart**. Fill in **Report name** with "Shift backlog". Wait for "Draft saved, not published".
2. Press **Publish**, then **Open report** in the "Readers now see this version" notice.
3. Press **View records**. In **Records**, press **Open WO-0002**. On the order, press **Shift backlog**. The report returns with **Records** open.
4. Change the chart's group and filters. **Undo my changes** restores the published setup.
5. Press **Edit report**, change a chart and **Save changes**, which publishes. **More settings** opens the full builder on the same draft.

### Personal formulas

1. As Priya, open "Shift backlog" in the builder and select its chart. Open **Formula** and press **Add formula**. Under **Start from a formula**, choose one from **Built in** and press **Open in editor**. Name it "Open jobs", then press **Save to my formulas**. Expect "Saved to your formulas." The chart hasn't changed yet. Press **Use formula**: the figures follow.
2. On another chart with the same measure, choose "Open jobs" under **My formulas**, press **Open in editor**, then **Use formula**. Change it and press **Update my formula**. Expect "Your formula is updated. Reports keep the copy they had." The first chart keeps its own copy.
3. **Make a copy** saves "Copy of Open jobs". Saving a second formula named "Open jobs" says the name is taken. Update the same formula from two windows: the second says it "changed in another window" and overwrites nothing.
4. Sign in as Sam. **My formulas** doesn't list Priya's. Read back `GET /api/sites/:siteId/report-formulas` as each person.

Retest: `report-formula-library-1275.test.ts` in `apps/web/test` and `report-formulas-1275.test.ts` in `apps/server/test`.

### Combined records

Combined records are live reads, separate from the report's run. Use a second site, and a second reader you can remove from this one.

1. **Build.** As Priya, open "Shift backlog" in the builder and press **Combine records**. Set **Break down by** to **Status (work order)**, add a priority filter and choose who gets credit. Publish and open the report. Under **Combined records**, the card lists "Work orders raised {from} to {to}", its filter and "Records read {time}". Compare its totals with `POST /api/sites/:siteId/report-combinations`, sending the card's settings.
2. **Own scope.** Change the report's period and filters. The charts follow. The card's dates and filter stay, as the line under the heading says. Remove the card's filter in the builder: it says "No filters".
3. **Changed settings.** Slow the network and change the card's dates in the builder. The old figures go at once and "Working out the figures…" shows. Go offline and change them again: "No connection." shows with no figures.
4. **Long lists.** Open **Records behind these figures** on a card with more than 10 work orders. **Work orders: show {count} more** adds up to 10 rows and moves focus to the first new one. The server sends at most 100 rows for everything and 25 for a group or person. Past that, expect "{count} more can’t be listed here."
5. **What leaves it out.** Press **Export CSV** and check **Export**, **Handover** and **Schedule**: each says the card isn't included. Download a file and confirm it. **Snapshots** says so above **Keep snapshot**.
6. **Templates.** Under **Manage Shift backlog**, open the section with **Save as a template**. A card that uses only Hum's own fields gives no warning and is in a report started from the template, without its title. Add a second card that filters on an asset-type field and publish: the warning counts one card, and the template leaves that one out.
7. **Site and access.** Switch sites with the report open: no card or figure from the first site remains. Then keep a two-card report open in the reader's window and remove their access to the site. Press **Refresh**: the report and both cards go.

Retest: `report-combined-1270.test.ts`, `report-builder-ui.test.ts`, `report-delivery-panels.test.ts`, `report-library-m5.test.ts` and `report-viewer-m5.test.ts` in `apps/web/test`, and `report-relationships-1270.test.ts` in `apps/server/test`.

### Saved drafts and leaving

1. Edit the published report without publishing, wait for the draft to save, and reload. Reopen it from **Views** under "Your unpublished changes" with **Keep editing**. Expect "These are changes you left unpublished." A second reader still sees the published version.
2. Press **Discard** and confirm. The published version stays.
3. Go back while a change can't be saved. Expect "Leave without saving?" **Keep editing** loses nothing.
4. Remove the name or the only chart. Hum asks for it and doesn't save the draft.

### Retry races

Use two windows, or block the named request with browser network controls.

| Setup | Expect |
| --- | --- |
| Go offline and edit | "No connection. Keep this page open, and Hum saves when it’s back." It saves on reconnect, or with **Try again**. |
| Same draft edited in two windows | "This draft also changed in another window or device." **Keep mine** and **Use the other draft** each keep only the named copy. Neither publishes. |
| Another editor publishes first | "Someone published this report after you began." Choose **Keep mine** or **Use the published version**, then publish separately. |
| The other copy moves again before the choice saves | "It changed again before your choice was saved. Choose again." |
| The answer to a publish is lost, then you edit and retry | One new version, holding the exact draft that was sent. The later edit stays unpublished. |
| The draft changes elsewhere after **Discard** opens | The newer draft survives. |

After each race, reload both windows and compare them with `GET /api/sites/:siteId/reports/:id/versions`. Retest: `report-author.test.ts`, `report-author-revision-recovery.test.ts` and `report-draft-session-1278.test.ts` in `apps/web/test`, and `report-author-revisions.test.ts` in `apps/server/test`.

### Views, sharing and snapshots

1. **My views.** From Backlog or PM compliance, open **Views** and **Save view**. Change the filters, reopen the view, then try **Update to the current view** and **Pin to Home**. Overview offers no save.
2. **Reports.** Check **Mine**, **Shared with me**, **Favorites only** and search. As the owner, share through **Manage Shift backlog** > **Sharing**. Sign in as the reader and open it. Remove access: the reader's next open says "Report not available".
3. **Versions.** **Restore as draft** changes nothing for readers until it is published. An existing draft needs **Replace my draft**.
4. **Snapshots.** Open the report and wait for its results. Then **Views** > **Manage Shift backlog** > **Snapshots** > **Keep snapshot**, named "Tuesday shift". Press **Open Tuesday shift**. Change an order that the report counts: the live report moves and the snapshot doesn't. An order opened from it returns with **Snapshot**. Without finished results, Hum asks you to open the report first.
5. **Lost access.** A snapshot whose records the reader can no longer see says "Hum can’t show this snapshot to you safely now".
6. **Delete.** Use **Delete report** and **Move to trash** on a report made for this run. Check its Home pins first, then restore it from **Trash**.

### Export, handover and schedule

**Export CSV** on Overview downloads the open records tab at once. On Backlog, PM compliance and custom reports it opens **Export report**.

1. **Export.** Download the summary CSV, the detail CSV and the PDF. Compare dates, filters, totals and order codes with the screen.
2. **Handover.** Filter Backlog by priority, write commentary, save and reopen it. Change the priority and check that the earlier commentary stays with its original filters. Repeat with a filtered PM compliance report. It is private. Edit it in two windows to see "This handover changed on another screen". With AI off, expect "Drafting is off at this site. You can still write commentary."
3. **Schedule.** Only the owner can schedule, and only a published report. **Save schedule** waits for **Preview**. Without mail, expect "Email isn’t set up for this site, so nothing will be delivered yet." Try **Pause** and **Resume**. With a test mail service, check **Delivery log** and **Send again**.

## Home

### Your first week on Home

The first Admin of a company that set up on this version sees **Your first week** as the first panel on Home. In the standard fixture that is Ada, with **Bring in your data** already done, because the fixture adds assets. Nobody else sees it.

1. **Who sees it.** Open Home as Ada, then as Priya. Give a second person Admin and open theirs. Only Ada has the panel and its row in the account menu. As the others, `GET /api/first-week` answers 404.
2. **Real events.** Start a server with no fixture and finish first run in the browser. Import a CSV file, download a label file with an asset in it, invite a person, save a PM, close a work order in a phone session and open Reports. After each one, open Home: that step alone turns done. Try the ones that must not count too: a label for a location only, a close on the web, and a widget drawing on Home.
3. **Skip and hide.** Press **Skip** and **Put it back** with the keyboard: focus stays on the button. Use **Hide this list**, then **Undo**. Hide it again, reload and open it from the account menu.
4. **Coming back.** Open a step and press the browser's Back: focus is on that step's row.
5. **Finished.** With all six done, Home shows the closing words once. Go to another page and back: the panel is gone. The account menu still opens it, until you leave Home.
6. **After a restore.** Leave Ada's Home open. On this throwaway Hum only, run `UPDATE sync_epoch SET id = gen_random_uuid()`, then press **Skip** on the open page. It says the change wasn't saved, reads the list again and skips nothing. Press it once more: now it is skipped.
7. **The AI suggestion.** Point **AI settings** at a fake provider on loopback that logs each request and answers `{"fact":"<one it was offered>"}` (README, *Connect AI*). As Ada, with labels or PMs next, the open step shows **AI suggestion**, its words, links after **From** and the time. The provider got the step and counts, with no name or code. A link opens its record, and Back returns to the step. Reload, or wait over a minute: the provider isn't asked again until the step, its records, the AI settings or Ada's access change. Leave Home open and rename a named asset in another window: within a minute the words name it.
8. **Without a suggestion.** Delay the provider by 1.5 seconds: two still bars, then the words. Delay it by 5: the bars go after three seconds, and the words come with the next minute's check or the next visit. Answer an unknown fact, 503 or `{"fact":null}`, or switch **First week suggestions** off: the same list with no gap, and **Ask Hum** stays. With AI off at the site, or offline, there is no suggestion. AI off also takes **Ask Hum** out of the panel. Switch the feature off in another window while the words show: they go within a minute. Switch it on again: they come back within a minute, with no bars. With no critical asset there are no words; make one critical and they come within a minute, though the counts are the same. While the provider answers 503, an open Home asks it once every five minutes at most, and opening Home asks at once.
9. **Ask Hum from the list.** Its button opens the panel about the site and **Your first week**, and sends no question. With PMs next, choose **Which PMs should I switch on first?** and **Which critical assets have no PM?** Check the answers against the site and open a linked PM and asset. Nothing switches on. Other steps offer the usual job questions.

### Web

1. **Roles.** Open **Home** as Priya, Sam, Dana, Luis, Mei and Owen. The role cards follow [home-model.ts](../../../../apps/web/src/home/home-model.ts): Mei gets **Site performance**, Owen gets only their own requests, Sam gets their crew's work, Dana gets their own shift, and Priya gets planning, PM compliance and Backlog.
2. **Downgrade.** With Mei signed in, have Ada replace Manager with Technician in another session. Reload Mei's Home. **Site performance** is gone and saved layouts don't bring it back. Without a reload the web shell keeps the old roles, but the server must refuse the Manager figures. Record both. Restore the role.
3. **Site switch.** With a second site where the person has another role, switch sites. No card, count or open report from the first site remains.
4. **Layouts.** Press **Customize**, move and resize a widget, then **Finish later**. Reload and choose **Resume editing**. **Save**, then reload again. Also check **Reset**, **Discard**, **New layout** and **Open this first**. Save from two windows: the second must offer **Load the latest** and not overwrite the first.
5. **Drills.** Set a widget to **Follow Home filters** and check that only such widgets change. **Open in Reports** keeps the card's filters, and from a recorded change its dates and jobs view too. **Back to Home** returns. As Luis, press **Receive** on a combined order, then **Back**: Home shows the same row with focus, or the nearest one once it is received.

#### Standalone widgets

1. **Create.** As Priya, on **My Home**, press **Add widget**. Set **Chart title** to "Priority work", choose a backlog measure and wait for the preview. Press **Add to Home**. Expect the "Priority work" card on the first tab, and the same card after a reload. Read back `GET /api/sites/:siteId/home-widgets`.
2. **Formula.** Press **Edit widget** on the card. Under **Formula**, use "Open jobs" from **My formulas**, then **Save changes**. Update the personal formula later: the widget keeps its own copy.
3. **Closing.** Open **Edit widget** and close it unchanged: Hum doesn't ask. Change the title, then try `Esc`, **×** and **Cancel** in turn. Each asks "Discard your changes?" in the panel. **Keep editing** and `Esc` keep the change and return focus. **Discard** closes and the card is unchanged. Repeat with a formula changed in the editor but not used: Hum asks too.
4. **Home filters.** In **Edit widget**, tick **Priority** under **Home filters** and save. Change Home's priority: this card follows and a second widget that doesn't follow stays.
5. **Copy.** Press **Copy to a report**. The builder opens a new report with that chart, its formula and the filters Home showed. Publish it, then edit the widget: the report doesn't change. Use the browser's Back to return to Home. Also remove the widget with **Remove from Home**: the report stays.
6. **Duplicate.** Press **Duplicate widget**. **New widget** opens with the same settings, titled "Copy of Priority work". **Cancel** adds nothing. Open it again and press **Add to Home**: `GET /api/sites/:siteId/home-widgets` lists both under different ids. Change one, then remove it: the other stays as it was. Open **Duplicate widget** once more, remove the person's site access in another session and press **Add to Home**: the panel says the widget "isn’t available to you any more", its figures go and no copy is saved.
7. **Conflict.** Edit one widget in two windows. The second save says it "changed somewhere else" and overwrites nothing.
8. **Arranging and full screen.** **Edit widget**, **Duplicate widget** and **Copy to a report** are absent under **Customize** and in **Full screen**.

#### A published report's chart, filtered from Home

1. As Priya, open published "Shift backlog". In **Views** > **Manage Shift backlog**, use **Pin a chart to Home** to choose its chart, then press **Pin to Home**.
2. On Home, tick **Follow Home filters** on that card and set **Priority** in **Home filters**. Record the card's figure.
3. Press **Open in Reports**. Expect "Shift backlog" with that chart on the same priority and the same figure. Its other charts keep their published filters.
4. Open **View records** and an order, then go back to the report with **Records** open. Press **Back to Home**: the same layout, filter and scroll position return.
5. Untick **Follow Home filters** and open it again: the published filters apply. Compare with `GET /api/sites/:siteId/home-report-pins`.
6. As a reader whose access was removed, the pinned card shows no figures and no **Open in Reports**.

Retest: `home-widget-editor-1276.test.ts`, `home-pin-report.test.ts`, `home-controls.test.ts` and `home-shell.test.ts` in `apps/web/test`, and `home-widgets-1276.test.ts` in `apps/server/test`.

### Crew access and published layouts

1. As Priya, open WO-0002, then **Crews and shifts** in **Plan**. Edit Crew A. Marco should be a member with no lead designation. Select him under **Crew leads**, save and reopen. On Marco's Home, check that Crew A appears and Crew B does not. Clear the designation, leaving him a member. Refresh his Home and check for leftover names, counts and accessible labels.
2. As Ada on web, save a Backlog view named Open jobs and pin it. On **Home**, choose **My Home → Published layouts → Publish this layout**. Name it Shift check, add a summary and choose the Planner role. Verify Priya can preview its three open orders and Dana cannot choose it. Publish a second Planner layout. Only someone without a higher preference should see a tie.
3. As Priya on a phone, open the Home layout picker. Choose an independent start under **This phone opens with**, restart and compare with web. Moving a widget must preserve both preferences. Restore **Same as your other devices**. Withdraw Shift check as Ada and check that the preview and figures disappear after refresh.

### Phone

1. Repeat the role check. Then downgrade the signed-in person, background the app and return. The old role's cards and figures go once the new roles arrive. Repeat with a site switch.
2. Press **Edit**. Move a widget, change **Compact** or **Full**, and add one from "New on desktop". Leave and return: "You have unsaved changes to Home" offers **Resume**. **Save**, then check that web's layout is unchanged. Offline, expect "Connect to Hum to edit Home." After an edit on another device, expect **Load latest**.
3. On **Your backlog**, filter by priority, open an order and return. For a permitted job missing from the phone, check that the next sync opens it and Back returns to Home. Offline or after 12 seconds, expect **Try again**. Leave Home or switch sites while waiting. A late response must never open the job.

### My requests on phone Home

1. As Owen, open **My requests** or a request row. Check the seeded Sent, Approved, Merged and Rejected requests against `GET /api/sites/:siteId/my-requests`.
2. As Priya, make a visible update in Requests triage. Background Owen's app and return. The row shows an unread marker and announces it. Choose **Unread** on Home and in **My requests**. Open the request and return. Its marker clears, the unread count falls and **All** still lists the request.
3. Only the permitted work-order status shows. Private notes and other people's requests are absent.

Wiring: [role-today.ts](../../../../apps/mobile/src/home/role-today.ts), [MyRequests.tsx](../../../../apps/mobile/src/requests/MyRequests.tsx).

## Phone Reports

Open **Reports** from the tab bar or **More**. It opens on the overview.

1. Compare **Open backlog**, **Top priority (P1)**, **PM compliance** and **Labour to clear** with web, using the same dates and filters. The phone keeps its own dates: choose some, turn off **Compare with previous period** under **Edit report**, close Hum and open it again. Step **Backlog trend** with **Earlier date** and **Later date**.
2. Open an order from **Open work** and go back with **Reports**. Press **Open Backlog**, open an order and go back with **Backlog**. With the PM fixture, select an asset, a location and **Last 12 weeks**. Check that **PMs due** lists the cycles behind the compliance figure, including finished work. Change the period and verify the old results disappear. Open and leave **Open PM compliance**.
3. **Edit report** reorders sections on this phone only.
4. **Export CSV**: choose **Summary** or **Records**, try **Cancel export**, then finish one with **Share CSV**.
5. Go offline after loading. The saved figures show their time. **Views** and **Export CSV** need a connection. With nothing saved, expect "Connect to Hum to load Backlog."
6. Remove site access while an export runs. Figures and export go: "You can’t export reports at this site."

### Cost on the phone

1. Press **Cost** at the end of **Reports**. Compare the total, the lists and **What changed** with web for the same person and dates.
2. Scroll to a work type and open it. Its charges are a page of their own. Press **Show** and the earlier dates, then Back: the view, the place and the focus return. On Android use the system Back too.
3. Open a charge's record and go back to the charges. Only records this phone holds are links.
4. Go offline: loaded figures stay with the **No connection** note, and dates, comparison and **Export CSV** go. With nothing loaded, expect "Cost didn’t load".
5. At the largest text every row wraps and nothing is cut. Repeat the labour, no-rate and currency checks from [Cost](#cost) on web.

### PM compliance on the phone

1. As Sam, press **Open PM compliance**. Compare both cards with web, using the same dates. Under **Scope**, choose an asset, then a location: both cards, **Machines now** and "Not counted" follow. Choose a crew under **Crew and PM**, then other dates: only the due work changes.
2. Press **Show the N missed**, then **Show the N**. Each goes to its rows, sets the choice and lists exactly N, past the first 25. **Show all** moves VoiceOver or TalkBack to the first new row. With VoiceOver or TalkBack, focus lands on the rows. With reduced motion, the page doesn't glide.
3. Check every choice of **Machines now** and **Due work**: its count is its rows. Each machine without a PM says why. Press a machine, then go back: the page is where it was, on that machine.
4. Press **Document exception**. Save without a reason, then with one. Under **Exceptions**, **Edit** it and **Withdraw** it. Change it on web meanwhile: the phone names who and when and keeps the words typed. As Priya, a Planner, none of the three shows. At the largest text, with the keyboard up, type several lines: the line you type stays in sight, and **Save exception** and **Cancel** are after the field, reached by scrolling.
5. Press **By week**. Each mark opens in words, and **Earlier** and **Later** step through a long range. At the largest text there is no **By week**, only the list by date.
6. Open all five rows of **More on due work**. **PM work needing attention** and **Save this view** are under **More** at the top.
7. Turn the connection off. Coverage goes at once: "Coverage is live, so it needs a connection." The due work stays with the time it was loaded. Do it again while an exception is being saved: its answer brings no coverage back, and the sheet says what happened and keeps the words.

Retest with `pm-page-1709.test.ts` in `apps/mobile/test`. Wiring: [PmComplianceScreens.tsx](../../../../apps/mobile/src/pm-compliance/PmComplianceScreens.tsx), [coverage-store.ts](../../../../apps/mobile/src/pm-compliance/coverage-store.ts).

### Saved views and Home pins on the phone

Backlog views are saved from **Views**, and PM compliance views from the PM compliance report. No view can be renamed here.

1. Filter the overview and press **Views**. The sheet is titled **Views and reports**. Under **Custom reports** are the **Backlog** and **PM compliance** views. Fill in **View name** and press **Save current Backlog view**.
2. Press **Open PM compliance**. Change the range and a filter, and **Show first** under **Cycles in range**. Then press **More** and **Save this view**. Leave **View name** empty and press **Save view**: expect "Give the view a name." Name it and save. Expect "Saved “{name}”. Open it from Views in Reports." A name already used gives "You already have a view with this name." Offline, **Save this view** isn't offered.
3. Clear the overview's filters, then open the saved Backlog view from **Views**. The filters return. Open the PM compliance view. The report opens with its saved range, filters and **Show first** choice. Leave it and press **Open PM compliance**: it opens without them.
4. Press **Actions for {name}** on each view and choose **Pin to Home**, then **Pin a copy**. Expect "Pinned to Home." and the pins under **On Home**. If this phone's Home is already arranged, a new pin waits under "New on desktop" until **Edit** adds it.
5. On **Home**, press **Open Backlog** and **Open PM compliance** on the pins. Each opens with the pin's own filters. Back from Backlog, open **Reports**: the overview's earlier filters are back.
6. **Remove from Home** asks first and keeps the saved view. **Delete view** on a view with a linked pin leaves "The saved view behind this widget was removed" on Home.

### Custom reports on the phone

Publish the reports on web first. They are written there only. Use one report with a grouped chart, two pages, a chart connection and a link to a second report, and share both with the phone's reader.

1. Press **Views**. Under **Custom reports**, try **Find a report** and **All**, **Favorites**, **Shared with you** and **Yours**. Open the report. The header gives the site and "Figures from {time}".
2. Under **Period and filters**, change **Period**, **Compare with** and a filter. Expect "Only you see these changes." **Undo my changes** restores the published setup. **Refresh** reads new figures. A view saved for this report on web is under **Saved views**, with **As published** to leave it.
3. Under a grouped chart, press **All groups** and choose one. A connected chart says "Shows only your choice." or gives its share. Press **View records** and compare the rows with web. Open a work order this phone holds and go back: **Records** is still open. **Clear choice** ends the choice.
4. Choose a group again and press **Open linked report**. Back returns to the first report with the same page and choice.
5. Press **Pin to Home** on a chart. Expect **Pinned to Home**. Close the report and check the chart on **Home**, adding it from "New on desktop" if Home is arranged. It shows the chart as published, without the reader's own filters. Press **Open report** on it: the same report opens, and Back returns to Home.
6. Start a long report and press **Cancel**. Expect "Cancelled. No figures were prepared." Press **Try again**, then go back while it runs. A message says "{report} is ready", with **Open report**.
7. Go offline with the report open. It says "Hum couldn’t check this report again. It shows as last read." Refresh Home offline: the pinned chart keeps its last figures and time, without **Open report**. Reconnect and refresh: **Open report** returns.
8. Go offline again with the report open and press **View records**. Expect "Connect to Hum to load the records." and no rows, even for a chart whose figures are on screen. Reconnect and press **Try again**: the rows load.
9. Open the report as a Viewer it is shared with, and leave it open. Remove their access on web. Without refreshing or leaving the app, press **View records**. No row shows, and the report gives way to "Report not available". Share it again and repeat on a connected chart after choosing a group.
10. Share it again and open it. Remove the reader's access on web, then background the app and return. The open report gives way to "Report not available". On Home the pin says "You can’t open this chart any more", with no figures and no **Open report**.
11. Open **Reports** > **Views**. Under **On Home** the pin from step 10 reads **Unavailable chart**. Share the report again and reopen **Views**: it shows the chart's title, or the report's name if it has none, and "Chart from {report}". Choose **Remove from Home**. **Cancel** keeps it. Confirm, and expect "Removed from Home." The saved views and the report are still listed. On **Home** the chart is gone without a pull to refresh. Compare with `GET /api/sites/:siteId/home-report-pins`.
12. Choose a group, press **View records** and open a work order this phone holds. Go offline, then go back. **Records** shows "Connect to Hum to load the records." and no rows. Reconnect: the rows return for the same chart and choice. Open the work order again, remove the reader's access on web, then go back. No row shows, and the report gives way to "Report not available".
13. Use a site with labour and parts charges, and turn on "Open labour cost to everyone who can read this site". On web, publish a report of total cost grouped by kind, and share it with a reader who is not a Manager or Admin. On the phone, choose the parts group and open its records. Turn the setting off, leaving the reader's role alone. Background the app and return. The total drops by the labour amount, no labour row or worker's name shows, and the choice and its records are still open. Turn the setting on, press **Refresh**, choose the labour group and open its records. Turn it off and return: the choice is cleared and **Records** is closed. Compare with `GET /api/sites/:siteId/report-runs/:id`.

Snapshots, handovers, schedules, sharing and custom report exports are web only.

Wiring: [ReportsOverview.tsx](../../../../apps/mobile/src/reports/ReportsOverview.tsx), [ViewsSheet.tsx](../../../../apps/mobile/src/reports/ViewsSheet.tsx), [CustomReportScreen.tsx](../../../../apps/mobile/src/reports/CustomReportScreen.tsx), [HomeWidgets.tsx](../../../../apps/mobile/src/home/HomeWidgets.tsx), [PhoneShell.tsx](../../../../apps/mobile/src/shell/PhoneShell.tsx). Retest: `custom-report-m5.test.ts`, `home-pin-open-m5.test.ts`, `pm-view-save.test.ts` and `reports-overview.test.ts` in `apps/mobile/test`.

### Explain a filtered chart on web and phones

1. As Priya at D02, publish two Backlog count charts side by side on web. Group the first by asset and the second by priority. Make the asset chart filter the priority chart.
2. On each platform note the initial count. Select Cooling Fan F-304 on the asset chart. Compare the priority chart with the jobs for that asset (one P3 job in the sample run). Open **Explain** on Priority on web or **How this is worked out** on phones and compare the count and selected asset with **View records**. Repeat with AI off.
3. Change the asset while web Explain or a phone Insight is loading. Only the new selection may appear. Clear the choice and check the original count returns. With a highlight connection, check that the explanation identifies the whole chart.
4. Repeat via a link to a shared report. Remove the reader's source grant while the destination is open. Retry Explain on web and the Insight on phones. Neither may return the protected result. The phone’s local calculation details may still describe the visible destination data.

## Ask Hum

- **Local record questions.** For a separate disposable run, prefix the launch command with `env -u HUM_AI_CONFIG -u HUM_AI_MANAGED_KEY -u HUM_AI_SECRET_KEY HUM_DEV_FAKE_AI=1`. Run doctor. As Priya open Palletizer PZ-1 and ask "Which backlog jobs concern this asset?" Follow the guard inspection citation, restore the asset conversation and select **Ask about this job**. Ask "Draft a follow-up: Check the guard fasteners". Select **Review draft**, cancel the unsaved form, then select **Reject draft**. Compare the job list before and after. This checks real permission-filtered fixture records with local AI readiness. It does not test an external model or builder generation.
- **Backlog observation.** Choose an asset and priority with dated history. Ask from the observation and compare both dates and the matching jobs against the filtered list. Follow a citation, restore the thread and confirm that the same filters remain. Switch to another asset and start a new question. The old answer must disappear.

- **What is selected (#1828).** Run on the small [evaluation site](../../../../docs/evaluation-site.md), reset first. No model is called, so this shows nothing about model quality.
  1. Start Hum with a sample provider, so the site's AI switch works by hand. Save `{"install":"cloud","managed":{"id":"sample","label":"Sample provider","base_url":"https://ai.example.test","check_path":"/check","request_path":"/run","no_training":true}}` to a file, and set `HUM_AI_CONFIG` to it and `HUM_AI_MANAGED_KEY=sample-key`. Ask Hum sends nothing to it. `HUM_DEV_FAKE_AI=1` won't do here: with it, AI turned off in settings can't be turned on again.
  2. As Ottoline, an Admin, make a crew with Jory and Fenn. As Ismay, a Planner, add five P3 jobs on Feed Pump FP-12: one with Jory as lead and that crew and no estimate, one with the crew only, one with Jory as lead and hours but no crew size, one with nobody, and one with Jory as lead on Labeller LB-3 instead. Add an emergency job with Jory on FP-12.
  3. In **Reports**, **Backlog**, choose Location Filling Hall, Priority P3 and Assigned to Jory Pellamy. The page counts 3. Ask **What is selected?** Expect the three filters by name, 3 matching, 2 with no complete estimate, the rest of Backlog as not matching, and what Backlog itself leaves out. The job matched by lead and crew is listed once.
  4. Ask "show P1". It stays inside P3, so the answer is none. Give Jory the job with nobody, and ask "What is excluded and why?" The answer is 4, and so is the page after **Refresh**.
  5. Ask **Clear the filters**. The answer counts the whole Backlog, and the label above it drops the filters. The page keeps its own filters and count. **Ask about this page** brings them back into a new conversation.
  6. On the six-order site with no report filters, use **Priority bars** and open P1. Compare the one listed order with **What is selected?** and a follow-up. Clear the filters in Ask Hum and check that it answers for six while the page still lists one. Use **Ask about this page** to restore P1. Close the bar and repeat with **Show missing estimates**, which lists two if the four other jobs have complete estimates. Repeat on the phone's Backlog page. If you opened the report for two dates, check that clearing retains both.
  7. Turn AI off in another window and ask again. Ask Hum says it is off, and the page keeps its count. Turn it on, close and ask again: the count matches.
  8. Repeat 3 and 5 as Cato, a Viewer, at 390 pixels wide, and at Planta Solvarena. As Lumi, a Requester, Backlog says it can't be seen and there is no **Ask Hum** button.

- **AI off, web and phone.** The header's **Ask Hum** may still show. Asking gives "Ask Hum is off at this site. Your records are still here." In the report builder's **Ask Hum** panel, expect "AI is off at this site. Every setting still works by hand."
- **AI on.** Ask "Which jobs are in the backlog?" from Backlog. Check the cited orders against the Backlog readback. Open one: the conversation minimizes and can be restored with its original scope. As Priya, ask for a follow-up. **Reject draft** creates nothing, and **Review draft** creates nothing until it is saved. Dana gets no draft.
- **Clearing.** Switch site or account: the next conversation is empty. Change the site's AI setting or the person's access: the conversation clears and says why.
- **Offline.** The web panel says "Connect to Hum to ask a question."

- **Chart access.** Open Explain on a cost chart with labour and on its Home pin. Revoke labour access without changing the chart ID. While refreshing, check that the earlier total and observation are gone, including from the accessibility tree. After refresh, compare the visible result to permitted postings.
- **Dates and dismissal.** With Insights enabled, open **View jobs** and compare the dates and jobs with the originating observation and **Open in Reports**. Dismiss an older observation in Reports while the current Home observation is visible. The current one should remain. Hiding Insights should affect both screens and leave mandatory warnings visible.

## Local server checks

These tests are server evidence for states the fixture can't reach. Run them from the checkout root with `DATABASE_URL` unset, so the test harness owns its PostgreSQL cluster. Record the files and results.

| Check | Route and test |
| --- | --- |
| Runs and earlier periods | `POST /api/sites/:siteId/report-runs`, `GET /api/sites/:siteId/report-runs/:id/evidence`. Prior-period access and expiry: [report-previous-access-1269](../../../../apps/server/test/report-previous-access-1269.test.ts). Dated Backlog: [backlog-history](../../../../apps/server/test/backlog-history.test.ts). |
| Library and sharing | `GET /api/sites/:siteId/report-library`: [report-sharing-1289](../../../../apps/server/test/report-sharing-1289.test.ts). |
| Snapshots | `/api/sites/:siteId/report-snapshots/:id`: [report-snapshots-1292](../../../../apps/server/test/report-snapshots-1292.test.ts). |
| Exports | [Export routes](../../../../apps/server/src/report-export-routes.ts) under `/api/sites/:siteId/report-runs/:id/exports`. Compare each period's records and dates, including downtime clipped at the previous period's cutoff: [report-export-source-periods-1269](../../../../apps/server/test/report-export-source-periods-1269.test.ts). Shifts that share a name keep consistent labels in CSV and PDF: [report-export-shifts-1297](../../../../apps/server/test/report-export-shifts-1297.test.ts). |
| Home report pins | `GET /api/sites/:siteId/home-report-pins`. Deletion preview, stale revision refusal, replacement and access loss: [report-integration-1277-1299](../../../../apps/server/test/report-integration-1277-1299.test.ts). |
| Handover and delivery | [Handover routes](../../../../apps/server/src/report-handover-routes.ts). Match the report figure with the handover PDF and the recipient's summary, then revoke access between queueing and sending and read the Admin delivery log: [report-supervisor-journey-1300](../../../../apps/server/test/report-supervisor-journey-1300.test.ts). Keep delivery in the injected test sender. |
| Site performance | In [site-performance-1310](../../../../apps/server/test/site-performance-1310.test.ts), start a Manager read with a labour charge and a cost target. Switch to Viewer after the cost query and before the response. Verify the response withholds the inclusive cost, target and ranking. A fresh Viewer read must exclude labour. |
| My requests | [my-requests-1309](../../../../apps/server/test/my-requests-1309.test.ts). |

```sh
env -u DATABASE_URL node --test --test-concurrency=1 \
  apps/server/test/report-previous-access-1269.test.ts \
  apps/server/test/backlog-history.test.ts \
  apps/server/test/report-sharing-1289.test.ts \
  apps/server/test/report-snapshots-1292.test.ts \
  apps/server/test/report-author-revisions.test.ts \
  apps/server/test/report-export-source-periods-1269.test.ts \
  apps/server/test/report-export-shifts-1297.test.ts \
  apps/server/test/report-integration-1277-1299.test.ts \
  apps/server/test/report-supervisor-journey-1300.test.ts \
  apps/server/test/site-performance-1310.test.ts \
  apps/server/test/my-requests-1309.test.ts
```

### Home role changes and unattended refresh

1. In a disposable D02 fixture, add Supervisor and Manager to Dana's Technician role. On phones, check that her idle next job is compact and still opens. Start work. Confirm that her active job leads, followed by the crew. Return from the job without losing the running timer.
2. Keep Home open on web. In a second Admin session remove Manager. Refresh Site performance. Confirm the role label updates and Approve purchases disappears. Remove Supervisor, wait for automatic refresh and check both review shortcuts disappear without reloading. The remaining work must still belong to Dana.
3. As Supervisor enter Full screen. Block only the crew read. Look for the last successful time, unavailable status and an independent update on another card. Unblock Crew and retry. End the fixture session and confirm a screen with no work details replaces Home.
4. As Manager leave Home untouched across automatic updates. Confirm these reads do not advance the last activity time. Then check a deliberate action still counts. Use [automatic reads](../../../../apps/server/test/automatic-reads-1310.test.ts) and [Home access](../../../../apps/web/test/home-access.test.ts) for repeatable checks.
