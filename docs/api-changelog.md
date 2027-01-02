# API changelog

What changed in Hum's API, newest first. Every Hum shows this list at `/api/docs`. A removal or a change is listed here at least 90 days before it happens (`specs/hum-v1.md`, *API and MCP rules* 3).

## Version 1

A gateway can show that it is there with `POST /api/sites/{siteId}/machine-events/{feedId}/heartbeat`, and say there that it has sent, or lost, every event of a period. An Admin sets how often Hum expects one. Without that, and for a gateway that sends none, nothing changes.

Each of the `receipts` for machine events also has `evidence`, `evidence_reason`, `evidence_message` and `evidence_mapping`. They say what Hum can take the event as evidence of, read with the setup that was approved when it happened. An event from a time with no approved setup, such as before the feed was first turned on, or from more than 7 days before it arrived, is `not_eligible`. Every other field answers as before, so an event can be `accepted` and `not_eligible`.

New read: `GET /api/sites/:siteId/cost-report` answers every maintenance charge over chosen dates, and over the days before, each with its job, its assets and its currency. Labour is left out for a key that may not see labour cost. `dates.previous` is the earlier range asked for, and `previous` its figures. The range comes even when the figures are withheld: then `previous` is null and `withheld` says why. It is `labour` for a key that may not see labour cost, `rates` for one that sees it but may not know which time had no rate, and `records` when Hum's records here start after the earlier range did. With `compare=none` all three are null. Agents get it as the MCP tool `get_cost_report`.

Cost figures in site performance and a report's numbers can now carry `other_currencies`: the charges left out because they were made while the site used another currency, each currency with its own total and number of records. It is there only when something is left out. Those charges are never added to `value`, which is null when every charge is in another currency. When the earlier period is the one that leaves money out, the change is `no_data` with `before_other_currencies`.

New read: `GET /api/sites/:siteId/repeat-breakdowns` answers which breakdowns in a period had an earlier one in the 30 days before, on the same machine with the same recorded problem, with both failed components. Agents get it as the MCP tool `list_repeat_breakdowns`.

A gateway can send what it reads from machines with `POST /api/sites/{siteId}/machine-events/{feedId}`, and test with `…/test`. The key's integration needs a machine feed that a site Admin turned on; without one Hum answers with the new code `feed_off`.

`GET /api/sites/:siteId/work-movement` can also answer the dates by day, week or month: send `series` with one size or two, such as `day,week`, and `quiet_days` for up to 7 days either side. Without `series` the answer is as before. The new read `/work-movement/moves` lists the moves behind the dates or one of those days, weeks or months, newest first and in pages, and agents get it as the MCP tool `list_work_movement_moves`. It answers `figures_changed` when the figures it was opened from are out of date. Too many days, weeks and months for one answer are refused with `too_many_buckets`.

New reads: `GET /api/sites/:siteId/work-movement` answers how unfinished work changed over chosen dates, with what is unfinished now, and `/work-movement/jobs` lists the work orders behind those figures, in pages that each carry the whole list's figures. If the list changes between pages, the next page answers `records_changed`: start again from the first. Agents get both as the MCP tools `get_work_movement` and `list_work_movement_jobs`.

An asset now has `latest_stop`: its running stop, or its latest, including one with no work order. Its `work_order_id` is null then, and also when the key can't open that work order. `downtime` keeps its meaning, the latest stop with a work order, so read `latest_stop` to know whether the machine is stopped now. Both say whether the stop was `planned`, `unplanned` or `unknown`, and `start_uncertain` is true when `stopped_at` is only when the machine was seen stopped.

A work order's checklist (`GET /api/work-orders/{id}/checklist`) now includes `findings`: its failed steps and out-of-range readings, the work that answers each, who leads that work and any reason no action is needed. `answer_id` is the id its answer was sent with.

The automation rules list can now include an optional `unavailable` array when Hum cannot read a rule. Each entry gives its id, name, version and position in the full list. An entry still off since the restore includes `restored_on`, the site date or null when unknown.

A rule in that list can now have an action of the new kind `webhook`. Its `webhook` is always null for a key: which webhook a rule calls, and its name, are for the people who build rules.

The first version: reads of the records an agent's roles may see, proposals and granted direct writes for work orders, assets, locations, requests, meter readings and comments on work orders, new requests raised for triage, audit trail exports, QR labels, and the MCP server.
