# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

- **Target V1 production stack:** Web (React) + native iOS and Android (Expo React Native), Node server, PostgreSQL, custom lossless offline sync layer. Desktop apps (Windows / macOS) are out of scope for V1. V1 ships one ERP connector (ERPNext) and one MQTT meter/sensor feed; SAP and other big-ERP connectors come after V1.
- **Current design artifacts:** Canonical `DESIGN.md` (`Hum Signature System v2 — Quiet Flow`), Paper design files (`01M8VRSAAEZQM9P541T8T9117T` and v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`), and pre-production prototypes.

## Users

- **Requester:** Submits maintenance requests via QR code scan or link with zero account required (rate-limited per code/device and photo-capped; admin can require sign-in per site) and follows status by link or email.
- **Viewer:** Read-only role; reads everything at their site and changes nothing.
- **Technician:** Executes work orders, PMs, and routes on a phone at the asset, often wearing nitrile or work gloves on intermittent signal.
- **Team lead:** Built-in role coordinating crew floor work and able to skip a PM cycle with a required reason. (Distinct from the work order **lead**, which is whichever technician is accountable for a specific work order.)
- **Planner:** Triages requests, manages PM schedules and readiness checks, cancels work orders before Complete with a reason, and builds Unlocked and Locked weekly schedules across every working day of the site's shift pattern (including weekends/rotating shifts and Hum's AI-proposed Draft week).
- **Storekeeper:** Runs storerooms — issuing, returning, kitting pick lists, receiving purchase orders, transferring stock, and running phone cycle counts on web and phone.
- **Supervisor:** Reviews Complete work orders, closes and locks them (or reopens Closed records with a reason), cancels work orders before Complete with a reason, reviews late offline entries in the review queue, plays site voice recordings, and handles floor approvals and exceptions on web and phone.
- **Manager:** Reviews reliability, downtime, compliance, cost, and backlog health across sites and can play site voice recordings on web and phone.
- **Admin:** Manages sites, site groups, roles, permissions, imports, integrations, AI provider and outside-agent direct-write grants, voice recording retention/deletion, and audit trails primarily on web with day-to-day phone visibility.
- **Guest (contractor login, not a role):** Limited guest login scoped to assigned work orders; access ends on a set date or when the last assigned work order is Closed (whichever comes first), with late offline entries routed to the review queue.

## Product Purpose

Hum is a fully open-source (AGPL) Computerized Maintenance Management System (CMMS) that lets industrial maintenance teams run work orders, preventive maintenance, and spare-parts storerooms reliably across plant floors and offices — without losing offline field work or hiding operational readiness issues.

## Positioning

Hum combines four operational mechanisms in one coherent system across web and native mobile:

1. **Lossless offline-first field execution** with explicit 5-state sync visibility (`Saved on device`, `Queued`, `Uploading`, `Synced`, `Needs review`), a Conflict Inbox (field-level conflicts only, never add-only records), and a supervisor review queue for late offline entries (arriving after a work order was `Closed`, `Cancelled`, or marked `Complete` by someone else, an asset was `Retired`, or `Guest` access ended — physical stock and meter readings apply on arrival while only the charge waits; a locked week does not make an entry late).
2. **Strict separation of lifecycle Status from Readiness** (`Ready` / `Not ready` across four readiness checks: parts kitted including non-stock items, machine available, permit or lockout, tools or contractor booked including bought services), re-checked whenever stock, reservations, or orders change.
3. **Crew and shift capacity planning** across every working day of a site's shift pattern (including 7-day and rotating shifts), with optional Locked weeks for schedule compliance and break-in work tracking, plus AI-proposed Draft weeks for the planner to edit and accept.
4. **Human-confirmed inline AI** (voice/photo capture, drafting, and proposals) where every AI change is a proposal a person confirms; the one exception is an outside agent that an admin explicitly grants direct writes (per agent and change type, logged in the audit trail, never safety content or permit or lockout checks). Every feature works fully with AI off.

Commercial & licensing model (`specs/hum-v1.md`, "Free and paid"): all code is AGPL with a contributor agreement and no core/enterprise split — every feature is free to self-host at any number of users or sites. Paid hosted Cloud offers two plans priced per site in headcount bands counting people who do the work at that site (**technicians, team leads, planners, and storekeepers**; a custom role counts if the built-in role it was copied from counts; requesters, viewers, guests, supervisors, managers, and admins never count): **Standard** (the whole product apart from the four Enterprise cloud items) and **Enterprise** (adds SSO and SCIM user provisioning; SAP and other big-ERP connectors built after V1 and joining the plan as they ship; company-wide control including roll-up reports, site groups, multi-step approval chains, and company-pushed policies; and custom roles).

## Operating Context

- **Environments:** Bright sunlit or fluorescent plant floors, noisy production lines, dim mechanical rooms, storerooms, and desktop planning/executive monitors.
- **Connectivity:** Frequent dead zones and intermittent Wi-Fi or cellular signal inside plants.
- **Field rituals & artifacts:** Asset QR scans, permit or lockout checks, multi-asset inspection routes, voice/photo close-out notes, kitting pick lists ("Kit ready"), barcode/QR part scans, partial purchase order receiving, phone cycle counts, and full audit trails.

## Capabilities and Constraints

- **Settled Work Order rules (19 rules, `specs/hum-v1.md`):** **9 lifecycle statuses** (`Requested`, `Approved`, `Planned`, `Scheduled`, `In progress`, `On hold`, `Complete`, `Closed`, **`Cancelled`** — cancelled before Complete with a required reason, locked, kept, not open; skipping a PM cycle cancels its work order); 4 readiness checks (`Ready` / `Not ready`, dynamically re-checked when stock/orders change); Priority levels 1 to 4 from site criticality × urgency table (unscored assets and location-only work orders treated as C; planner override with reason); offline on-the-spot Breakdown/Safety work orders; two-choice `Pass / Fail` checklists plus readings and notes; inline AI voice/photo close-out (`Problem`, `Cause`, `Remedy`, `Time worked`, parts used — offline with AI on marks `Complete` immediately, drafts fields after sync for technician or eligible editor confirmation before `Closed`, and automatic closing waits for confirmation); independent asset `Downtime` (own stop and restart times); Unlocked vs. Locked weeks across all working days of the site's shift pattern (break-in work tracked only after locking; Draft week for AI-proposed schedules); late offline entries on Closed/Cancelled/Complete-by-other WOs, Retired assets, or ended Guest access (not locked weeks; stock and meter readings update on arrival while charges wait in the review queue; late + conflicting entries go to the review queue only; reopen applies only to Closed records; rule 18); field-level conflicts by field, not by person, in the Conflict Inbox (rule 19).
- **Settled Preventive Maintenance rules (14 rules):** Asset PMs plus location-owned multi-asset routes (**time-trigger only in V1**, one work order, checkpoint per asset, compliance scored per checkpoint, Retired assets drop off, all-paused routes record paused with no WO); time, meter, or whichever-comes-first triggers with a **due point** and **governing trigger** (trigger further through its interval when a cycle ends; tie goes to time); fixed schedule default / floating from completion optional; **lead time** in days for time triggers or a **share of the interval** (default 10%, independent of forecast) for meter triggers; one open (not Complete and not Cancelled) work order per PM with fixed catch-up (never duplicates or missed-WO backlogs); same-week PMs on one asset stay separate work orders shown grouped; six cycle outcomes (`on time` inside tolerance window of default `±10%` each side of the governing trigger's due point, `early`, `late` for a work order finished after its window, `overdue` strictly for a fixed PM due point passed while the previous WO was still open, `skipped` with required reason by a team lead or planner cancelling any open WO for that cycle, and `paused` while asset is `Out of service` or `In storage` — **`paused` always wins over `overdue`** — with defined resume rules); meter forecasts from last 30 days of confirmed readings (`"no forecast"` with <2 readings); flagged meter readings saved immediately (never blocked), ignored for due points/forecasts and future comparisons until confirmed or rolled over/replaced (add-only, never Conflict Inbox); two-choice `Pass / Fail` checklists where failed steps prompt linked follow-up work orders while the PM completes; versioned PMs; AI drafts/suggests and a planner approves.
- **Settled Parts, Storeroom & Purchasing rules (14 rules):** `Site › Storeroom › Bin` hierarchy; On hand / Reserved / Available / On order quantities where a reservation never takes more than is available when made (unheld demand shows as a `shortage` on the work order); scan to issue and returns to stock (re-entering at issue cost); zero-stock issue allowed (goes negative, flags cycle count, costed at last average or preferred vendor last price; a part with no cost history and no price is costed at zero and flagged **`"no cost"`** until its first receipt); kitting pick lists with "Kit ready" meeting `parts kitted` (**a picked kit keeps its parts**; if stock later drops below reserved, the **newest unpicked reservation** loses cover first, becomes a shortage, and reverts its work order to `Not ready`); min/max suggested Purchase requests (Hum never orders alone); partial purchase order receipts with non-negative moving-average costing (receipts into negative stock fill the hole first and record cost variance on those units only); non-stock items (`parts kitted`) and bought services (`tools or contractor booked`) bought straight to a work order; phone cycle counts; per-asset spare parts lists; transfers with an `In transit` state; multi-vendor pricing and lead times; serialised repairable parts.
- **Assets, roles & governance:** Asset lifecycle states (`In service`, `Out of service`, `In storage`, `Retired`) separate from live `Condition signal` (`Normal`, `Warning`, `Stopped`); criticality level A–D set by the **highest single answer** of four 1–5 questions (`5 = A`, `4 = B`, `3 = C`, `1–2 = D`, never a sum); **9 built-in roles** (`Requester`, `Viewer`, `Technician`, `Team lead`, `Planner`, `Storekeeper`, `Supervisor`, `Manager`, `Admin`; custom roles billed like the built-in role copied from) + Guest contractor login (not a role), scoped per site and site groups, with full audit trail.
- **AI & outside agents (11 rules):** AI reads, drafts, and proposes; people confirm every change. The sole direct-write exception is an outside agent granted direct writes by an admin (per agent and change type, logged in audit trail, never safety content or permit or lockout checks); by default outside agents propose. Voice recordings follow per-site retention (default 90 days) and can be played only by the **speaker, Supervisors, Managers, and Admins** at that site (other roles see the transcript only). Every feature works fully with AI off.
- **Required glossary terminology (`GLOSSARY.md`):** Use `Storeroom`, `Vendor`, `Purchase request`, `Ready` / `Not ready`, `Permit or lockout`, `Time worked`, `Downtime`, `Lead` (accountable work order technician) vs. `Team lead` (role), `Viewer`, `Crew`, `Priority 1`–`4`, `Cancelled`, `Due point`, `Governing trigger`, `Condition signal` (`Normal`, `Warning`, `Stopped`), `Late entry`, `Shortage`, `No cost`, and exact asset/week/sync state names.
- **Out of scope for V1:** Desktop apps (Windows / macOS), SAP and other big-ERP connectors (post-V1), custom AI models, predictive maintenance beyond threshold triggers, marketing/launch plans, public outreach/posting, any real employer systems, data, or vendors.
- **Explicitly undecided:** Final Cloud headcount band sizes and prices; fair-use Cloud AI allowance.

## Brand Commitments

- **Name:** Hum (subject to pre-launch trademark clearance gate).
- **Locked design system:** Hum Signature System v2 (`Quiet Flow`), specified canonically in `DESIGN.md` (Paper source of truth `01M8VRSAAEZQM9P541T8T9117T` and v1 DNA board `01M8VNHXVJWJZJ65XGAE0XED7J`).
- **Competitor pitfalls to avoid:** Floating AI overlays obstructing form inputs (MaintainX), sterile status-count home screens and broken `"undefined"` columns (UpKeep), web/mobile split-brain workflows (Limble), and watermarked or bare wireframe tables (Atlas CMMS).

## Evidence on Hand

- Settled product specification and glossary in `akinduroifedayo/hum` (`specs/hum-v1.md`, `GLOSSARY.md`).
- 55-screen competitor teardown (`hum-research/competitor-screen-teardown.md` in internal team archive).
- Locked Paper design system (`Hum Signature System v2 — Quiet Flow`, file `01M8VRSAAEZQM9P541T8T9117T`; v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`) and exported renders in `hum-design/signature-v2/`.
- **Absences (do not fabricate):** No real customer testimonials, customer logos, benchmarks, live plant telemetry, or real employer/plant data. All prototypes and screenshots must use invented sample data only.

## Product Principles

- **State honesty over cosmetic polish:** Sync state, offline queues, late entries, zero-stock and no-cost flags, parts shortages, and readiness reasons must always be visible and accurate.
- **Readiness is separate from status:** Lifecycle progress never hides missing parts, permit or lockout, machine access, or tools/contractor checks.
- **Floor-first mobile ergonomics:** Every field flow must work reliably one-handed, with gloves, under glare or low light, and without network access.
- **Human-confirmed AI by default:** AI accelerates capture and planning inline via proposals; people confirm every change (the sole exception is an outside agent with an explicit admin direct-write grant, never touching safety content or permit or lockout checks).
- **One truth across every device:** Web and native mobile (iOS and Android) share the same domain model, rules, and vocabulary.

## Accessibility & Inclusion

- High-contrast legibility across bright plant floors and dim mechanical rooms.
- Glove-friendly mobile touch targets and clear non-color cues alongside status and readiness indicators.
- Tabular numeric clarity and keyboard-navigable workflows on web.
