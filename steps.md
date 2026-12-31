# Steps and results, PR #1771 (issue #1701), web

## Part 3: head ac96ecbb87125ff34ec79a2166c1e3bf2a32fb57

- Fresh checkout and database, launched with verify-hum; its doctor check exited 0. Headless Chromium, 1440x900 light.
- Setup: close-out requirements were switched off at the sample site through the settings API. Four corrective jobs on the same motor were finished: one with the problem Leaking, then three newer ones with Noise or vibration. The card therefore starts with three rows, without the Leaking job.
- Rows, API and database were compared after items 1 to 5 and agreed every time.
- A first run had no rows in the card, because my setup call was refused. All of it was run again with rows; only that rerun is reported.

| Case | Person | Result | Rows |
|---|---|---|---|
| 1 link, reply lost, reconnect | Dana | closes as saved, focus on the step | 1 link |
| 1 reason, reply lost, reconnect | Dana | closes as saved, focus on the step | 1 reason |
| 2 stale link after Priya's reason | Dana | refused, choice kept, focus on Cancel; reason stands after Cancel and a reload | 1 reason |
| 3 job closed, pressed first | Dana | refused at the field, 1 request; pressing again sends none; another job links | 0, then 1 link |
| 3 job closed, page refreshed first | Priya | error shown, 0 requests from two presses; another job links | 0, then 1 link |
| 4 link, cancelled, reason, reload | Priya | needs action, then the reason stands | link, reason |
| 5 problem changed, link dialog open | Priya | card replaced, Leaking first; choice and focus kept; saves, focus on the step in view | 1 link |
| 5 problem changed, reason dialog open | Priya | the same, text kept | 1 reason |
| 5 problem changed, page not told, link and reason | Dana | list stays as it was; dialog, input and focus kept; saves, focus on the step in view | 1 each |
| 5 link and reason right after the change, on step 3 of 3 | Priya | card replaced first; focus on the step, which held one position for 3.2 s | 1 each |
| 5 the same, page not told | Dana | list stays as it was; the same focus and position | 1 each |
| 6 Reports overview, after an answer in the same session | Priya | loads; no console error, no failed request | 1 reason |

### How the problem was changed

- Sam Kim (Supervisor) recorded Leaking as the inspection's close-out problem through the API. Hum allows it. The web's close-out form for this inspection has no problem field.
- That change alone didn't reach a page that was already open. Editing the inspection's description made Priya's page read the order again, and the card then changed. That edit also adds a Problem box at the top of the page, which moves everything below it down.
- Dana's page didn't take up the change, not even after going offline and back. So the card was replaced only in Priya's runs.
- To tell a replaced card from an updated one, the card's element was marked beforehand; the mark was gone afterwards.

### Console

Other than the network errors and 409 answers these cases cause on purpose, there was one: GET /api/first-week answers 404 on Home. The server means it for people without a first-week list, and those files didn't change since 9aa1b924.

### Recording: recordings/ac96ecbb/recording.mp4

Priya Nair throughout. The sign-in screen was cut from the start. The black caption bar is the reviewer's, not Hum's, and its focus text is redrawn only at each caption.

- 00:00 Item 1: link, reply lost, reconnect
- 00:12 Item 1: reason, reply lost, reconnect
- 00:24 Item 2: stale link after someone else's reason
- 00:33 Item 3: chosen job closed meanwhile, then another chosen
- 00:47 Item 5: recorded problem changes while the dialog is open
- 01:01 end

## Part 1: head 9aa1b924508d4526871729ef5bae5e3911d91807

- Fresh checkout and database, launched with verify-hum; its doctor check exited 0. Before is 7fae63220a6949b814fc5ad11e170cb21a54fd4e, also on a fresh database.
- Headless Chromium, 1440x900 light. Dana Reyes (Technician and lead) and Priya Nair (Planner) are fixture people. Other people's changes went through the API with their own sign-ins.
- Lost reply: the POST was intercepted, passed to Hum, then aborted, with the browser set offline.
- After each case these were compared: the step on the page, the rows in checklist_finding_response, the finding from GET .../checklist, and hum_checklist_finding_decision with hum_checklist_finding_work. They agreed every time, and again after a reload.

| Case | Result | Rows |
|---|---|---|
| 1 link, reply lost, reconnect | closes as saved, focus on the step | 1 link |
| 1 reason, reply lost, reconnect | closes as saved, focus on the step | 1 reason |
| 1 link / reason, lost, then changed | says the earlier version was saved and the change was not; first stands | 1 |
| 2 stale link after a reason | refused, choice kept, reason stands | 1 reason |
| 2 stale reason after a link | refused, text kept, link stands | 1 link |
| 2 stale follow-up after a reason | refused, "Nothing was created.", 0 follow-ups | 1 reason |
| 3 link cancelled | needs action again | 1 link |
| 3 then a reason | reason stands | link, reason |
| 3 then a new link | new link stands | link, link |
| 3 link, cancel, reason, stale link | stale link refused, reason stands | link, reason |
| 3 follow-up raised from the step, cancelled, then a reason | needs action, then reason stands | 1 reason |

Two reloads timed out in the first run, while three scripts ran at once. Both cases passed when rerun with one other script.

### Same millisecond, different microseconds

Data, in the throwaway database only, with every trigger and constraint on:

- An answer's created_at can be given on INSERT, so answers were inserted with chosen times.
- A work order's created_at can't: a trigger always sets it. So the follow-up was raised through the API and cancelled, its stored time read, and the reason inserted a few hundred microseconds before or after it, in the same millisecond.

| Stored first, then second | Page, API and database | A further link is |
|---|---|---|
| link .123456, cancelled; reason .123789 | reason stands | refused |
| link .123789, cancelled; reason .123456 (earlier time, stored later) | reason stands | refused |
| link .123456, cancelled; reason .123456 | reason stands | refused |
| follow-up .041622, cancelled; reason .041810 | reason stands | refused |
| follow-up .041386, cancelled; reason .041193 | needs action | accepted |

Blocked: a link stored after a reason that stands (checklist_finding_decided). Not bypassed. The repository's own tests build that older state by switching triggers off. Run at this head:

- apps/server/test/findings-1701.test.ts, the "answering a finding (#1701)" group: 11 of 11 passed, including "orders a reason and what came after it by more than the millisecond, as the database does".
- packages/session/test/findings.test.ts: 15 of 15 passed.
- packages/db/test/findings-upgrade-1701.test.ts: 3 of 3 passed.

### Reduced motion

Computed durations, both dialogs. "Reduce" is prefers-reduced-motion emulated by the browser.

| Part | Normal | Reduce |
|---|---|---|
| Dialog opening | at-dialog-in 200 ms, moves and fades | at-fade 150 ms, fades only |
| Dialog backdrop | none, 0 s | none, 0 s |
| Dialog closing | no animation ran | no animation ran |
| Picker list | no animation ran; its wrapper has transition-property none | no animation ran; the same |
| Saved toast | shell-toast-in 200 ms, moves and fades | shell-toast-fade 150 ms, fades only |
| Buttons | transitions of 120 ms | 0 s |
| Saving spinner | hum-spin 700 ms, turning | none ran |

Open, refuse, save and cancel gave the same text, input kept, focus and rows either way.

### Accessibility tree and Tab order

This is Chromium's accessibility tree and real key presses, not a screen reader. Nothing here shows what a screen reader says.

- Each dialog is a modal dialog named by its heading and described by the line under it.
- Tab goes field, Cancel, Save, then the browser's own controls (shown as BODY), then Close, then the field. Nothing on the page behind takes focus. Shift+Tab is the reverse. The picker's arrow button isn't a Tab stop.
- Fields are named by their labels. Errors describe the field and mark it invalid; focus stays there. The reason's error is an alert. The picker's error has no live role.
- The footer message is a polite live region. When refused, focus is on Cancel and Save is disabled.
- Escape in the open picker closes only the list. Escape elsewhere closes the dialog, without asking even when a reason is typed (Before does the same), and focus returns to the button.
- Cancel after a refusal puts focus on the step, whose name includes the answer.

<details><summary>Tree and Tab order as recorded (element ids removed)</summary>

```text
[reason:step before]
  listitem "" [level=1]
    paragraph ""
    paragraph ""
    paragraph ""
    button "Raise a follow-up" description="Step 1: Guard in place , Required" [describedby=…]
    button "Link existing work order" description="Step 1: Guard in place , Required" [describedby=…]
    button "No action needed" description="Step 1: Guard in place , Required" [describedby=…]
[reason:open]
  dialog "No action needed on step 1" description="The Fail stays on the record, with your reason under it." [modal=true; describedby=…; labelledby=No action needed on step 1]
    form ""
      banner ""
        heading "No action needed on step 1" [level=2]
        paragraph ""
        button "Close"
      LabelText ""
      textbox "Why no action is needed" [focused=true; required=true; labelledby=Why no action is needed]
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
        button "Save reason"
    status "" [live=polite; relevant=additions text]
[reason:tab empty]
  TEXTAREA.hum-input (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Save reason"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  TEXTAREA.hum-input (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Save reason"
[reason:shift-tab]
  BUTTON.hum-btn (in dialog) "Save reason"
  BUTTON.hum-btn (in dialog) "Cancel"
  TEXTAREA.hum-input (in dialog) ""
  BUTTON.site-form-close (in dialog) "Close"
  BODY
  BUTTON.hum-btn (in dialog) "Save reason"
[reason:empty submit]
  dialog "No action needed on step 1" description="The Fail stays on the record, with your reason under it." [modal=true; describedby=…; labelledby=No action needed on step 1]
    form ""
      banner ""
        heading "No action needed on step 1" [level=2]
          StaticText "No action needed on step 1"
        paragraph ""
          StaticText "The Fail stays on the record, with your reason under it."
        button "Close"
      LabelText ""
        StaticText "Why no action is needed"
      textbox "Why no action is needed" description="Say why no action is needed." [invalid=true; focused=true; required=true; describedby=…; labelledby=Why no action is needed]
      alert "" [live=assertive; atomic=true; relevant=additions text]
        StaticText "Say why no action is needed."
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
          StaticText "Cancel"
        button "Save reason"
          StaticText "Save reason"
    status "" [live=polite; relevant=additions text]
[reason:focus empty submit]
  TEXTAREA.hum-input (in dialog) ""
[reason:filled]
  dialog "No action needed on step 1" description="The Fail stays on the record, with your reason under it." [modal=true; describedby=…; labelledby=No action needed on step 1]
    form ""
      banner ""
        heading "No action needed on step 1" [level=2]
        paragraph ""
        button "Close"
      LabelText ""
      textbox "Why no action is needed" value="Guard was refitted during the walk" [focused=true; required=true; labelledby=Why no action is needed]
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
        button "Save reason"
    status "" [live=polite; relevant=additions text]
[reason:tab filled]
  TEXTAREA.hum-input (in dialog) "Guard was refitted during the walk"
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Save reason"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  TEXTAREA.hum-input (in dialog) "Guard was refitted during the walk"
  BUTTON.hum-btn (in dialog) "Cancel"
[reason:after Escape]
  0
  BUTTON.hum-btn (in step) "No action needed"
[reason:refused]
  dialog "No action needed on step 1" description="The Fail stays on the record, with your reason under it." [modal=true; describedby=…; labelledby=No action needed on step 1]
    form ""
      banner ""
        heading "No action needed on step 1" [level=2]
          StaticText "No action needed on step 1"
        paragraph ""
          StaticText "The Fail stays on the record, with your reason under it."
        button "Close"
      LabelText ""
        StaticText "Why no action is needed"
      textbox "Why no action is needed" value="Guard was refitted during the walk" [required=true; labelledby=Why no action is needed]
        StaticText "Guard was refitted during the walk"
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
          StaticText "Someone already has work for this step. Nothing was changed."
        button "Cancel" [focused=true]
          StaticText "Cancel"
        button "Save reason" [disabled=true]
          StaticText "Save reason"
    status "" [live=polite; relevant=additions text]
[reason:tab refused]
  BUTTON.hum-btn (in dialog) "Cancel"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  TEXTAREA.hum-input (in dialog) "Guard was refitted during the walk"
  BUTTON.hum-btn (in dialog) "Cancel"
  BODY
[reason:close refused focus]
  LI.cl-step (in step) "1Step 1: Guard in place · Required , Required Pass"
[reason:step answered]
  listitem "Step 1: Guard in place , Required Pass / Fail Fail Dana Reyes, 13:56 WO-0079, Refit M-304 belt cover To plan" [focused=true; level=1]
    paragraph ""
    paragraph ""
    paragraph ""
    button "WO-0079, Refit M-304 belt cover"
[reason:tab after close]
  LI.cl-step (in step) "1Step 1: Guard in place · Required , Required Pass"
  BUTTON.wo-link (in step) "WO-0079 · Refit M-304 belt cover WO-0079, Refit M-"
  BUTTON.hum-btn "Sign off"
  BUTTON.wo-link "Crews and shifts"
  BUTTON.hum-btn "Record downtime"
[link:step before]
  listitem "" [level=1]
    paragraph ""
    paragraph ""
    paragraph ""
    button "Raise a follow-up" description="Step 1: Guard in place , Required" [describedby=…]
    button "Link existing work order" description="Step 1: Guard in place , Required" [describedby=…]
    button "No action needed" description="Step 1: Guard in place , Required" [describedby=…]
[link:open]
  dialog "Link work to step 1" description="Choose the work order that fixes this. The result stays as recorded." [modal=true; describedby=…; labelledby=Link work to step 1]
    form ""
      banner ""
        heading "Link work to step 1" [level=2]
        paragraph ""
        button "Close"
      LabelText ""
      group ""
        combobox "Work order" [focused=true; autocomplete=list; hasPopup=listbox; labelledby=Work order]
        button "Show suggestions Work order" [hasPopup=listbox; labelledby=Show suggestions,Work order]
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
        button "Link existing work order"
    status "" [live=polite; relevant=additions text]
[link:tab empty]
  INPUT.m-0 (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Link existing work order"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  INPUT.m-0 (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Link existing work order"
[link:shift-tab]
  BUTTON.hum-btn (in dialog) "Link existing work order"
  BUTTON.hum-btn (in dialog) "Cancel"
  INPUT.m-0 (in dialog) ""
  BUTTON.site-form-close (in dialog) "Close"
  BODY
  BUTTON.hum-btn (in dialog) "Link existing work order"
[link:empty submit]
  dialog "Link work to step 1" description="Choose the work order that fixes this. The result stays as recorded." [modal=true; describedby=…; labelledby=Link work to step 1]
    form ""
      banner ""
        heading "Link work to step 1" [level=2]
          StaticText "Link work to step 1"
        paragraph ""
          StaticText "Choose the work order that fixes this. The result stays as recorded."
        button "Close"
      LabelText ""
        StaticText "Work order"
      group ""
        combobox "Work order" description="Choose a work order." [invalid=true; focused=true; autocomplete=list; hasPopup=listbox; describedby=…; labelledby=Work order]
        button "Show suggestions Work order" [hasPopup=listbox; labelledby=Show suggestions,Work order]
      StaticText "Choose a work order."
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
          StaticText "Cancel"
        button "Link existing work order"
          StaticText "Link existing work order"
    status "" [live=polite; relevant=additions text]
[link:focus empty submit]
  INPUT.m-0 (in dialog) ""
[link:picker]
  - listbox "Suggestions Work order":
    - option "WO-0102 Refit M-304 belt cover"
    - option "WO-0101 Replace M-304 coupling guard"
    - option "WO-0099 Inspect Line 3 drive motor"
    - option "WO-0098 Inspect Line 3 drive motor"
    - option "WO-0097 Inspect Line 3 drive motor"
    - option "WO-0096 Tighten M-304 fixing bolts"
    - option "WO-0095 Refit M-304 belt cover"
[link:escape in picker leaves dialog]
  1
[link:filled]
  dialog "Link work to step 1" description="Choose the work order that fixes this. The result stays as recorded." [modal=true; describedby=…; labelledby=Link work to step 1]
    form ""
      banner ""
        heading "Link work to step 1" [level=2]
        paragraph ""
        button "Close"
      LabelText ""
      group ""
        combobox "Work order" value="WO-0101 · Replace M-304 coupling guard" [focused=true; autocomplete=list; hasPopup=listbox; labelledby=Work order]
        button "Show suggestions Work order" [hasPopup=listbox; labelledby=Show suggestions,Work order]
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
        button "Cancel"
        button "Link existing work order"
    status "" [live=polite; relevant=additions text]
    group ""
[link:tab filled]
  INPUT.m-0 (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BUTTON.hum-btn (in dialog) "Link existing work order"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  INPUT.m-0 (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
[link:after Escape]
  0
  BUTTON.hum-btn (in step) "Link existing work order"
[link:refused]
  dialog "Link work to step 1" description="Choose the work order that fixes this. The result stays as recorded." [modal=true; describedby=…; labelledby=Link work to step 1]
    form ""
      banner ""
        heading "Link work to step 1" [level=2]
          StaticText "Link work to step 1"
        paragraph ""
          StaticText "Choose the work order that fixes this. The result stays as recorded."
        button "Close"
      LabelText ""
        StaticText "Work order"
      group ""
        combobox "Work order" value="WO-0101 · Replace M-304 coupling guard" [autocomplete=list; hasPopup=listbox; labelledby=Work order]
          StaticText "WO-0101 · Replace M-304 coupling guard"
        button "Show suggestions Work order" [hasPopup=listbox; labelledby=Show suggestions,Work order]
      contentinfo ""
        paragraph "" [live=polite; relevant=additions text]
          StaticText "Someone already gave the reason this step needs no action. Nothing was changed."
        button "Cancel" [focused=true]
          StaticText "Cancel"
        button "Link existing work order" [disabled=true]
          StaticText "Link existing work order"
    status "" [live=polite; relevant=additions text]
    group ""
[link:tab refused]
  BUTTON.hum-btn (in dialog) "Cancel"
  BODY
  BUTTON.site-form-close (in dialog) "Close"
  INPUT.m-0 (in dialog) ""
  BUTTON.hum-btn (in dialog) "Cancel"
  BODY
[link:close refused focus]
  LI.cl-step (in step) "1Step 1: Guard in place · Required , Required Pass"
[link:step answered]
  listitem "Step 1: Guard in place , Required Pass / Fail Fail Dana Reyes, 13:58 No action needed, Guard is not fitted Priya Nair, Wed 30 Dec, 13:58" [focused=true; level=1]
    paragraph ""
    paragraph ""
    paragraph ""
    paragraph ""
    paragraph ""
[link:tab after close]
  LI.cl-step (in step) "1Step 1: Guard in place · Required , Required Pass"
  BUTTON.hum-btn "Sign off"
  BUTTON.wo-link "Crews and shifts"
  BUTTON.hum-btn "Record downtime"
  BUTTON.wo-link "AST-0001 · Drive Motor M-304 AST-0001, Drive Motor"
```

</details>

### Recording: recordings/9aa1b924/new-head-recording.mp4

The black caption bar is the reviewer's, not Hum's. Its focus text is redrawn only at each caption, so it can lag.

- 00:01 Item 1: link, reply lost, offline, reconnect
- 00:13 Item 1: reason, reply lost, offline, reconnect
- 00:25 Item 2: stale link after someone else's reason
- 00:37 Item 3: linked job cancelled, needs action again, reason given, stale link refused, reload
- 01:08 end

## Part 2: head 15561afffde2194868c13e66046d76ab0c345b03

- Before: 7fae63220a6949b814fc5ad11e170cb21a54fd4e. After: 15561afffde2194868c13e66046d76ab0c345b03. Both were launched with verify-hum on separate checkouts and databases; doctor exited 0 for both.
- Headless Chromium through Playwright.
- Views: 1440x900 light and dark, 390x844 light and dark, 320x700 light and dark. 200% zoom is emulated by halving the viewport: 720x450 (from 1440) and 195x422 (from 390). Not the browser's own zoom control.
- Sample data is invented. Close-out requirements were switched off at the sample site through the settings API so jobs could be closed.
- Screens and sheets are reduced to 256 colours to keep files small. Contrast was measured in the live page.

### How each condition was made
- The person under test used a real page with pointer and keyboard. Other people's changes went through the API with that person's own sign-in.
- "Pressed first": Dana Reyes (Technician and lead); that page does not poll. "Page refreshed": Priya Nair (Planner), whose list polls every 2 s, plus an edit to the inspection that makes the page read it again. Dana's access refresh used offline then online.
- Lost reply: the POST was intercepted, passed to Hum (or not, for "not committed"), then aborted; "offline" is the browser context set offline.
- Access removed: Priya moved the lead to Ahmed Siddiqui; or Ada changed Priya's role from Planner to Technician.

### Results (counts of rows are in checklist_finding_response for that inspection)
| Check | Before | After |
|---|---|---|
| 1 link / reason, lost, offline, reconnect | stuck, "Nothing is saved", 1 row | closes as saved, focus on step, 1 row |
| 1 lost while online | stays open saying nothing saved; saving again closes, 1 row | closes by itself, 1 row |
| 1 lost, checklist unreadable, Save again | 1 row, closes | 1 row, closes |
| 1 lost, then changed | says someone else answered, or "nothing saved" | says the earlier version was saved and the change was not; 1 row (the first) |
| 1 not committed | 0 rows; saving again 1 row | 0 rows, "may be saved already", no saved claim; saving again 1 row |
| 1 lost then Cancel | closes, answer appears on reconnect, 1 row | same |
| 1 lost, someone else's landed | "No connection. Nothing is saved" stays | names the other answer, Save off, focus on Cancel, 1 row (theirs) |
| 2 stale link after reason, pressed first | accepted, 2 rows, reason replaced | refused, 1 row (the reason), choice kept |
| 2 reason after link, link after link, reason after reason | refused, focus on body | refused, focus on Cancel, 1 row |
| 2 same four, page refreshed | message, Save off | message, Save off, typed input kept |
| 2 stale follow-up after reason (both ways) | follow-up created over the reason | refused in words, no follow-up created; closing goes to the page title |
| 3 closed, pressed first | linked to closed work | refused at the field, second press sends nothing, another job links |
| 3 cancelled, pressed first | footer message, pressing sends again | as closed |
| 3 closed / cancelled, page refreshed | choice disappears, list opens | choice and reason stay; 0 requests; another job links |
| 3 only linkable job closed / cancelled | links closed work / form disappears | choice and reason stay |
| 4 focus after Save | 19 of 24 on the step, 5 on page title | 24 of 24 on the step |
| Access removed, pressed first | wording about starting work, Save stays on, answer buttons remain after Cancel | wording fits, input kept, 0 rows, no answer buttons, focus on step |
| Access removed, page refreshed (lead moved) | no message until pressed | message and Save off before pressing |
| Offline with nothing sent, then online | input kept, saves | same |
| Linked job cancelled | needs action again, answerable | same |
| Long title / long word beside icon | under the icon in all views | beside it in all views |

### Focus runs: 24 saves per build
12 link and 12 reason; 6 each of: normal, slow reply (900 ms), CPU 6x, CPU 6x with slow reply. A third by Enter, the rest by pointer. Read 1.0 s (1.8 s when throttled) after the dialog closed.
Before misses: 2 normal, 1 CPU 6x, 2 CPU 6x with slow reply; all went to H1.wo-title. After misses: 0.
The first throttled run stopped on both builds because my click timeout was too short with more than 100 jobs listed. It was rerun with a cleared list and a longer timeout.
An early overloaded run of items 2 and 3 was discarded and rerun.

### Layout sweep (After, 6 dialog states and 2 titles, 9 views)
No horizontal overflow, no note over a button, no dialog outside the view. Contrast: note 5.51 light, 8.01 dark; field error 6.6 light, 8.97 dark. Field error is in the field's aria-describedby. Footer note is aria-live="polite".


### Recording index

The sign-in screen was cut from the start of both, so times are about 3 s earlier than in the first report.

After (recordings/15561aff/after-recording.mp4):

- 00:03 Item 1: link, reply lost, offline, reconnect
- 00:16 Item 1: reason, reply lost, offline, reconnect
- 00:28 Item 2: stale link after someone else's reason
- 00:39 Item 3: chosen job closed meanwhile, then another chosen
- 00:55 Item 4: focus after Save, by keyboard
- 01:01 Access removed with the dialog open, then Cancel
- 01:14 end

Before (recordings/15561aff/before-recording.mp4):

- 00:02 Item 1: link, reply lost, offline, reconnect
- 00:15 Item 1: reason, reply lost, offline, reconnect
- 00:28 Item 2: stale link after someone else's reason
- 00:37 Item 3: chosen job closed meanwhile, then another chosen
- 00:45 Item 4: focus after Save, by keyboard
- 00:52 Access removed with the dialog open, then Cancel
- 01:04 end
