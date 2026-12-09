# Hum Cloud: how we host Hum for customers

**Status:** Locked by Ife on 2026-12-09: all eight decisions as recommended, except that the cloud is built straight after M3 PM (decision 8b). No tickets until M3 PM closes. Written 2026-12-09 by the product lead, at Ife's request ("Yes let's write the spec").
**Parent spec:** `specs/hum-v1.md` in `akinduroifedayo/hum` (decisions 2, 9 and 11; "Free and paid"; Notifications rule 10; the Self-host row; build order step 8). This spec moves self-host packaging out of step 8 into a new step 4b with Hum Cloud; `hum-v1.md`'s build order is updated to match.
**Code facts** are from `main` at `5852822` (2026-12-09). Each one names its file.
**Review:** pstack interrogate on 2026-12-09, with two reviewers from different vendors checking claims against the code: OpenAI `gpt-6.2-astra` (high) and Anthropic `claude-opus-5-5` (medium). The Gemini seat could not run (quota reached) and Claude replaced it. All 13 distinct findings checked out when rerun and are fixed here: four wrong code claims (file storage, mail, label links, phone addresses), a first-run takeover gap, finding a company by email in a way that revealed it, backup keys, restore cases, timing against the build order, an uneven option table, and missing acceptance checks.

## What this changes in other docs

- **`DESIGN.md` › *Mail service (#413)*** says Hum Cloud and self-host show the same section and "Hum provides no default sender". For cloud copies this spec replaces that (decision 2). The design lead updates the section before the step 4b screen tickets start (design-before-build rule). Self-host is unchanged.
- **`DESIGN.md` › *Push from a self-hosted Hum (#414)*** says Hum Cloud installs never show the push mode cards or the placeholder. That stays true: see scope item 7.
- **`hum-v1.md` build order:** self-host packaging moves from step 8 to the new step 4b.
- **Nothing here changes Foundation rule 13** (audit entries are kept for good). Closing an account follows scope item 10.

## Problem Statement

Ife decided Hum is free to self-host with a paid cloud version (decision 2), and that the cloud is free at launch (decision 11). Almost all the planning so far is about self-hosting. Ife's worry: "we're focusing too much on the self hosting set up", and he wants what he builds now to be "plug and play" once we choose how Hum Cloud runs.

Nobody has written down what Hum Cloud is: how a company signs up, where its data lives, who sends its emails and pushes, how it is backed up, and what the team must keep true in today's code so none of that needs a rewrite later.

## Solution

From a customer's side: a maintenance manager goes to the Hum website, signs up with their email, and minutes later has their own Hum, at their own web address, with email, push, AI and backups already working. Nothing to install, nothing to configure. Their phone app finds their company from their email address.

From the team's side: Hum Cloud runs the same open-source server that self-hosters run, with a few extra services around it: automatic setup of new customers, a sending service for email, the push relay, managed AI, backups and monitoring.

## Evidence

- **The server is already mostly host-neutral.** One Node server (`apps/server`) and one PostgreSQL database. Every setting is read from the environment at start: database, port, public web address, push relay, mail key, AI settings (`apps/server/src/index.ts`, lines 60 to 190; `apps/server/src/ai.ts`, `loadAiConfig`).
- **Files live in the database.** Photos, recordings and documents are stored as pieces inside Postgres tables (`media_part` in `apps/server/src/media.ts`; `document_part` in `apps/server/src/documents.ts`). Other modules also read or write those pieces directly: `main-photo.ts` (line 79), `close-out-draft.ts` (line 177), `requests.ts` (line 1143). The server writes no customer files to its own disk (no file writes found in `apps/server/src`). So a database backup holds every record and file. It does not hold the secret keys that unlock stored passwords (for example a site's mail password is sealed with `HUM_MAIL_SECRET_KEY`, `index.ts` line 165, opened in `mail-dispatch.ts` line 131): those keys must be backed up beside the database.
- **AI already knows about the cloud.** The AI settings accept `install: "cloud"` or `"self_host"` and a Hum-managed provider for the cloud only (`apps/server/src/ai.ts`, `parseAiConfig`). On the cloud AI is on by default (`ai.ts`, around line 308). This matches decision 9.
- **Push assumes Hum Cloud runs a relay.** A self-hosted server sends pushes through a relay address and key (`index.ts`, `HUM_PUSH_RELAY_URL`, `HUM_PUSH_RELAY_KEY`; client in `apps/server/src/push.ts`, `createHttpRelayClient`). The relay's packet rules exist as code (`apps/server/src/push-relay.ts`, `relayWake`, `providerMessage`), but no running relay service exists yet: no relay route in `apps/server/src/app.ts`. Tickets: #414 (M2), #747 (real iPhone and Apple account, parked until after the milestones).
- **Gap: a cloud server sends no pushes today.** The push service is only switched on when the install is self-host (`index.ts`, `aiConfig.install === "self_host" ? createPushService(...) : undefined`).
- **Email today is bring-your-own.** Each site's Admin enters their own mail server (SMTP) details (`apps/server/src/mail-setup.ts`). Messages wait in a queue and are sent by one sender (`apps/server/src/mail-delivery.ts`, `mail-dispatch.ts`); the only place that connects to a mail server is `apps/server/src/smtp-test.ts`. With no site mail set up, invites and password resets are links an Admin copies (Foundation rule 1; `siteHasMail` in `apps/server/src/push-rules.ts`). Every queued email is tied to a site's mail settings row: account emails pick it in `account-mail.ts` (line 31), and queueing and sending join on it in `mail-delivery.ts` (lines 55 and 93). So a cloud default sender is a real code change in the mail modules, not a one-line switch.
- **One install is one organisation.** First run creates the organisation, first Admin and first site; a second first run is refused with `already_set_up` (`apps/server/src/auth.ts`, `setup`, around line 464). Tables do carry an `organisation_id` (for example `packages/db/migrations/0059_notification_settings.sql`), but every query and access check has not been checked for whether it separates two organisations; it was built and tested for one.
- **The phone has one built-in cloud address**, and it is a placeholder today (`apps/mobile/src/auth/hum-cloud.ts`: "No Hum Cloud address exists yet"); with nothing set it falls back to a development address in `apps/mobile/src/config.ts`. A self-host invite link fills in the server address instead (Foundation rule 8). The sign-in rules say the organisation's name "is never looked up from a typed email" (`hum-v1.md`, sign-in screen rules), so any way of finding a company from an email must not reveal it on screen.
- **Label links can fall back to the request's address** when `HUM_PUBLIC_URL` is not set (`app.ts`, line 3449). Fine for development; a cloud copy must always have its address set.
- **No production install package exists yet.** `docker-compose.yml` runs only a development database. Self-host packaging is build order step 4b (this spec).
- **A health check exists** (`apps/server/src/health.ts`): it reports whether the server and database are reachable.
- **Not established:** cost per customer, how many companies will sign up, or which hosting provider is cheapest. These are measured when the build starts, not guessed here.

## The key decision: one copy per customer, or one shared copy

| | (1) One copy per customer | (2) One shared copy for everyone |
|---|---|---|
| What it means | Each company gets its own Hum server and its own database, set up automatically | All companies live in one big Hum, separated by checks in the code |
| Code changes | Small and contained: today's "one install, one organisation" rule stays; cloud copies need push switched on and a default email sender (both needed under (2) too) | Deep: every query, access check, sync feed, export, restore and background job must separate companies, then be re-proven |
| Data separation | Total: one company's data can never show up in another's | Depends on the code getting every check right |
| Export, restore, delete one customer | Whole-copy operations, already how self-host works | New per-company tools |
| Cost | More servers and databases; small while the cloud is free and customers are few | Cheaper per customer at large scale |
| Upgrades | Every copy must be upgraded; needs a tool that does it in a rolling way | One upgrade |
| Self-host and cloud the same? | Same build and same data rules; only settings differ (cloud-only managed AI and AI on by default, `ai.ts` lines 171 and 308; local AI is self-host only, line 181) | Adds a multi-company mode on top of those settings, which self-hosters never run and so never test |

**Recommendation: (1).** Everything built so far keeps working on it, with two contained changes that any cloud needs anyway: letting a cloud copy send pushes (today switched off for cloud, `index.ts` line 197) and a default email sender (see Evidence). Data separation is total, and it keeps cloud and self-host as one product. The costs (more machines, a fleet-upgrade tool) are operations work, not product rewrites. If cost per customer ever becomes a problem, small customers can share a database server with separate databases, still without changing the code. Option (2) can be reconsidered after real usage, and the guardrails below keep it possible.

## User Stories

1. As a maintenance manager, I want to sign up for Hum Cloud with my email and have a working Hum within minutes, so that I can try it without IT.
2. As the person who signed up, I want to land in the same first-run steps self-hosters see (organisation, first Admin, first site), so that setup is familiar and short.
3. As a cloud customer, I want my own web address, so that my team can bookmark it and links in emails open my Hum.
4. As a technician on a cloud customer's team, I want the phone app to find my company from my invite link or my email, so that I never type a server address.
5. As a cloud Admin, I want invites, password resets and notification emails to work from day one, so that I don't need a mail server.
6. As a cloud Admin who prefers our own mail server, I want to set it up the same way a self-hoster does, so that emails come from our domain.
7. As a cloud user, I want pushes on my phone with no setup, so that I hear about work at once.
8. As a self-hoster, I want pushes through Hum's relay with no record content leaving my server (Notifications rule 10), so that I get the same phone experience as cloud users.
9. As a cloud Admin, I want AI on from the start without any key (decision 9), so that the AI features work in my first hour.
10. As a cloud Admin, I want to switch AI off or bring my own key, as on any install (AI rules 8 and 11), so that our data rules are respected.
11. As a cloud customer, I want my data backed up automatically and restorable, so that a mistake or outage never loses my records.
12. As a cloud Admin, I want a full export of my data at any time, the same export self-hosters get, so that I can leave for self-host or anywhere else.
13. As a cloud customer, I want my data kept apart from every other company's, so that nothing of mine is ever seen by another customer.
14. As a cloud customer who leaves, I want to export and then close my account, so that my data is not kept forever without reason.
15. As the Hum team, I want to know when a customer's Hum is down, emails bounce or pushes fail, so that we fix it before they tell us.
16. As the Hum team, I want to upgrade every customer's Hum to a new release in a safe, rolling way, with a way back if a release fails, so that customers stay current without downtime surprises.
17. As the Hum team, I want sign-up protected against fake and automated accounts, so that a free cloud isn't abused.

## Scope

Everything here is built with the self-host install packaging in build order step 4b, straight after M3 PM (decision 8), except the parts marked **from public opening** (export, account closure with export, and the full Import, export and restore rule 8 conflict handling), which follow step 7. All of it must be done before Hum Cloud opens to the public.

1. **Hosting model:** one copy per customer (decision 1).
2. **Automatic setup (provisioning):** a sign-up creates a new database and server for the customer, gives it its own web address and secrets, and hands the person to first run. No human step. Setting up the same sign-up twice never makes two copies.
3. **Sign-up and organisation creation:** during private testing, sign-up is by invite from the Hum team only; the public sign-up page comes at public opening. Either way: email confirmed before a copy is made; the existing first run (`auth.ts`, `setup`) then creates the organisation, first Admin and first site. Today first run takes the Admin's email from whatever the form sends (`app.ts` line 1146, `auth.ts` line 494) and is open to whoever reaches a new install first. On the cloud, only the person who confirmed the sign-up may complete first run on their copy, and the first Admin's email is the confirmed one.
4. **Customer web address:** each copy gets its own address under the Hum Cloud domain (form: `<company>.<Hum Cloud domain>`). The Hum Cloud domain waits for the trademark gate (Pre-launch gate 1). Until then, private testing runs on a neutral pilot domain that does not use the name Hum, invite-only and kept out of search engines; buying it waits for Ife's yes at build time. Moving a pilot company to the Hum Cloud domain later must keep its old links working (as below). Links in emails and labels use it (`HUM_PUBLIC_URL`). QR labels keep working because they carry a permanent link (Foundation rule 3); if a customer's address ever changes, old links must still lead to their records.
5. **Finding your company from the phone:** the phone's built-in cloud address (`hum-cloud.ts`) points to a small Hum Cloud front door. An invite link already carries the company's address. Without one, the person types their email and the front door emails a sign-in link to that address; the link opens the sign-in screen of their company's copy on the phone, with the email already filled in. If the email belongs to more than one company, the email lists one link per company, and the person picks there; no company list is ever shown on screen. The screen always says the same thing ("if this email belongs to a Hum Cloud company, we've sent a link"), so it never reveals whether an email or company exists, and the company is never shown from a typed email (sign-in screen rules in `hum-v1.md`; Foundation rule 8).
6. **Cloud email:** a Hum-run sending service is the default on the cloud, so invites, resets and notification emails work with no setup. A site can still set up its own mail server, which then wins; turning its own server off on a cloud copy goes back to Hum Cloud mail, not to copied links. An Admin can also switch Hum Cloud mail off for a site, which then uses copied links as today. Self-host stays bring-your-own. This replaces `DESIGN.md`'s "no default sender" for cloud copies (see What this changes). Bounces and complaints are tracked so a bad address stops getting mail.
7. **Push relay and keys:** Hum Cloud runs the relay that #414 defines, for self-hosted installs and for cloud copies alike, so there is one push path. It needs Hum's Apple push key and Google push credentials, held only by the relay. The cloud-push gap in `index.ts` is closed by letting cloud copies use the relay too. The "relay sees no readable content" rule protects self-hosted installs from a third party; for a cloud copy, Hum runs both the copy and the relay, so there is no third party. So a cloud copy sends the normal push text of Notifications rule 8 through the relay, with no sealed path and no placeholder fallback, and Admins of a cloud copy see no push mode cards (`DESIGN.md` › *Push from a self-hosted Hum*). Step 4b builds this: the relay accepts plain-text pushes only from authenticated cloud copies (self-hosted installs stay sealed or fetch), and the phone shows a cloud push as sent, so the `New activity in Hum` placeholder can never appear on a cloud phone. The relay registers each install and limits its rate (Notifications rule 10).
8. **AI included:** cloud copies use the Hum-managed AI provider (`ai.ts`, `managed`), with the fair-use allowance still to be set (`hum-v1.md` Open Question 9). Customer data is never used for training (AI rule 8). Own key, own agent and off work as on any install.
9. **Backups and restore:** every copy's database is backed up automatically with point-in-time recovery (the provider's feature, for example a managed Postgres service). Because files live in the database, this covers photos, recordings and documents. Each copy's secret keys (mail, AI and any later ones) are backed up separately and safely, because without them a restored copy cannot open stored passwords. Every restore, during private testing too, gives the copy a new sync identity so phones re-download (`hum-v1.md` › Import, export and restore rule 8); step 4b builds this for the team's whole-copy restore. From public opening, a restore also follows the rest of rule 8 (built in step 7). A restore drill runs regularly, not only on paper.
10. **Export and leaving:** from public opening (after step 7 builds export), the cloud offers the same full export as self-host. Closing an account offers an export first and then takes the copy offline. What is then removed, and when, is set by the privacy review (Pre-launch gate 4), which already weighs audit entries kept for good (Foundation rule 13) against deletion requests. Nothing is deleted before that review sets it. During private testing, a closed pilot copy is taken offline and kept.
11. **Upgrades:** a fleet tool upgrades copies in waves, runs each copy's database changes, checks health after each, stops on the first failure and can roll back.
12. **Monitoring:** each copy's health check (`health.ts`) is watched from outside; alerts go to whoever Ife names. Error reports, mail bounces and the relay's delivery results are watched. Logs never contain record content or secrets.
13. **Abuse limits:** email confirmation before a copy exists, rate limits on sign-up, and a way to pause a copy that is abusing the service.
14. **Data region and privacy:** one hosting region at launch. The privacy review in Pre-launch gate 4 decides whether some markets need their data kept in their region.

## Out of Scope

- Prices, plans and billing. The cloud is free at launch (decision 11). The Standard and Enterprise split and per-site headcount bands in "Free and paid" apply when charging starts; plan limits are not built now.
- A shared multi-company Hum (option 2). The guardrails keep it possible later.
- Moving files out of Postgres into a separate file store. Later, only if database size or cost demands it (see "File storage later").
- Choosing a hosting provider, sending service or monitoring tool. The builder proposes them with measured cost when the build starts; names in this draft are examples only.
- Paid support and uptime promises (support for self-hosters is already "later" in "Free and paid").
- Single sign-on and other Launch 2 items on the cloud: they arrive with Launch 2, not with the cloud.
- Self-host installs that Hum runs for a customer on their own machines.

## File storage later

Files stay in Postgres for Launch 1. If big customers make databases too large or slow to back up, the move is to a separate file store (example: an S3-compatible service), behind the upload and download code. Today file pieces are read or written in five modules (`media.ts`, `documents.ts`, `main-photo.ts`, `close-out-draft.ts`, `requests.ts`). That is still a contained change; guardrail 2 keeps the list from growing.

## Acceptance criteria

**Private testing (end of step 4b):** criteria 1 to 7 and 11 to 15, with sign-up by invite and the pilot domain, plus 8 in its private-testing form (a whole-copy restore brings back every record, photo, recording and document with its saved keys, the restored site's own mail server still sends, and phones re-download under the new sync identity). **Public opening** (after step 7 and the pre-launch gates) adds the full 8, 9, 10 and 16, on the Hum Cloud domain with the public sign-up page.

1. A person signs up with an email on the public page and, after confirming the email, reaches first run of their own Hum, at its own web address, without any team member stepping in. Their copy's first Admin has the confirmed email. Anyone else who reaches that copy before first run is done (another browser, a guessed address) cannot complete it, and nobody can complete first run on a copy whose sign-up was never confirmed.
2. Two sign-ups never share a database, server process or secrets. A test company's records, files, notifications and exports never show up in another test company's Hum, on web, phone, API, push or email.
3. The same sign-up repeated (double click, retry after a timeout) makes one copy, not two.
4. A new cloud copy, with no site mail settings at all, sends an invite email, a password reset email and a notification email. A site with its own mail server set up sends through it instead, and turning that off goes back to Hum Cloud mail. A site whose Admin switched Hum Cloud mail off uses copied links. An address that bounced or complained gets no further email until it is cleared.
5. A phone that installs Hum fresh reaches its company with no server address typed: from a cloud invite link directly, or by typing an email and opening the sign-in link sent to that inbox. A member's email and a non-member's email see the same screen, and the company's name or address is never shown before the link is opened.
6. A cloud copy and a self-hosted install both deliver an assignment push to a real iPhone and a real Android phone through the Hum relay, and for the self-hosted install the relay sees no readable record content (Notifications acceptance row). A cloud phone shows every push with its real text, never the placeholder, including a freshly signed-in phone; the relay refuses a plain-text push from anything that is not an authenticated cloud copy; and a cloud Admin sees no push mode cards.
7. A new cloud copy drafts a close-out with AI with no key entered. An Admin can switch AI off, and can switch to their own key or their own agent, and the next AI request succeeds through it.
8. A copy is restored from backup to a point in time, with its saved keys. Every record, photo, recording and document is back, and the restored site's own mail server still sends. Phones re-download. Three cases pass as Import, export and restore rule 8 says: a change the phone never got confirmed is sent again and applied once; an offline edit that differs from the restored value becomes a conflict for a person; a change confirmed after the restore point is not recovered, and the restore screen said so before it started.
9. A customer's full export from the cloud restores into a clean self-hosted install with every record matching (the Import and export acceptance row).
10. Closing an account offers the export first, then takes the copy offline; its data and backups are removed only as the privacy review set, and audit entries are handled as that review decided.
11. A release is rolled out to many copies in waves; a deliberately broken release stops the rollout at the first failing copy, which is rolled back.
12. Stopping a copy's database raises an alert to the named person within a time Ife accepts; a bounced email and a failed push are visible to the team. A search of a copy's logs after a test day finds no record notes, titles, photos, passwords or keys.
13. Every server setting a cloud copy needs is set from outside the code (environment or config file), and the same build runs as self-host and as a cloud copy.
14. After a customer's web address changes, a QR label printed before the change still opens the right record.
15. Repeated sign-ups from one source beyond the limit are refused, and a paused copy stops serving its web, phone and API traffic until it is unpaused.
16. Every cloud copy's database and backups are in the region Ife chose, checked from the provider's own records.

## Decisions (Ife, 2026-12-09)

Ife accepted recommendations 1 to 7 and picked (b) for decision 8: "Build it earlier". Still open inside them: the length of the waiting period (5), set with the privacy review, and the named alert person (6), named by Ife at build time.

1. **Hosting model.** (1) one copy per customer, or (2) one shared copy. **Recommend (1)**: works with today's code, total separation, same product as self-host.
2. **Cloud email default.** A Hum-run sending service on by default on the cloud, own mail server optional. **Recommend yes.** Without it, cloud customers would need a mail server before invites can be emailed, which defeats "nothing to set up".
3. **Customer address and the phone.** Each company gets its own address under the Hum Cloud domain, and the phone finds the company from an invite link or the person's email. **Recommend yes.** The alternative, typing a server address, is what self-hosters do and is worse for cloud users.
4. **Push for cloud copies.** Cloud copies use the same relay as self-host, instead of a second, direct push path. **Recommend the relay for both**: one path to build, test and watch. The trade-off is a small extra hop for cloud pushes.
5. **Closed accounts.** Export offered first, then the copy goes offline; what is removed and when is set by the privacy review (Pre-launch gate 4), because audit entries are kept for good (Foundation rule 13). No number proposed here.
6. **Who is alerted, and what we promise, while the cloud is free.** **Recommend** best effort with no uptime promise while free; alerts go to a person Ife names plus an agent that can triage. A formal promise comes with pricing.
7. **Data region.** **Recommend one region at launch**, more only if the privacy review or a real customer needs it.
8. **When the cloud is built.** (a) In today's build order, at step 8 with self-host packaging, after parts, reports and integrations; or (b) pulled forward, straight after M3 PM, ahead of steps 5 to 7. **Ife picked (b).** The cloud and self-host packaging become build order step 4b, so outside companies can try Hum privately before parts and reports exist. The pre-launch gates still block a public opening.

Not for Ife now: which hosting provider, sending service and monitoring tool. The builder proposes them with cost at build time, and the product lead decides between equivalent options and logs it.

## Timing

- **Now (during M2):** this spec, locked. No tickets, no build. M3 PM stays paused until M2 closes, as already set.
- **Now, at no extra cost:** the guardrails below, applied to work already in flight.
- **Unchanged in M2:** the relay's code and tests stay in #414, as planned (Notifications rule 10 is M2 scope). Only running it for real, on hosting with Hum's Apple and Google keys, waits for the cloud build, as #747 is already parked.
- **Build:** Hum Cloud is built with the self-host install packaging as build order step 4b, straight after M3 PM and ahead of parts and purchasing, reports, and imports and integrations (steps 5 to 7), because both need the same production package of the server (Ife, 2026-12-09, decision 8b). The product lead writes its tickets when M3 PM closes. Customers in private testing see only what is built by then.
- **Before the cloud opens to the public:** the Pre-launch gates in `hum-v1.md` apply. A domain counts as going public, so the cloud's address waits for the trademark clearance (gate 1), and the privacy review (gate 4) comes before the first customer outside private testing.
- **Ife's accounts needed at build time:** an Apple Developer account and Google push credentials (also needed by #747), a hosting account and a sending-service account. Each costs money, so each waits for Ife's yes.

## Plug-and-play guardrails for work now

What to keep true in today's code so Hum Cloud is a packaging job, not a rewrite. These are not new gates. The hourly audit and reviewers can glance at open PRs against this list and raise a comment when one slips.

1. **Settings come from outside the code.** A new setting (address, port, key, limit, provider) is read from the environment or the config file at start, like `index.ts` does today. Check: no new hard-coded hostnames, web addresses or keys in `apps/server/src` outside tests.
2. **Files stay in the database, and the list of modules that touch them doesn't grow.** Customer files never go to the server's disk. Today file pieces are read or written in `media.ts`, `documents.ts`, `main-photo.ts`, `close-out-draft.ts` and `requests.ts`; new code reuses those instead of adding a sixth. Check: no `writeFile` or `createWriteStream` in `apps/server/src`, and `rg 'media_part|document_part' apps/server/src` names no new file.
3. **Email goes through the queue.** Every email is queued (`enqueueMail` in `mail-delivery.ts`) and sent by the one sender; nothing else opens a mail server connection. Check: no SMTP or mail library used outside `smtp-test.ts` and the `mail-*` files. Don't add new places that look up a site's mail settings directly; today they are `siteHasMail`, `account-mail.ts` and `mail-delivery.ts`, which the cloud default sender will change.
4. **Push goes through the push service.** No code outside `push.ts` and `push-relay.ts` talks to Apple or Google.
5. **Links use the configured address.** Every link in an email, label or push is built from `HUM_PUBLIC_URL` (`webAddress`), not a constant. The one existing fallback to the request's address, for labels when nothing is set (`app.ts` line 3449), is fine for development; don't add others.
6. **New tables carry `site_id` or `organisation_id`**, as the data model rules already say. That keeps option (2) possible later.
7. **AI calls go through the AI gateway** (`createAiGateway` in `ai.ts`), so the managed cloud provider and fair-use counting sit in one place.
8. **A restart never loses work silently.** After the server stops, each queue or job either picks up where it left off (as mail dispatch does with its claim lease in `mail-dispatch.ts`) or ends visibly as failed so a person can retry (as an interrupted audit export does, `audit.ts` around line 2669). Nothing is left stuck or dropped without a trace, so a copy can be stopped, moved or upgraded safely.
9. **The health check stays honest.** `health.ts` keeps reporting whether the server and database actually work; don't make it always say yes.
10. **The phone gets its server address from three places only**: `hum-cloud.ts` (whose development fallback lives in `apps/mobile/src/config.ts`), an invite link, or an address the person types (`apps/mobile/src/auth/server.ts`). No other place in `apps/mobile` hard-codes a server address.
11. **Secrets Hum must read back are sealed.** Credentials Hum has to use later, such as a site's mail server password and AI keys, are stored encrypted with a key from the environment, as mail and AI already do (`mail-setup-secret.ts`, `ai.ts`, `sealSecret`). People's sign-in passwords are never sealed: they stay hashed (`login.password_hash`, `AGENTS.md` data rules), and link and session tokens stay stored as hashes.

## Open Questions

For the team, at build time:
1. Cost per copy with a real provider, and whether small copies should share one database server (separate databases).
2. Fair-use allowance for cloud AI (`hum-v1.md` Open Question 9).
3. How the front door in scope item 5 stores which email belongs to which company without becoming a second copy of people data.
