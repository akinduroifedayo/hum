# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

- **Target production stack:** Web (React) + native iOS and Android (Expo React Native), with possible future Windows and macOS desktop apps.
- **Current design artifacts:** Canonical `DESIGN.md` (`Hum Signature System v2 — Quiet Flow`), Paper design files (`01M8VRSAAEZQM9P541T8T9117T` and v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`), and static HTML/CSS/JS interactive prototypes (pre-production).

## Users

- **Technician:** Executes work orders, PMs, and routes on a phone at the machine, often wearing nitrile or work gloves on intermittent signal.
- **Lead / Supervisor:** Coordinates floor work, reviews exceptions, approves completions, and balances daily crew execution on web and phone.
- **Planner:** Builds Draft and Locked weekly schedules against shift capacity, manages PM calendars, and confirms work order readiness on web and phone.
- **Storekeeper:** Runs the parts crib — issuing, returning, kitting, receiving, transferring, and cycle-counting inventory on web and phone.
- **Maintenance Manager:** Reviews reliability, downtime, compliance, and backlog health across sites on web and phone.
- **Admin:** Manages sites, site groups, roles, permissions, and audit trails primarily on web with day-to-day phone visibility.
- **Requester:** Submits maintenance requests via QR code scan with zero account required.
- **Contractor (guest):** Limited guest login scoped to assigned work.

## Product Purpose

Hum is an open-core Computerized Maintenance Management System (CMMS) that lets industrial maintenance teams execute work orders, preventive maintenance, and spare-parts storeroom operations reliably across plant floors and offices — without losing offline field work or hiding operational blockers.

## Positioning

Hum combines four operational mechanisms in one coherent system across web and native mobile:

1. **Lossless offline-first field execution** with explicit 5-state sync visibility and a Conflict Inbox so field entries never silently disappear.
2. **Strict separation of lifecycle Status from 4-gate Readiness** (Parts, Machine, Permit/Lockout, Tools/Contractor) so planners and technicians always see whether a job is truly ready to start.
3. **Shift-based crew capacity planning** with explicit Draft Week and Locked Week scheduling.
4. **Human-confirmed inline AI** (voice/photo capture, drafting, and suggestions) where people always review and approve before actions take effect — never autonomous purchasing or silent edits.

Commercial model: open-core with a free self-hosted core and a paid cloud Enterprise tier (custom roles, SSO, big-ERP connectors, company-wide multi-site control).

## Operating Context

- **Environments:** Bright sunlit or fluorescent plant floors, noisy production lines, dim mechanical rooms, parts cribs, and desktop planning/executive monitors.
- **Connectivity:** Frequent dead zones and intermittent Wi-Fi or cellular signal inside plants.
- **Field rituals & artifacts:** Equipment QR scans, Lockout/Tagout (LOTO) permits, multi-asset inspection routes, voice/photo close-out notes, kitting pick lists ("Kit ready"), barcode/QR part scans, partial PO receiving, phone cycle counts, and full audit trails.

## Capabilities and Constraints

- **Settled Work Order rules (17 rules, `akinduroifedayo/hum` `specs/hum-v1.md`):** 8 lifecycle statuses, 4 readiness gates, 5 sync states + Conflict Inbox, inline AI voice/photo close-out, independent asset downtime tracking, Draft Week + Locked Week scheduling.
- **Settled Preventive Maintenance rules (14 rules):** Asset PMs plus multi-asset routes (one work order, one checkpoint per asset); time, meter, or first-of triggers with forecast meter due dates; fixed schedule default / floating optional per PM; lead-time WO generation (one open WO per PM); same-week PMs on one asset stay separate WOs shown grouped; skipping requires a reason and counts as missed; failed checklist steps prompt a linked follow-up WO while the PM still completes; AI drafts/suggests and a planner approves.
- **Settled Parts, Storeroom & Purchasing rules (14 rules):** `Site › Storeroom › Bin` hierarchy; On hand / Reserved / Available / On order quantities; scan to issue; returns to stock; issuing at zero stock is allowed and flags a cycle count; kitting pick list with a "Kit ready" step that satisfies the Parts readiness check; min/max suggested Purchase requests (Hum never orders alone); non-stock items and services bought directly to a WO; phone cycle counts; per-asset spare parts list; transfers with an `In transit` state; Vendors with price and lead time; serialized repairable parts.
- **Roles & governance:** 8 built-in roles + guest contractor login, scoped per site and site groups, with full audit trail.
- **Required glossary terminology:** Use **Storeroom** (not Room), **Vendor**, and **Purchase request**.
- **Explicitly undecided:**
  - Possible Windows and macOS desktop apps (scoped as a future consideration, not yet committed to a target framework).
  - Final public pricing numbers and packaging details.

## Brand Commitments

- **Name:** Hum.
- **Locked design system:** Hum Signature System v2 (`Quiet Flow`), specified canonically in `DESIGN.md` (Paper source of truth `01M8VRSAAEZQM9P541T8T9117T` and v1 DNA board `01M8VNHXVJWJZJ65XGAE0XED7J`).
- **Competitor pitfalls to avoid:** Floating AI overlays obstructing form inputs (MaintainX), sterile status-count home screens and broken `"undefined"` columns (UpKeep), web/mobile split-brain workflows (Limble), and watermarked or bare wireframe tables (Atlas CMMS).

## Evidence on Hand

- Settled product specification and glossary in private repository `akinduroifedayo/hum` (`specs/hum-v1.md`, `GLOSSARY.md`).
- 55-screen competitor teardown (`hum-research/competitor-screen-teardown.md` in internal team archive).
- Locked Paper design system (`Hum Signature System v2 — Quiet Flow`, file `01M8VRSAAEZQM9P541T8T9117T`; v1 DNA `01M8VNHXVJWJZJ65XGAE0XED7J`) and exported renders in `hum-design/signature-v2/`.
- Prior PULSE exploration renders in `hum-design/pulse-system/` and `hum-design/pulse-craft/`.
- **Absences (do not fabricate):** No real customer testimonials, customer logos, benchmarks, live plant telemetry, or real employer/plant data. All prototypes and screenshots must use invented sample data only.

## Product Principles

- **State honesty over cosmetic polish:** Sync state, offline queues, zero-stock flags, and blockers must always be visible and accurate.
- **Readiness is separate from status:** Lifecycle progress never hides missing parts, permits, machine access, or tools.
- **Floor-first mobile ergonomics:** Every field flow must work reliably one-handed, with gloves, under glare or low light, and without network access.
- **Human-confirmed AI only:** AI accelerates capture and planning inline; humans always approve changes and purchases.
- **One truth across every device:** Web, mobile, and any future desktop client share the same domain model, rules, and vocabulary.

## Accessibility & Inclusion

- High-contrast legibility across bright plant floors and dim mechanical rooms.
- Glove-friendly mobile touch targets and clear non-color cues alongside status and readiness indicators.
- Tabular numeric clarity and keyboard-navigable workflows on desktop.
