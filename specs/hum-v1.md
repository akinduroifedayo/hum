# Hum (open-source CMMS): V1 spec

**Status:** APPROVED by Ife on 2026-12-02 as the basis for the build proofs, on the condition that the PM scheduler and the parts cost ledger are proven by small tested models before production code (his pick: "Fix wording, then prove by build"). Written 2026-12-02 by the product lead. A third, narrow review found 12 more gaps; they are fixed and marked "Third review fix". The PM scheduler and cost ledger proofs then found nine rule gaps; Ife said "Apply them" and they are marked "Proof fix". The import and offline sync proofs found ten more; he said "Apply them" again and those are in "Import, export and restore rules" and in work order rules 18 to 20. All six rule sets below were decided with him on Dec 2. An adversarial review the same day proved 17 gaps in them; all were fixed on his instruction ("Fix them all") and are marked "Review fix" where the rule changed. A second review of the fixed rules proved 22 further gaps; those were fixed the same day, again on his instruction, and are marked "Second review fix". The design system ("Quiet Flow") is locked in `DESIGN.md`; no production code exists. On 2026-12-07 Ife approved adding what a code review of Atlas CMMS found missing here (decision 12); those additions are marked "Atlas gap".
**M6 (2026-12-24):** Ife settled build step 7 on the M6 decision map (#1419). The results are in "Event rules", "Approval rules", "Import, export and restore rules" (rule 3 and rules 9 to 32), "API and MCP rules", "Webhook rules" and AI rules 12 to 16. Each is his approval of the product lead's recommendation unless marked otherwise.
**Name:** Hum ("the hum of a healthy plant"). Kept by Ife on Dec 2 after seeing the name clearance screen, which rated it high risk. See "Pre-launch gates".
**Research:** competitive teardown (Dec 2) and competitor and pain-point studies (Nov 29) by the researcher, kept in the team's shared Product Ideas folder; public sources only, nothing tested hands-on.

## Decisions Ife made on Dec 2 (his words or his picks)

| # | Decision | Source |
|---|---|---|
| 1 | A full CMMS that competes with MaintainX, not a narrow small-shop tool. Existing competitors do not disqualify it. | His words, via Bjorn |
| 2 | Open source: free to self-host, plus a paid hosted version. Cheaper and better than the incumbents. | His words, via Bjorn |
| 3 | Three mandatory pillars: every core CMMS feature done fully; polished design, UX and UI for every role on web and mobile; AI-native from the start. | His words, via Bjorn |
| 4 | Product quality first. Distribution and marketing are deferred and do not gate this spec. Deadlines sequence the work; they never shrink the vision. | His words, via Bjorn |
| 5 | We must be best at all four moments: closing work at the machine, planning the week, PMs worth doing, and parts. | His answer to the product lead |
| 6 | Build fresh. No fork of Atlas. | His pick |
| 7 | Native iOS and Android apps, plus the web. Corrected by Ife on Dec 2: the apps are for every role, not only technician entry; the CMMS can be managed from the phone. | His pick, then his correction |
| 8 | V1 also includes multiple sites, purchasing, single sign-on and approvals, and ERP and sensor connections. | His pick |
| 9 | AI works out of the box on our cloud, inside the subscription; bring-your-own key or agent is an option everywhere, and the way AI runs on self-host. An exception to his bring-your-own rule, for this product only. We build no models. | His pick |
| 10 | Dec 6: V1 ships in two launches. Launch 1 is nearly all of V1; Launch 2 adds single sign-on, custom roles, company-wide policies, ERP and sensors. See "Launch 1 and Launch 2". | His picks on the product lead's split |
| 11 | Dec 6: the cloud is free at launch. Pricing comes once people use it, and will be cheaper than every competitor. Replaced by 13. | His words |
| 12 | Dec 7: at least everything Atlas CMMS does, then better. Notifications, comments, labour and other cost, and automation rules join Launch 1. Interface languages, custom fields beyond asset types, work order links, extra scan codes, Zapier and n8n apps, and LDAP sign-in join Launch 2. Billing customers, floor plans, white-labelling and drawn signatures stay out. Billing for our own hosted cloud is in, by 13. | His yes ("Yes let's map out the spec") to the product lead's Atlas comparison |
| 13 | Dec 9: the hosted cloud launches with a 30-day free trial, then Standard at $59 per site per month for up to 10 working users, as a pilot price. Free means self-hosting; there is no permanent free cloud plan. A basic view across paid sites is in Standard. Day-30 rules, the 11th user and the price goal are in "Free and paid". | His approval in Hum Marketing ("Ok let's go with that", then "Yes" to the product lead's five terms) |
| 14 | Dec 9: Hum Cloud runs one copy of Hum per customer at `<company>.humcmms.com`, with Hum-run email by default, the same push relay as self-host, read-only with full export before deletion, best effort during the pilot, and everything in the United States. Self-host packaging and the cloud are built straight after PM, ahead of parts, as step 4b. See `specs/hum-cloud.md`. | His picks on the product lead's Hum Cloud spec ("Build it earlier") and his answers to its 25 questions |

## Problem Statement

Maintenance teams run on software that has the features but is unpleasant to use. Ife's view after going through the competitors: "the product doesn't look as polished ... they have all these features and they advertise it, but ... we can build a much better product." Three things follow for the people who use it:

- **Technicians** skip or delay records because logging at the machine is slow, breaks without signal, or loses what they typed.
- **Planners and managers** get scheduling, parts and reports that technically exist but take too many clicks and don't match how a week is really planned.
- **Buyers** pay per seat, so adding every technician and occasional user gets expensive fast, and the features they need (meter-based PM, parts, API, offline) sit in higher tiers.

## Solution

A complete CMMS, open source and free to self-host, with a paid cloud version. It does everything the incumbents do and is clearly nicer to use in every role. Reliability is part of the polish: a record is never lost. AI is part of how the product works from the first screen, not an add-on.

**What makes it clearly better than MaintainX**

1. **Craft across every role.** Each screen for technician, planner, manager, requester and admin is designed, not just functional. Measured side by side against MaintainX, UpKeep, Limble and Atlas, screen by screen.
2. **It never loses a record.** Works with no signal, shows sync state plainly, and resolves conflicts without silent overwrites.
3. **Nothing is locked away.** Every feature is open source and free to self-host. On our cloud, the Standard plan includes meter-based PM, parts, purchasing, offline, API and agent access; only four large-company items sit in the Enterprise plan, and a basic view across paid sites is in Standard (see "Free and paid").
4. **AI built into the workflows**, with a visible source and a human sign-off for anything that changes a schedule, a stock level or an order. The one exception is an outside agent that an admin has granted direct writes.
5. **You own it.** Self-host it, export everything, restore it elsewhere.

## Evidence

Checked by the researcher on Nov 29 and Dec 2 unless marked otherwise.

- **Incumbents gate core features by seat tier.** MaintainX: $20 Essential, $65 Premium per user per month (annual); meter PM, parts, purchasing and API start at Premium. UpKeep: offline at Professional, API at Enterprise. Fiix: full database export at Enterprise.
- **MaintainX already ships much of the AI.** Nameplate-to-asset, voice work summaries, photo troubleshooting and AI procedure generation are vendor claims, not independently tested. These are table stakes, not our edge.
- **Reliability complaints recur.** UpKeep photo sync failures, crash reports in low-star iOS reviews, and Atlas issue reports of lost meter input and repeated meter-triggered work orders. Individual reports, not rates.
- **Planning gaps are specific.** A Limble manager: "you cannot have different dates for when orders are planned, kitted, due etc." An eMaint reviewer could not see a calendar for a continental shift.
- **Open-source rivals exist.** Atlas (AGPL, about 880 stars, cloud tiers) is real and active. MantPro is small. Open source alone is not the edge.
- **Atlas CMMS code review** (product lead, Dec 7, public repo `Grashjs/cmms` at commit `b8d4ea0`). Atlas has push, email and in-app notifications; hourly labour rates, time categories and other costs on work orders; comments with mentions; an automation rule builder; 11 interface languages; custom fields on most records; work order links; NFC and barcode scanning; a Zapier app; and LDAP. Its phone app keeps loaded records for reading but blocks creating records and scanning with no connection, and it keeps one stock count per part, with no bins or reservations. Its preventive maintenance repeats on a calendar, and a separate meter rule raises work above or below a limit; there is no "whichever comes first". Atlas charges for API access, webhooks, automation rules, single sign-on and branding. Read from the code; Atlas was not run.
- **Not established:** willingness to pay, on-prem demand, how common any complaint is, and whether our design is in fact better. Ife has chosen to prove it by building.

## Users and their jobs

| Role | Where | The job |
|---|---|---|
| Technician | Phone, at the machine | See my work, do it, record it in seconds, find the part |
| Planner / supervisor | Web, phone and tablet | Turn requests and PMs into a week that holds |
| Maintenance manager | Web and phone | Know backlog, compliance, downtime and cost; decide where to spend |
| Storeroom / buyer | Web and phone | Keep the right parts in stock and order what's needed |
| Requester (operator, office) | Phone or web, no account | Report a problem in under a minute and see what happened |
| Admin | Web; day-to-day admin on phone | Set up sites, people, roles, imports, integrations, AI |

## User Stories

**Requests**
1. As a requester, I want to scan a QR code on a machine and report a problem without logging in, so that reporting takes less time than finding someone.
2. As a requester, I want to see the status of what I reported, so that I don't ask twice.
3. As a planner, I want new requests in one queue with the asset, photo and history beside them, so that I can approve, merge or reject quickly.

**Assets**
4. As an admin, I want a hierarchy of site, area, line, machine and component, so that history and cost roll up.
5. As an admin, I want to create an asset from a nameplate photo and check what was read, so that setup is fast and correct.
6. As a technician, I want an asset's full history, documents and open work on one screen, so that I know what was done before.
7. As a manager, I want downtime and cost per asset, so that I can spot the bad actors.

**Work orders**
8. As a planner, I want every status change (Requested, To plan, Planned, Scheduled, In progress, On hold, Complete, Closed, Cancelled) to keep its own date, and readiness shown separately, so that the schedule reflects reality.
9. As a planner, I want to assign by person, crew and shift, including rotating shifts, so that the calendar matches the plant.
10. As a technician, I want my list for today in priority order and available offline, so that I can start without signal.
11. As a technician, I want to close a job with a photo and a spoken note, so that the record takes seconds.
12. As a technician, I want to see that my entry is saved on the phone and whether it has synced, so that I trust it.
13. As a technician, I want checklists and procedures with required steps, readings and sign-offs, so that the job is done the same way each time.
14. As a manager, I want failure codes (problem, cause, remedy) on closed work, so that reports mean something.
15. As a manager, I want approval steps on chosen work types or costs, so that controls are followed.

**Preventive maintenance**
16. As a planner, I want PMs triggered by calendar, running hours or meter readings, alone or combined, so that work is due when it is needed.
17. As a planner, I want never more than one open work order per PM, so that there are no duplicates.
18. As a planner, I want to choose fixed or floating schedules, so that a late PM does not bunch up the next one.
19. As a manager, I want PM compliance by asset and team, so that I can see what is slipping.
20. As a planner, I want AI-drafted PM schedules that cite the manual page they came from and wait for my approval, so that setup is fast and still mine.

**Parts and purchasing**
21. As a storeroom lead, I want parts by site, storeroom and bin with quantities, so that techs can find them.
22. As a planner, I want to reserve parts to a work order and see when its parts are kitted, so that jobs are not scheduled without them.
23. As a technician, I want to scan a part to use it on a job, so that stock updates without typing.
24. As a storeroom lead, I want minimum and maximum levels, low-stock alerts and cycle counts, so that stock is right.
25. As a buyer, I want purchase requests that become purchase orders with vendors, approval and receiving, so that ordering is tracked end to end.
26. As a manager, I want usage and movement reports per part, so that I can set levels sensibly.

**Managing from the phone**
43. As a planner, I want to triage requests, create, assign and reschedule work orders, and approve work from my phone, so that I can run the day from the floor.
44. As a manager, I want dashboards, approvals and asset, PM and parts management on my phone, so that I am not tied to a desk.
45. As a storeroom lead or buyer, I want to manage stock, counts, purchase requests and receiving on my phone, so that I work where the parts are.

**Notifications and comments** (Atlas gap)
46. As a technician, I want a push on my phone when work is assigned to me or changes under me, so that I don't have to keep checking.
47. As a planner, I want to hear at once about an on-the-spot breakdown, so that I can react before the shift ends.
48. As anyone, I want to choose which notifications reach me, how, and when, so that they stay worth reading.
49. As a technician, I want to comment on a work order and mention a person or crew, with photos, even with no signal, so that questions are answered on the record instead of in a side chat.
50. As a planner, I want to send a message to a requester on their request, so that they know what is happening without calling.

**Labour and other cost** (Atlas gap)
51. As a manager, I want labour cost worked out from time and each person's rate, beside parts, services and other costs, so that cost per asset is true.
52. As a technician or planner, I want to add a one-off cost with a receipt photo, so that money spent outside Hum lands on the work.

**Automation** (Atlas gap)
53. As an admin, I want rules such as "when a breakdown is raised on line 3, give it to crew B and tell the supervisor", tried against the last 30 days before I switch them on, so that routine routing happens by itself and safely.
54. As a planner, I want a reading outside its limits to raise a corrective work order in my queue, so that problems found on rounds are not lost.

**Launch 2 additions** (Atlas gap)
55. As a technician, I want Hum's screens, notifications and emails in Spanish, or my own language, so that I can read everything on shift.
56. As an admin, I want to add our own fields to work orders, requests, parts, locations, vendors, purchase orders and PMs, so that Hum holds what our plant tracks.
57. As a planner, I want to link work orders as duplicates, blockers or related work, so that I can see what holds up what.
58. As a technician, I want to scan the barcode or NFC tag already on a machine or part, so that we don't have to relabel everything.

**Reports**
27. As a manager, I want backlog, PM compliance, downtime, MTTR, MTBF, cost and parts dashboards, so that I can run the department.
28. As a manager, I want to build and save my own report and export it, so that I am not limited to presets.
59. As an admin, I want to set a target for each of our headline numbers, so that Home and Reports say whether a number is good or bad.

**Sites, people and access**
29. As an admin, I want several sites in one account with their own assets, stock and teams, so that one company runs on one system.
30. As an admin, I want roles and permissions, single sign-on and an audit trail, so that access is controlled.
31. As a buyer of the software, I want free requesters and pricing that does not punish adding technicians, so that everyone can take part.

**Data in and out**
32. As an admin, I want to import assets, locations, PMs, parts, people and history from CSV or Excel files out of any other system, with Hum suggesting where each column goes, a preview, an error report and an undo, so that moving in is safe.
33. As an admin, I want a full export and a restore, so that my data is mine.
34. As an integrator, I want a documented API, webhooks and an MCP server on every plan, so that my tools and agents can work with it.
35. As an admin, I want ERP connections for parts, purchasing and cost, and sensor or meter feeds that update readings and trigger work, so that maintenance is tied to the rest of the plant.
36. As an admin, I want Slack and Teams alerts, so that people hear about work where they already are.

**AI**
37. As a technician, I want my spoken note turned into problem, cause, remedy, parts and time, shown for me to confirm, so that closing is fast and right.
38. As any user, I want to ask a question in plain words ("what failed most on line 3 this quarter?") and get an answer with links to the records, so that I don't need to build a report.
39. As a planner, I want suggested priorities, duplicates and likely parts on new requests, so that triage is quicker.
40. As an admin, I want to choose the AI provider, bring my own key or agent, or turn AI off, so that our data rules are respected.
41. As an agent builder, I want agents to read broadly and propose changes that a person approves, so that automation is safe.

**Self-host**
42. As a self-hoster, I want one documented install, backups, upgrades and restore, so that running it is not a project.

**Added for M6 (Ife, 2026-12-24)**
43. As an approver, I want one screen with what the work is, why it is asked for, its estimated cost and similar past work, so that I can approve or reject from my phone.
44. As a technician, I want to see how similar problems were fixed before when I open a work order, so that I start from what worked.
45. As a new admin, I want Hum to guide my first week (my data in, my people invited, my first PMs on, the first work closed from a phone), so that the team is using Hum and has not only installed it.

## V1 Scope and acceptance criteria

V1 is everything below, delivered in two launches (see "Launch 1 and Launch 2" right after this table). The build order further down sequences it; it does not cut it.

| Area | Done when |
|---|---|
| Requests | A person with no account reports a problem from a QR scan in under 60 seconds with a photo. The planner sees it within 5 seconds online. The requester can view status from a link. |
| Assets | Behaves as set out in "Assets, roles and multi-site rules". Hierarchy of at least 6 levels. Every asset shows history, open work, documents (as set out in "Documents and work instructions rules"), meters, parts and cost. Nameplate photo fills make, model, serial and ratings for review before saving. QR labels print in a batch. |
| Work orders | Behaves as set out in "Work order rules" below, on web and phone. Checklists with required readings and sign-off. Work instructions and the asset's technical documents on every work order, available offline for assigned work. |
| Mobile apps, all roles | iOS and Android. Planners, managers, storeroom and admins can do their daily work on the phone: triage requests; create, assign, schedule and approve work orders; manage assets, PMs, parts and purchasing; view dashboards; manage people. Only heavy one-off setup stays web-only: bulk import, the custom report builder, integration and single sign-on configuration. The phone screens are designed for the phone, not shrunk web pages. |
| Field reliability | Every technician action works with no signal. Closing a routine job takes under 30 seconds with photo and voice, timed from opening close-out to Complete showing Saved on device, online or offline. Sync states that need attention are always visible: Saved on device, Queued, Uploading and Needs review. Having no connection is always visible too. Synced never shows as an indicator in a header (#821; approved by Ife, 2026-12-11). In a 500-action offline test across 3 phones with forced conflicts, zero entries are lost and every conflict is shown to a person, and every late entry (work order rule 18) lands in the review queue with stock already correct. |
| Preventive maintenance | Calendar, running-hours and meter triggers, alone or combined; fixed and floating. In a 2-year simulation of 500 PMs with late, early and skipped completions, zero duplicate work orders, and every due cycle ends in exactly one outcome: completed on time, completed early or late, overdue, skipped with a reason, paused, or Switched off. Behaves as set out in "Preventive maintenance rules". Compliance is reported by asset and team. |
| Parts | Behaves as set out in "Parts, storeroom and purchasing rules". Stock by site, storeroom and bin. Reserve to a work order, never more than is available; the "parts kitted" readiness check is met when the kit is marked ready, and no two work orders are ever both kitted on the same unit of stock. Scan to issue. Minimum and maximum levels, alerts, cycle counts, movement history. Stock totals reconcile after an offline session. |
| Purchasing | Request, approve, order, receive (including partial), with vendors and cost landing on the work order and asset. |
| Notifications | Atlas gap. Behaves as set out in "Notifications rules". For a recipient outside their quiet hours, Hum hands an assignment's push to Apple's or Google's push service within 10 seconds of accepting the assignment. Each event reaches each intended person once, through the channels they chose, outside their quiet hours. A lock screen shows only the record's code, title and what happened. A self-hosted install sends pushes with no readable record content leaving it. |
| Comments | Atlas gap. Behaves as set out in "Comments rules". Comments and mentions are part of the 500-action offline test: zero lost, none in the Conflict Inbox. A mentioned person is notified within 10 seconds of the comment reaching Hum. |
| Labour and other cost | Atlas gap. Behaves as set out in "Labour and other cost rules". Every work order shows labour, parts, services and other cost (labour only to those who may see it; others see totals excluding labour). Changing a rate never changes a cost already recorded. An asset's cost equals its work orders' costs plus direct charges to it, plus its children's (Labour and other cost rule 6). Labour rates and labour cost never reach a role that may not see them, on any surface. |
| Automation rules | Atlas gap. Behaves as set out in "Automation rules". An admin builds a rule from an event, conditions and actions and sees how often it would have matched in the last 30 days (or since the event list began, if shorter) before switching it on. Every action a rule takes shows the rule and its author in the audit trail. No rule can change stock, place or approve an order, move a status, or overwrite a value a person set. A rule that runs more than 100 times in an hour pauses itself and tells its author. |
| Approvals | Behaves as set out in "Approval rules". An Admin switches on a rule with one approver and a named backup. A matching work order cannot start until it is approved, except emergency work (Approval rule 6), which is recorded as started before approval. The approver decides on one screen from the phone. Every decision is in the audit trail with who and when. |
| Ready for translation | Atlas gap. Every piece of user-facing text on web and phone, and in notifications, emails, labels and PDFs, comes from translation files. A check in the gate fails when new screen text bypasses them; text the server builds (emails, PDFs, labels) is checked by a test that renders each one with a test language and finds no untranslated words. The languages themselves come in Launch 2. |
| [Reports](reports.md) | Backlog, PM compliance, downtime, MTTR, MTBF, cost (split into labour, parts, services and other) and parts dashboards. A saved custom report. CSV and PDF export. Definitions of each metric shown on the screen. Targets behave as set out in "Metric target rules": an Admin sets a target per site for PM compliance, time to repair, time between stops, backlog, downtime and cost. A downtime target is entered in hours a week and a cost target as an amount a month, and each is scaled to the date range on screen. Wherever Reports, or a Home that shows report numbers, shows one of those numbers as a headline, it shows the whole-site number's target and its state (On target, Off target, No target set or No data), the same on web and phone. A whole-site number with no target shows "No target set" and is never marked good or bad. A number for part of the site, such as one line or one asset, shows no target and no state, whether or not the site has a target. A new site has no targets. |
| Sites and access | Several sites in one account with separate assets, stock and teams and cross-site reporting. Roles and permissions, single sign-on, audit trail of every change. All of it is built in V1 and free on self-host; on the cloud, single sign-on, custom roles, site groups and cross-site roll-up reports are in the Enterprise plan; the basic view across paid sites is in Standard. |
| Import and export | Behaves as set out in "Import, export and restore rules". CSV and Excel import from any system, in one guided import with column mapping, a preview, an error report and undo; no file layout is named after a vendor. Counts reconcile to the source files, record by record: new plus refreshed plus matched with nothing to change plus skipped plus left out on purpose plus errored equals the records in the files. Importing again refreshes records nobody changed in Hum and never overwrites an edit. What Hum marks "Hum is sure" in the import review is right at least 98% of the time on invented messy files (a proposal, to be tested). Full export restores into a clean install where every record matches the original by identity, field values and links (each work order, part movement and history entry still belongs to the same asset), not only by counts. |
| Integrations | Documented API, webhooks and MCP server, free on self-host and in the Standard cloud plan, behaving as set out in "API and MCP rules", "Event rules" and "Webhook rules". Slack and Teams alerts. One ERP connector (ERPNext) and one sensor or meter feed working end to end, with the framework for more. SAP is not part of V1 acceptance. |
| AI | On by default on cloud; own key, own agent or off on any install. Voice to structured close-out, plain-language questions with linked sources, triage suggestions, manual-cited PM drafts. Behaves as set out in "AI rules": every AI change is a proposal a person confirms; the only exception is an outside agent an admin has granted direct writes. Similar past fixes on a work order and the guided first week behave as set out in AI rules 14 and 15. Every feature works fully with AI off. |
| Design | Every role's screens pass the design lead's review against the competitor teardown. One design system across web and mobile. Accessible contrast and touch targets usable with gloves. |
| Self-host | One documented install on a clean machine in under 30 minutes, with backup, upgrade and restore proven. |

## Launch 1 and Launch 2

Decided with Ife on 2026-12-06. Where this section and the table above disagree, this section sets what Launch 1 must pass.

**Launch 1** must pass every row of the V1 table above, except the items listed under Launch 2. That includes in particular: full phone versions for every role (manager, storeroom and admin as well as technician and planner); several sites in one account, with moving stock between sites and cross-site reports; single-step approval rules for work orders; every report, including the custom report builder and PDF; the full AI set in "AI rules"; the API, webhooks and the MCP server; import, export and restore; and the self-host install. The Atlas gaps of 2026-12-07 add notifications, comments, labour and other cost, automation rules, and text that is ready for translation. On 2026-12-24 Ife moved multi-step approval chains out of Launch 1 and added two AI moments to it: similar past fixes and the guided first week (AI rules 14 and 15).

**Launch 2** adds, after Launch 1 is in people's hands:
1. Single sign-on and user provisioning.
2. Custom roles. Launch 1 has the nine built-in roles.
3. Company-wide policies pushed to every site, and site groups.
4. The ERPNext connector and the running-hours sensor feed. The connector interface is still designed with SAP's records in mind.
5. Slack and Teams alerts. This is the product lead's call: webhooks in Launch 1 cover the need.
6. Paid support for self-hosters (already later under "Free and paid").
7. Interface languages: English and Spanish first (Atlas gap; see "Launch 2 additions").
8. Custom fields beyond asset types, including extra fields on the request form (Atlas gap).
9. Work order links: duplicate of, holds up or waits on, related to (Atlas gap).
10. Extra scan codes: a barcode or NFC tag already on an asset, location or part, beside Hum's QR label (Atlas gap).
11. Zapier and n8n apps built on the webhooks, and LDAP sign-in for self-hosters beside single sign-on (Atlas gap).

**In neither launch yet** (Ife, 2026-12-24): multi-step approval chains for work orders, and extra approval steps on purchases. They are considered after Launch 1. Purchase approval stays as set out in "Parts, storeroom and purchasing rules".

**Release path:** when Launch 1 is complete, the team tests it hard and tries to break it. When it holds up, Ife posts it on Reddit and Hacker News himself for people to try. Agents never post.

## Work order rules

Decided with Ife on 2026-12-02 (map ticket "Work order lifecycle and planning rules"). Terms are defined in `GLOSSARY.md`.

1. **Status and readiness are separate.** Statuses: Requested, To plan, Planned, Scheduled, In progress, On hold, Complete, Closed, Cancelled. Each change keeps its own date. Readiness sits beside status. (Ife, 2026-12-24: the status first named Approved is renamed To plan, because with approval rules a work order could read Approved while it still waits for approval. Approval sits beside status, as readiness does; see "Approval rules". API keys and the MCP server read this status as `to_plan`.) A planner or supervisor can cancel a work order that is not yet Complete, with a required reason. A Cancelled work order is locked and kept, never deleted, and no longer counts as open. Cancelling a Preventive work order skips its PM cycle with the same reason (PM rule 8). (Second review fix: Cancelled added. Third review fix, Ife's pick.)
2. **Readiness checks:** parts kitted, machine available, permit or lockout, tools or contractor booked. Each applies only to work orders that need it. Ready means every applicable check is met. Non-stock items bought for the work order count under parts kitted; bought services count under tools or contractor booked. Readiness is checked again whenever stock, reservations or orders change, so a Ready work order can go back to Not ready. (Review fix.)
3. **Requests** are their own records. A planner approves a request into a new work order, merges it into an existing one, or rejects it with a reason the requester sees. The requester does not give an urgency; the planner picks it at triage. After approval or merge, the requester sees the request's state and the work order's status. (Ife's pick, Q9, 2026-12-03.)
4. **On-the-spot work orders:** a technician can create and start a Breakdown or Safety work order in one move. It starts on the phone at once, with or without signal, and is flagged unplanned. The technician who creates it is its lead (product lead, 2026-12-07). The planner sees it within 5 seconds of the phone syncing. (Review fix.)
5. **Work types** are a fixed set: Breakdown, Corrective, Preventive, Inspection, Safety, Improvement. Companies add sub-types beneath each.
6. **Priority** is read from the table below, from the asset's criticality and the problem's urgency, as a level 1 to 4 with a target finish time. A planner can override it with a reason. The table works with AI off: a person picks the urgency, and AI may only suggest it. An unscored asset, and work raised on a location with no asset, is treated as C. Admins can change the table and the targets per site. (Review fix. The table and targets are the product lead's proposals.)

   | Urgency | A | B | C | D |
   |---|---|---|---|---|
   | Emergency: someone could be hurt, or production is stopped | 1 | 1 | 1 | 1 |
   | High: will stop production or cause harm soon | 1 | 2 | 2 | 3 |
   | Normal: needs doing, nothing is at risk yet | 2 | 3 | 3 | 4 |
   | Low: can wait | 3 | 4 | 4 | 4 |

   Default target finish: Priority 1 within 4 hours, Priority 2 within 24 hours, Priority 3 within 7 days, Priority 4 within 30 days.
7. **Scheduling** is to a day and shift with an estimated duration. Exact start times are optional. Moving a work order to Scheduled needs both a day and a shift, set together. A start time, when given, is not checked against the shift's hours. Moving back to Planned clears the day, shift and start time. (Product lead, 2026-12-06, #157.)
8. **Assignment:** one lead (the technician accountable for this work order; not the Team lead role), plus any number of other technicians, a crew, or both (for example a crew plus a visiting electrician). Each person logs their own time. ("Or both": product lead, 2026-12-06, #157.)
9. **On hold** requires a reason from a list that ships with defaults (waiting for parts, machine access, vendor, approval, information) and that an admin can change. Time on hold is counted separately from working time.
10. **Complete, then Closed.** The technician marks Complete; a supervisor reviews and Closes. Admins can set a work type to close automatically; automatic closing waits until any drafted close-out fields are confirmed.
11. **Close-out** for Breakdown and Corrective work requires problem, cause, remedy, time worked and parts used. Hum pre-fills problem, cause, remedy and parts from the spoken note and photo for the technician to confirm; time worked always comes from the person's timer and manual time entries, never AI (product lead, #165, 2026-12-07). Admins choose required fields per work type; Preventive and Inspection default to checklist plus time. A work order made from a PM with no checklist steps needs no checklist, and a route's checkpoints stand in for one. (Ife, 2026-12-14.) With AI off, the same fields are entered by hand. Offline with AI on, the technician records the note and photo and marks Complete; Hum drafts the fields after the phone syncs and the technician confirms them. The work order cannot be Closed until they are confirmed. If the technician cannot confirm (a guest whose access ended, someone who has left or is off sick), a Planner, Supervisor, Manager or Admin at that site can confirm in their place (Ife's pick, Q8, 2026-12-03). Until the part catalogue arrives in milestone 4, parts used are typed with a quantity, with suggestions from parts typed earlier at that site, and are kept as typed (Ife's pick, Q11, 2026-12-03). The technician can always type the fields instead. (Review fix; second review fix.)
12. **Closed work orders are locked.** A supervisor can reopen one with a reason that stays in its history.
13. **Follow-up work orders** are raised from inside a work order, linked to it, and land in the planner's queue.
14. **Downtime** is recorded on the asset with its own stop and restart times, linked to the work order. It is not derived from work order duration. As specified in the approved #150 screens, a technician assigned to the work order records the actual stop and restart, online or offline. A Supervisor can correct the times with a reason. Hum retains the original times and attributes the correction in the audit trail.
15. **Approval rules** are optional and off by default. An admin can switch them on by work type, estimated cost, site, or an asset or location and anything under it. Approval works from the phone and records who and when. The full behaviour is in "Approval rules".
16. **Planner's week:** the backlog beside a week grid of shifts and crews showing capacity against planned hours. The planner drags work orders in, sees which are not ready and why, and can ask Hum for a draft week to edit and accept.
17. **Locked week:** locking is optional. Once locked, Hum reports schedule compliance and break-in work. Later changes are allowed and recorded.
18. **Late offline entries.** An entry made offline is late when it arrives after one of these: its work order was Closed or Cancelled; its work order was marked Complete by someone else and the author made the entry before their device had seen that (an entry made after seeing it is normal, because a Complete work order stays editable until Closed); its asset was Retired; or the author's guest access had ended. A locked week does not make an entry late. A comment is late only when its author's access had ended (Comments rule 7). (Review fix; second review fix; comments added 2026-12-07.)
   - A late entry is never dropped and never applied silently. It is kept, shown on the record as a late entry, and sent to the supervisor review queue.
   - **Guest exception.** Stock counts and meter readings from a guest whose access had ended are held, not applied, until a supervisor accepts them. A guest may count only the specific bin count explicitly assigned to that guest on their assigned work order. A bin link alone gives no count access, and this assignment gives no access to site Stock. Assigning or revoking a guest bin count needs the separate site permission in the role table. Work-order editing and guest invitation alone give no count-assignment permission. (Ife, 2026-12-18.)
   - **Rejected counts and readings.** A rejected late count is reversed by an adjustment with the supervisor's reason; a rejected late meter reading is marked void and ignored for due points. Neither is deleted. (Proof fix.)
   - **A late count** is applied as of the time it was taken, and stock movements that happened after it are replayed on top. If a count and a movement on the same bin are too close in time to order safely (within 5 minutes, the product lead's proposal, to allow for phone clocks that disagree), the bin is flagged for a recount. (Proof fix.)
   - **Physical facts apply on arrival.** A parts issue, return or count moves stock at once, and a meter reading is recorded on the asset at once, because the part has left the bin and the meter has turned whatever the record's status. Only the charge to the work order waits. Every movement carries the time it happened: a stock movement dated before a later count of the same bin is already inside that count, so it is recorded for history and cost and does not move on hand again. This holds for every offline stock movement, late or not. Its cost uses the average in force when it arrives, and the count's variance is reduced by the same amount so the part is not charged twice. A charge waiting in the review queue is held as a pending charge and counts in the books until it is accepted or re-charged. (Third review fix; proof fix.)
   - The supervisor accepts the entry or rejects it with a reason the author sees. Accepting an entry on a Closed work order is recorded as a reopen with the reason "late offline entry"; on a Cancelled work order or a Retired asset, the time, parts and notes are attached, and the status and any PM cycle outcome never change (Ife's pick); on any other record it is applied and noted. A rejected parts issue or return must be re-charged or credited to an asset or cost centre before it leaves the queue.
   - An entry that is both late and in conflict goes to the review queue only, not the Conflict Inbox.
19. **Conflicts are by field, not by person.** A conflict is an edit to a field that someone else has changed since the device last saw it, where the two values differ. It counts even if the field was changed and then changed back, because the change back was a decision too. It does not matter who made them: one person on two devices counts. (Review fix; proof fix.)
20. **Photos and recordings are part of the record.** A work order shows Uploading until every attached photo and recording is uploaded and verified, even if its fields have already synced. A supervisor cannot Close it before then. (Proof fix.) If a file can never arrive (the phone was lost or broken before it uploaded), a Supervisor, Manager or Admin at that site can mark it Missing with a reason. The work order keeps a visible entry that the file was attached and lost, the mark is in the audit trail, nothing is deleted, and Close is then allowed. If the file arrives later, it is attached and the Missing mark is cleared in the audit trail; the status does not change (Ife's pick, 2026-12-05).
21. **A refused change is never hidden.** When the server cannot accept a change (a value that is not valid, a field the person may not change, a record that no longer exists), the device keeps what the person entered and shows it as Needs review, with the reason in plain words. In the Conflict Inbox the person can correct and resend it or discard it; both are in the audit trail. The one exception: a change for a site the person no longer belongs to leaves the device with that site's records, and stays in the server's record. (Product lead's call, from the builder's finding on the sync layer.)
22. **Checklists** on a work order use the step types in PM rule 11 (pass or fail, a reading with limits, a note), grouped in sections, and any step can be Required. A blank required step blocks Complete; a Fail or a valid reading outside its limits counts as recorded. The person who completed the checklist signs it off, and Hum records their name and sign-off time. A Planner can save a checklist as a template and reuse it on future work orders. (Ife's picks, Q10, 2026-12-03.) The rest are product lead's calls, 2026-12-03, and Ife can overturn any of them:
   - A reading outside its limits offers the same pre-filled, linked Corrective follow-up as a failed step. Raising it is optional, and the parent can still be completed.
   - With no signal, a technician can record results, sign off and raise a follow-up. They are saved on the device and sync like other add-only records. The follow-up gets its code when it uploads.
   - Templates are kept per site. Applying one copies it into the work order, so a later change to the template never changes a work order's checklist.
   - Once the first result is recorded, steps can be added but not changed or removed. Recorded results keep the step as it was when they were recorded.
   - If two devices record a result for the same step, the first to reach Hum counts toward completion, and both stay in the audit trail.
   - A result that reaches Hum after sign-off is shown as recorded after sign-off and goes to the supervisor review queue.
23. **Problem, cause and remedy come from lists, with "Other".** Each of the three is picked from a short list the site can edit. Each list ends with "Other", which asks for a short description in the person's own words. (Ife's pick, Q12, 2026-12-03.) The rest are product lead's calls, 2026-12-03, and Ife can overturn any of them:
   - Hum ships a starter list for each work type. An Admin at the site edits the lists in work settings.
   - Retiring an entry hides it from new close-outs. Past work orders and reports keep it.
   - From a spoken note or photo, Hum's draft picks a list entry, or "Other" with the text, for the technician to confirm (AI rule 4). With AI off, the technician picks by hand.
   - Reports group by entry and list the "Other" texts, so an Admin can turn common ones into entries.
24. **Status moves.** A work order moves forward one status at a time and never skips one. A Planner or Supervisor can move it back one status, with a required reason that stays in its history. A reopened work order returns to In progress (WO rule 12). (Ife's picks, Q13, 2026-12-03.) The rest are product lead's calls, 2026-12-03, and Ife can overturn any of them:
   - A starting point is not a skip. A work order approved from a request, or created directly by a Planner, starts at To plan. A follow-up (WO rule 13) also starts at To plan, in the planner's queue. An on-the-spot Breakdown or Safety work order starts In progress (WO rule 4).
   - On hold and Cancelled are not steps. On hold returns the work order to the status it left. Cancelling follows WO rule 1.
   - A Not ready work order can be started, with a warning that names the checks that aren't met. The exception is an unmet permit or lockout check: it blocks the start until a person meets it (AI rule 5).

The numeric targets (30 seconds, 60 seconds, 5 seconds, 30 minutes, test sizes) are the product lead's proposals, not measured values. Changing them is Ife's call.

## Preventive maintenance rules

Decided with Ife on 2026-12-02 (map ticket "Preventive maintenance rules"). Terms are defined in `GLOSSARY.md`.

1. **Asset PMs and routes.** An asset PM belongs to one asset. A route belongs to a location and walks many assets in order, with one work order and a checkpoint per asset. PM compliance for a route is scored per checkpoint, against each asset. Each checkpoint is scored by the day it was done, not the day the work order was completed. A checkpoint on a paused asset is left out, and the route's work order can be completed once every other checkpoint is done or skipped with a reason. A Retired asset drops off the route. If every asset on a route is paused when it falls due, the cycle is recorded as paused and no work order is made; if its work order already exists, Hum cancels it and records the cycle as paused. In V1 a route has a time trigger only; a meter needing its own PM gets an asset PM. (Review fix; second review fix.)
2. **Triggers:** a time interval, a meter reading, or whichever comes first. A condition trigger (a reading crossing a limit) is a separate rule that raises a work order; it is not a PM schedule. It is built as an automation rule (see "Automation rules"), so it works on readings typed by a person or taken on a route as well as on a sensor feed. (Atlas gap.)
3. **Fixed or floating, chosen per PM. New PMs start fixed.** (Review fix; rewritten after the second review.) Each trigger counts from a start point: a date for time, a reading for a meter. Its due point is the start point plus one interval.
   - **Fixed, one trigger:** when a cycle ends, the start point moves on by exactly one interval, whenever the work was done. A 500-hour PM is due at 500, 1,000, 1,500.
   - **Floating, one trigger:** when a cycle is completed, the start point becomes the completion date, or the meter reading at completion.
   - **Whichever comes first** has two triggers and one cycle covers both. When a cycle ends, one trigger governs: the one further through its interval at that moment, as a share of the interval. A tie goes to time. Example: day 60 of 90 is 67%, 450 of 500 hours is 90%, so the meter governs.
     - Fixed: the governing trigger's start point moves on by one interval. The other trigger restarts from the date and reading at which the cycle ended, and that is its new start point from then on.
     - Floating: both triggers restart from the date and reading at completion.
   - **Never behind.** A new due point is never behind the current date or the last confirmed reading. When a cycle ends so late that this would happen, a time trigger moves to its next due point still ahead, a fixed meter-only PM moves to its next step still ahead (a 500-hour PM completed at 1,100 hours is next due at 1,500), and a meter trigger on a combined PM restarts from the reading at completion. (Third review fix; proof fix.) If the work was finished offline and a higher reading was confirmed before the phone synced, a floating PM or a combined PM works out its next due reading from the reading at completion, not from the higher one. That due reading is always ahead of the reading at completion, but the meter may already have passed it, so the next work order can open already due. A fixed meter-only PM still moves to its next step ahead of the last confirmed reading.
4. **Lead time.** A PM's work order is created a set number of days before it is due, so the planner can schedule it. For a time trigger, lead time is in days and must be shorter than the interval; Hum will not save a PM where it is not. For a meter trigger, lead is a share of the meter interval, default 10%: the work order is created when the last confirmed reading reaches the due point minus that share (450 hours on a 500-hour PM). It does not depend on a forecast. On a combined PM the work order is created when either trigger reaches its lead point. (Review fix; second review fix.)
5. **One open work order per PM.** Open means not yet Complete and not Cancelled; a Complete work order waiting to be Closed does not hold up the next one. Never a duplicate. (Review fix; second review fix.)
   - **Fixed PM:** if the previous work order is still open when the next one's creation point arrives, nothing is created yet. If it is completed before the next due point, the next work order is created then. If the next due point arrives first, that cycle is recorded once as overdue and no work order is made for it.
   - **Catch-up on a fixed PM:** when a late work order is finally completed, it counts as completed late for its own cycle. Every due point passed while it was open is already recorded as overdue, once each. The next work order is for the next due point still ahead. Hum never creates a backlog of missed work orders. On a combined PM, due points passed while a work order is open are counted on the time trigger only, on the time grid in force when that work order was created.
   - **Floating PM:** the next due point is not known until the open work order is completed, so nothing is recorded as overdue meanwhile. The open work order is simply late.
6. **PMs on the same asset that fall in the same week stay separate work orders, shown grouped** so the planner can schedule them together. One does not absorb another.
7. **On time** means completed inside the tolerance window: a share of the interval on each side of the due point. Default 10% each side, so a 30-day PM is on time from 3 days before to 3 days after its due date, and a 500-hour PM from 450 to 550 hours. For a time trigger of 7 days or longer the window is at least one day each side, unless the share is 0%. So a weekly PM is on time from the day before to the day after its due date. (Ife, 2026-12-13.) On a combined PM, the window belongs to the governing trigger (rule 3). Completed before the window is early; after it is late. Early and late are reported separately and neither counts as on time. PM compliance is cycles completed on time divided by all due cycles except paused and Switched off ones. Switched off cycles are listed beside it with who, when and why. A cycle whose work order is still open when its window passes counts as due and late from that moment, on a fixed or a floating PM. If the asset is taken out of service or put in storage after that, it keeps counting as late; if the planner then skips it because the asset is not in service, it is recorded as paused and leaves the number (rule 9). The cycle is counted once. (Ife, 2026-12-12 for floating PMs; 2026-12-13 for fixed PMs and the later pause.) An admin can change the share per site or per PM. (Review fix: one reading of the window.)
8. **Skipping:** a team lead, planner or supervisor can skip a cycle with a required reason. It shows as skipped and counts as missed in PM compliance. If the cycle already has a work order, skipping cancels it with the same reason. On a fixed PM the next cycle is the next due point. On a floating PM it counts from the skipped cycle's due point or from the date and reading at the skip, whichever is later. On a combined PM the governing trigger moves on in that way and the other restarts from the date and reading at the skip. (Review fix; second review fix.)
9. **Pausing.** PMs pause automatically while an asset is Out of service or In storage, and end when it is Retired. When an asset is Retired with a PM work order open, Hum cancels that work order and records its cycle as paused, not missed. (Review fix; proof fix.)
   - A cycle that falls due while paused is recorded as paused: no work order, and it is left out of PM compliance. Paused always wins over overdue: a due point that passes during a pause is never also recorded as overdue, even if an older work order is still open. That older work order's own cycle is scored by what happens to that work order. Paused also wins over Switched off: a cycle that falls due while the PM is switched off and its asset is Out of service or In storage is recorded as paused, and the PM stays switched off when the asset returns.
   - A PM work order already open stays open and is flagged to the planner. If the planner skips it because the asset is not in service, it is recorded as paused, not missed.
   - **Resume** on return to In service. A fixed PM picks up at its next future grid point. A floating time PM keeps its due date if no cycle fell due during the pause; if one did, it counts one full interval from the return date. A meter trigger keeps the due reading it had before the pause. This holds on a combined PM too, even if its calendar due date passed during the pause. (Proof fix: a two-day outage no longer pushes an annual PM out by months.) Hum shows the planner every PM whose last completion is more than one interval old, so they can raise one now.
10. **Meter readings** come from a technician typing or scanning, from a route checkpoint, or from a connected sensor. Hum forecasts the due date so the planner can schedule ahead, from average use per day over the last 30 days of confirmed readings; with fewer than two such readings, or while they span less than one day, it shows "no forecast" (#840). Average use is the change in reading divided by the days between the first and last confirmed reading in that window. Hum flags a reading that is lower than the last confirmed one, or that implies use since the last confirmed reading of more than three times the 30-day average per day, or more than 24 hours a day on an hour meter. An admin can change the multiple per meter. The three-times check is skipped while the 30-day average is zero or there is no forecast, and the average is worked out on use, so a rollover or replacement inside the 30 days does not distort it. (Proof fix; the multiple and these two edge cases are the product lead's calls.) A flagged reading is saved, never blocked. Until a person confirms it or records a meter rollover or replacement, it is ignored for due points and forecasts, and each new reading is compared with the last confirmed reading, not with the flagged one. If a cycle was completed while its reading was flagged, a later confirmation corrects the start point for the next cycle and does not re-score the finished one. Readings are only ever added, so they never go to the Conflict Inbox. (Review fix.) **Voiding a reading.** A Team lead, Planner or Supervisor can void a reading, with a reason. It is kept, struck through with who and why, in Activity and the audit trail, and never deleted. A void reading counts for nothing: new readings compare with the last confirmed reading that isn't void, and forecasts and due points are worked out again. A work order already raised from it stays, and a finished cycle is not re-scored. Confirming, rollover or replacement, and voiding need a connection on every device; only recording a reading works offline. (Product lead's call, #517.) Confirming a lower reading works out due points again in the same way: a due point above it can come due again as a new cycle, and the earlier outcome stays as recorded.
   - **Confirmed late.** If a flagged reading is confirmed after the next work order is already open, that work order stays open and its due point is updated. Hum never cancels and recreates it. (Proof fix.)
   - **Meter rollover or replacement.** The person records the old meter's final reading and the new meter's starting reading. Every due point on that meter shifts by the difference, so the amount left before each PM is due does not change. (Proof fix.)
11. **Checklist steps** are pass or fail (two choices, no third), a reading with limits, or a note. A failed step prompts a follow-up Corrective work order, pre-filled and linked. The PM can still be completed.
12. **PM changes are versioned** with who and when. Open work orders keep the version they were created with unless the planner chooses to update them. History shows what was asked at the time.
13. **Parts** listed on a PM are reserved when its work order is created. If stock is short, the work order shows not ready for parts and Hum suggests a purchase request.
14. **AI drafts and suggests; a person with the PM build row approves.** Hum drafts a PM from a manual or description, and suggests interval changes from history with the evidence shown. Nothing changes until a person with the PM build row approves. With AI off, PMs are built and tuned by hand.

## Parts, storeroom and purchasing rules

Decided with Ife on 2026-12-02 and extended on 2026-12-14 in [the M4 decision map](https://github.com/akinduroifedayo/hum/issues/1088). Terms are defined in `GLOSSARY.md`.

1. **Locations:** site, then storeroom, then bin. A part can sit in several storerooms and bins, each with its own count.
2. **Stock counts** per part and place: on hand, reserved, available and on order. Available is on hand minus reserved. Reserved comes from work orders; on order comes from purchase orders. A reservation never takes more than is available at the moment it is made. What cannot be held shows as a shortage on the work order. Reservations are filled in the order they were made, and a planner can move one to another work order. (Review fix; second review fix.)
3. **Issuing:** a technician or storekeeper scans a part to charge it to a work order. Unused parts can be returned to stock. A part can be issued without a work order, with a reason, to an asset or cost centre.
4. **Zero stock never blocks the floor.** Issuing a part that Hum shows at zero goes through, the count goes negative, and the part is flagged for a count. The issue is costed at the last average cost. A part that has never been received uses its preferred vendor's last price; with no price either, it is costed at zero and flagged "no cost" until its first receipt. (Review fix; second review fix.)
5. **Kitting:** reserved parts make a pick list. The storekeeper picks them to a staging spot and marks the kit ready, which meets the "parts kitted" readiness check. A site without a storekeeper can let the check be met once everything is reserved from stock on hand. Picked parts belong to that kit and no other. If stock later drops below what is reserved (an issue elsewhere, a count adjustment, a negative count), Hum re-checks every work order holding that part. The newest reservation that has not been picked loses its cover first, becomes a shortage, and its work order goes back to Not ready. A kit already picked keeps its parts. (Review fix; second review fix.)
6. **Reordering.** When available stock for a part in a storeroom falls below its minimum, suggest one purchase request covering both restocking and shortages. Link each shortage to its work order. Hum can propose better minimums and maximums from usage. For each site, part and storeroom, sum posted issues minus returns across its bins by movement date in the last 90 complete site-local calendar days. Require recorded placement at least 90 calendar days old, issues on at least three distinct days across at least two of the three consecutive 30-day blocks, positive net use, and a recorded preferred-vendor lead time. Daily use is net use divided by 90. Suggested minimum is daily use times (lead days + 7), rounded up to a whole stock unit. Suggested maximum uses (lead days + 37) and the same rounding. Other movement types and vendor pack sizes do not affect levels. Show the evidence, open the same storeroom and dates in View usage, and explain missing or insufficient evidence. A person with edit access confirms any changes in the existing Stock targets form. Viewing evidence creates no purchase request and changes no target. Reordering uses saved targets. A person approves purchases. Hum never orders on its own.
   - Calculate additional stock units to request as `max(0, maximum + work order shortages − available − on order − matching requests awaiting approval)`. Count each unit once as it moves from request to order to receipt. Pending requests reduce what remains to request but add nothing to stock or on order. Recalculate if rejected. Work orders stay short until usable stock covers them.
   - With 10 seals on hand, 7 reserved, 4 on order and a minimum of 5, the 3 available trigger a suggestion. For a maximum of 15, request 8 (15 − 3 − 4). If 6 are pending, show 8 needed, 6 pending and 2 more to request. With no pending requests, a new job needing 5 reserves the last 3 and is short 2. The suggestion becomes 13 (15 + 2 − 0 − 4).
   - **Vendor packs.** If the vendor sells only whole packs, suggest the fewest packs that cover the remaining need. Show both packs and stock units at purchase and receipt. Before approval show projected availability, any excess over maximum and the full price. With 7 expected available and a maximum of 15, a box of 12 covers the 8 needed and leaves 19, 4 above maximum. Convert packs to stock units for receipt, site average cost and individual issues.
7. **Purchasing.** For one site, a buyer can combine requests into one purchase order or split them across vendors. Trace quantities on each order and receipt back to the original requests and work orders.
   - **Approval limits** are optional and off by default. When enabled, check both the original request and the resulting order. At a $500 limit, combining two $300 requests requires higher approval. Splitting a $600 request cannot bypass that approval.
   - Reuse approval for a split only within the approved vendors, quantities and cost. A vendor change (including adding one at the same total), a higher cost or more units requires fresh approval. Reductions and date changes retain approval. Show their history and notify affected work order leads.
   - **Receiving.** Allow partial deliveries and show the outstanding balance. Only good units accepted against the order enter stock and average cost. For 12 ordered with 2 damaged, accept 10, record the damage and leave 2 outstanding. If 14 good units arrive instead, hold the extra 2 outside stock and cost until the buyer returns them or approves an order change under the same approval rules.
   - **Replacements.** Keep rejected quantities outstanding on the original order while replacements are expected. If unavailable, the buyer closes only that balance with a reason, without recording a receipt. Recalculate shortages, alert affected work order leads and keep shortages visible until covered by usable stock. Invoice matching and vendor payments are outside this workflow.
8. **Non-stock items and services** can be bought straight to a work order. They never enter the storeroom. A non-stock item keeps the parts kitted check unmet until it is received. A service keeps the tools or contractor booked check unmet until its purchase order is sent and the vendor's date is recorded. (Review fix.)
9. **Cost:** moving average per part per site, in one currency per site. Each accepted stock receipt updates the average. Issues use it. (Review fixes; rewritten after the third review.)
   - **Issue costs are never rewritten**, on open or closed work orders.
   - **Below zero is judged for the site as a whole**, not per bin, because the average is kept per site.
   - **A receipt while the site is below zero** first fills the hole, oldest issue first. For those units only, the difference between the receipt price and the cost each was issued at is recorded as a cost variance on the part.
   - **Any receipt that arrives at or below zero sets the average to the receipt price**, even if it only fills the hole.
   - **A return** is treated as a receipt at the cost it was issued at. The work order is credited that same issue cost, and this wins over the arrival-average rule for offline movements (work order rule 18). A return of a part issued at "no cost" goes back into stock at the current average and never resets it to zero; the difference is booked to variance, so a work order is never credited below zero. (Product lead's calls, from the proof verifier's notes.)
   - **Stock value below zero** is minus the cost at which the unfilled units were issued, not on hand times the average.
   - **The books always balance:** purchases equal stock value plus charges, pending charges and variance. (Proof fixes.)
   - The average can never be negative.
10. **Cycle counts** are scheduled by Hum and done on a phone. The storeroom lead marks bins holding high-value or fast-moving parts as priority. Hum schedules priority bins every 30 days and other bins every 90 days. Differences become adjustments with a reason and a name, booked to cost variance at the average cost. A count that brings a part from below zero to zero or above clears the hole. Discrepancy approval is off until the site sets a threshold in its currency. If the absolute adjustment value at weighted average cost meets or exceeds that threshold, Hum sends it to the site's existing supervisor review queue. The counter cannot approve their own adjustment. Work Order rule 18 governs late counts and the five-minute window for uncertain movement timing. (Proof fix.)
   - Keep issuing parts during a count. If stock moves while a bin is being counted, recount only that bin before adjusting it.
   - For an offline issue arriving after a posted count, keep both records and the issue charge under work order rule 18. Suppose the count adjusted 10 to 8 and an issue of 2 arrives late. If the parts were taken before the count and explain the difference, visibly offset the duplicate adjustment and leave 8 on hand. If taken afterwards, leave 6. Correct only clear overlaps automatically. Send uncertain cases to a person for review.
11. **Spare parts list:** each asset lists the parts that fit it.
12. **Transfers** between storerooms and sites pass through an in-transit state. For different currencies, the receiving site's authorised cost manager records the shipment-date exchange rate. Keep the original amount, rate and conversion with the shipment. A $100 spare shipped at €0.90 per dollar adds €90 to stock value on receipt even if the rate has since risen to €0.92.
13. **Vendors:** several per part, with a preferred vendor, last price and typical lead time. These feed purchase requests and readiness dates.
14. **Serialised and repairable parts** are tracked one by one by serial number through install, removal, repair and return to stock. Keep the original serial number. Charge the repair once to the repair work order and exclude that expense from the next issue.
   - A technician records a passing inspection before a storekeeper releases the spare to stock. At a site without a storekeeper, anyone with stock-release permission can release it after it passes. Manager and Admin are the default fallback roles. One person with both permissions can perform both steps there. Record both actions separately.
   - A failed inspection leaves the spare unavailable. Recalculate shortages and alert affected work order leads. A person decides whether to repair or replace it.

## Assets, roles and multi-site rules

Decided with Ife on 2026-12-02 (map ticket on assets, roles, permissions and multi-site). Terms are defined in `GLOSSARY.md`.

### Assets

1. **Two trees.** Locations nest to any depth (site, area, line). Assets sit in a location and can have child assets and components to any depth. Costs and history roll up both trees.
2. **History follows the asset.** A moved asset keeps its full history, and both the old and new place show the move.
3. **Asset states:** In service, Out of service, In storage, Retired. Retired assets are read-only and never deleted. Separate from the state, an asset shows a live condition signal: Normal, Warning (a reading is near or past a limit) or Stopped (downtime is being recorded).
4. **Asset types** (Motor, Pump, Vehicle and so on) each carry their own extra fields, default PMs, spare parts list and default criticality answers. Hum ships a starter set, and can read a nameplate photo to fill fields for a person to confirm.
   - **Asset picture** (Ife, 2026-12-06; changed 2026-12-25). Wherever Hum shows an asset's picture (asset page, lists, work order and phone cards), it uses, in order: the asset's main photo; else its asset type's drawing in large spaces and its asset type's icon in small ones; else no picture, and the layout still reads complete. `DESIGN.md`, *Asset picture*, sets which spaces are large. The main photo is one image chosen by a person who may edit the asset, from the nameplate photo, a work photo or an uploaded image; it can be changed or cleared, never AI-chosen, and changes are audited. Nobody picks a drawing or an icon: the asset type decides both. Each of Hum's kinds has its own drawing and icon. A type a company adds gets them from its name when the name clearly matches one of Hum's kinds, else the general ones. A drawing shows a kind of equipment, never the actual machine, its condition or its make. Brand illustrations never stand in for a customer's equipment.
5. **Criticality is scored.** Four questions (safety, production, quality, repair cost), each scored 1 to 5, give a level A to D. The highest single answer sets the level: 5 is A, 4 is B, 3 is C, 1 or 2 is D. (Second review fix.) An asset takes its type's default answers, children inherit from the parent, and Hum pre-fills from history for a person to confirm. Unscored assets are flagged, never blocked.

### Roles and access

6. **Built-in roles:** Requester, Viewer, Technician, Team lead, Planner, Storekeeper, Supervisor, Manager, Admin. A Viewer can read everything at their site, except labour rates and labour cost (Labour and other cost rule 7), and change nothing. "Team lead" is the role; the "lead" on a work order is whichever technician is accountable for it. (Review fix: Viewer added, Lead renamed.) An admin can copy a role and change what it may do (on the cloud, custom roles are in the Enterprise plan). A custom role counts for billing if it was copied from a counted role, or if it may log time, schedule work or issue parts, whatever it was copied from. An admin cannot change that. (Third review fix, Ife's pick.) A person can hold more than one role.
7. **Requesters need no account.** Anyone can scan an asset's QR code or open a link, submit a request with a photo, and follow it by link or email. An admin can require sign-in per site. Requesters are free and unlimited. Open request links are limited per QR code and per device, with a cap on photos per request; an admin can change the limits or pause a code. Defaults, proposed by the product lead: 10 requests an hour per code, 5 an hour per device, 5 photos per request. (Review fix.)
   - **Staff send requests too** (Ife, 2026-12-11: "Yes, own ticket", #905). A person with a staff role at a site (Technician, Team lead, Planner, Storekeeper, Supervisor, Manager or Admin, at that site or at company level) may send a request in Hum at that site, on the phone app or the web, signed in. It uses the same request form and goes into triage like any other request, whether or not the site requires sign-in. A custom role takes this from the role it was copied from, and an admin can change it like any other action (rule 6). A person whose only role at the site is Viewer may not, because a Viewer changes nothing; a contractor guest may not. Where the site does not require sign-in, either may still use the open request link like anyone else, within the open request link limits. Signed-in staff do not count against the open request link limits above. The sender is the request's requester: decisions and messages to the requester reach them in their notification inbox. Requesters keep their rules and limits as above.
8. **Contractors** get a guest login that sees only the work orders assigned to them and can log time, photos and close-out. A guest is a kind of login, not a role. Access ends on a set date or when the last work order assigned to them is Closed, whichever is first. Offline entries that arrive after access ended go to the supervisor review queue (work order rule 18). (Review fix.)
9. **Audit trail:** every change to a work order, asset, part, PM, role or setting records who, when, and the value before and after. It is visible on the record, exportable, and included in the Standard cloud plan as well as self-host.

### Sites

10. **One organisation, many sites.** Each site has its own assets, storerooms, crews, shifts, time zone and currency. Vendors, the part catalogue, asset types, work types and roles can be shared across sites or kept local. One login covers every site a person belongs to.
11. **Roles are given per site.** A person can be a Planner at one site and a Viewer at another. Company-level roles see every site and get roll-up reports.
12. **Site groups** are optional named sets of sites, used for reports and for giving a person several sites at once. There is no deeper hierarchy in V1. On the cloud, site groups and company-level roll-up reports are in the Enterprise plan. A Standard account with more than one paid site gets the basic view across them (see "Free and paid").

## Foundation rules

Settled on 2026-12-02 while writing the foundation tickets. Items marked "Ife's pick" were his answers; the rest are the product lead's calls.

1. **Sign-in before single sign-on: email and password.** (Ife's pick.) An admin adds a person and copies an invite link to them; the person sets a password. A forgotten password is reset by a link the admin copies. Once a site has a mail service set up, invites and resets can be emailed instead. Passwords are at least 12 characters and are checked against lists of known leaked passwords; there is no forced rotation.
2. **Starter asset types: a large library.** (Ife's pick.) Hum ships these 34, each with its own fields, default PMs, spare parts list, default criticality answers and icon; admins can add their own: Motor, Pump, Gearbox, Conveyor, Compressor, Fan or blower, Valve, Actuator, Heat exchanger, Boiler, Chiller, Cooling tower, Air handling unit, Tank or vessel, Piping section, Filter, Mixer or agitator, Electrical panel, Transformer, Variable speed drive, Generator, UPS or battery system, Sensor or instrument, Control system (PLC), Robot, Machine tool, Press, Packaging machine, Crane or hoist, Forklift, Vehicle, Dock door or leveller, Fire protection system, Building or roof. The list is the product lead's proposal.
   - **More kinds** (Ife, 2026-12-25). Beside the 34, the `Asset type` list offers Hum's wider set of equipment and tools: 162 more kinds at first, 196 in all, and more in later releases. A kind outside the 34 comes with a name, a drawing and an icon only: no extra fields, default PMs, spare parts list or default criticality answers, so its assets start Not scored. It joins the company's asset types the first time someone uses it, and from then on it follows the rules for a type the company added (rule 12).
3. **Codes and QR labels.** (Ife's pick.) Every asset and every location gets a short code that Hum assigns and a person can edit, unique within the site (for example AST-0304, LOC-0012). A label shows the QR code, the code and the name. Three sizes: small sticker, standard label, and a sheet for an office printer. The QR code carries a permanent link, not the code, so editing a code or name never breaks a printed label.
   - **Printing:** every size prints as a PDF at the exact label size, through the system print dialog or a download; thermal label printers print that PDF. There is no direct printer connection in the foundation. The office sheet uses a real stock: Avery 5163 on US Letter and Avery L7173 on A4, both 10 per sheet and matched to the maker's template; the paper defaults from the organisation's units.
   - **Codes for records made offline.** (Product lead's call, from the builder's question on #68.) Only the server gives codes, so two devices can never pick the same one. A location or asset added with no signal has no code until it uploads; it shows "Code given when it uploads" and gets the next free code then. A label printed before upload shows the QR code and the name, with no code. Codes are edited with the codes and labels work (#73).
   - **Printing before upload:** a record created offline already has its permanent ID, so its label can print at once. On the device that made it, scanning the label opens the record. Any other device sees only a link Hum does not know yet, so it shows one plain message: Hum doesn't know this label yet; if it was printed recently on a device with no signal, it opens once that device syncs. It never shows a code or name it cannot know. If the server refuses the record (work order rule 21), the Needs review item on the device that made it says a label may have been printed.
   - **Scanning a label from another site:** a person who belongs to that site can switch to it and open the record. A person who does not belong to it is told the label belongs to a site they are not part of, with no site, record name or code shown.
4. **Criticality of a child asset that has a type:** it starts from its parent's answers; the type's default answers apply only to an asset with no parent asset.
5. **A late offline edit to a Retired asset's own fields** goes to the review queue like any late entry. Accepting it keeps it as a note on the asset; the Retired record's fields do not change.
6. **Setup offline:** locations and assets can be created and edited with no signal. Sites, people and roles need signal to change. Offline setup is a phone promise: the web app keeps no unsent changes and says plainly when there is no connection. (Product lead's call, 2026-12-03, from the builder's finding that browser offline storage is a milestone-sized job of its own.)
7. **Who sees and creates sites.** A person sees only the sites they belong to, in the switcher and in the Sites list. Creating a site needs a company-level Admin (sites rule 11); the person who first sets up the organisation is one. Whoever creates a site is its Admin. A site's own Admin can edit that site and cannot create others. (Product lead's call, from the design lead's question on the sites screens.)
8. **Sign-in details.** (Product lead's calls, from the design lead's questions on the sign-in screens; the numbers are proposals an admin can change.)
   - **Wrong passwords:** after 10 wrong tries in 15 minutes, sign-in for that person is locked for 15 minutes. An Admin can unlock sooner. The message never says whether the email exists.
   - **Session:** a device stays signed in until 30 days pass without it reaching the server. Use with no connection does not count, because the server never trusts a date the device claims. A session never ends while the device has no connection: a device offline for more than 30 days is asked to sign in again when it reconnects. Ending a session never removes work saved on the device; queued changes upload once the same person signs in there again.
   - **Links:** an invite link works once and expires after 7 days. A reset link works once and expires after 24 hours. An Admin can copy a new one at any time, which cancels the old one. Setting a new password from a reset link signs that person out of every other device; work saved on those devices is kept (as when a session ends). It also clears a sign-in lock. (Product lead's call, from the builder's question on #66.)
   - **Signing out with changes queued:** the changes stay on the device, tied to the person who made them, and upload the next time that person signs in on that device. Another person who signs in on the same device does not see them and cannot send or discard them. Nothing is discarded by signing out.
   - **Self-host server address:** an invite link carries the server's address and opens the phone app with it filled in. A person without a link types the address once on the first sign-in screen; the cloud address is the default.
   - **First run** (create the organisation, the first admin and the first site) works on web and on the phone.
   - **Organisation name on the sign-in screen:** shown when the person arrives from an invite link or the device has signed in before. It is never looked up from a typed email. A Hum Cloud front-door link (`specs/hum-cloud.md` scope item 7) is not an invite link, so on a fresh device the title stays generic (`DESIGN.md`, Organisation name in the title).
9. **Flag equipment that is not in Hum.** (Ife's pick, 2026-12-02: "add the flag".) A Technician or Team lead cannot add assets, so they, and every role above them, can flag equipment they find that has no record. A Requester and a Viewer cannot.
   - **What a flag holds:** a name in the person's own words and the location it is in (both required), plus a photo, a note and the asset it was found on or near (optional; filled in when the flag is raised from an asset's page). When the flag is added as an asset, that asset is offered as its parent. It works with no signal.
   - **A flag is not an asset.** It has no code, no QR label and no history, and work orders, PMs and parts cannot be put on it.
   - **Who handles it:** flags wait in a list for the people who may add assets (Planner, Storekeeper, Supervisor, Manager, Admin). They either add the asset, which starts from the flag's name, location and photo and keeps a link to the flag, or dismiss the flag with a reason. A dismissed flag is kept, not deleted.
   - **The person who flagged it** sees whether it is waiting, added (with a link to the asset) or dismissed (with the reason).
   - **Two flags for the same equipment:** the handler can attach a second flag to the asset already added; nothing merges on its own.
   - **Changing or withdrawing:** the person who raised a flag can edit it or withdraw it while it is waiting. A withdrawn flag shows as dismissed, with "Withdrawn by" and their name as the reason.
   - **Who is told:** nobody is sent a message in the foundation. Handlers see the count of waiting flags on the list; the person who flagged sees the status in their own flags. Messages come with the notifications work.
   - **Duplicates:** Hum does not suggest matches. The flag is offered when a search finds nothing, and a handler attaches a flag by hand, searching the whole site with the flag's location listed first.
   - **Roles that may add assets** can also raise a flag, as a secondary action (for example when a search finds nothing); their main action stays adding the asset.
   - **Kept:** added, dismissed and withdrawn flags are kept as records and are never removed. Lists open on waiting flags.
   - **Two handlers act on one flag:** the first action to reach the server stands. The second is refused and shows as Needs review (work order rule 21); an asset the second handler created stays an asset, and they can attach the flag to it or leave it.
   - Every step is in the audit trail.
10. **People and access.** (Product lead's calls, from the design lead's questions on the people and roles screens.)
   - **Which Admin may act on whom.** (Product lead's call, from the builder's question on #66.) An Admin adds people only at sites where they hold Admin, and gives a company-level role only if they hold Admin at company level. Copying an invite or reset link, ending access and restoring access need Admin at every site where that person has roles, plus company-level Admin if the person has a company-level role, because a reset link takes over the account. Unlocking a locked sign-in (rule 8) needs the same. A person's page shows the acting Admin only the sites they can see.
   - **Roles combine.** A person may do whatever any one of their roles at that site allows, plus whatever their company-level role allows. A person has at most one company-level role.
   - **One email, one person.** An email is unique within the organisation and stays with that person's record after their access ends. Adding the same email again offers to restore that person; it never makes a second one.
   - **Ending access** signs the person out everywhere. A device that is online is signed out at once; a device with no connection is signed out the next time it connects. Hum judges by when a change reached the server, never by the device's clock (rule 8): changes Hum received before access ended stand as normal. A device whose access has ended uploads nothing. Its queued changes stay saved on the device and are never removed. If an Admin restores the person and they sign in again on that device, those changes upload once, under the same author, and every one Hum receives after the end of access goes to the review queue as a late entry (work order rule 18), where a Supervisor accepts or rejects it. If access is never restored, those changes stay only on that device. The person, their work and their history stay; nothing is deleted. (Product lead's call from the builder's finding on #75; confirmed by Ife, 2026-12-04.)
   - **Restoring access:** an Admin can restore a person whose access ended. They come back with the roles they had, which the Admin can change, and set a new password from a reset link. Ending and restoring are both in the audit trail.
   - **An expired or used invite link** shows the person a plain message to ask their admin for a new one. The Admin sees the person as Invited with the link expired and can copy a new link (rule 8).
   - **Who sees the people screens:** only an Admin opens People & roles, with emails, access and role changes. Everyone else sees a person's name wherever a record shows it, and their own account with what their roles allow.
   - **Built-in roles cannot be edited.** Copying a role and changing what it may do (roles rule 6) is built in a later milestone; the foundation shows the nine built-in roles read-only.
   - **Requester as a role** is only for sites where an admin requires sign-in to make a request (roles rule 7). Everywhere else a requester has no account and does not appear in the people list.
   - **No seat counts on these screens.** Which roles count toward the cloud price is in the pricing rules; the foundation shows no counts.
   - **A refused action online:** when a role changed while a screen was open and the server refuses the action, the person sees a plain message saying their role no longer allows it, and the screen reloads to what they may now do. Offline, work order rule 21 applies.
11. **Retiring, restoring and moves.** (Product lead's calls, from the design lead's questions on the asset page.)
   - **Retiring a parent with child assets:** the confirm lists the children that are not already Retired. By default they move up to the parent's place and keep their state, history and links; both places show the move. The person can tick "Retire these too" to retire them with the parent, with the same reason. A Retired parent never has a child that is still in use.
   - **Restoring a Retired asset:** a Manager or Admin can restore it to In storage with a required reason. Its PMs that ended stay ended and must be set up again. Restoring a parent brings back only that asset; children retired with it stay Retired and are restored one by one. Restoring is in the audit trail; the late entries that arrived while it was Retired stay in the review queue as they were.
   - **"Moved out" at the old place:** the move shows in the old place's list for 7 days and in its activity for good. The new place shows the arrival in its activity for good.
   - **Criticality answers (1 and 5):** Safety: no risk / serious injury possible. Production: none / the line or plant stops. Quality: no effect / product scrapped or recalled. Repair cost: minor / major expense. A site can reword them later.
12. **Asset types in the foundation.** (Ife's pick on who changes them, 2026-12-02: "Company-level only". The rest are the product lead's calls, from the design lead's questions on the asset types screens.)
   - **Shared across the organisation.** Every asset type, starter or custom, is shared by all sites (sites rule 10). Only a company-level Manager or Admin creates or changes asset types; everyone else reads them. One exception (Ife, 2026-12-25): anyone who may add assets may use one of Hum's kinds (rule 2) for the first time, which adds it to the company's types. The audit trail records who did. If the company already has a type with that name, Hum uses that one and never makes a second; an archived one stays archived and the kind is not offered. Types kept local to one site come in a later milestone.
   - **Fields every asset has:** name, code, location, parent asset, asset state, criticality, make, model, serial number and installed date. These are not type fields and cannot be removed. A type adds its own extra fields on top.
   - **Changing a type needs a connection**, like sites, people and roles (rule 6). Offline, types are read-only. An asset added offline on a phone may still use one of Hum's kinds for the first time: the kind travels with the queued asset, and the server adds the type, or uses the company's existing one, when the asset syncs. If the company's type with that name is archived, the server refuses the change as it does for any archived type: the asset shows as Needs review with everything the person entered, and they choose another type or leave it empty (work order rule 21).
   - **US or metric units.** The organisation picks US or metric at first run; starter types are created in that system (`specs/starter-asset-types.md`). Each field's unit can be changed later; Hum does not convert stored values. No starter field is required.
   - **Removing a field** never deletes saved values: assets keep them read-only, in exports and in the audit trail. The field's type (text, number, date, choice, yes or no) cannot change once any asset has a value.
   - **A custom type with no assets** can be archived: it leaves the lists and pickers, stays in the audit trail and can be brought back. A type with assets cannot be archived. Starter types cannot be archived or deleted; their fields and defaults can be changed.
13. **Audit trail in the foundation.** (Product lead's calls, from the design lead's audit trail screens.)
   - **Nobody edits or deletes an entry**, Admin included; a correction is a new change with its own entry. Entries are kept for good while the workspace exists; deleting a hosted workspace removes them with it (Ife, 2026-12-09, `specs/hum-cloud.md`).
   - **Who and when:** an entry shows the person and the role they held when they made the change ("company" when it was a company-level role), even after their roles change or their access ends. Times show in the site's time zone; the export adds UTC.
   - **Offline changes** show and sort by the time they were made on the device, marked "made offline", with the time Hum received them in the entry detail and the export. If a device's time is later than the time Hum received the change, Hum uses the received time and says so. A queued change is shown only on the device that made it until Hum accepts it.
   - **One trail per site.** Company-wide changes (asset types, organisation settings) appear in every site's trail, marked "Company-wide". A cross-site trail comes with cross-site reports in milestone 5.
   - **Export:** CSV of the current filters, from the site trail only, by a Manager or Admin. PDF comes with reports in milestone 5.
   - **Emails** of people show only to an Admin, as on the people screens (rule 10); a Manager sees names.
   - **Kinds of change** for the filter in the foundation: Assets, Locations, Asset types, Sites, People and roles, Flags, Conflicts and review, Settings. Work orders, PMs, Parts, Documents and Imports are added in their milestones.
   - **One Activity layout everywhere:** each record's Activity tab uses the same entry layout as the site trail.
   - **Built for volume.** (Product lead's calls at Ife's go, 2026-12-02: the trail will grow from setup changes to every work order, reading and part movement.) The trail loads in pages from the server, never all at once, and can be searched by record code or name. An export of more than a few thousand entries is prepared in the background, and the person gets a download link when it is ready; they can keep working meanwhile.
   - **Source filter.** Every entry records its source: a person, an import, a sensor feed, an agent, an automation rule (with the rule's name and author; Atlas gap), or Hum itself (for example a sign-in lock; product lead's call, 2026-12-03). The trail can be filtered by source. Entries from an automatic source made in one run are grouped into one line (for example "42 readings from the sensor feed") that opens to show each one.
   - **Sign-ins are not changes.** (Product lead's call, 2026-12-03, from the design lead's #74 review.) Successful sign-ins and sign-outs, session expiry and single wrong passwords are not shown in the audit trail or a person's Activity; the server still keeps them in its protected history. A sign-in lock is shown as one entry ("Sign-in locked after 10 wrong tries", source Hum). Access changes are shown too, under People and roles (person: Roles and access): roles given or removed, invite or reset link copied, password set from a reset link, sign-in unlocked, access ended and access restored. No entry ever shows a link, token, password or device secret; an entry says only that the link was copied, and by whom.
   - **Busy records.** A record's Activity tab can be filtered by kind of change, so field edits can be seen apart from work on the record.
   - **Volume details.** (Product lead's calls, from the design lead's questions on #134.) An export of more than 5,000 entries is prepared in the background; the number is an engineering setting and never shown. A download link works for 7 days, then the file is deleted (the entries stay in Hum) and the person can prepare it again. An import records who started it and shows "Started by" that person; the entries stay Import entries, not that person's. A record's Activity kinds: asset and location: Field edits, State and moves, Flags, Conflicts; asset type: Fields, Defaults and drawing, Archive; person: Roles and access, Details. Later milestones add Work, Readings, Parts and Documents.
14. **Conflict Inbox.** (Product lead's calls, from the design lead's Conflict Inbox screens, #57.) Work order rules 18, 19 and 21 still govern; this rule says who sees and does what.
   - **"Their own edit"** is the change waiting on the person's device. Who made the other value does not matter (work order rule 19): when the person's own web edit clashes with their phone, they settle it from the phone's item.
   - **Who sees items.** Technician, Team lead, Planner and Storekeeper see only their own items. Supervisor, Manager and Admin also see everyone's clashes and the review queue for their site. Requesters and Viewers have no Conflict Inbox, with one exception: a Viewer who still holds their own refused changes gets a minimal Inbox that offers only Discard (product lead's call, #259). A Requester never gets an Inbox entry or count; their refused changes show on the request (#304).
   - **Not applied items belong to their author.** Only the author corrects and resends or discards a refused change (work order rule 21); nobody else sees it in the inbox or acts on it for them, Admin included. Supervisors see refused changes in the audit trail.
   - **Choices made offline** are saved on the device and sent when it syncs. The first choice to reach Hum stands. A later choice is not applied; its maker sees who settled it, what was kept and when, and can edit the field as normal. Both are in the audit trail.
   - **Undo** a choice for 10 seconds, the product lead's proposal. A choice made offline can be undone until it reaches Hum.
   - **Requester clashes.** When a signed-in Requester's edit to their own request clashes, a Supervisor, Manager or Admin settles it. The Requester sees the kept value on the request. A refused change from a Requester shows on the request with the reason, where they can correct and resend it or discard it.
   - **Accept labels** say what accepting does: on a Retired asset, "Keep as note (fields unchanged)" (Foundation rule 5, Ife's pick in work order rule 18); on a Closed work order, "Accept & reopen"; on a Cancelled work order, "Accept & attach (status unchanged)".
   - **Hide, never grey out.** A role that cannot do something does not see the control.
   - **Agent proposals on the record** (#572). Everyone who can read a record, except a contractor guest, sees its waiting outside agent proposals and who they wait for.
   - **Agent proposals in the queue** (#572). The `Agent proposals` tab, its counts and the phone row list only the proposals the person's role could confirm by hand at that site.

### What each role may do (approved by Ife on 2026-12-02)

Drafted by the product lead; Ife moved assets and locations to master data (not technicians or team leads) and then approved it ("Approve roles"). Roles are per site. "Read" means everything at that site.

| Action | Requester | Viewer | Technician | Team lead | Planner | Storekeeper | Supervisor | Manager | Admin |
|---|---|---|---|---|---|---|---|---|---|
| Read the site's records | own requests only | yes | yes | yes | yes | yes | yes | yes | yes |
| Add and edit assets and locations | no | no | no | no | yes | yes | yes | yes | yes |
| Flag equipment that is not in Hum | no | no | yes | yes | yes | yes | yes | yes | yes |
| Add an asset from a flag, or dismiss a flag | no | no | no | no | yes | yes | yes | yes | yes |
| Move an asset, change its state | no | no | no | no | yes | yes | yes | yes | yes |
| Retire an asset | no | no | no | no | no | no | no | yes | yes |
| Score criticality | no | no | no | no | yes | no | yes | yes | yes |
| Create and change asset types (company level only; Foundation rule 12) | no | no | no | no | no | no | no | yes | yes |
| Add and edit parts, storerooms, bins, placements and stock targets | no | no | no | no | yes | yes | yes | yes | yes |
| View purchase requests and orders (Parts rule 7) | no | no | no | no | no | yes | no | yes | no |
| Prepare and amend purchase requests and orders (Parts rule 7) | no | no | no | no | no | yes | no | no | no |
| Approve or reject purchase requests and orders (Parts rule 7) | no | no | no | no | no | no | no | yes | no |
| Record a purchase order dispatch (Parts rule 7) | no | no | no | no | no | yes | no | no | no |
| Record a purchase order receipt (Parts rule 7) | no | no | no | no | no | yes | no | no | no |
| Resolve purchase delivery exceptions (Parts rule 7) | no | no | no | no | no | yes | no | no | no |
| Record the vendor date for a bought service (Parts rule 8) | no | no | no | no | no | yes | no | no | no |
| Set site purchasing limits and escalation (Parts rule 7) | no | no | no | no | no | no | no | no | yes |
| Record bin counts (Parts rule 10) | no | no | yes | no | yes | yes | yes | yes | yes |
| Assign and revoke guest bin counts (Parts rule 10) | no | no | no | no | no | yes | yes | yes | yes |
| Add and edit shared catalogue parts (company level only; Sites rule 10) | no | no | no | no | no | no | no | yes | yes |
| Add or remove parts on an asset's spare parts list | no | no | no | no | yes | yes | yes | yes | yes |
| Add and edit vendors and part vendor links | no | no | no | no | yes | yes | yes | yes | yes |
| Add and edit shared vendors (company level only; Sites rule 10) | no | no | no | no | no | no | no | yes | yes |
| Book opening stock balances | no | no | no | no | no | yes | no | yes | yes |
| Issue parts (Parts rule 3) | no | no | yes | no | no | yes | no | no | no |
| Return parts (Parts rule 3) | no | no | yes | no | no | yes | no | no | no |
| Reserve parts for a work order (Parts rule 2) | no | no | no | no | yes | no | no | no | no |
| Move a part reservation to another work order (Parts rule 2) | no | no | no | no | yes | no | no | no | no |
| Pick and stage reserved parts, and mark a kit ready (Parts rule 5) | no | no | no | no | no | yes | no | no | no |
| Inspect serialised spares (Parts rule 14) | no | no | yes | no | no | no | no | no | no |
| Release inspected serialised spares (Parts rule 14) | no | no | no | no | no | yes | no | yes | yes |
| Dispatch stock transfers (Parts rule 12) | no | no | yes | no | no | yes | no | no | no |
| Receive stock transfers (Parts rule 12) | no | no | yes | no | no | yes | no | no | no |
| Record a shipment exchange rate (Parts rule 12) | no | no | no | no | no | no | no | yes | yes |
| Print QR labels | no | no | yes | yes | yes | yes | yes | yes | yes |
| See the audit trail on a record | no | yes | yes | yes | yes | yes | yes | yes | yes |
| Export the audit trail | no | no | no | no | no | no | no | yes | yes |
| Settle a conflict on their own edit | no | no | yes | yes | yes | yes | yes | yes | yes |
| Add, replace and archive documents and work instructions | no | no | no | no | yes | yes | yes | yes | yes |
| Mark a document "Needs update" | no | no | yes | yes | yes | yes | yes | yes | yes |
| Approve a safety procedure | no | no | no | no | no | no | yes | yes | yes |
| Settle anyone's conflict; work the review queue | no | no | no | no | no | no | yes | yes | yes |
| Add people and give roles | no | no | no | no | no | no | no | no | yes |
| Invite a contractor guest (assets rule 8) | no | no | no | no | yes | no | yes | yes | yes |
| Create and edit sites | no | no | no | no | no | no | no | no | yes |
| Set the site's notification defaults | no | no | no | no | no | no | no | no | yes |
| Create, assign and schedule work orders (technicians create on-the-spot work and become its lead, WO rule 4) | no | no | no | no | yes | no | no | no | no |
| Lock or unlock the week, with a reason to unlock (only the Planner, per DESIGN.md's product lead decision on the week lock, WO rule 17) | no | no | no | no | yes | no | no | no | no |
| Edit a work order's title, work type, sub-type, description and estimate | no | no | no | no | yes | no | no | no | no |
| Start a work order and mark it Complete: on assigned work only its lead, other technicians and crew members, plus Supervisors (WO rule 8, #157) | no | no | yes | yes | yes | no | yes | no | no |
| Set up crews, shifts and rotations (Settings › Crews & shifts; everyone at the site can view them) | no | no | no | no | yes | no | yes | yes | yes |
| Close a work order, and reopen a Closed one with a reason (WO rule 12) | no | no | no | no | no | no | yes | yes | yes |
| Move a work order back one status, or cancel it, with a reason (WO rule 24) | no | no | no | no | yes | no | yes | no | no |
| Override a work order's priority with a reason (WO rule 6) | no | no | no | no | yes | no | no | no | no |
| Record an asset stop and restart on assigned work (WO rule 14, #170) | no | no | yes | no | no | no | no | no | no |
| Correct downtime with a reason (WO rule 14, #170) | no | no | no | no | no | no | yes | no | no |
| Choose which readiness checks a work order needs (WO rule 2) | no | no | no | no | yes | no | yes | no | no |
| Mark the machine available or tools or contractor booked check met or not met (WO rule 2) | no | no | no | no | yes | no | yes | no | no |
| Mark the permit or lockout check met or not met (on assigned work a Technician only as its lead, another technician on it or a crew member, WO rule 8) | no | no | yes | yes | yes | no | yes | no | no |
| Mark the parts kitted check met or not met (by hand until kitting ships, WO rule 2) | no | no | no | no | yes | yes | yes | no | no |
| Triage requests and pick their urgency | no | no | no | no | yes | no | no | no | no |
| Send a request from the app (a Requester only where the site requires sign-in) | yes | no | yes | yes | yes | yes | yes | yes | yes |
| Build checklists and save checklist templates | no | no | no | no | yes | no | no | no | no |
| Confirm a close-out for a technician who cannot (WO rule 11) | no | no | no | no | yes | no | yes | yes | yes |
| See labour rates and labour cost; export time sheets (a site's Admin can open labour cost to all readers; Labour and other cost rule 7) | no | no | no | no | no | no | no | yes | yes |
| Set labour rates, guest rates and time categories | no | no | no | no | no | no | no | no | yes |
| Correct a time entry's category, with a reason | no | no | no | no | no | no | yes | no | no |
| Comment on a record and mention people (a guest only on assigned work; Comments rule 2) | no | no | yes | yes | yes | yes | yes | yes | yes |
| Post a message to a requester on their request (Comments rule 8) | no | no | no | no | yes | no | no | no | no |
| Add an other cost to a work order (on assigned work only its lead, other technicians and crew members) | no | no | yes | yes | yes | no | yes | no | no |
| Correct an other cost, with a reason, before Close | no | no | no | no | no | no | yes | no | no |
| Record a meter reading (a guest only on PM work assigned to them) | no | no | yes | yes | yes | no | yes | no | no |
| Confirm a flagged reading, record a meter rollover or replacement, void a reading | no | no | no | yes | yes | no | yes | no | no |
| Build, change and switch PMs and routes on or off; approve an AI-drafted PM | no | no | no | no | yes | no | yes | yes | yes |
| Skip a PM cycle, with a reason | no | no | no | yes | yes | no | yes | no | no |
| Connect outside agents: add agents, issue and revoke keys, grant direct writes, make an agent read-only | no | no | no | no | no | no | no | no | yes |
| Import records and undo an import batch | no | no | no | no | no | no | no | no | yes |
| Set up approval rules and reassign a waiting approval | no | no | no | no | no | no | no | no | yes |
| Make and download a full export (company level only; Import, export and restore rule 30) | no | no | no | no | no | no | no | no | yes |
| Decide a work order approval a rule names you for (Approval rule 2) | no | no | yes | yes | yes | yes | yes | yes | yes |

A PM's checklist steps follow the PM build row. Build checklists and save checklist templates stays Planner only.

The four work order rows are Ife's picks of 2026-12-03 (Q8: "Planner owns it"; close-out: "Also Planner"). The work order rows from editing to cancelling are the product lead's call of 2026-12-05 (comment on #155): creating and planning a work order also covers To plan to Planned to Scheduled, and until assignment exists any Technician, Team lead, Planner or Supervisor at the site can start and complete work; the assignment ticket narrows that to assignees and leads. Manager and Admin get no other work order actions. Overriding priority is the planner of WO rule 6, as the #144 role and status rules draw it (#156). Inviting a contractor guest is Ife's pick of 2026-12-03 ("Also Planner", beside Supervisor, Manager and Admin). The readiness rows are the product lead's calls of 2026-12-06 (#159): a person marks a check, never AI or an agent (AI rule 5); a Planner or Supervisor picks which checks a work order needs while it is Requested, To plan, Planned or Scheduled, and none apply until they do; the roles that mark a check can also set it back to Not met with an optional note; and Parts kitted is marked by hand until kitting replaces it. Any Technician at the site could mark Permit or lockout until assignment existed; with assignment (#157) a Technician marks it on assigned work only as its lead, another technician on it or a member of its crew, the same people who may start it, while Team leads, Planners and Supervisors keep the row. Other work order rows (downtime, locking the week) and the PM, parts and purchasing rows come with their tickets. 
**Rows to add with their tickets (Atlas gaps, product lead's calls of 2026-12-07; Ife can overturn any of them).** Each row joins the table above in the same PR as the code that adds its action, as the table is checked against the code. Roles are listed by who gets "yes"; everyone else gets "no".
- Build, switch on and pause automation rules (Automation rule 5): Planner, Manager, Admin.
- Set, change and clear the site's metric targets (Metric target rule 9; added 2026-12-11): Admin.
- Set up webhooks (Webhook rule 1; added 2026-12-24): Admin.

## Documents and work instructions rules

Added on 2026-12-02 at Ife's request: people must be able to attach assembly drawings and technical documentation to assets, and work instructions to PMs and work orders, so the person doing the job can follow them, and these must be easy to reach while working. The defaults below are the product lead's calls; Ife can change them.

1. **Two kinds.** A **technical document** describes equipment: assembly drawings, manuals, wiring diagrams, parts lists, data sheets. A **work instruction** says how to do a job, step by step. A **safety procedure** (for example lockout) is a work instruction marked as safety.
2. **Where they attach.** Technical documents attach to an asset, an asset type (shown on every asset of that type, so one manual serves 40 motors), a location, and a part. Work instructions attach to a PM and to a work order. A PM's instructions are copied to every work order it creates.
3. **Easy to reach while working.** A work order shows its own instructions first, then the technical documents of its asset, the asset's parent assets, its asset type and its location, without searching. They are one tap from the asset page and from a QR scan. PDFs and images open inside Hum on web and phone; other files can be downloaded.
4. **Who adds them.** Planner, Storekeeper, Supervisor, Manager and Admin add, replace and archive documents and instructions; they are master data, like assets. Everyone who can read the site can open them. Anyone who may mark a document "Needs update" in the role table (Technician, Team lead and the five roles above) can add a note, which shows to the people who can change it. (Aligned with the role table, product lead, 2026-12-03.)
5. **Versions.** Uploading a new version keeps the old ones. People see the newest. A work order keeps the version it was issued with, so the record shows what the person actually followed; it can be moved to the newest version before work starts.
6. **Safety procedures need approval.** A Supervisor, Manager or Admin approves a safety procedure and each new version before it shows on work. AI never drafts, shortens or changes a safety step (AI rule 5).
7. **Offline.** A phone keeps, with no signal, the instructions for work assigned to its person, and the technical documents a planner has marked "Keep on phones" for that work's asset. Everything else opens when there is signal. The phone shows which documents are on it.
8. **Nothing is deleted.** Archiving a document removes it from everyday views; work orders that used it keep the version they used. Adding, replacing, approving and archiving are in the audit trail.
9. **Size.** An admin sets the largest file a site accepts; the proposed default is 100 MB.
10. **Sequence.** Technical documents on assets, asset types and locations, and work instructions on work orders, come in milestone 2 with photo upload. Instructions on PMs come in milestone 3. Documents on parts come in milestone 4.

## Notifications rules

Added on 2026-12-07 (Atlas gap, decision 12). The defaults are the product lead's calls; Ife can change any of them.

1. **Channels.** Every signed-in person except a Requester has a notification inbox on web and phone. A Requester follows their requests in *My requests* and on the status page, where a request with a new decision or message carries an unread mark. Phones also get push. Email is used when the site has a mail service (Foundation rule 1) and the person has chosen it for that event. Slack and Teams come in Launch 2; until then, webhooks reach other tools.
2. **One event list.** Notifications, webhooks and automation rules work from the same list of events (Implementation Decisions; "Event rules"). Each milestone adds the events of its own records. Recording a PM cycle outcome adds an event to the list.
3. **Who is told by default.**

   | Event | Told by default |
   |---|---|
   | Work assigned to me or to my crew | Its lead, other technicians and crew members: push and inbox |
   | Work I'm on is put on hold, moved back, cancelled or reopened, or its day or shift changes | The same people: push and inbox |
   | An on-the-spot Breakdown or Safety work order is raised | Planners and Supervisors at the site: push and inbox |
   | A Priority 1 work order is created | Supervisors at the site: push and inbox |
   | A new request is waiting for triage | Planners: inbox (the Requests count) |
   | My request is decided, or a message is posted to me on it | The requester: on the status page, and by email if they gave one |
   | My work is due today, or overdue | The lead: inbox, with one push at the start of their shift |
   | An approval is waiting for me | The approver, and the backup named on an approval rule: push and inbox |
   | An upgrade held work that waits for my approval (Ife, 2026-12-26) | The approver and the backup: one summary for each site, push and inbox, as they chose for an approval that waits. It counts the work still waiting for them when it is sent and when it is read, and goes when none is |
   | A work order's approval is approved, rejected or reassigned (M6) | The person who raised the work order and Planners at the site: inbox, with a push for a rejection |
   | A change of mine needs review, or my conflict is waiting | Its author: inbox |
   | A new entry in the review queue | Supervisors: inbox (the Conflicts and review count) |
   | Equipment is flagged, or my flag is handled | People who may handle flags; the person who raised it: inbox |
   | I'm mentioned, or someone comments on work I'm on | That person: push and inbox |
   | A safety procedure is waiting for approval, or a document is marked "Needs update" | The people who approve or change it: inbox |
   | A part falls below its minimum, a purchase request needs approval, or parts for my work are received (milestone 4) | Storekeepers, approvers, the work's lead: inbox |
   | PM work orders are created (milestone 3) | Planners: one daily summary |
   | An automation rule's "notify" action | Whoever the rule names |

4. **Each person chooses.** For each event a person turns push and email on or off; the inbox keeps every notification. Queue items (a new request waiting for triage; a change of mine that needs review or my conflict waiting; a new entry in the review queue; an outside agent's proposal waiting for someone whose role could confirm it, #572) show at the top of the inbox as counts under *Waiting for you*, not as notification rows, and leave the count once settled. An Admin sets the site's defaults.
5. **Quiet hours and shifts.** A person in a crew gets no pushes when none of their crews at that site is on shift; a person in no crew has no shift-based quiet hours. Anyone can also set quiet hours. Held pushes wait in the inbox. A person can opt in to Priority 1 and on-the-spot Safety notifications at any hour (for example while on call).
6. **Never twice, never your own.** One notification per event per person, however many roles or crews put them in it. The first event on a record pushes at once; further events on it for the same person within 2 minutes join that notification in the inbox, with no new push. One exception: a rejection that joins sends the group's one push if no push has gone or is on its way for the group (Ife, 2026-12-26). It follows the person's settings and quiet hours like any push, and the 2 minutes still count from the group's first event. Reading it on one device marks it read on all. Nobody is told about their own action.
7. **Only what you may read.** Hum checks, when it sends, that the person can read the record now. A person whose access has ended gets nothing.
8. **Lock screens and emails show little.** A push shows the record's code and title and what happened ("WO-0142 Pump P-3 seal leak · assigned to you"), never notes, photos, costs or a requester's details. A request has no code or title, so its push names the asset or location and "new request". An email carries the same and a link; the record opens only after sign-in. Emails to a requester are the exception: their link is the request's status page (no sign-in), and a message to the requester is included word for word.
9. **Offline.** Hum makes notifications when an event reaches it, so an event made with no signal notifies once its device syncs. Tapping a push opens the record; if the phone doesn't have it yet, it says so and opens the record when it arrives. The phone's inbox shows what it held at its last sync.
10. **Push from a self-hosted Hum.** Pushes to phones must pass through Apple's and Google's services. A self-hosted Hum sends them through a relay that Hum's cloud runs free of charge. The relay carries only a sealed wake-up with no record content, and the phone then fetches the text from its own server. If the phone cannot reach its server in time (an install reachable only on site or over VPN, or poor signal), the push shows only "New activity in Hum", and the inbox has the detail once the phone connects. An Android phone where Hum was force-stopped gets pushes again once Hum is opened. An Admin can instead choose sealed text: the short text (code, title, what happened) travels inside the push, encrypted with a key only that phone holds, so the relay, Apple and Google see only ciphertext and no fetch is needed. Or an Admin can turn push off. The relay registers each install and limits its rate. (Product lead's call, 2026-12-07, after the builder confirmed it can be built.)
11. **Not the audit trail.** A notification is not a change and writes no audit entry; read marks are not changes either. Hum keeps a delivery log (sent, delivered, failed) for 90 days that an Admin can read, so "I never got it" can be checked, then removes it. Notifications and the delivery log are a named class outside the audit and keep-forever rules.
12. **Imports and restores notify nobody.** Records made by an import or a restore raise no notifications.
13. **AI sends nothing of its own.** Only the events in rule 3 and automation rules notify.

## Comments rules

Added on 2026-12-07 (Atlas gap, decision 12). The defaults are the product lead's calls; Ife can change any of them.

1. **Where.** Work orders, requests, assets, PMs and purchase orders (each with its milestone). Everyone who may read a record reads its comments, except requesters, signed in or not, who see only messages to them (rule 8). There are no other private comments in V1.
2. **Who comments.** Every role at the site except Requester and Viewer. A guest comments only on work orders assigned to them.
3. **Mentions.** A person can mention anyone, or any crew, who can read the record; nobody else is offered. A mention notifies (Notifications rules).
4. **Photos and files** use the same upload as work order photos (WO rule 20) and the site's file size limit, but belong to the comment, so they attach to a Closed or Cancelled work order like the comment does. A comment shows Uploading until its files are verified; the work order's Close does not wait for them.
5. **Offline.** Comments and their edits are only ever added, so they never go to the Conflict Inbox; this is a named exception to WO rule 19. A comment made with no signal is saved on the device and sent in order. Comments are ordered by the time they were made on the device, as audit entries are (Foundation rule 13).
6. **Corrections.** The author can edit a comment for 15 minutes after it reaches Hum and can withdraw it at any time. Each edit is kept as a new version; the latest version to reach Hum shows. An edit that reaches Hum after the 15 minutes is refused: it shows on the comment itself, on the author's device, with the reason and a choice to post it as a new comment or discard it, and never goes to the Conflict Inbox. A withdrawal is always accepted. The comment shows "edited" or "withdrawn". Earlier versions are kept and shown only to Supervisors, Managers and Admins, in the comment's history and in the audit trail. Nothing is deleted.
7. **Comments on closed records.** A comment on a Closed or Cancelled work order, or on a Retired asset, attaches as normal and changes nothing else; it never reopens the record and is not a late entry. A comment queued before its author's access ended, staff or guest, goes to the review queue as their other entries do (Foundation rule 10, WO rule 18).
8. **Messages to the requester.** On a request, a Planner can post a comment marked "To requester". It shows on the request's status page and is emailed if the requester gave an email. Every other comment stays internal. Requesters cannot reply in V1.
9. **Comments carry over.** A request's comments show on the work order it was approved or merged into.
10. **AI** reads comments as sources for answers and close-out drafts, linking them (AI rule 3), and can summarise a long thread when asked, marked as AI. Hum's own AI never posts a comment. From M6 an agent or an integration can add a work order comment through the API, under the same proposal and grant rules as its other writes (API and MCP rules 1 and 2), shown as made by that agent or integration.
11. **Activity.** Comments appear on the record's Activity under a Comments kind.

## Labour and other cost rules

Added on 2026-12-07 (Atlas gap, decision 12). The defaults are the product lead's calls; Ife can change any of them.

1. **Labour rate.** Each person has an hourly labour rate at each site, in the site's currency, set by an Admin. A person with no rate is costed at the site's default rate; with none, at zero and flagged "no rate". A new rate applies from a date the Admin picks, today or later, never earlier.
2. **Time categories.** Time is logged as Normal, Overtime or Travel; Normal is the default. Each site sets a multiplier per category (defaults: Normal 1, Overtime 1.5, Travel 1) and can add categories.
3. **Cost is fixed when the time is worked.** A time entry is costed at the person's rate and multiplier in force when the work was done, by device time, or by the time Hum received it if the device time is later (Foundation rule 13). A later rate change never rewrites a recorded cost, as with parts issue costs (parts rule 9).
4. **Guests and contractors.** A guest's time is costed at the site's default guest rate, or at a rate an Admin sets for that guest at any time after the invitation; with neither, at zero, and Admins see the guest flagged "no rate". Contractor work bought on a purchase order is a service cost, not labour, so it is never counted twice.
5. **Other cost.** A one-off cost on a work order for money spent outside Hum: description, amount, category (a site list; starter entries Equipment hire, Travel, Consumables, Other) and an optional receipt photo. It works offline and is only ever added. A Supervisor can correct one, with a reason, until the work order is Closed.
6. **Four kinds of cost.** A work order's cost is labour plus parts plus services plus other cost. An asset's cost is its work orders' costs plus anything charged to it directly (parts rule 3, WO rule 18), plus its children's. On a route work order (PM rule 1), parts issued at a checkpoint go to that asset, and labour and other cost stay on the route's location. Each kind rolls up both trees (assets rule 1) and shows separately in reports.
7. **Who sees labour money.** Labour rates, and labour cost (which can reveal a rate when one person did the work), show only to Managers and Admins, unless the site's Admin opens labour cost to everyone who reads the site. This one rule covers every surface: screens, reports, exports, the audit trail (values show as hidden to others), AI answers, the API and agents, each read with the role of the person or agent asking. Parts, services and other costs stay visible to everyone who reads the site, as before. For someone who may not see labour cost, every total and roll-up leaves labour out and is labelled "excluding labour", so labour cannot be worked out by subtraction.
8. **Correcting a category.** Time entries never change. A Supervisor corrects a wrong category with a reason, as a new entry that replaces it; the original stays in history.
9. **Time sheets.** A Manager or Admin exports time by person and period as CSV, with categories and cost. Hum is not a payroll system.
10. **Separate books.** Labour and other cost stay out of the parts cost books (parts rule 9), which still balance on their own.

## Event rules

Decided by Ife on 2026-12-24 (M6 decision map, #1419). These rules say what the one event list (Notifications rule 2) promises to webhooks and automation rules. Notifications keep their own rules.

1. **One list.** Webhooks and automation rules read the same list of events as notifications. A webhook may subscribe to any event on the list, including one caused by an automation rule. An automation rule may start from any event except one caused by an automation rule, an import or a restore.
2. **Events added in M6:** a work order is created; a work order's status moves; an asset, a location or a PM is created or changed; an approval is waiting, approved, rejected or reassigned; and a meter reading is confirmed (approved by Ife, 2026-12-24). They join the events earlier milestones added. A reading Hum does not flag is confirmed when it is saved. A flagged one is confirmed when a person confirms it, or records a meter rollover or replacement for it (PM rule 10). A held reading (WO rule 18) gives no event while it is held. When a supervisor accepts it, it is treated as saved then: confirmed if Hum does not flag it, and otherwise waiting for a person like any flagged one. Each reading gives this event at most once, and a void reading never gives it.
3. **What an event carries:** what happened, which record, who did it, when, the site, and the values before and after for the details that changed. Details the reader's role may not see are left out. A record the role may not see sends nothing.
4. **Agents and integrations.** A change made by an agent or an integration counts like a person's: it produces events and can start a rule. The safety valve (Automation rule 9) covers a runaway.
5. **Quiet changes.** An import, a refresh, the undo of either, and a restore notify nobody and start no webhook and no automation rule. They are in the audit trail. (Decided for refresh and undo; the product lead's call extends it to a first import, so that moving in does not send thousands of deliveries.)
6. **Offline.** A change made with no signal produces its event when it reaches Hum. The event carries both the time on the device and the time Hum received it. Hum makes no promise about the order events arrive in.
7. **Names.** Event names use the words in `GLOSSARY.md`, are listed in the API docs, and fall under the API's 90-day promise (API and MCP rule 3).

## Automation rules

Added on 2026-12-07 (Atlas gap, decision 12). The defaults are the product lead's calls; Ife can change any of them.

1. **What a rule is.** When an event happens (Notifications rule 2, "Event rules") and the rule's conditions match, Hum takes the rule's actions. A Planner, Manager or Admin at a site builds the site's rules. Rules are built and edited on the web; on the phone the same people can view, pause and resume a rule (Ife, 2026-12-24). Everyone sees which rule touched a record. Company-wide rules come with pushed policies in Launch 2.
2. **Conditions** can use the work type and sub-type, priority, urgency, asset, asset type, location and anything under it, criticality, crew, shift, who raised it, words in the title, a reading's value against a limit, and custom fields (Launch 2). Every condition in a rule must match; separate rules cover "or". A condition on a reading works from readings entered by hand until the sensor feed arrives in Launch 2 (Ife, 2026-12-24). A rule with one starts from the event "a meter reading is confirmed" (Event rules 2).
3. **Actions a rule may take:**
   - notify people, roles or a crew (Notifications rules);
   - fill a blank lead, crew or sub-type on a work order that is To plan or Planned (never on an on-the-spot work order, which starts In progress with its creator as lead, WO rule 4);
   - choose which readiness checks apply (never mark one met);
   - apply a checklist template while no result has been recorded;
   - raise a work order, which starts To plan in the planner's queue (this is the condition trigger of PM rule 2). The rule carries a work type and an urgency the author picks when building it, so priority comes from the priority table (WO rule 6) as for any new work order. A rule raises at most one open work order per asset: while one is open (not yet Complete or Cancelled), further matches are listed on it ("matched again at 412 °C") and raise nothing. Only confirmed readings count: a flagged reading counts once it is confirmed, and a held or void reading never does (PM rule 10, WO rule 18);
   - suggest a purchase request for a person to approve;
   - call a webhook.
4. **What a rule never does.** It never changes stock; places, approves or receives an order; decides a request; moves a status; sets or overrides priority; meets a readiness check; touches safety content (AI rule 5); deletes anything; or overwrites a value a person set. Rules fill gaps and people decide. Approval rules still apply to anything a rule raises.
5. **Who a rule acts as.** A rule acts as Hum, recorded with the rule's name and its author. Its powers are exactly the actions in rule 3, which are a Planner's planning powers at that site; it never has more, whoever wrote it. Building a rule is its own power: a Manager or Admin who builds one, or confirms an AI draft of one, may give it these planning actions even though they have no work order actions by hand. This is a stated exception to the role table and to AI rule 2. When the author's access ends, or they no longer hold Planner, Manager or Admin at the site, the rule pauses and the site's Admins are told. Whoever resumes it, from among the people who may build the site's rules, becomes its author (the product lead's call).
6. **One pass, no chains.** Each event runs each matching rule once, in the order the rules are listed. A change made by a rule starts no other rule, so rules cannot loop. It still reaches webhooks (Event rules 1). When two rules fill the same field, the first wins and the rule editor warns about the overlap.
7. **On the server.** Rules run when the event reaches Hum, never on a phone, so an event made with no signal runs its rules when its device syncs. Imports and restores run no rules; live sensor readings do.
8. **Try before switching on.** New rules start off. Before switching one on, the editor shows how often it would have matched in the last 30 days, with examples, judged on the records as they were at the time. Until the event list has 30 days of history, the preview covers the days it has and says so.
9. **Safety valve.** A rule that runs more than 100 times in an hour pauses itself and tells its author and the site's Admins.
10. **Visible.** Every action shows on the record ("Crew B assigned by rule 'Line 3 breakdowns'") and in the audit trail with the source "automation rule". A person can change anything a rule set; the rule doesn't put it back.
11. **AI drafts rules; rules are not AI.** Anyone who may build rules can describe one in plain words, and AI drafts it as a proposal with its 30-day preview; nothing is saved until they confirm it. A rule does exactly what it says, and rules work fully with AI off.

## Approval rules

Decided by Ife on 2026-12-24 (M6 decision map, #1419; ticket #1428 and its change note). These rules cover work orders. Purchase approval is in "Parts, storeroom and purchasing rules" and does not change.

1. **Optional and off by default.** An Admin switches approval rules on per site. Rules are set up on the web, as automation rules are (the product lead's call); deciding an approval works on the phone (rule 10). A site with none works exactly as before. A new or changed rule applies to work orders created or edited after it. Switching a rule off, or removing it, ends the approvals still waiting under it; decided approvals keep their record (the product lead's calls). A Hum from before approvals had the rules but asked nobody. When it is upgraded, open work that a rule applied to then and still matches now waits for approval before Hum serves anyone. Work that has already started carries on, and the upgrade asks nobody about it (Ife, 2026-12-26). Where the audit trail doesn't show whether a rule applied, nobody is asked, and the server's log names the work order.
2. **One step.** A rule names one approver: a person, or a role at the site, in which case any one person holding it can decide (the product lead's call). The approver and the backup hold a role at the site other than Requester or Viewer, and a rule cannot name those two roles (the product lead's call: a Viewer changes nothing). It also names a backup person, who can decide whenever the approver has not. There is no timed escalation. An Admin can reassign a waiting approval to another person who could be named approver, and that is recorded. Multi-step chains are not in Launch 1 (see "Launch 1 and Launch 2").
3. **When a rule applies.** A rule can use the work type, an estimated cost over a limit, the site, and an asset or location with anything under it. Priority and who raised the work are not conditions. Every condition in a rule must match. When more than one rule matches a work order, the first in the site's list applies and the editor warns about the overlap, so a work order never waits for two approvals. The estimated cost is one figure on the work order, typed by whoever may edit its estimate. Hum offers a suggestion, the cost of the reserved parts, with the work order's Labour hours shown beside it. Hum never works a labour rate or a labour cost into the suggestion or the figure, so it cannot reveal a rate (Labour and other cost rule 7), and everyone who can read the work order sees it. A work order with no estimated cost never matches a cost condition. (That every condition must match, as in Automation rule 2, and the overlap rule are the product lead's calls, following from one step.)
4. **Approval sits beside status.** A work order that matches a rule shows its approval beside its status, the way readiness is shown: Waiting for approval, Approved, Rejected, or Started before approval. A work order no rule matches shows none. An import asks nobody for approval: an imported open work order shows none until an edit in Hum crosses a rule (rule 9). The status that follows triage is named To plan (WO rule 1), so the word Approved is never used for two things on a work order.
5. **Approval bites before work starts.** A work order whose approval is waiting can be planned, kitted and scheduled. A work order that has not started cannot move to In progress while its approval is waiting or rejected: no person can start it, whatever their role, and a status move by an agent or an integration is refused with the reason. Emergency work whose approval is still waiting is the one exception (rule 6). Work that has already started is never stopped by an approval (rules 6, 7 and 9), so putting it On hold and resuming it works as usual. A work order has started once it has been In progress; one put On hold before any start has not started.
6. **Emergency work starts.** Emergency work is a work order whose urgency is Emergency (someone could be hurt, or production is stopped; WO rule 6), or an on-the-spot Breakdown or Safety work order (WO rule 4). It can start without waiting. If it starts while its approval is still waiting, it is recorded as Started before approval. The approver is still asked and decides after the fact. A rejection after the start stops nothing and undoes nothing; it is recorded with its reason and the site's Planners are told. Once decided, the work order shows the decision, and its record keeps that it started before approval. Emergency work rejected before it starts waits like any other work order (rule 8). (Counting on-the-spot work as emergency work, what a late rejection does, and that a rejection before the start still blocks, are the product lead's calls.)
7. **Technicians.** A technician on a waiting work order can read it, comment and add photos. They cannot start it unless it is emergency work (rule 6), and the screen says who it waits for. Work that has already started can be resumed (rule 5). Work done offline on a work order that went back to waiting stands, recorded as Started before approval. It is never discarded for that reason. An offline first start or resume against a rejection stands unless Hum has already told that person of that rejection. Opening the phone’s work order card counts when the rejection heading and the start of the reason are visible (Ife, 2026-12-26). Background reads never count. On Android, check visibility only when the card opens with that rejection, the person touches or scrolls the page, or a cover closes, while iOS also checks on return to the foreground. The phone saves an offline look and reports it after earlier queued work on that order. Hum counts it when recorded. As with opening the Inbox feed, if a look on one phone and an offline start on another reach Hum in a different order, the order at Hum decides. Work already started can still resume.
8. **Rejection** needs a reason. A work order that has not started returns to the planner, who changes it and submits it again, or cancels it. Work that has already started carries on (rule 6).
9. **Changes after approval.** An edit reopens the approval only when it crosses a rule: the estimated cost rises past the limit, or the work type, asset or location changes to one a rule covers. Other edits leave the approval standing. Work that has already started (rule 5), whether it is In progress or On hold now, carries on when its approval reopens and can be resumed. It is recorded as Started before approval, and the approver decides after the fact as in rule 6 (the product lead's call).
10. **The approver's view** is one screen, on the phone and the web: what the work is, why, the asset, the estimated cost, similar past work (AI rule 14) and who asked. With AI on, a short brief sits on top, marked as AI, with links to its sources (AI rule 13). With AI off the screen shows the same facts without the brief. The approver approves, or rejects with a reason, from the phone. Deciding needs signal (the product lead's call).
11. **Own requests.** A person may approve work they asked for, and the audit trail shows it. An Admin can forbid this per rule; the backup then decides (the product lead's call).
12. **Rules, AI, agents and integrations.** A work order raised by an automation rule waits like any other (Automation rule 4). Only a person approves or rejects. AI, agents and integrations never do, and a person confirming an AI proposal is still bound by the approval rule (AI rule 2). An agent or an integration cannot make work emergency work on its own: an urgency of Emergency counts for rule 6 only once a person set or confirmed it (the product lead's call).
13. **Told and recorded.** The approver and the backup are told when an approval is waiting. The person who raised the work order and the site's Planners are told when it is approved, rejected or reassigned (Notifications rule 3; who is told by default is the product lead's call). Each decision records who, when, the rule, and the estimated cost at that moment. The four approval events are on the event list (Event rules 2). Work the upgrade holds (rule 1) sends no notice of its own. Each approver and backup gets one summary of it instead (Ife, 2026-12-26; Notifications rule 3), and later events on that work are told as usual.
14. **Plans.** Single-step approval rules are in every plan and free on self-host.

## Metric target rules

Added on 2026-12-11. Home and Reports call a number good or bad, for example "PM compliance 91%, target 95%, Below target". Until now Hum stored no target for any report number, so it could not say so. Ife chose "Add simple targets" on 2026-12-11: "An admin sets a target per number. Numbers without one show 'No target set'." On the same day he approved the six numbers and their directions (rule 2), one current target (rule 11), who sees the cost target (rule 12) and targets in every plan (rule 16), and he chose "Follow the date range" for downtime and cost, then approved the way rule 3 scales a target and chose "No target" for filtered views (rule 18). The other rules are the product lead's calls, and Ife can change any of them. This section changes no build order: Reports stays in step 6 and the role Homes stay where they are.

1. **What a target is.** A target is one value that an Admin sets for one number at one site. Hum uses it to say whether that number is on target. A target has no warning band, no end date and no owner.
2. **Which numbers take a target.** The list is fixed. Hum also fixes each number's direction, so the Admin enters only the value. (Ife's pick of 2026-12-11: "All six".)

   | Number | Direction | The Admin enters |
   |---|---|---|
   | PM compliance | at least | a percentage |
   | Time to repair (MTTR) | at most | hours |
   | Time between stops (MTBF) | at least | hours |
   | Backlog | at most | independent limits for whole orders and estimated labour hours (one decimal) |
   | Downtime | at most | hours a week, which Hum scales to the range on screen (rule 3) |
   | Cost | at most | an amount a month, in the site's currency, which Hum scales to the range on screen (rule 3) |

   Parts numbers take no target. A part's minimum and maximum already do that job (parts rule 6). Schedule compliance takes no target. A saved custom headline qualifies only for an unchanged official measure and whole-site scope under rules 12 and 18.
3. **Downtime and cost targets follow the date range on screen.** Downtime and cost add up over time, so the Admin enters each target as a rate: hours a week for downtime, an amount a month for cost. Hum scales the target to the range on screen, shows the scaled target, and judges the range's total against it. (Ife's pick of 2026-12-11: "Follow the date range". He approved the scaling below the same day.)
   - **Days.** Hum scales by calendar days in the site's time zone. A range is a run of whole days, and both its first and last day count. A range counted back from today, such as "Last 30 days", ends today and includes today, so it is still in progress until the day ends.
   - **Downtime.** Each day carries one seventh of the weekly target. Any 7 days carry the weekly target, whichever day they start on.
   - **Cost.** Each day carries the monthly target divided by the number of days in its own calendar month. A whole calendar month carries exactly the monthly target, whether it has 28 days or 31. A calendar quarter carries three monthly targets and a calendar year carries twelve. A range that starts or ends part way through a month is added up day by day, so a rolling 12 months can carry slightly more or less than twelve.
   - **A range still in progress.** Hum scales the target to the whole range the screen names, and counts today and the days still to come. "This month" carries the full monthly target from the 1st. The screen marks the total "so far". The number is Off target only once the total so far is above the whole range's target.
   - **Rounding.** Hum works the scaled target out in one step from the target the Admin entered and the day counts, then rounds it once to the number's display precision (rule 4), halves up. The screen shows that value, and rule 4 compares against it.
   - **The other four numbers are not scaled.** PM compliance, time to repair and time between stops are worked out over the range on screen and judged against the target as the Admin entered it. Backlog count and estimated labour hours are measured at one moment. Neither limit scales with the range.

   Examples. Hours are shown to one decimal place and money to the whole unit here. The real precision is settled in milestone 5.

   | Target entered | Range on screen | Scaled target | Total | State |
   |---|---|---|---|---|
   | Downtime at most 10 hours a week | Any 7 days | 10.0 hours | 9.6 hours | On target |
   | Downtime at most 10 hours a week | 14 days | 20.0 hours | 21.5 hours | Over target |
   | Downtime at most 10 hours a week | Last 30 days, which includes today | 10 × 30 ÷ 7 = 42.9 hours | 42.9 hours so far | On target |
   | Downtime at most 10 hours a week | One day | 10 ÷ 7 = 1.4 hours | 2.0 hours | Over target |
   | Downtime at most 10 hours a week | This week, seen on its third day | 10.0 hours | 6.0 hours so far | On target |
   | Cost at most 50,000 a month | March | 50,000 | 48,200 | On target |
   | Cost at most 50,000 a month | January to March | 150,000 | 151,000 | Over target |
   | Cost at most 50,000 a month | 1 to 15 April | 50,000 × 15 ÷ 30 = 25,000 | 24,000 | On target |
   | Cost at most 50,000 a month | 16 January to 15 February, in a year when February has 28 days | 50,000 × 16 ÷ 31 + 50,000 × 15 ÷ 28 = 52,592 | 52,000 | On target |
   | Cost at most 50,000 a month | This month, seen on the 10th | 50,000 | 45,000 so far | On target |
4. **The test.** "At least" is met when the number is equal to or above the target. "At most" is met when the number is equal to or below the target. Each number has one display precision, the same on web and phone, settled with its definition in milestone 5. Hum rounds a number and its target to that precision the same way, halves up. The Admin enters the target at that precision, and Hum compares the number as the screen shows it with the target as the screen shows it. For downtime and cost that target is the scaled target of rule 3. A screen never shows "95%, target at least 95%" as off target.
5. **Four states.** A number that takes a target is in exactly one state, unless it covers only part of the site (rule 18). Hum checks them in this order and stops at the first that fits.
   - **No target set:** no Admin has set a target. This state wins even when there is also no data.
   - **No data:** a target is set, and Hum cannot work the number out, for example no PM cycle fell due in the range. The screen shows the target and no judgement.
   - **On target:** the number meets the rule 4 test.
   - **Off target:** the number fails the rule 4 test. The screen may word this by direction: "Below target" for an "at least" number, "Over target" for an "at most" number.
6. **No defaults.** A new site has no targets. Hum never fills in, suggests or ships a starting value. What a good value is differs by plant, and Hum has no evidence for one.
7. **No target, no judgement.** A whole-site number with no target is never marked good or bad. It shows "No target set", it never turns amber or green, it is never lifted, and it never leads Home or Reports.
8. **Which number leads.** When several numbers are off target, the one that leads Home or Reports is the one with the largest gap as a share of its own target. Hum works the gap out from the number and the target as the screen shows them (rule 4), which for downtime and cost is the scaled target. An off-target number whose scaled target shows as zero counts as the largest gap. A tie goes to the number higher in the rule 2 table. Backlog count wins a tie with backlog hours. `DESIGN.md` settles how the lead looks.
9. **Who sets a target.** An Admin sets, changes and clears each target, per site, in the site's settings. Clearing one returns the site's number to "No target set". Changing the site's currency clears its cost target, because the amount was entered in the old currency; the other targets stay. Every change is in the audit trail with who, when, and the value before and after (assets rule 9).
10. **Allowed values.** A percentage target is from 1 to 100. Every other target is above zero. Hum refuses any other value and says why.
11. **A change applies to every live period shown. Dated snapshots retain captured values and targets under current access.** Hum keeps one current target for each number. From the moment a new target is saved, Hum judges every number against it, past ranges included, and draws a chart's target line from it. A downtime or cost target is scaled from the new value for every range, and on a downtime or cost chart the line sits at the target scaled to the days each bar covers inside the range on screen. The audit trail holds what the target was before. Judging each past period against the target of its day is not in V1. (Approved by Ife, 2026-12-11.)
12. **Who sees a target.** Everyone who can see a number sees its target and its state. Cost is the exception. The cost target is judged against cost with labour in it, so only people who may see labour cost see the cost target and its state (Labour and other cost rule 7). Everyone else sees cost "excluding labour" with no target and no state, so the state never reveals labour cost. (Approved by Ife, 2026-12-11.)
13. **Where a target shows.** Wherever a Reports dashboard or Home shows one of the rule 2 numbers as a headline, and the number covers the whole site (rule 18), the target sits beside it in words with its direction, for example "target at least 95%". For downtime and cost the screen shows the scaled target and the days it covers, for example "target at most 42.9 hours for these 30 days". The on-screen definition of the number states the target as the Admin entered it, for example "at most 10 hours a week". The CSV and PDF exports of those dashboards carry the target as entered and the state, and for downtime and cost the scaled target too. Web and phone show the same target and the same state for the same number. Apply the same rules on Home and eligible saved custom reports. Personal reference lines are never official targets.
14. **Several sites.** Each site has its own targets. A roll-up across sites shows each site against its own target. A number added up across sites has no target.
15. **Names on screen.** MTTR shows as "Time to repair" and MTBF as "Time between stops". The on-screen definition of each gives the abbreviation. (Product lead's call, 2026-12-11.)
16. **Plans.** Targets come with Home and Reports in every plan and on self-host. Nothing in this section is Enterprise-only. (Approved by Ife, 2026-12-11.)
17. **Not in V1:** company-wide targets; targets for one asset, line, crew or work type (rule 18); warning bands; targets that change by date or season; notifications or automation rules that fire when a number goes off target; targets that AI or an industry benchmark suggests.
18. **A number for part of the site shows no target.** A target belongs to the whole site's number. A number that covers less than the whole site shows no target and no state. That means every rule 2 number on a Reports view filtered by anything other than the date range or the site, for example to one line, asset, crew or work type. It also means a number shown for one part of the site on an unfiltered view, for example a row for one line. Rules 3 to 13 describe the whole-site number, and this rule wins for a number that covers part of the site. (Ife's pick of 2026-12-11: "No target". Targets for a line or an asset can come later if customers ask.)
   - **On screen.** The number shows its value. Where the target would sit, the screen says "Targets apply to the whole site", whether or not the site has a target. Someone who would see no target on the whole-site number (rule 12) sees no such words.
   - **Never good or bad.** The number shows none of the rule 5 states. It never turns amber or green from a target, it is never lifted, and it never leads. Rule 8 leaves it out when it picks the number that leads.
   - **Nothing to work out.** When Hum cannot work the number out, the screen says why in the value's place, for example "No PM cycles fell due". It still shows no target and no state.
   - **Chart, definition and exports.** Its chart draws no target line. Its on-screen definition says how the number is worked out and leaves the target out. The CSV and PDF exports carry its value with no target, no scaled target and no state.
   - **Not a filter.** Changing the date range is not a filter (rule 3), and neither is choosing a site (rule 14).

## Launch 2 additions

Added on 2026-12-07 (Atlas gap, decision 12). Built after Launch 1; the defaults are the product lead's calls.

### Interface languages

1. Every screen, notification, email, label and PDF shows in the person's chosen language; a site sets the default. Launch 2 ships English and Spanish, complete and checked by a native speaker. Other languages follow when a translation is contributed and checked the same way.
2. Records stay as written. Hum translates no names, notes or comments by itself; a person can ask AI to show a note in their language, marked as AI, with the original one tap away.
3. Dates, numbers and units follow the person's language and region; stored values don't change. Voice close-out still fills fields in the site's language (AI rule 9).
4. **Ready from Launch 1.** All user-facing text lives in translation files, and the gate fails a change that adds text outside them, so Launch 2 is translation, not rework. Words Hum writes into records itself (for example the reason "Late offline entry", or starter list entries) are stored as keys and shown in the reader's language; words people type are stored as typed. A starter list entry (hold reasons, problem, cause and remedy) shows translated until an Admin edits its name, then as typed. The retrofit ticket also moves words Hum already stored as plain text into keys.

### Custom fields

1. A company-level Manager or Admin adds fields to work orders (per work type), requests, parts, locations, vendors, purchase orders and PMs. They have the same kinds and rules as asset type fields (Foundation rule 12): removing a field keeps saved values, and a field's kind is fixed once any record has a value.
2. A field can be required per work type; a blank required field holds Complete, like a required close-out field.
3. Request fields show on the QR request form after the description; a requester can skip any that isn't required.
4. A PM's fields copy to each work order it creates.
5. Custom fields sync and clash by field like any other field, and appear in lists, filters, reports, exports, imports, the API, webhooks and automation rule conditions.

### Work order links

A Planner or Supervisor links two work orders at the same site as duplicate of, holds up or waits on, or related to ("blocked" stays out of the product, `DESIGN.md`). Marking a duplicate offers to cancel it with the reason "Duplicate of" and the other work order's code. A "waits on" link shows as a warning on the planner's week and never stops a status move. Follow-up links (WO rule 13) stay as they are.

### Extra scan codes

An asset, location or part can carry extra scan codes: a barcode already printed on it, or an NFC tag's ID. Scanning any of them opens the record, as its QR label does. A code is unique within the site; adding one that is taken is refused and names the record that has it. On a phone without NFC, only the camera scans. An iPhone reads a tag's ID only for the tag types Apple supports; the asset page says when a tag can't be read on iPhone.

### Connectors and LDAP

- Zapier and n8n apps, built on the webhooks and API, so people who don't write code can connect Hum to other tools.
- LDAP and Active Directory sign-in for self-hosters, beside single sign-on and under the same rules.

## Import, export and restore rules

Decided with Ife on 2026-12-02 from the import proof's findings ("Apply them"). Rule 3 as it now reads and rules 9 to 32 were decided by Ife on 2026-12-24 (M6 decision map, #1419).

1. **Good rows go in, bad rows are reported.** A file with some invalid rows imports the valid ones and lists every invalid row with its reason in the error report. A row that depends on an errored row errors too. Reconciliation is by record, not by file line: several lines that describe one purchase order count as one.
2. **Undo** removes everything a batch created, as long as nothing made since depends on it. If something does, undo is blocked and shows what depends on it. Undo never hard-deletes a Retired asset or a Cancelled work order, nor any record from the same batch that one of them links to (its parent, its location, the asset a work order belongs to). Those stay, marked as undone and hidden from everyday lists, so no kept record is left with a broken link.
3. **Importing again refreshes what nobody changed.** A record already imported is matched by its ID in the source system (rule 14). If nobody has changed it in Hum since, it is updated from the newer file. If someone has, it is skipped whole and listed with what differs. It is never duplicated. A record that was undone and kept is brought back by a re-import, not skipped. Rules 14 to 18 say the rest. (Ife, 2026-12-24. This replaces the skip-only rule of 2026-12-02, which the proof under `proofs/import/` implements and keeps.)
4. **Unclear parents are errors.** When a parent is given by name and two assets have that name, the row errors for a person to fix. It is never imported unlinked.
5. **Imported PMs start Switched off for review.** Someone with the PM build role switches each on, so no work orders fire on day one.
6. **Imported history is history.** Work orders already closed in the old system come in as Closed and marked imported, without today's required close-out fields. Open work comes in too: the old system's status words are mapped in the review (rule 12), and open work lands as To plan or Planned, never In progress, so no clock runs that nobody started. An import asks nobody for approval (Approval rule 4). (Open work: settled when M6 was cut into tickets, 2026-12-24.)
7. **Opening stock** is booked as an opening balance at the imported cost, so the cost books balance from the first day. Hold rows with a blank cost for correction and report why. An explicit zero is valid at zero opening value. Import other valid rows at their stated costs.
8. **Restore** only into a clean install; a non-empty one is refused. The audit trail is restored as it was, with one added entry recording the restore. Photos and recordings are in the export with checksums, and a recording an admin deleted is restored as deleted.
   - **Phones after a restore.** (Product lead's call, from the builder's finding on #142.) Every restore, through Hum or from a whole-database backup, gives the server a new sync identity, so phones re-download instead of skipping records; the backup and restore steps must include this. A restore returns Hum to the point of the export: phones resend changes the server never confirmed, but changes confirmed after that point are not recovered. The restore screen says so before it starts. After a restore, each change a phone sends is checked against the restored value: where they differ, it is a conflict for a person to settle (work order rule 19), never a silent overwrite. A change whose confirmation the phone never received is sent again; Hum applies it once.

**Importing from any system (M6)**

9. **Any system, CSV or Excel.** The importer accepts CSV and Excel files in any layout, from any CMMS or from a plant's own spreadsheets. No layout is named after a vendor in M6: there are no vendor presets, and nobody opens an account with a vendor to make one. A preset can be added later when a customer brings a real export; that is Ife's call then. Pulling data straight from another vendor's API, PDFs and photos of paper logs are not in M6.
10. **One guided import.** An Admin drops in all their files at once, on the web, for one site (the product lead's call: one import fills one site). Several files of one kind are accepted, because other systems cap an export (MaintainX at 200 work orders a file, UpKeep at 500). Hum works out what each file holds and the order to load them, shows one preview, and imports one batch that can be undone. One mixed spreadsheet is accepted too: Hum proposes how it splits into record types. When the same record is in two files of one import, identical rows count as one record and rows that differ are both errors (rule 1).
11. **Column mapping.** The Admin matches each column to a Hum field, with Hum's suggestion filled in (rule 23). A mapping can be saved and reused on the next file with the same layout. A saved mapping stays inside the company; nothing is sent back to us or shared with other customers.
12. **Messy values are expected.** Dates in mixed formats, the old system's words for status, priority and work type, and several values in one cell are mapped in the review. The Admin confirms each mapping once and it applies to every matching row. Nothing is guessed in silently. A value nobody placed is an error for that row (rule 1). The Admin can also leave matching rows out on purpose; they are counted (rule 13).
13. **One preview before anything is saved.** It shows counts for new, refreshed, matched with nothing to change, skipped because edited in Hum, left out on purpose, not in this file, and errors. Each count opens its list. Counts reconcile to the files, record by record (rule 1): new, refreshed, nothing to change, skipped, left out and errors add up to the records in the files.

**Importing again**

14. **Matching.** A row is matched to an earlier record by the old system's own ID. Where the files carry no IDs, the Admin picks the identifying column at the first import and Hum saves it with the mapping. A row that matches two records is an error. A file with no identifying column cannot be imported a second time: Hum refuses it and says why.
15. **What counts as changed in Hum.** The test is per record, not per field. A record counts as changed when anyone edited its own details in Hum since the import: a person, an accepted proposal, an agent or integration writing directly, or an automation rule. (The decision named people; counting the others is the product lead's call, so that a refresh never overwrites work done in Hum.) New work orders, comments and stock movements around it do not count. A PM someone switched on counts as changed. A refresh never changes a stock quantity or cost, never switches a PM on or off, and never deletes: a record missing from the newer file is listed as "not in this file" and left alone.
16. **Undo of a refresh.** Batches undo newest first. Refreshed records return to the values they had before; records the batch created are removed under rule 2. A record changed in Hum after the refresh (rule 15) is left alone and listed.
17. **Phones and quiet.** An unsent phone edit to a refreshed record goes to the Conflict Inbox (WO rule 19); nothing is overwritten silently. Imports, refreshes and their undo are quiet (Event rules 5). The audit trail records each with the person and the batch.
18. **Model first.** Refresh and undo are built first as a small tested model, as the scheduler and the cost ledger were (Build order step 1), before any production code. Where the model shows a rule is wrong, the rule is changed with Ife, not worked around.

**People and attachments**

19. **Where people come from.** From a people file, or from names and emails in other files' columns, such as assigned to and completed by. The preview lists them for the Admin to confirm. A person with no email comes in as a name only, so history shows who did the work; they cannot be invited until an Admin adds an email. The same spelling is one person; near spellings stay separate unless the Admin merges them in the preview. People are matched by exact email or spelling, never by AI. A row with the email of someone already in Hum links to that person and changes nothing about them (Foundation rules: one email, one person).
20. **Imported people are Not invited.** They have no access, no role and no invitation, and do not count toward working users, until an Admin invites them. Their names show on imported history. They are not offered as assignees. Their labour rates come across and follow labour-cost visibility ("Labour and other cost rules"). The Admin invites one person or many at once and picks the site and role for the selection; each gets the normal invite link and first sign-in (Foundation rule 1). On the People list their status is Not invited, beside Invited.
21. **Undo and people.** Undoing the batch keeps anyone since invited or signed in, and lists them. A person still Not invited is removed, unless something outside the batch depends on them.
22. **Attachments** (photos and documents) come across when the customer can supply the files beside the export: a folder or a zip, matched to records by a file-name column. Anything unmatched or not carried is listed in the report.

**AI in the import**

23. **Hum does the first pass; a person decides.** With AI on, Hum reads the files and proposes the whole import: which system the files look like they came from, where it can tell (a hint for reading the columns, not a vendor preset; rule 9), what each file holds, where each column and value goes, fixes in bulk for the person to pick from, which starter asset type each asset fits and the hierarchy its names suggest, and PM schedules as drafts that still arrive Switched off (rule 5). After the import it writes a summary. Each of these is a proposal (AI rule 1). The review sorts them into three groups: Hum is sure, Needs a look, and Can't place. Ask Hum sits beside the review and answers with links to rows. A person confirms a decision once and it applies to every matching row. For asset types, AI proposes matching rules from the sample (for example, a name containing "pump"), Hum applies each rule to every row itself, and a person confirms each rule once; the rows beyond the sample are not sent. The audit trail records each decision as accepted, edited or rejected, with the person and the row count.
24. **What the AI provider is sent:** column headers, up to 20 sample rows per file and up to 50 distinct values per choice column, with names, emails, phone numbers and labour rates masked first. Free-text columns (descriptions, notes, comments) and any column Hum cannot classify send their header only. The screen states what is sent. A local model on self-host gets every AI feature of the import and sends nothing out (AI rule 8). The two numbers are proposals, to be tested. In M6, Ask Hum on the review sends no more than this rule allows, also while it answers a question about rows.
25. **Safety content.** A column that looks like steps, checklists or procedures gets no AI proposal. A person maps it and it comes in word for word (AI rule 5).
26. **How sure is sure.** Hum sets the line between the three groups from our test files. There is no customer setting in M6, and the line is rechecked on every model change. The bar to ship: on invented messy files, what is marked Hum is sure is right at least 98% of the time, measured per AI job, together with how much lands there. The target for how much lands there is set after the first test run. Two hard checks must pass every time: no masked value is sent, and no safety text is altered. A model we have not tested never shows Hum is sure. (The 98% is the product lead's proposal, to be tested. Limits on file size and AI cost per import wait for measured numbers.)
27. **The import never depends on AI.** Proposals are made before the import, so a provider that is down stops nothing: the screen says so and the person continues by hand or waits. With AI off the whole import works by hand, saved mappings still work, and Ask Hum is hidden (AI rule 11). When AI was wrong, the person fixes the records by hand, or undoes the batch and imports again with a corrected mapping; the audit trail shows what Hum proposed and who confirmed it.
28. **Tested on** the sample files Atlas CMMS publishes, and on invented files that use the column names MaintainX and UpKeep publish, with the messy cases of rule 12. No real plant's data (Testing Decisions).

**Full export and restore**

29. **The package.** A full export is an open, documented package: one exact machine-readable file per record type, used for restore; a CSV copy that opens in Excel for each record type the importer accepts; photos, documents and recordings; and an "about" file with the Hum version, the date, a count per record type and the checksum list. Records point at each other by Hum's own IDs. The package holds everything, including the audit trail, people, settings, automation rules, approval rules, saved mappings, and import batches as history. It never holds keys, secrets, passwords or sign-in sessions.
30. **Who and how.** An Admin makes a full export on self-host; on the cloud the owner does (`specs/hum-cloud.md`). It is built in the background. When it is ready there is a link in Hum, emailed too where mail is set up. The download is kept 7 days, only an Admin (the owner on the cloud) may download it, and making one is in the audit trail.
31. **Restoring a package.** A clean install offers "Start fresh or restore from an export" at first run. A failed checksum or a missing file refuses the whole restore before anything changes and names the file. An export from an older Hum is accepted; one from a newer Hum is refused. After a restore, webhooks, automation rules, the records of agent and integration keys, and invitations come back switched off, for an Admin to switch on. The package holds no secrets (rule 29), so each key and each webhook signing secret is issued anew when it is switched back on. Undo of an import made before the export is not offered after a restore. Rule 8 still governs.
32. **Self-host proof (#1163).** Agents build an invented plant, export it, restore it into a clean install on disposable volumes, and compare record by record, photos included. The separate check on a clean machine stays a pre-launch check.

## API and MCP rules

Decided by Ife on 2026-12-24 (M6 decision map, #1419). AI rule 7 stays as written; these rules add to it. Keys, reads, proposals, direct-write grants and a small MCP server shipped in earlier milestones. M6 makes them complete and documented.

1. **One kind of key.** An agent (an outside AI program) and an integration (an outside program that is not AI) use the same kind of API key and follow the same rules: the key acts as a named user or service account with a role, can do no more than that role, and its changes are proposals unless an Admin has granted it direct writes (AI rule 7). Direct-write grants stay as they are today: per agent or integration, per site and per kind of change, whichever of its keys it uses. (The decision's words were per key; grants are kept per agent today, and the decision was to leave them as they are.)
2. **What a key may do in M6.** Read every record type its role may see, including purchasing and reports. M6 adds four kinds of write to what keys can already do: meter readings, work order comments, work order status moves, and new requests. What earlier milestones shipped stays as it is: proposals, and direct writes where an Admin granted them (AI rule 7). Each of the four is a proposal unless an Admin granted that agent or integration that kind of change as a direct write at the site (rule 1). Each is its own new kind of change to grant. No grant given before M6 covers any of them: a grant to plan work orders, for one, covers no status move. The comment grant narrows one lock. Before M6, "Comment on a record and mention people" could never be granted to an agent (#551, recorded in `DESIGN.md`). From M6 a comment on a work order is the one exception (Comments rule 10). Commenting on any other record and posting a message to a requester stay with people, grant or no grant. `DESIGN.md` and the list of grants are brought into line by the M6 tickets that build this (the product lead's call). A comment or a request written under a grant is marked as made by that agent or integration (AI rules 4 and 7; Comments rule 10). An agent's work order title or description still always waits for a person (Ife's decision of 2026-12-08, recorded in `DESIGN.md`): a comment is not the work order's instruction, and a request's words become a work order's only when a person approves it at triage (the product lead's reading). A new work order from a key is always a proposal, whatever its grants, because a person picks its urgency (WO rule 6). Every rule that binds a person in that role binds the key too, approval rules included. Purchasing decisions, stock movements, people and roles, safety content and deleting anything stay with people. Reads for every record type are built first, then the four new writes.
3. **The promise.** The API is version 1. We add to it at any time. We remove or change something only with 90 days' notice and an entry in a public changelog. Event names and webhook delivery formats are under the same promise.
4. **Limits.** Each key has a rate limit; past it Hum answers "slow down, try again in N seconds". Lists come in pages of 100 by default and 500 at most. (The numbers are proposals, to be tested.)
5. **Errors and repeats.** Every error has one shape: a plain message and a stable code. A write carries the caller's own request ID, and sending it again never makes a second change.
6. **Docs** are generated from the code and served by every install for its own version. Publishing them on the Hum site waits for Ife, as any public posting does.
7. **MCP.** The MCP server may do exactly what the API may, with the same keys, roles, proposals and grants. It grows with the API.
8. **Plans.** The API, the MCP server and webhooks are free on self-host and in the Standard cloud plan ("Free and paid").

## Webhook rules

Decided by Ife on 2026-12-24 (M6 decision map, #1419).

1. **Setup.** An Admin sets up webhooks per site, on the web: an address and the events it wants from the event list ("Event rules"). A "Send test event" button tries it. Only an Admin can create, change or remove a webhook.
2. **Runs as a service account.** Each webhook runs as a service account with a role and sends only what that role may see. A change to the role applies from the next send.
3. **What is sent.** A webhook delivery carries the event (Event rules 3) with the full record, as far as the role may see it. Each delivery states its type and version (API and MCP rule 3), carries one delivery ID that stays the same across retries so a receiver can drop repeats, and carries the event's own time. Hum makes no promise of order.
4. **Signing.** Deliveries are signed as the Standard Webhooks specification says. The secret is shown once. When an Admin rotates it, the old and the new secret both work for 24 hours.
5. **Retries.** A failed delivery is tried again about 10 times over 3 days. Then the webhook is switched off and the site's Admins are told, by email where mail is set up.
6. **Webhook delivery log.** The site's Admins can read every webhook delivery and its result for 30 days, and send any of them again by hand. It is a separate log from the notification delivery log (Notifications rule 11) and, like it, is outside the audit and keep-forever rules. Creating, changing or removing a webhook is in the audit trail.
7. **Addresses.** Only secure addresses (https) with a valid certificate. Cloud-internal addresses, such as a cloud machine's metadata address, are always refused, on the cloud and on self-host. On the cloud, private addresses are always refused too. On self-host, private addresses are off by default; an Admin can allow them for a site (per site is the product lead's call), and may then also allow plain http inside the plant.
8. **Paused, switched off or read-only.** A webhook that is paused, or switched off after failures (rule 5) or by a restore (rule 9), sends nothing. Neither does a workspace that is read-only (`specs/hum-cloud.md`). The events it would have sent are listed as skipped in the webhook delivery log and can be sent by hand for 30 days. A test event (rule 1) can still be sent while a webhook is switched off after failures, so that a repair can be checked. (Listing them while a webhook is switched off: approved by Ife, 2026-12-24.)
9. **After a restore** webhooks come back switched off (Import, export and restore rule 31). Events skipped since the restore can be sent once the webhook is on again with its new signing secret.

## AI rules

Decided with Ife on 2026-12-02 (map ticket on AI behaviours and approval rules). Terms are defined in `GLOSSARY.md`.

1. **AI reads, drafts and suggests. It never acts alone.** It can answer questions, pre-fill forms, draft PMs, draft weeks and suggest purchase requests. It never changes a schedule, stock, an order, a status or a record by itself. Every AI change is a proposal that a person confirms. The only exception is an outside agent that an admin has granted direct writes (rule 7).
2. **Who can confirm.** A person can confirm an AI proposal only if their role could make the same change by hand. If an approval rule applies to that change, it still applies. (Product lead's call, following from rule 1.)
3. **Sources.** Every answer links the records, manual pages or readings it used, and every proposal says why. When Hum cannot find support, it says so instead of guessing.
4. **AI-written text is marked as AI** until a person confirms it.
5. **Safety content.** AI can find and show the company's approved lockout or safety procedure, word for word with its source. It never drafts, shortens or changes a safety step, and never meets a permit or lockout readiness check. A person does.
6. **Record.** Every AI proposal that was accepted, edited or rejected is in the audit trail with the person who decided. Records show which fields AI drafted. Managers can see how often AI drafts are accepted unchanged.
7. **Outside agents** connect through the API or MCP server as a named user or service account with a role. An agent can read whatever that role can. By default its changes are proposals that a person confirms, the same as Hum's own AI. An admin can grant a named agent direct writes, per agent and per kind of change; the grant is recorded in the audit trail with the admin's name. With a grant, the agent is still limited to its role, approval rules still apply, and it can never write safety content or meet a permit or lockout check (rule 5). An admin can also make an agent read-only. Every agent action is marked in the audit trail as done by an agent. (Review fix, decided by Ife on 2026-12-02: proposals by default, direct writes only by admin grant.) When an Admin ends the access of the person an agent acts for, every key of that agent is refused from its next call, through the API and MCP, reads and writes, with a plain reason, and no new key can be issued. Restoring the person turns the same keys back on; a revoked key stays revoked. Service accounts and other people's agents are unaffected, and the agent's waiting proposals can still be decided. (Decided by Ife on 2026-12-13, #1008.)
8. **Data.** Customer data is never used to train models, ours or a provider's. An admin can see which AI provider is used and what kinds of data are sent to it, and can switch AI off per site or per feature. On self-host, AI can point to a local model so nothing leaves the building.
9. **Voice and language.** A technician can speak or type in their own language. Hum fills the fields in the site's language and keeps the original transcript on the record. The recording is kept for a time set per site (default 90 days, the product lead's proposal; a site can choose to keep it for good or delete it once the draft is confirmed). The speaker, and Supervisors, Managers and Admins at that site, can play it; other roles see the transcript only. An admin can delete a recording; the delete is in the audit trail. Recordings are part of the full export. (Review fix.)
10. **Corrections.** A person fixes a bad draft by editing the field; there is no separate feedback step. Hum uses that site's own corrections and history as context for later drafts at that site. Nothing crosses to other customers.
11. **Every feature works fully with AI off.**
12. **AI in the import** is set out in Import, export and restore rules 23 to 27. (Ife, 2026-12-24.)
13. **The approver's brief.** With AI on, the approver's screen (Approval rule 10) opens with a short brief: what the work is, why it is asked for, and what similar work took and cost before, marked as AI with links to its sources. It proposes nothing and decides nothing. With AI off the same facts are on the screen without the brief. (Ife, 2026-12-24.)
14. **Similar past fixes.** (Added by Ife on 2026-12-24; the detail is the product lead's proposal.) When a person opens a work order, on the web or the phone, Hum shows up to three earlier work orders that are Complete or Closed, found by plain matching: first on the same asset, then on assets of the same asset type at the same site, with the same work type first and the newest first. Each shows the problem, cause and remedy, the parts used, the time it took and the date, and links to the record. Imported history counts. A person sees only records their role may see, and labour cost follows its visibility. With AI on, one or two lines on top sum them up, for example "worn belt the last three times; the fix took about 40 minutes", marked as AI with its sources (rules 3 and 4). It changes nothing on the work order. With AI off the same list shows, without the summary. With no signal the phone shows what it already holds: the earlier work on that asset that synced with the work order, and a summary only if one was fetched while online, shown with when. When nothing similar exists, Hum says so and never guesses. The approver's screen uses the same lookup (Approval rule 10).
15. **Guided first week.** (Added by Ife on 2026-12-24; the detail is the product lead's proposal.) After first run, the first Admin sees a short list, "Your first week", on the web and the phone: bring your data in, or add your first assets by hand; print QR labels for them, so anyone can scan one to report a problem; invite your people; review and switch on your first PMs; close the first work order from a phone; and look at the first report. A step is done when the real thing has happened in Hum, not when someone ticks it. Each step opens the screen where it is done and can be skipped. The list sends no notifications and no email, leaves once every step is done or the Admin dismisses it, and can be opened again later. With AI on, Hum suggests the next step from what is in the data, for example "12 imported PMs are still switched off, three of them on critical assets", with links, and Ask Hum sits beside it. A suggestion is not a proposal to confirm: it links to the screen where the step is done, and nothing happens until a person acts there. With AI off the same list shows with its counts and no suggestions. The list covers the organisation's first site. After a restore (Import, export and restore rule 31) the list is not shown as new: it comes back as it stood in the export, whether done, dismissed or part done.
16. **No AI** in webhooks, the API docs or the full export in M6.

## Free and paid

**The hosted cloud launches with a free trial that leads to a paid plan** (Ife, 2026-12-09, decision 13). This replaces "at launch the cloud is free" (2026-12-06). There is no permanent free cloud plan: free means self-hosting.

**Price goal.** Hum is priced below the cheapest plan that does the crew's full job: the whole request-to-close workflow, offline and on the phone, with preventive maintenance and parts. It does not promise to undercut every competitor's cheapest plan. A work-order-only free plan or a flat $39 workspace can cost less.

**Hosted trial and pilot price** (Ife, 2026-12-09). These hold for the hosted pilot of 8–10 sites; public pricing is set from its results.

- **Trial.** 30 days, no card. The price shows before sign-up. The 30 days start when the workspace is ready, not at sign-up.
- **Standard pilot price.** $59 per site per month for up to 10 working users (rule 7 says who counts). One band; the band sizes in rule 7 are set after the pilot.
- **An 11th working user.** During the pilot, the site talks to us and we agree terms case by case. No automatic block, no automatic charge.
- **Day 30 without payment.** The workspace turns read-only for 14 days. Everyone can still read it and export what they could before (site access and the labour-cost rule still apply). After the 14 days, the workspace and its data are deleted, only after a written warning to the owner. Paying at any point before deletion restores the same workspace as it was.
- **Phone work at expiry.** During the 14 read-only days, Hum still accepts changes that phones made before the trial ended and had not yet synced, so no closeout is lost: changes to existing work, and work orders or requests the phone created before expiry by its own clock. Anything a phone creates after expiry is refused with a clear message. Nobody can start new work (Ife, 2026-12-09, `specs/hum-cloud.md` scope item 13).
- **Basic view across paid sites.** A Standard account with two or more paid sites sees open and overdue work by site on one screen. Roll-up reports, site groups, scheduled reports and comparisons across sites stay in Enterprise, or in a later add-on if the pilot shows people will pay for them alone.

**Acceptance criteria for the hosted pilot.** Each is checked by the product lead before any site enrolls.

1. A new owner can sign up, see the $59 price first, and get a ready workspace without help from us; the trial clock starts only then.
2. One customer's records can never be read, changed or exported by another customer, through any screen, report, export, the API, AI or agents.
3. A hosted workspace can be backed up and restored to how it was, and the restore has been run once for real.
4. On day 30 an unpaid workspace turns read-only; paying restores it as it was; deletion happens only after 14 days and a written warning.
5. During the read-only days, a phone that closed a work order offline before expiry syncs it, and the closeout appears on the web, also when the phone created that work order offline before expiry. A work order a phone created after expiry, by its own clock, is refused with a clear message.
6. An owner can export the whole workspace and restore it on a self-hosted Hum.
7. A Standard account with two paid sites sees open and overdue work for both on one screen; it does not get Enterprise roll-up reports or site groups.

**Plans.** The free and paid split was decided with Ife on 2026-12-02 (map ticket on the free and paid split). It replaces the earlier idea of an open core with separately licensed enterprise files.

1. **Every feature is free to self-host.** All code is open source. Nothing is held back from a self-hosted install, at any number of users or sites.
2. **One licence: AGPL for all code.** There are no separately licensed enterprise files.
3. **Contributor agreement.** Outside contributors sign an agreement that lets the company relicense their contribution, so a later licence change or paid edition stays possible.
4. **We charge for the hosted cloud.** Two plans only: Standard and Enterprise.
5. **Standard** is the whole product apart from the four Enterprise items.
6. **Enterprise** adds, on the cloud: single sign-on and user provisioning; SAP and other big-ERP connectors, which are built after V1 and join the plan as they ship; company-wide control (roll-up reports across sites, site groups, multi-step approval chains once they are built, policies pushed to every site); and custom roles. A Standard account still gets the basic view across its paid sites (above). A Standard site still has its own reports, simple approval rules, the nine built-in roles, ERPNext, the sensor feed, the API, webhooks and agent access. Three of these items are defined here (review fix):
   - **User provisioning:** people and their site roles are created, changed and removed automatically from the company's identity system (the SCIM standard). Removing a person there ends their Hum access.
   - **Multi-step approval chains:** an approval rule with two or more approvers in order, each with their own limit. Standard has single-step approval rules. Chains are not in Launch 1: Ife moved them out on 2026-12-24, to be considered after it ("Approval rules").
   - **Policies pushed to every site:** settings a company-level admin sets once and locks so a site cannot change them: required close-out fields, hold reasons, approval rules, the priority table, AI settings and how long recordings are kept.
7. **Cloud price is per site, in bands by headcount.** The band counts people who do the work at that site: technicians, team leads, planners and storekeepers. Requesters, viewers, guests, supervisors, managers and admins never count, and neither does a service account, whatever its role (#552). Whether an agent acting for a person counts is not decided yet. A person on a custom role counts if the role it was copied from counts, or if the role may log time, schedule work or issue parts. A person with a counted role and an uncounted one counts once; a person with a counted role at two sites counts at each. (Review fix.) It is not a per-seat price. The pilot price is one band, $59 for up to 10 (above). Band sizes and amounts beyond the pilot are not set yet.
8. **Cloud AI** is included in both plans with a generous fair-use allowance. Beyond it, AI keeps working on the customer's own key or a top-up.
9. **Paid support for self-hosters comes later.** At launch they get documentation and community help.

Known trade-off, accepted: a self-hoster, or a rival who hosts Hum, gets the Enterprise items for nothing. AGPL makes a rival host publish its changes; it does not stop the hosting.

## Implementation Decisions

Decided by Ife: build fresh; native iOS and Android apps for every role, alongside the web; fully open source and free to self-host, with a paid cloud; AI included on cloud and bring-your-own elsewhere.

Product lead's calls, logged here:
- The data model carries site, sync and audit fields from the first table, so multi-site and offline are not bolted on.
- Offline is designed first, because every field feature depends on it.
- AI reads broadly and proposes; a person confirms every AI change. Outside agents propose by default and write directly only where an admin grants it, within their role. See "AI rules".
- Stack, accepted by Ife on 2026-12-02 from the builder's proposal, as the basis for the offline sync proof: one TypeScript codebase; React for web; Expo React Native for iOS and Android; a Node server; PostgreSQL as the only database; and an offline sync layer we write ourselves. Records that are only ever added (meter readings, parts movements, checklist steps, time logs, photos) cannot conflict. Clashing edits to the same field keep both versions and go to a Conflict Inbox for a person, whoever made them. Late entries (work order rule 18) go to the supervisor review queue, and only there, even when they also clash. Photos and voice notes upload in resumable pieces and are verified. PowerSync Open Edition is the fallback for the read path if the proof shows we need it.
- First connectors, accepted by Ife on 2026-12-02: ERPNext as the first ERP connector and one MQTT feed of running hours as the first machine feed, both chosen because they can be built and tested for free. SAP is the first real-world target after that, because Ife knows plants that run it; the connector interface is designed with SAP's records in mind from the start.
- One event list (product lead's call, 2026-12-07, Atlas gap): notifications, webhooks and automation rules all read the same list of events. Each event is defined once, with who may see it, and each milestone adds its own. The audit trail stays separate and complete. Notifications and their delivery log are outside the audit trail and may be removed after their keep time, so the data model rules in `AGENTS.md` and the schema contract name them as an exempt class (the builder adds this with the first notifications ticket).
- Design bar, set by Ife on 2026-12-02: be ambitious. "Go for 10x better design than the competition. Go for 100x better ux and ui. We need professional grade beauty and polish."

## Build order (sequence, not scope)

0. **Design teardown and prototype** (see below). Before any production code.
1. **Risk proofs (all four passed and were independently verified on 2026-12-02; code under `proofs/`):** lossless offline sync, PM scheduling correctness, import with reconciliation. Added on 2026-12-02 as the condition of approval: the PM proof builds the scheduler as a small tested model, and a fourth small proof builds the parts cost ledger the same way. They pass when every due cycle has exactly one outcome, no due point is ever created behind the current date or reading, and purchases equal stock value plus charges plus variance. Where a model shows a rule is wrong, the rule is changed with Ife, not worked around.
2. **Foundation:** sites, people, roles, asset hierarchy, QR, audit trail.
3. **Work:** requests, work orders, field app close-out, checklists; notifications (inbox and push), comments, labour and other cost (Atlas gaps). From 2026-12-07 all new user-facing text goes in translation files; one ticket moves existing text into them before Launch 1.
4. **PM:** calendar and meter schedules, compliance.
4b. **Self-host packaging and Hum Cloud** (`specs/hum-cloud.md`; Ife, 2026-12-09): the production install package, with the Self-host acceptance row (a clean install from the docs in under 30 minutes, with backup, upgrade and restore), and the cloud around it for the hosted pilot. Public opening waits for Launch 1 and the pre-launch gates.
5. **Parts and purchasing.**
6. **Reports, custom reports, AI questions.**
7. **Import from any system, full export and restore with the self-host proof, API and MCP, webhooks, approval rules, automation rules.** Released in that order (M6; Ife, 2026-12-24). The M6 build starts on Ife's go, after the new app layout (Layout B on the M6 decision map, #1419) lands, so the new screens are built once in the new look. Two AI moments ship with it: similar past fixes and the guided first week (AI rules 14 and 15). Slack and Teams are Launch 2.
8. **Single sign-on, ERP connector and sensor feed (approval rules moved to step 7 on 2026-12-24; self-host packaging moved to step 4b), plus the Launch 2 additions: languages, custom fields, work order links, extra scan codes, Zapier and n8n apps, and LDAP (Launch 2).**

AI and design run through every step, not as a step of their own.

## Prototype plan with the design lead

1. **Teardown.** Screen-by-screen review of MaintainX, UpKeep, Limble and Atlas for the six roles, from public sources and screen libraries. Output: what each does badly and well, per flow.
2. **Design language.** One direction for web and mobile: type, colour, density, motion, and how sync state and AI suggestions look.
3. **Five flows as clickable prototypes, each on phone and web:** request by QR; technician day and close-out; planner's week; asset page; parts and purchase. Plus the manager's phone home screen.
4. **Ife reviews** the prototypes before the builder starts step 2 of the build order. The builder runs the three risk proofs in parallel with the design work.

Status on 2026-12-02: the teardown is done. Ife locked the design system ("Quiet Flow") and it is written to `DESIGN.md`. Where `DESIGN.md` and this spec disagree, this spec wins and the design lead corrects `DESIGN.md`. No production screens are approved yet. The three risk proofs have not started; they wait for Ife's go-ahead.

## Testing Decisions

- Test what a person can observe, not how it is built.
- The three risk proofs each have a repeatable test that stays in the suite: the offline conflict run, the PM simulation, the import reconciliation.
- The QA lead checks every row of the acceptance table before anything is called done.
- The break-it phase before Launch 1 includes three side-by-side runs against Atlas CMMS with the same invented data: finish a job offline and reconnect; plan a week with a parts shortage; move a plant's records over from an Atlas export through the CSV importer. (Atlas gap.)
- Refresh and undo of an import have a small tested model that stays in the suite (Import, export and restore rule 18).
- AI in the import is measured on invented messy files before it ships, per AI job, with the two hard checks (Import, export and restore rule 26).
- Sample data is invented. No data from any real employer or plant.

## Success Metrics

- Every acceptance row passes.
- Side by side with MaintainX on the five prototype flows, Ife judges ours better on each.
- Side by side with Atlas CMMS on the same five flows, Ife judges ours better on each, and every Atlas feature in "Evidence" has a Hum equivalent in Launch 1 or Launch 2, or is listed under "Out of Scope" with a reason.
- Zero lost records in the offline test, repeated on each release.

Commercial targets are deferred with distribution.

## Out of Scope

- Our own AI models.
- Marketing, launch, SEO and distribution plans.
- Predictive maintenance from sensor data (beyond readings and threshold triggers).
- Desktop apps.
- Billing customers for service work, floor-plan maps of locations, white-labelling, drawn signatures, and right-to-left interface languages. Atlas has some of these; plant maintenance teams don't need them for V1, and sign-off by name and time covers the signature (WO rule 22). (Decided 2026-12-07.)
- Outreach, interviews, or anything posted publicly by the team. The one planned exception is Ife's own posts of Launch 1 (see "Launch 1 and Launch 2").
- Any real employer's systems, data and vendors, entirely. The one exception: Hum Cloud pilot companies' own data in their own hosted copy (`specs/hum-cloud.md` Exceptions, `AGENTS.md`), never in the repo, tests or staging.

## Pre-launch gates

Nothing below blocks development. Each must be cleared before an app store listing or a launch. The repo itself may be public before these clear (Ife, 2026-12-25). The Hum Cloud domain (`humcmms.com`) may be public and indexed during the hosted pilot before these clear (Ife, 2026-12-09). Invite-only TestFlight external testing and Google Play closed testing for the hosted pilot are not an app store listing (Ife, 2026-12-09, `specs/hum-cloud.md`).

1. **Trademark attorney's clearance and coexistence review of the name Hum.** The name screen of 2026-12-02 rated it high risk. Main conflicts: Hum Industrial (predictive-maintenance software for rail) and the live HUM trademark, registration 5147228 (vehicle diagnostics and maintenance records). Set by Ife on 2026-12-02.
2. **Licence review** of the AGPL licence and the contributor agreement.
3. **The owner's own pre-public checks**, tracked outside this repo.
4. **Privacy review** of keeping people's names and actions in the audit trail for good (Foundation rule 13) against deletion and access requests under data laws in the markets Hum is sold in, finished before the first hosted pilot site joins (Ife, 2026-12-09). It also covers Hum Cloud's email fingerprints, workspace deletion and erasure from backups (`specs/hum-cloud.md`).

## Open Questions

For Ife:
1. **Approve this spec.** Approved 2026-12-02, on the condition of the scheduler and cost ledger proofs. See Status.
2. **Licence.** Settled: AGPL for all code, with a contributor agreement; no enterprise files. See "Free and paid". Needs a licence review before release.
3. **Pricing shape** for cloud. Settled: per site, in bands by headcount, two plans. Band sizes and amounts are still open and can wait until closer to launch.
4. **Repo.** Answered Dec 2: private repo `hum`, opened on Ife's instruction ("open repo privately for now"). Ife confirmed on 2026-12-25 that it can be public.
5. **Name.** Settled: Hum. Subject to the trademark gate under "Pre-launch gates".
6. **Which ERP and which sensor feed** come first. Settled: ERPNext and a running-hours MQTT feed first, SAP next.
7. **Owner's pre-public checks.** Tracked outside this repo (see the product lead). Must be settled before an app store listing or a launch.

For the team:
8. Stack and sync approach. Settled: see Implementation Decisions. To be proven by the offline sync proof.
9. Fair-use allowance for included cloud AI, once usage cost is measured.
10. M6 numbers still to be measured: the Hum is sure bar, the target for how much lands in Hum is sure, and the sample sizes (Import, export and restore rules 24 and 26), the API rate and page limits (API and MCP rule 4; measured 2026-12-26, and the proposal is to keep them: `docs/api-version-1.md`, *Measured limits*), and limits on file size and AI cost per import.
11. Settled when M6 was cut into tickets (the product lead's calls, approved by Ife with the ticket breakdown on 2026-12-24): how open work comes in (Import, export and restore rule 6); imports and approval rules (Approval rule 4); the estimated cost (Approval rule 3); what Ask Hum sends on the import review (Import, export and restore rule 24); asset types from a sample (rule 23); the two extra preview counts (rule 13); the same record in two files (rule 10); attachments (rule 22); and direct-write grants for the four new API writes (API and MCP rule 2). Six points were added afterwards, when the tickets were stress-tested, and are the product lead's calls that Ife can overturn: the estimated-cost suggestion leaves labour out (Approval rule 3); each new direct write is its own kind of grant, and a granted comment or request leaves the rule on agent-written work order text standing, while the comment grant narrows the lock on commenting to work orders only (API and MCP rule 2); an approver or backup, also after a reassignment, cannot be a Requester or a Viewer (Approval rule 2); a work order put On hold before any start has not started (Approval rule 5, with the glossary's On hold entry brought into line); and "Your first week" comes back after a restore as it stood in the export (AI rule 15). The import review's shape was settled on 2026-12-24 (#1424): one sheet from the files to the result, with "Confirm all" for the matches Hum is sure of.
12. Put off by Ife on 2026-12-24 until a full V1 works with the cloud running: the experience proof on real phones and side by side, a screen speed target, and adding the licence file. None of them gates the M6 build.
