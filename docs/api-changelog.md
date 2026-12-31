# API changelog

What changed in Hum's API, newest first. Every Hum shows this list at `/api/docs`. A removal or a change is listed here at least 90 days before it happens (`specs/hum-v1.md`, *API and MCP rules* 3).

## Version 1

A gateway can send what it reads from machines with `POST /api/sites/{siteId}/machine-events/{feedId}`, and test with `…/test`. The key's integration needs a machine feed that a site Admin turned on; without one Hum answers with the new code `feed_off`.

New reads: `GET /api/sites/:siteId/work-movement` answers how unfinished work changed over chosen dates, with what is unfinished now, and `/work-movement/jobs` lists the work orders behind those figures, in pages that each carry the whole list's figures. If the list changes between pages, the next page answers `records_changed`: start again from the first. Agents get both as the MCP tools `get_work_movement` and `list_work_movement_jobs`.

An asset now has `latest_stop`: its running stop, or its latest, including one with no work order. Its `work_order_id` is null then, and also when the key can't open that work order. `downtime` keeps its meaning, the latest stop with a work order, so read `latest_stop` to know whether the machine is stopped now. Both say whether the stop was `planned`, `unplanned` or `unknown`, and `start_uncertain` is true when `stopped_at` is only when the machine was seen stopped.

A work order's checklist (`GET /api/work-orders/{id}/checklist`) now includes `findings`: its failed steps and out-of-range readings, the work that answers each, who leads that work and any reason no action is needed. `answer_id` is the id its answer was sent with.

The automation rules list can now include an optional `unavailable` array when Hum cannot read a rule. Each entry gives its id, name, version and position in the full list. An entry still off since the restore includes `restored_on`, the site date or null when unknown.

A rule in that list can now have an action of the new kind `webhook`. Its `webhook` is always null for a key: which webhook a rule calls, and its name, are for the people who build rules.

The first version: reads of the records an agent's roles may see, proposals and granted direct writes for work orders, assets, locations, requests, meter readings and comments on work orders, new requests raised for triage, audit trail exports, QR labels, and the MCP server.
