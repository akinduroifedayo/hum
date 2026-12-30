# Hum Cloud: how we host Hum for customers

**Status:** Locked by Ife, 2026-12-09 ("Locked"). It folds in his eight picks on the first draft (same day, "Build it earlier"), his answers to the 25 grill questions and his follow-up answers the same evening, and it follows `main` after PR #777 (30-day no-card trial, $59 per site a month, 14 read-only days, a written warning, then deletion). Written by the product lead. No tickets until M3 PM closes.
**Parent spec:** `specs/hum-v1.md` in `akinduroifedayo/hum` (decisions 2, 9, 12, 13 and 14; "Free and paid" and its hosted-pilot checks; Notifications rule 10; the Self-host row; Foundation rule 13; build order steps 4b and 8).
**Code facts** were checked on `main` at `5852822` and `10ab8a7d` (2026-12-09). Each names its file. They were not re-checked after this branch moved onto `3711bc3`.
**Review:** two pstack interrogate rounds on 2026-12-09 (13 findings, then 18 findings plus 21 conflicts with `main` after PR #777). Every finding and conflict is either fixed here or listed under Open Questions.
**Working notes** (team shared folder, not in this repo): `hum-cloud-stack.md` (what we build on, with costs), `hum-cloud-4b-map.md` (build map and proposed tickets) and `hum-cloud-domain.md` (domain setup steps). This spec states what must be true; those notes say how.

## What this changes in other docs

- **`hum-v1.md`** (in this branch): decision 14 added; step 4b added with the Self-host acceptance row; step 8 says self-host packaging moved to 4b; Foundation rule 13 now reads "kept for good while the workspace exists"; the pre-launch gates say invite-only TestFlight and Google Play testing for the pilot is not an app store listing, and the privacy review (gate 4) is finished before the first hosted pilot site joins.
- **`DESIGN.md` › *Mail service (#413)*** says "Hum provides no default sender". For cloud copies this spec replaces that (decision 2). The design lead also designs the sign-up form, the read-only banner, the trial date in Admin, the "allowance reached" message and the work-by-site screen (scope item 27). All of this comes before the step 4b screen tickets (design-before-build rule). Self-host is unchanged.
- **`DESIGN.md` › *Push from a self-hosted Hum (#414)***: cloud copies never show the push mode cards or the placeholder. That stays true (scope item 8).
- **`AGENTS.md`**: the no-deployment and invented-data rules need the exceptions below (Open Question 1).

## Exceptions to `AGENTS.md` (Ife, 2026-12-09, Q1 and Q14)

1. **Deployment, for Hum Cloud** (standing, not pilot-only). CI builds, tests and publishes one image per release tag. Self-hosters pull the same image. The image stays private until the pre-launch gates clear (`hum-v1.md` Pre-launch gates); the domain may be public before that (Ife, 2026-12-09). The control service's wave tool rolls it out: staging first, then one customer copy at a time. CI stays the only build pipeline.
2. **Real hosting and paid services, for the pilot.** Hum Cloud may run on paid hosting and paid services (Fly.io, Postmark, Stripe, the AI vendor, the Apple and Google developer accounts), even though `AGENTS.md` bans paid services.
3. **Real company data, for the pilot.** Pilot companies enter their own real data under a one-page pilot agreement: what we keep, for how long, where (United States), and that it is a test. Staging and every test still use invented data only.

Exceptions 2 and 3 are pilot exceptions. At public opening, Ife approves an update to `AGENTS.md` and `hum-v1.md` (including its out-of-scope line on real employer data) that makes them normal Hum Cloud operation; until he does, they stay pilot-only.

## Problem Statement

Ife decided Hum is free to self-host with a paid cloud (decision 2). The hosted cloud starts with a 30-day no-card trial, then $59 per site a month, as a pilot for 8 to 10 sites (decision 13 on `main`). Almost all the planning so far is about self-hosting. Ife's worry: "we're focusing too much on the self hosting set up", and he wants what he builds now to be "plug and play" once we choose how Hum Cloud runs.

Nobody had written down what Hum Cloud is: how a company signs up and pays, where its data lives, who sends its emails, how it is backed up, what happens when it stops paying, and what the team must keep true in today's code so none of that needs a rewrite.

## Solution

From a customer's side: a maintenance manager with a pilot code fills in a short sign-up form at `humcmms.com`, sees "$59 per site a month after 30 days, no card" first, confirms their email, and minutes later has their own Hum at `<company>.humcmms.com`, with email, AI and backups already working. Nothing to install. Their team uses Hum on the web and on the phone; during the pilot the phone app comes through invite-only TestFlight and Google Play testing.

If they don't pay by day 30, their Hum turns read-only: everyone can still read and export what they could before. They get a written warning on day 37, and the workspace is deleted on day 44 unless they pay first. Paying at any point before deletion brings back the same workspace.

From the team's side: Hum Cloud runs the same open-source server self-hosters run, with a few services around it: a control service (sign-up, setup, billing state, upgrades), a sending service for email, the push relay, the phone's front door, managed AI, backups and monitoring.

## Evidence

- **The server is already mostly host-neutral.** One Node server (`apps/server`) and one PostgreSQL database. Every setting is read from the environment at start (`apps/server/src/index.ts`, lines 60 to 190; `apps/server/src/ai.ts`, `loadAiConfig`).
- **Files live in the database.** Photos, recordings and documents are stored inside Postgres (`media_part` in `media.ts`; `document_part` in `documents.ts`; flag photos in `equipment_flag_photo`, `flags.ts`). Other modules read or write those pieces directly: `main-photo.ts`, `close-out-draft.ts`, `requests.ts`. The server writes no customer files to its own disk. So a database backup holds every record and file. It does not hold the secret keys that unlock stored passwords (for example `HUM_MAIL_SECRET_KEY`, `index.ts` line 165, used in `mail-dispatch.ts` line 131): those keys are backed up beside the database.
- **AI already knows about the cloud.** The AI settings accept `install: "cloud"` and a Hum-managed provider for the cloud only, with AI on by default there (`ai.ts`, `parseAiConfig`, around line 308). But managed AI is not ready from the cloud setting alone, no own-key or own-agent option shows up, and nothing caps use (interrogate finding 10).
- **Push assumes a relay that doesn't run yet.** A self-hosted server sends pushes through a relay address and key (`HUM_PUSH_RELAY_URL`, `HUM_PUSH_RELAY_KEY`; `push.ts`, `createHttpRelayClient`). The relay's packet rules exist (`push-relay.ts`), but no running relay exists. A cloud server sends no pushes today (`index.ts`, `aiConfig.install === "self_host" ? createPushService(...) : undefined`). A push in flight when the server restarts is lost (`index.ts` line 381, "at most once").
- **Email today is bring-your-own.** Each site's Admin enters their own mail server (`mail-setup.ts`). Queued messages are sent by one sender (`mail-delivery.ts`, `mail-dispatch.ts`). Every queued email is tied to a site's mail settings row (`account-mail.ts` line 31; `mail-delivery.ts` lines 55 and 93; also read in `delivery-log-query.ts` line 104). The settings test email is sent directly, not queued. So a cloud default sender is a real change in the mail modules, and emails sent before any site exists (sign-up confirmation) must come from the control service.
- **One install is one organisation.** First run creates the organisation, first Admin and first site; a second first run is refused (`auth.ts`, `setup`, around line 464). First run takes the Admin's email from whatever the form sends and is open to whoever reaches a new install first (`app.ts` line 1146, `auth.ts` line 494).
- **The phone has one built-in cloud address**, a placeholder today (`apps/mobile/src/auth/hum-cloud.ts`). The phone handles no incoming links and has no Google push file (interrogate finding 5). Its local store and photo queue are named after the server address (finding 6).
- **Label links can fall back to the request's address** when `HUM_PUBLIC_URL` is not set (`app.ts`, line 3449).
- **No production install package exists.** `docker-compose.yml` runs only a development database.
- **Export today** is time sheets and audit only (`app.ts` lines 3156 and 3394). Full export is build step 7.
- **A health check exists** (`health.ts`), but it only asks whether the database answers: it passes on a database an upgrade broke (finding 4).
- **Cost:** estimates only, in the stack notes. Real cost is measured in the first build tickets.

## The key decision: one copy per customer, or one shared copy

| | (1) One copy per customer | (2) One shared copy for everyone |
|---|---|---|
| What it means | Each company gets its own Hum server and database, set up automatically | All companies live in one big Hum, separated by checks in the code |
| Code changes | Small and contained: "one install, one organisation" stays | Deep: every query, access check, sync feed, export, restore and job must separate companies, then be re-proven |
| Data separation | Total | Depends on the code getting every check right |
| Export, restore, delete one customer | Whole-copy operations | New per-company tools |
| Cost | More servers and databases; small while customers are few | Cheaper per customer at large scale |
| Upgrades | Every copy upgraded, in waves | One upgrade |
| Self-host and cloud the same? | Same build and data rules; only settings differ | Adds a multi-company mode self-hosters never run |

**Picked: (1)** (Ife, decision 1). If cost per customer becomes a problem, small customers can share a database server with separate databases, without code changes. Option (2) stays possible through the guardrails.

## User Stories

1. As a maintenance manager with a pilot code, I want to see the price first, sign up with my email and have a working Hum within minutes, so that I can try it without IT or a card.
2. As the person who signed up, I want the same first-run steps self-hosters see, so that setup is familiar and short.
3. As a cloud customer, I want my own web address, so that my team can bookmark it and links in emails open my Hum.
4. As a cloud Admin, I want invites, password resets and notification emails to work from day one, so that I don't need a mail server.
5. As a cloud Admin who prefers our own mail server, I want to set it up the same way a self-hoster does.
6. As a cloud Admin, I want AI on from the start without any key (except import matching, which stays off until a site Admin switches it on; `main` Import rule 23), and to switch it off or use our own key, so that AI works in my first hour and our data rules are respected.
7. As a cloud customer, I want my data backed up and restorable, so that a mistake or outage never loses my records.
8. As a cloud owner, I want to export everything at any time, including after the trial ends, so that I can leave for self-host or anywhere else.
9. As a cloud owner who hasn't paid by day 30, I want my Hum to stay readable and exportable, a clear written warning before anything is deleted, and the same workspace back if I pay.
10. As a cloud customer, I want my data kept apart from every other company's and kept in the United States.
11. As a technician on a cloud customer's team, I want the phone app to find my company from my invite link or my email, and to get pushes with no setup.
12. As a self-hoster, I want pushes through Hum's relay with no record content leaving my server (Notifications rule 10).
13. As the Hum team, I want to know within 15 minutes when a customer's Hum is down, and to see bounced email and failed pushes.
14. As the Hum team, I want to upgrade every copy in safe waves, with a way back if a release fails.
15. As the Hum team, I want the no-card trial protected from repeat and automated sign-ups.
16. As Ife, I want the pilot's hosting to stay under $150 a month, staging included.

## Scope

Built with the self-host install package in build order step 4b, straight after M3 PM (decision 8). Two stages:

- **Pilot** (end of 4b): everything below unless marked otherwise, on web and phone. Checked against the acceptance criteria and all seven of `main`'s hosted-pilot checks before any site enrolls.
- **Public opening:** waits for Launch 1 (the rest of step 7, which holds approval rules since 2026-12-24), its release testing, and the pre-launch gates (Q7). Adds the open public sign-up page, public store listings, and restoring from Hum's own export plus the full in-app export from step 7.

1. **Hosting model:** one copy per customer (decision 1), on Fly.io in Chicago (Q3).
2. **Sign-up (Q24):** a sign-up form at `humcmms.com` that needs a pilot code. It shows "$59 per site a month after 30 days, no card" before anything else. The email is confirmed before a copy is made; setup then starts by itself, with no team step. Only the person who confirmed may complete first run on their copy, and the first Admin's email is the confirmed one. The confirmation email comes from the control service, because no copy exists yet. The open public page (no code) waits for public opening.
3. **Automatic setup:** a confirmed sign-up creates a new database and server, gives it its web address and secrets, and hands the person to first run. Repeating the same sign-up never makes two copies.
4. **Web address and domain (Q12, Q16):** the company types its short name on the sign-up form. Its copy lives at `<short name>.humcmms.com`. A clash gets a number added (`acme-2`). Reserved names (`www`, `mail`, `status` and the rest of the list in the domain notes) are refused. Changing the address later goes through the address-move path, so old links and printed QR labels keep working (Foundation rule 3). `humcmms.com` is the main domain, `hum-cmms.com` redirects to it; both are at Cloudflare with auto-renew. Marketing lives at `humcmms.com` and `www.`, hosted apart from the copies, and is public and indexed by search engines from the pilot on (Ife, 2026-12-09: the domain may be public before the other pre-launch gates); copies are not, and use host-only cookies. Staging has its own separate domain. Trademark is Ife's to handle; this plan doesn't cover it.
5. **Cloud email (decision 2, Q17):** a Hum-run sending service (Postmark) is the default on the cloud, so invites, resets and notifications work with no setup. Mail is sent from `mail.humcmms.com` as "<Site name> via Hum", with SPF, DKIM and a custom Return-Path. Marketing mail goes on its own subdomain and stream. DMARC starts report-only and tightens after about 2 weeks. A site can set up its own mail server, which then wins and keeps its own domain; turning it off returns to Hum Cloud mail. An Admin can switch Hum Cloud mail off, which falls back to copied links as today. Mail already queued goes by the route in force when it is sent. Bounces and complaints stop further Hum Cloud mail to that address (a site's own mail server gives no bounce feedback, so this covers Hum Cloud mail only).
6. **AI included (decision 9, Q11):** cloud copies use the Hum-managed provider, ready from the copy's settings alone. About 200 AI close-out drafts per company per month are included in the trial and the $59 plan; then a clear "allowance reached" message, and AI keeps working on the customer's own key or own agent (`main` rule 8). The 200 is a placeholder until map test P2 measures real cost. The vendor is the one that wins P2, with its no-training terms recorded before the first pilot (AI rule 8). Off, own key and own agent work as on any install.
7. **Finding your company from the phone (Q6):** the phone's built-in cloud address points to a small front door. The phone opens Hum links (universal links on iPhone, app links on Android) for `humcmms.com`. An invite link carries the company's address. Without one, the person types their email; the phone sends only the email to the front door, which emails one link per company that email belongs to. The link only routes the phone to that company's password sign-in; it signs nobody in. The screen always says the same thing, so it never reveals whether an email or company exists. The front door keeps a scrambled fingerprint of each email, never the email, with the key held only by the front door. Copies tell it when a sign-in is added, ended or restored. The privacy review checks it before the first pilot site joins.
8. **Push relay (decision 4):** Hum Cloud runs the relay #414 defines, for self-hosted installs and cloud copies alike. It holds Hum's Apple and Google push keys. Cloud copies send the normal push text through the relay with no sealed path and no placeholder, and their Admins see no push mode cards; the relay accepts plain-text pushes only from authenticated cloud copies. A self-hoster gets a relay key from a form on the relay: one key per install, revocable. The relay limits each install's rate. A push in flight when a copy restarts is retried and delivered once. The relay's code and tests stay in #414 (M2); running it for real, with Hum's Apple and Google keys (#747), comes with 4b.
9. **Backups and restore (Q4, Q18):** each copy's database is backed up automatically with point-in-time recovery, which covers every file because files live in the database. Each copy's secret keys are backed up separately; the master key that unlocks them is a secret on the control service with one copy in Ife's password manager, and nobody else holds it. Restoring one copy never rewinds another copy on the same database server. Every restore:
   - gives the copy a new sync identity, so phones re-download, and phones hold their unsent changes until they have;
   - checks each change a phone then sends against the restored value: where they differ, it is a conflict for a person to settle (work order rule 19), never a silent overwrite; a change whose confirmation the phone never received is sent again and applied once;
   - keeps people removed after the restore point removed;
   - doesn't resend mail that already went out;
   - writes an audit entry;
   - loses changes made after the restore point, and the restore screen says so before it starts.

   Every restore, in the pilot too, follows Import, export and restore rule 8's "Phones after a restore" in `hum-v1.md`. One real restore drill runs before any site enrolls (`main` check 3), then regularly. Restoring from Hum's own export into a clean install comes with step 7.
10. **Upgrades and rollback (Q5, Q14):** the control service's wave tool rolls each release out to staging first, then one copy at a time. After each copy it runs a working check that does real reads, not only `/health`, and stops at the first failure. Every database change must keep working with the previous version, so most rollbacks are a simple version swap. When that isn't enough, rolling back means restoring that copy to the backup point taken just before its upgrade.
11. **Billing and the trial (Q22, `main` decision 13):** Stripe Billing and Stripe Tax. One Stripe customer and subscription per company copy, quantity = paid sites. The 30-day trial starts when the "your Hum is ready" email is sent, is recorded once, and shows in Admin. No card is needed; at day 30 the Stripe subscription stops billing (Stripe calls this pausing) and resumes when a card is added; the workspace stays read-only until that first payment succeeds. Hum files sales tax itself; a tax adviser confirms which states. A seller-of-record option is looked at again before public opening.
12. **Read-only, reminders and deletion (Q19, Q21, Q23, `main` "Free and paid"):** an unpaid workspace goes read-only on day 30, never paused. Read-only means everyone can still sign in, and read and export what they could before (site access and the labour-cost rule still apply); nobody can start new work, and jobs that create new work stop. A successful payment at any point before deletion lifts it (adding a card alone does not) and brings back the same workspace. A failed payment (after Stripe's retries) and a cancellation (at the end of the paid month) follow the same path. Emails go to the company's first Admin and any billing email:
    - day 23: the trial ends in 7 days;
    - day 30: the workspace is now read-only, with the export link and how to pay;
    - day 37: the written deletion warning, with the date and the export link;
    - day 43: a last reminder;
    - day 44: deletion.

    Deletion waits if the day-37 warning bounced, and the team is told. Deletion removes the copy, its database, its logins and its front-door fingerprints. Audit entries go with the workspace (Foundation rule 13, "kept for good while the workspace exists"). The control service keeps only a no-content record: company, dates, who asked, deletion done. Backups are erased within 30 days after deletion, and the terms say so. A closed pilot copy follows the same path; none is kept indefinitely.
13. **Phone work at expiry (`main` "Free and paid", check 5):** during the read-only days, the copy still accepts phone changes made before the trial ended, so no close-out is lost. Phone clocks can't be trusted, so the server accepts queued changes to work that already existed at day 30 (close-outs, notes, readings, time and parts), and new work orders or requests the phone created offline before expiry by its own clock (Ife, 2026-12-09: "Accept, by phone clock"; a slow phone clock is an accepted pilot risk that map test R6 measures); a work order or request the phone created after expiry is refused with a clear message on the phone. This carries `main` "Phone work at expiry" (no close-out lost, nobody starts new work) into a rule the server can check. Map test R6 proves it against the real sync code before it is built.
14. **Working users (`main` rule 7):** each copy counts, per site, the people who do the work (technicians, team leads, planners, storekeepers) in a daily usage snapshot. The 11th is never blocked or charged: the control service flags it to the team, who agree terms case by case. The count shows only to the team, never on Foundation screens. (Product lead's call.)
15. **Export (`main` checks 4 and 6):** before any site enrolls, an owner can export the whole workspace, also while read-only, and restore it on a self-hosted Hum. If step 7's export isn't ready, the pilot uses a whole-copy database export downloaded from Admin that a self-hosted Hum loads (map T27). An export carries no stored credentials; the Admin re-enters mail and AI keys. The full in-app export comes with step 7.
16. **Self-host test (Q8):** step 4b includes the parent's Self-host row: a clean install from the docs in under 30 minutes, with backup, upgrade and restore proven. `hum-v1.md` step 8 points at 4b.
17. **Address move:** after a company's address changes, old QR labels and links still open the right record on the web; an old label also scans on the phone and unsent changes and photos made before the move still send (the phone keys its store by copy, not address).
18. **Monitoring and alerts (decision 6, Q10):** each copy's health and working check is watched from outside. When a copy goes down, Ife gets a phone push or text and a triage agent is alerted, within 15 minutes. Error reports, mail bounces and relay delivery results are watched. Logs never contain record content or secrets. No promised fix time or uptime percentage during the pilot.
19. **Support (Q25):** best effort during the pilot, with no written support terms and no uptime percentage. The terms and the sign-up form promise no more.
20. **Pause (Q21):** for abuse and emergencies only. A paused copy has nothing in or out: no web, phone or API traffic, no email, no push, no background jobs. The control service always emails the company's Admin when its copy is paused.
21. **Abuse limits:** email confirmation before a copy exists, the pilot code, rate limits on sign-up, and one trial per confirmed email and per short name (product lead's call; revisited before public opening).
22. **Data region (decision 7, Q9):** the promise is "United States" for app servers, databases and backups. Everything runs in Chicago. The pilot agreement makes the same promise. If Cloudflare ever sits in the traffic path (the edge wildcard, map R5), the promise and the privacy review must name it.
23. **Staging and budget (Q3, Q15):** a separate staging setup with invented data only, on its own domain; every release passes there, and QA tests it, before any customer copy. Hosting during the pilot, staging included, stays under $150 a month on Ife's card; that fits about 7 to 8 company copies. The product lead counts company copies and asks Ife before a new company would take the bill past $150.
24. **Control code (Q13):** the control service, front door and wave tool are open source, in this repo, under the same licence. Secrets live in settings, not code.
25. **Pilot size and length (Q20):** 8 to 10 sites, as `main` sets. About 3 months from the first enrolment (the 30-day trial plus two paid months per site). Public pricing is then set from what was paid, kept and asked for.
26. **Phone app for the pilot (Q2, reversed in the follow-up):** pilot companies get the iPhone app through TestFlight external testing and the Android app through Google Play closed testing, both invite-only and not searchable. Neither is a public app store listing. Needs Ife's Apple Developer account ($99 a year) and Google Play account ($25 once), plus the Google push file.
27. **Work by site (`main` check 7):** today work orders are listed one site at a time (`GET /api/sites/:siteId/work-orders`, `WorkOrdersPage.tsx`), and "overdue" exists only as a lead's inbox alert (`due-work.ts`). So 4b adds one small screen: for a person with access to two or more sites (someone with one site doesn't get it and keeps their site's list), one row per site with its open and overdue work order counts, each opening that site's work order list. Overdue uses the existing ruling: scheduled before today and not complete, closed or cancelled. No charts, roll-up reports or site groups (those stay Enterprise). It shows on self-host too, since every feature is free there. The design lead designs it first. (Product lead's call.)

## Out of Scope

- Band sizes and prices beyond the one $59 pilot band, and the Enterprise plan on the cloud.
- A seller-of-record payment provider during the pilot (looked at again before public opening).
- Uptime percentages, promised fix times, written support terms and paid support tiers during the pilot.
- Public app store listings during the pilot (they wait for public opening and the pre-launch gates), and hand-installed phone builds.
- A shared multi-company Hum (option 2).
- Moving files out of Postgres (see "File storage later").
- Hosting outside the United States.
- Single sign-on and other Launch 2 items on the cloud.
- Self-host installs that Hum runs for a customer on their own machines.

## File storage later

Files stay in Postgres for Launch 1. If databases grow too large or slow to back up, the move is to a separate file store (example: an S3-compatible service), behind the upload and download code. Six modules touch file data today (`media.ts`, `documents.ts`, `main-photo.ts`, `close-out-draft.ts`, `requests.ts`, `flags.ts`); guardrail 2 keeps the list from growing.

## Acceptance criteria

**Pilot (end of step 4b):** criteria 1 to 26, checked by the product lead together with all seven of `main`'s hosted-pilot checks before the first site enrolls. **Public opening** (after Launch 1, its release testing and the pre-launch gates): 27 to 30.

### Pilot


1. With a valid pilot code, a person sees the price first, signs up, confirms their email and reaches first run of their own Hum at `<short name>.humcmms.com` with no team member stepping in. The first Admin has the confirmed email. Anyone else who reaches that copy before first run is done cannot complete it. A confirmed email without a valid code gets no copy. The trial end date shows in Admin and is 30 days after the ready email.
2. Two sign-ups never share a database, server process or secrets. A test company's records, files, notifications and exports never show up in another's, through the web, phone, push, API, email, AI or agents.
3. The same sign-up repeated makes one working copy. Two companies asking for the same short name get `acme` and `acme-2`. A reserved name is refused.
4. A new copy with no site mail settings sends an invite, a password reset and a notification as "<Site name> via Hum" from `mail.humcmms.com`. A site with its own mail server sends through it; turning that off returns to Hum Cloud mail. A site whose Admin switched Hum Cloud mail off uses copied links. An address that bounced or complained on Hum Cloud mail gets no more until cleared.
5. A new copy drafts a close-out with AI with no key entered. At the allowance it shows "allowance reached" and stops managed AI. An Admin can switch AI off, or to their own key or own agent, and the next request works through it. The vendor's no-training terms are on record.
6. One real restore: a copy restored to a point in time with its saved keys has every record, photo, recording and document back, and its own mail server still sends. A neighbour copy on the same database server is untouched. A person removed after the restore point still can't sign in. Mail sent after the restore point is not sent again. The restore has an audit entry, and its screen warned first that later changes would be lost.
7. A release rolls out to staging, then one copy at a time. A deliberately broken release stops at the first copy whose working check fails, and that copy is rolled back by version swap or by restoring to its pre-upgrade point. The previous version runs against every pilot release's upgraded database.
8. Stopping a copy's database alerts Ife (push or text) and the triage agent within 15 minutes. A bounced email is visible to the team. A search of a copy's logs after a test day finds no record notes, titles, photos, passwords or keys.
9. Every server setting a copy needs is set from outside the code, and the one image from a release tag (private until the pre-launch gates clear) runs as self-host and as a cloud copy.
10. After a copy's address changes, a QR label printed before the change still opens the right record on the web.
11. Repeated sign-ups from one source beyond the limit are refused. A paused copy serves no web, phone or API traffic, sends no email or push, and its Admin got an email saying it was paused.
12. On day 30 an unpaid copy turns read-only: everyone can read and export what they could before (a technician still can't export labour cost or another site), new work is refused with a clear message, and jobs that create new work stop. Adding a card whose charge fails keeps it read-only; a successful payment lifts it, with the same workspace. A failed payment and a cancellation take the same path.
13. The day 23, 30, 37 and 43 emails go out with the right dates and links. Deletion runs on day 44 only if the day-37 warning was delivered; if it bounced, deletion waits and the team is told. Deletion removes the copy, database, logins and audit entries, and leaves only the no-content record. The terms say backups are erased within 30 days.
14. An owner exports the whole workspace, also while read-only, and it restores into a clean self-hosted Hum with every record matching. The export carries no stored credentials.
15. The self-host install from the docs, on a clean machine, takes under 30 minutes, and backup, upgrade and restore work on it.
16. Every copy's app server, database and backups are in the United States (Chicago), checked from the provider's own records, and the pilot agreement says so.
17. Each site's working-user count reaches the team in the daily snapshot; an 11th working user is flagged to the team, never blocked or charged, and no count shows on Foundation screens.
18. In Stripe test mode, end to end: a no-card trial, billing stopped at day 30, resumed when a card is added, quantity per paid site, and tax on the invoice. The terms of service, privacy policy and billing page are live before the first charge, and nothing promises more than best-effort support.
19. The hosting bill for production and staging stays under $150 for a pilot month, from the provider's invoice. Staging holds invented data only, and every pilot release passed staging and QA first.
20. A pilot company's people install the iPhone app from a TestFlight external testing invite and the Android app from a Google Play closed testing invite. Neither app can be found by searching either store, and someone without an invite can't install it.
21. A phone that installs Hum fresh reaches its company with no server address typed: from an invite link, or by typing an email and opening the link sent to that inbox. A member's and a non-member's email see the same screen. One email at two companies gets two links. A person whose access ended gets none. The front door holds fingerprints only, and no copy holds its key.
22. A cloud copy and a self-hosted install both deliver an assignment push to a real iPhone and a real Android phone through the relay; for the self-hosted install the relay sees no readable content. A cloud phone shows every push with its real text, never the placeholder. The relay refuses plain text from anything but an authenticated cloud copy, and refuses an install over its rate. A self-hoster gets a key from the relay's form. A push in flight when a copy restarts is delivered once.
23. After a restore, a phone holds its unsent changes until it has re-downloaded; a change that differs from the restored value becomes a conflict for a person to settle, a resent change is applied once, and a change confirmed after the restore point stays lost (the restore screen said so). After an address move, an old label scans on the phone, and unsent changes and photos from before the move still send.
24. During the read-only days, a phone that closed a work order offline before expiry syncs it, and the close-out appears on the web (`main` check 5). A work order created offline before expiry and never synced also goes in. A work order created offline on day 31 is refused with a clear message on the phone.
25. With two paid sites, one screen shows open and overdue work orders by site, one row per site, and each count opens that site's list (`main` check 7). Overdue means scheduled before today and not complete, closed or cancelled. Someone with access to two of three sites sees only those two rows; someone with one site doesn't get the screen.
26. Before the first pilot site joins, the privacy review (pre-launch gate 4) has passed, covering the front door's email fingerprints, deletion on day 44 and erasure from backups, and Cloudflare if it sits in the traffic path; the region promise names whatever does.

### Public opening

27. The open public sign-up page (no pilot code) works as criterion 1 does.
28. Restoring from Hum's own export into a clean install passes the three cases in Import, export and restore rule 8 (pilot restores already pass them, criterion 23): a change the phone never got confirmed is sent again and applied once; an offline edit that differs from the restored value becomes a conflict for a person; a change confirmed after the restore point is not recovered.
29. The full in-app export from step 7 restores into a clean self-hosted install with every record matching (the Import and export acceptance row).
30. The public App Store and Google Play listings go live only after the pre-launch gates, and the privacy review is checked again for anything added to the traffic path or the data held since the pilot.

## Decisions (Ife, 2026-12-09)

### On the first draft

He accepted recommendations 1 to 7 and picked (b) for 8 ("Build it earlier"). Decisions 5, 6 and 7 are reworded to match `main` after PR #777 and his grill answers.

1. **Hosting model:** one copy per customer.
2. **Cloud email:** Hum-run sending on by default; own mail server optional.
3. **Address and phone:** each company gets its own address; the phone finds the company from an invite link or the person's email.
4. **Push:** cloud copies use the same relay as self-host.
5. **Leaving and lapsing** (reworded): unpaid, failed payment or cancelled means read-only for 14 days with full export, a written warning, then deletion on day 44, as in scope item 12. Replaces "taken offline and kept until the privacy review sets a rule".
6. **Support and alerts** (reworded): best effort during the pilot (was "best effort while free"); alerts go to Ife plus a triage agent.
7. **Region** (reworded): one region, Chicago, promised as "United States".
8. **When:** build order step 4b, straight after M3 PM.

### Grill answers

- **Domain:** `humcmms.com`, with `hum-cmms.com` redirecting; both at Cloudflare with auto-renew. Trademark is Ife's.
- **Q1:** exceptions for real paid hosting and real company data under a one-page pilot agreement, for the pilot; they become normal Hum Cloud operation at public opening, once Ife approves that rule change (follow-up, round 4).
- **Q2 (reversed in the follow-up):** first answer was a web-only pilot until store listings. Now phones are in the pilot through TestFlight external testing and Google Play closed testing (scope item 26).
- **Q3:** Fly.io in Chicago, on Ife's card (cap later set by Q15).
- **Q4:** during a restore phones pause unsent changes until re-downloaded; changes after the restore point are lost with a warning first; removed people stay removed; sent mail isn't resent; an audit entry is written.
- **Q5:** rollback may mean restoring the copy to just before the upgrade; database changes must keep working with the previous version.
- **Q6:** the front door keeps scrambled email fingerprints only, key held only by the front door; copies report sign-ins added, ended or restored; privacy review before public opening (moved to before the first pilot site in the follow-up).
- **Q7:** public opening waits for Launch 1; private testing starts after 4b.
- **Q8:** 4b includes the clean self-host install test; `hum-v1.md` step 8 points at 4b.
- **Q9:** promise "United States" for app servers, databases and backups; everything in Chicago; same promise in the pilot agreement.
- **Q10:** outage alert to Ife by push or text plus a triage agent within 15 minutes; no fix time or uptime percentage.
- **Q11:** about 200 AI close-out drafts per company per month in the trial and $59 plan, then "allowance reached"; own key and agent allowed; placeholder until P2; vendor = P2 winner with no-training terms recorded first.
- **Q12:** the company types its short name at sign-up; clashes get a number; changes go through the address-move path.
- **Q13:** control code open source, same repo and licence; secrets in settings.
- **Q14:** deployment allowed for Hum Cloud, standing (corrected in the follow-up; not pilot-only): CI publishes one image per release tag (private until the pre-launch gates clear, round 4); the wave tool rolls out staging first, then one copy at a time.
- **Q15:** separate staging with invented data only; pilot hosting cap $150 a month including staging (replaces Q3's $100).
- **Q16:** marketing at `humcmms.com` and `www.`, hosted apart; reserved names refused; staging on its own domain (Ife buys it at the staging ticket, about $10 to $15 a year); copies use host-only cookies and are not indexed.
- **Q17:** mail from `mail.humcmms.com` as "<Site name> via Hum" through Postmark with SPF, DKIM and a custom Return-Path; marketing mail on its own subdomain and stream; DMARC report-only, tightened after about 2 weeks; own mail servers keep their domain.
- **Q18:** master key on the control service plus Ife's password manager; nobody else.
- **Q19:** Foundation rule 13 becomes "kept for good while the workspace exists"; audit entries go with a deleted workspace; the control service keeps a no-content record.
- **Q20:** pilot runs about 3 months from first enrolment; 8 to 10 sites as `main` sets.
- **Q21:** paused means nothing in or out, Admin always emailed; pause for abuse and emergencies only; unpaid goes read-only, never paused; closed pilot copies aren't kept indefinitely.
- **Q22:** Stripe Billing and Stripe Tax; no-card trial that stops billing at day 30 and resumes with a card; Hum files sales tax, a tax adviser confirms states; seller-of-record looked at again before public opening.
- **Q23:** emails on days 23, 30, 37 (written deletion warning) and 43; deletion on day 44; deletion waits if the day-37 warning bounced; backups erased within 30 days, stated in the terms.
- **Q24:** sign-up form with a pilot code, price shown first, setup starts on email confirmation; open public page waits for public opening.
- **Q25:** best effort, no written support terms, no uptime percentage; terms and sign-up form promise no more.

### Product lead's calls (logged here)

- The trial clock starts when the "your Hum is ready" email is sent, so a company that never signs in still has a running clock (`main`: "when the workspace is ready").
- Working users are counted per site in the daily snapshot and flagged to the team (scope item 14).
- One trial per confirmed email and per short name (scope item 21).
- Export moves into 4b, because `main`'s checks 4 and 6 need it before any site enrolls (scope item 15).
- `main` check 7 is not met by any existing M1 or M2 screen (work orders are listed one site at a time, and "overdue" exists only as a lead's inbox alert), so a small work-by-site screen joins 4b, design lead first (scope item 27).

### Follow-up answers

- **Phones are in the pilot.** TestFlight external testing and Google Play closed testing, invite-only, are not a public listing. Phone sign-in, cloud push and the front door are pilot scope; `main` check 5 stays as written. Ife opens the Apple Developer ($99 a year) and Google Play ($25 once) accounts. Two stages again: pilot and public opening.
- **Privacy review before the first pilot site joins.** Pre-launch gate 4 in `hum-v1.md` is reworded to match (criterion 26).
- **Budget.** The product lead counts company copies and asks Ife before a new company would take the bill past $150 (scope item 23).
- **Q14 corrected.** The deployment exception is for Hum Cloud, standing. Hosting and real data stay pilot exceptions until Ife approves the rule change at public opening.

## Timing

- **Now:** this draft. No tickets and no build until M3 PM closes; the proposed tickets live in the map notes.
- **Now, at no extra cost:** the guardrails below, applied to work in flight.
- **Build:** step 4b, straight after M3 PM, ahead of parts, reports and integrations (decision 8).
- **Before any site enrolls:** pilot criteria 1 to 26, all seven of `main`'s hosted-pilot checks, the privacy review (gate 4), the pilot agreement, and the `AGENTS.md` exceptions.
- **Before the first charge (day 31 of the first trial):** Stripe live, the tax adviser's answer, and the terms of service, privacy policy and billing page.
- **Public opening:** after Launch 1, its release testing and the pre-launch gates; criteria 27 to 30.
- **Ife's accounts, each opened only at the ticket that needs it, each with his yes:** Fly.io (his card, $150 a month cap), Postmark, Stripe (test mode first; he picks the bank account that gets paid and names who reviews the terms), the staging domain, a tax adviser, and for the pilot phone app an Apple Developer account ($99 a year) and a Google Play account ($25 once) with Google push credentials.

## Plug-and-play guardrails for work now

What to keep true in today's code so Hum Cloud is a packaging job, not a rewrite. These are not new gates: reviewers can glance at open PRs against this list and comment when one slips.

1. **Server settings come from outside the code.** A new server setting is read from the environment or the config file at start, as `index.ts` does. No new hard-coded hostnames, web addresses or keys in `apps/server/src` outside tests. (Per-site settings an Admin changes in the app are customer data and stay in the database.)
2. **Files stay in the database, and the list of modules that touch them doesn't grow.** Today: `media.ts`, `documents.ts`, `main-photo.ts`, `close-out-draft.ts`, `requests.ts` and `flags.ts`. Check: no `writeFile` or `createWriteStream` in `apps/server/src`, and `rg 'media_part|document_part|equipment_flag_photo' apps/server/src` names no new file.
3. **Email goes through the queue.** Every email is queued (`enqueueMail` in `mail-delivery.ts`) and sent by the one sender. The one exception is the mail settings test email, which is sent directly. Don't add new places that read a site's mail settings; today they are `siteHasMail`, `account-mail.ts`, `mail-delivery.ts` and `delivery-log-query.ts`, which the cloud default sender will change.
4. **Push goes through the push service.** No code outside `push.ts` and `push-relay.ts` talks to Apple or Google.
5. **Links use the configured address.** Every link in an email, label or push is built from `HUM_PUBLIC_URL`. Don't add fallbacks beyond the existing one for labels (`app.ts` line 3449).
6. **New tables carry `site_id` or `organisation_id`**, as the data model rules say.
7. **AI calls go through the AI gateway** (`createAiGateway` in `ai.ts`), so the managed provider and the allowance sit in one place.
8. **A restart never loses work silently.** Each queue or job either picks up where it left off (as mail dispatch does with its claim lease) or ends visibly as failed. Pushes don't meet this yet (scope item 8 fixes it).
9. **The health check stays honest.** `health.ts` keeps reporting whether the server and database actually work.
10. **The phone gets its server address from three places only:** `hum-cloud.ts` (development fallback in `apps/mobile/src/config.ts`), an invite link or a front-door link (scope item 7), or an address the person types (`apps/mobile/src/auth/server.ts`).
11. **Secrets Hum must read back are sealed** with a key from the environment, as mail and AI already do (`mail-setup-secret.ts`, `ai.ts`, `sealSecret`). Sign-in passwords stay hashed, and link and session tokens stay stored as hashes.

## Open Questions

For Ife:
1. **Public opening rule change.** The `AGENTS.md` exceptions are added in this PR (deployment standing; hosting and real data pilot-only). At public opening Ife approves the update that makes hosting and real data normal (see Exceptions).

For the team, at build time:
2. Real cost per copy on Fly.io, and whether small copies share a database server (separate databases).
3. The real AI allowance, from map test P2.
4. The phone-work-at-expiry rule, proven by map test R6.
