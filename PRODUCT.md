# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

- **Target V1 production stack:** Web (React) + native iOS and Android (Expo React Native), Node server, PostgreSQL, custom lossless offline sync layer. Desktop apps (Windows / macOS) are out of scope for V1.
- **Current design artifacts:** Canonical `DESIGN.md` (`Hum Signature System v2 — Quiet Flow`), Paper design files (`01M8VRSAAEZQM9P541T8T9117T` and v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`), and pre-production prototypes.

## Users

- **Requester:** Submits maintenance requests via QR code scan or link with zero account required (rate-limited per code/device and photo-capped; admin can require sign-in per site) and follows status by link or email.
- **Viewer:** Read-only role; reads everything at their site and changes nothing.
- **Technician:** Executes work orders, PMs, and routes on a phone at the asset, often wearing nitrile or work gloves on intermittent signal.
- **Team lead:** Built-in role coordinating crew floor work and able to skip a PM cycle with a required reason. (Distinct from the work order **lead**, which is whichever technician is accountable for a specific work order.)
- **Planner:** Triages requests, manages PM schedules and readiness checks, and builds Unlocked and Locked weekly schedules by crew and shift (including reviewing Hum's AI-proposed Draft week).
- **Storekeeper:** Runs storerooms — issuing, returning, kitting pick lists, receiving purchase orders, transferring stock, and running phone cycle counts on web and phone.
- **Supervisor:** Reviews Complete work orders, closes and locks them (or reopens with a reason), reviews late offline entries in the supervisor review queue, and handles floor approvals and exceptions on web and phone.
- **Manager:** Reviews reliability, downtime, compliance, cost, and backlog health across sites on web and phone.
- **Admin:** Manages sites, site groups, roles, permissions, imports, integrations, AI provider and agent direct-write grants, and audit trails primarily on web with day-to-day phone visibility.
- **Guest (contractor login, not a role):** Limited guest login scoped to assigned work orders; access ends on a set date or when the last assigned work order is Closed (whichever comes first), with late offline entries routed to the supervisor review queue.

## Product Purpose

Hum is a fully open-source (AGPL) Computerized Maintenance Management System (CMMS) that lets industrial maintenance teams run work orders, preventive maintenance, and spare-parts storerooms reliably across plant floors and offices — without losing offline field work or hiding operational readiness issues.

## Positioning

Hum combines four operational mechanisms in one coherent system across web and native mobile:

1. **Lossless offline-first field execution** with explicit 5-state sync visibility (`Saved on device`, `Queued`, `Uploading`, `Synced`, `Needs review`), a Conflict Inbox (field-level conflicts, never add-only records), and a supervisor review queue for late offline entries on Closed or locked records.
2. **Strict separation of lifecycle Status from Readiness** (`Ready` / `Not ready` across four readiness checks: parts kitted including non-stock items, machine available, permit or lockout, tools or contractor booked including bought services), re-checked whenever stock, reservations, or orders change.
3. **Crew and shift capacity planning** with optional Locked weeks for schedule compliance and break-in work tracking, plus AI-proposed Draft weeks for the planner to edit and accept.
4. **Human-confirmed inline AI** (voice/photo capture, drafting, and proposals) where every AI change is a proposal a person confirms; outside agents propose by default and write directly only where an admin explicitly grants it (per agent and change type, logged in the audit trail, never safety content or permit or lockout checks). Every feature works fully with AI off.

Commercial & licensing model (`specs/hum-v1.md`, "Free and paid"): all code is AGPL with a contributor agreement and no core/enterprise split — every feature is free to self-host at any number of users or sites. Paid hosted Cloud offers two plans priced per site in headcount bands counting people who do the work at that site (**technicians, team leads, planners, and storekeepers**; requesters, viewers, guests, supervisors, managers, and admins never count): **Standard** (the whole product apart from the four Enterprise cloud items) and **Enterprise** (adds SSO and SCIM user provisioning, SAP and other big-ERP connectors, company-wide control including roll-up reports, site groups, multi-step approval chains, and company-pushed policies, and custom roles).

## Operating Context

- **Environments:** Bright sunlit or fluorescent plant floors, noisy production lines, dim mechanical rooms, storerooms, and desktop planning/executive monitors.
- **Connectivity:** Frequent dead zones and intermittent Wi-Fi or cellular signal inside plants.
- **Field rituals & artifacts:** Asset QR scans, permit or lockout checks, multi-asset inspection routes, voice/photo close-out notes, kitting pick lists ("Kit ready"), barcode/QR part scans, partial purchase order receiving, phone cycle counts, and full audit trails.

## Capabilities and Constraints

- **Settled Work Order rules (19 rules, `specs/hum-v1.md`):** 8 lifecycle statuses (`Requested`, `Approved`, `Planned`, `Scheduled`, `In progress`, `On hold`, `Complete`, `Closed`); 4 readiness checks (`Ready` / `Not ready`, dynamically re-checked when stock/orders change); Priority levels 1 to 4 from site criticality × urgency table (planner override with reason); offline on-the-spot Breakdown/Safety work orders; two-choice `Pass / Fail` checklists plus readings and notes; inline AI voice/photo close-out (`Problem`, `Cause`, `Remedy`, `Time worked`, parts used — offline with AI on marks `Complete` immediately and drafts fields after sync for technician confirmation before `Closed`); independent asset `Downtime` (own stop and restart times); Unlocked vs. Locked weeks (break-in work tracked only after locking; Draft week for AI-proposed schedules); late offline entries kept on Closed/locked records and routed to the supervisor review queue (rule 18); field-level conflicts by field, not by person, in the Conflict Inbox (rule 19).
- **Settled Preventive Maintenance rules (14 rules):** Asset PMs plus location-owned multi-asset routes (one work order, checkpoint per asset, compliance scored per checkpoint); time, meter, or whichever-comes-first triggers with forecast meter due dates; fixed grid default / floating from completion optional; lead time shorter than interval; one open (not yet Complete) work order per PM with fixed catch-up (never duplicates or missed-WO backlogs); same-week PMs on one asset stay separate work orders shown grouped; six cycle outcomes (`on time` inside tolerance window of default `±10%` each side, `early`, `late`, `overdue`, `skipped` with required reason by a team lead or planner, and `paused` while asset is `Out of service` or `In storage`, with defined resume rules on return to `In service`); flagged meter readings saved immediately (never blocked) and held from moving due points until confirmed or rolled over/replaced (add-only, never Conflict Inbox); two-choice `Pass / Fail` checklists where failed steps prompt linked follow-up work orders while the PM completes; versioned PMs; AI drafts/suggests and a planner approves.
- **Settled Parts, Storeroom & Purchasing rules (14 rules):** `Site › Storeroom › Bin` hierarchy; On hand / Reserved / Available / On order quantities where reservations are capped at available (reserved never exceeds on hand; unheld demand shows as a `shortage` on the work order); scan to issue and returns to stock; zero-stock issue allowed (goes negative, flags cycle count, costed at last average); kitting pick lists with "Kit ready" meeting `parts kitted` (if stock later drops below reserved, affected last-in work orders lose cover first and revert to `Not ready`); min/max suggested Purchase requests (Hum never orders alone); partial purchase order receipts with non-negative moving-average cost and negative-stock cost variance tracking; non-stock items (`parts kitted`) and bought services (`tools or contractor booked`) bought straight to a work order; phone cycle counts; per-asset spare parts lists; transfers with an `In transit` state; multi-vendor pricing and lead times; serialised repairable parts.
- **Assets, roles & governance:** Asset lifecycle states (`In service`, `Out of service`, `In storage`, `Retired`) separate from live `Condition signal` (`Normal`, `Warning`, `Stopped`); **9 built-in roles** (`Requester`, `Viewer`, `Technician`, `Team lead`, `Planner`, `Storekeeper`, `Supervisor`, `Manager`, `Admin`) + Guest contractor login (not a role), scoped per site and site groups, with full audit trail.
- **AI & outside agents (11 rules):** AI reads, drafts, and proposes; people confirm every change. Outside agents connect via API/MCP and propose by default; direct writes require an explicit admin grant (per agent and change type, logged in audit trail, never safety content or permit or lockout checks). Voice recordings follow per-site retention (default 90 days) and full export. Every feature works fully with AI off.
- **Required glossary terminology (`GLOSSARY.md`):** Use `Storeroom`, `Vendor`, `Purchase request`, `Ready` / `Not ready`, `Permit or lockout`, `Time worked`, `Downtime`, `Lead` (accountable work order technician) vs. `Team lead` (role), `Viewer`, `Crew`, `Priority 1`–`4`, `Condition signal` (`Normal`, `Warning`, `Stopped`), `Late entry`, `Shortage`, and exact asset/week/sync state names.
- **Out of scope for V1:** Desktop apps (Windows / macOS), custom AI models, predictive maintenance beyond threshold triggers, marketing/launch plans, public outreach/posting, any real employer systems, data, or vendors.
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

- **State honesty over cosmetic polish:** Sync state, offline queues, late entries, zero-stock flags, parts shortages, and readiness reasons must always be visible and accurate.
- **Readiness is separate from status:** Lifecycle progress never hides missing parts, permit or lockout, machine access, or tools/contractor checks.
- **Floor-first mobile ergonomics:** Every field flow must work reliably one-handed, with gloves, under glare or low light, and without network access.
- **Human-confirmed AI by default:** AI accelerates capture and planning inline via proposals; people confirm every change (outside agents propose by default and write directly only where an admin grants it, never touching safety content or permit or lockout checks).
- **One truth across every device:** Web and native mobile (iOS and Android) share the same domain model, rules, and vocabulary.

## Accessibility & Inclusion

- High-contrast legibility across bright plant floors and dim mechanical rooms.
- Glove-friendly mobile touch targets and clear non-color cues alongside status and readiness indicators.
- Tabular numeric clarity and keyboard-navigable workflows on web.
