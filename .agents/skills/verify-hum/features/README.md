# Hum verification map

Start with [launch, doctor, controls and evidence](../SKILL.md). These journeys use one disposable installation of Northfield Foods, site **Dallas Plant 02 (D02)**, seeded by [dev-fixture.mjs](../../../../scripts/dev-fixture.mjs). Read the synthetic password from `const password` in `scripts/dev-fixture.mjs`. The launcher redacts it from the fixture log. Sign in through the real form. A role preview or development sync-state switch can render the same words without touching the installation.

| Fixture account | Role at D02 |
| --- | --- |
| ada.admin@example.test | Ada Admin, company Admin |
| priya.nair@example.test | Priya Nair, Planner |
| sam.kim@example.test | Sam Kim, Supervisor |
| dana.reyes@example.test | Dana Reyes, Technician |
| luis.ortega@example.test | Luis Ortega, Storekeeper |

Two fixture modes cover states the full fixture can't reach:

- **Checklist not yet on the phone:** the fixture adds `Inspect palletizer PZ-1 guards` (Dana leads) with no checklist. Let the phone sync it, then run the fixture again with `--add-checklist`. Answer the phone's next `POST /api/sync/pull` with HTTP 400 `{"error":"cursor_refused","sites":["<D02 id>"]}` so it downloads D02 again, and fail that pull (HTTP 503, or go offline). The order stays on screen and its checklist is not known yet: online it shows Couldn’t load checklist, offline No connection. Let the pull through and the three steps fill in.
- **Empty Audit trail:** on a new database, run the fixture with `--empty-company` instead. It does the first run only (Ada Admin, D02) and removes that run's audit entries, so the Audit trail starts empty, company-wide entries included. Don't run the full fixture on that database afterwards.

Start each journey on the named site and check the role before acting. On a phone, "site sheet" means the control labelled `Dallas Plant 02, site and account`. When a web tray is collapsed, open the named tray to reveal its controls. Use a separate signed-in session for a second actor. Read API receipts from the authenticated local installation, substituting IDs returned by Hum. Keep action, result and receipt evidence per platform. If a prerequisite fails, record that failure and the entry point affected.

| Feature | Start here to prove |
| --- | --- |
| [Sites](sites.md) | Add a second site and check its badge and settings |
| [People and roles](people-and-roles.md) | Grant and restore one site role |
| [Assets](assets.md) | Find one seeded motor, edit and audit it from each platform |
| [Asset types](asset-types.md) | Create a custom type and find it in the asset picker |
| [Locations](locations.md) | Add a child location and verify its issued code and path |
| [QR labels](qr-labels.md) | Download a label and resolve its asset |
| [Flags](flags.md) | Report equipment and return a handler’s decision to the reporter |
| [Sync and offline](sync-and-offline.md) | Save offline, reopen, reconnect and confirm the server copy |
| [Conflict Inbox](conflict-inbox.md) | Produce and settle competing edits to one field |
| [Review queue](review-queue.md) | Decide an edit that reached Hum after retirement |
| [Audit trail](audit-trail.md) | Trace an edit from record Activity to the ledger and CSV |
| [AI settings](ai-settings.md) | Inspect site controls and the persisted provider mode |
| [Work orders](work-orders.md) | Create work on the motor and advance its status |
| [Batch seeds](batch-seeds.md) | Extra records for device check batches: a checklist that arrives late, an empty Audit trail, a locked person, all four asset states, long names, locked and draft weeks |
| [Milestone 5 checks](m5-reports-and-home.md) | Build, publish and drill into a report, then check drafts, snapshots, delivery, Home by role, Ask Hum and the phone’s Reports |
| [Milestone 2 journey](m2-journey.md) | The #179 work check: QR report to guest job to close, on one demo company, with web stage scripts |
