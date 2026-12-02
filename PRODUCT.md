# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

- **Target V1 production stack:** Web (React) + native iOS and Android (Expo React Native), Node server, PostgreSQL, custom lossless offline sync layer. Desktop apps (Windows / macOS) are out of scope for V1.
- **Current design artifacts:** Canonical `DESIGN.md` (`Hum Signature System v2 — Quiet Flow`), Paper design files (`01M8VRSAAEZQM9P541T8T9117T` and v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`), and pre-production prototypes.

## Users

- **Requester:** Submits maintenance requests via QR code scan or link with zero account required and follows status by link or email.
- **Technician:** Executes work orders, PMs, and routes on a phone at the asset, often wearing nitrile or work gloves on intermittent signal.
- **Lead:** Accountable technician on assigned work orders; coordinates crew floor work and can skip a PM cycle with a required reason.
- **Planner:** Triages requests, manages PM schedules and readiness checks, and builds Unlocked and Locked weekly schedules by crew and shift (including reviewing Hum's AI-proposed Draft week).
- **Storekeeper:** Runs storerooms — issuing, returning, kitting pick lists, receiving purchase orders, transferring stock, and running phone cycle counts on web and phone.
- **Supervisor:** Reviews Complete work orders, closes and locks them (or reopens with a reason), and handles floor approvals and exceptions on web and phone.
- **Manager:** Reviews reliability, downtime, compliance, cost, and backlog health across sites on web and phone.
- **Admin:** Manages sites, site groups, roles, permissions, imports, integrations, and audit trails primarily on web with day-to-day phone visibility.
- **Guest (contractor):** Limited guest login scoped to assigned work orders for a set period or until closed.

## Product Purpose

Hum is a fully open-source (AGPL) Computerized Maintenance Management System (CMMS) that lets industrial maintenance teams run work orders, preventive maintenance, and spare-parts storerooms reliably across plant floors and offices — without losing offline field work or hiding operational readiness issues.

## Positioning

Hum combines four operational mechanisms in one coherent system across web and native mobile:

1. **Lossless offline-first field execution** with explicit 5-state sync visibility (`Saved on device`, `Queued`, `Uploading`, `Synced`, `Needs review`) and a Conflict Inbox so field entries never silently disappear.
2. **Strict separation of lifecycle Status from Readiness** (`Ready` / `Not ready` across four readiness checks: parts kitted, machine available, permit or lockout, tools or contractor booked) so planners and technicians always see whether a work order can start.
3. **Crew and shift capacity planning** with optional Locked weeks for schedule compliance and break-in work tracking, plus AI-proposed Draft weeks for the planner to edit and accept.
4. **Human-confirmed inline AI** (voice/photo capture, drafting, and proposals) where a person always confirms before any change takes effect — never autonomous purchasing or silent edits.

Commercial & licensing model (`specs/hum-v1.md`, "Free and paid"): all code is AGPL with no core/enterprise split — every feature is free to self-host at any number of users or sites. Paid hosted Cloud offers two plans priced per site in headcount bands: **Standard** (the full product apart from the four Enterprise cloud items) and **Enterprise** (adds single sign-on and user provisioning, big-ERP connectors such as SAP, company-wide control including site groups and roll-up reports, and custom roles).

## Operating Context

- **Environments:** Bright sunlit or fluorescent plant floors, noisy production lines, dim mechanical rooms, storerooms, and desktop planning/executive monitors.
- **Connectivity:** Frequent dead zones and intermittent Wi-Fi or cellular signal inside plants.
- **Field rituals & artifacts:** Asset QR scans, permit or lockout checks, multi-asset inspection routes, voice/photo close-out notes, kitting pick lists ("Kit ready"), barcode/QR part scans, partial purchase order receiving, phone cycle counts, and full audit trails.

## Capabilities and Constraints

- **Settled Work Order rules (17 rules, `specs/hum-v1.md`):** 8 lifecycle statuses (`Requested`, `Approved`, `Planned`, `Scheduled`, `In progress`, `On hold`, `Complete`, `Closed`), 4 readiness checks (`Ready` / `Not ready`), Priority levels 1 to 4, 5 sync states + Conflict Inbox, inline AI voice/photo close-out (`Problem`, `Cause`, `Remedy`, `Time worked`, parts used), independent asset `Downtime` (own stop and restart times), Unlocked vs. Locked weeks (break-in work tracked only after locking; Draft week for AI-proposed schedules).
- **Settled Preventive Maintenance rules (14 rules):** Asset PMs plus multi-asset routes (one work order, one checkpoint per asset); time, meter, or first-of triggers with forecast meter due dates; fixed schedule default / floating optional per PM; lead-time work order generation (one open work order per PM); same-week PMs on one asset stay separate work orders shown grouped; skipping requires a reason and counts as missed; failed checklist steps prompt a linked follow-up work order while the PM still completes; AI drafts and proposes and a planner confirms.
- **Settled Parts, Storeroom & Purchasing rules (14 rules):** `Site › Storeroom › Bin` hierarchy; On hand / Reserved / Available / On order quantities; scan to issue; returns to stock; issuing at zero stock is allowed and flags a cycle count; kitting pick list with a "Kit ready" step that meets the parts kitted readiness check; min/max suggested Purchase requests (Hum never orders alone); non-stock items and services bought straight to a work order; phone cycle counts; per-asset spare parts list; transfers with an `In transit` state; Vendors with price and lead time; serialised repairable parts.
- **Assets, roles & governance:** Asset states (`In service`, `Out of service`, `In storage`, `Retired`); 8 built-in roles (`Requester`, `Technician`, `Lead`, `Planner`, `Storekeeper`, `Supervisor`, `Manager`, `Admin`) + Guest contractor login, scoped per site and site groups, with full audit trail.
- **Required glossary terminology (`GLOSSARY.md`):** Use `Storeroom`, `Vendor`, `Purchase request`, `Ready` / `Not ready`, `Permit or lockout`, `Time worked`, `Downtime`, `Lead`, `Crew`, `Priority 1`–`4`, and exact asset/sync state names.
- **Out of scope for V1:** Desktop apps (Windows / macOS), custom AI models, predictive maintenance beyond threshold triggers, marketing/launch plans.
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

- **State honesty over cosmetic polish:** Sync state, offline queues, zero-stock flags, and readiness reasons must always be visible and accurate.
- **Readiness is separate from status:** Lifecycle progress never hides missing parts, permit or lockout, machine access, or tools/contractor checks.
- **Floor-first mobile ergonomics:** Every field flow must work reliably one-handed, with gloves, under glare or low light, and without network access.
- **Human-confirmed AI only:** AI accelerates capture and planning inline via proposals; people always confirm changes and purchases.
- **One truth across every device:** Web and native mobile (iOS and Android) share the same domain model, rules, and vocabulary.

## Accessibility & Inclusion

- High-contrast legibility across bright plant floors and dim mechanical rooms.
- Glove-friendly mobile touch targets and clear non-color cues alongside status and readiness indicators.
- Tabular numeric clarity and keyboard-navigable workflows on web.
