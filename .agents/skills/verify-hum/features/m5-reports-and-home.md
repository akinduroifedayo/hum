# Milestone 5 checks for Reports and Home

Use the [verification fixture and accounts](README.md) on a disposable D02 installation. Keep AI off for these recipes. Capture the starting state, the action, the result and the signed-in readback. Record the revision and the surface for each run.

## Reports on web and phone

- **Web:** Sign in as Priya, open **Reports**, and switch between **Backlog** and **PM compliance**.
- **Phone:** Open **Reports**, from the tab bar or **More**. Backlog is on the Reports screen. Open **PM compliance** from its entry above Backlog and return to Reports when finished.

1. In Backlog, record the site, refresh time, order count, known labour hours and number of missing estimates. Open a matching order and return. Apply a location or priority filter and check the displayed population against the selected scope. Check the whole-site limits separately using the [Sites recipe](sites.md), then confirm the filtered report omits the whole-site judgement.
2. If the fixture has dated Backlog history, inspect the comparison and check each period's records. On a fresh fixture, verify the missing-history state when the earlier period is unavailable. Keep missing history separate from a successful zero and from an unchanged count.
3. In PM compliance, select a date range and inspect the current and previous periods. Check the dates, the on-time and due counts, and the counted cycles available to the reader. Capture the missing-history state if the selected dates predate the fixture's records.

Read back `GET /api/sites/:siteId/backlog`, `GET /api/sites/:siteId/backlog/change`, or `GET /api/sites/:siteId/pm-compliance` with the same site and relevant date parameters. The [web report selector](../../../../apps/web/src/reports/ReportViews.tsx) and [phone shell](../../../../apps/mobile/src/shell/PhoneShell.tsx) define these entry points.

## My requests on phone Home

1. Sign in as the base fixture's Requester, Owen Clarke (`owen.clarke@example.test`), at D02. Open **Home**, then **My requests** or an individual request row on Home. Check the seeded Sent, Approved, Merged and Rejected examples. Read back `GET /api/sites/:siteId/my-requests` as Owen.
2. In a separate Priya session, make a visible update to one of Owen's requests through Requests triage. Send the phone app to the background and bring it back to sync Owen's Home without opening the updated request first. Check its unread marker and accessible row announcement. Open the request, return, and verify the marker clears.
3. Check that any linked work-order status is limited to the permitted status text. Confirm private notes and other people's requests are absent. Record the result separately from the signed-in report checks.

The [Requester Home model](../../../../apps/mobile/src/home/role-today.ts), [request screen](../../../../apps/mobile/src/requests/MyRequests.tsx) and [requester API test](../../../../apps/server/test/my-requests-1309.test.ts) cover the row state and the read boundary.

## Local server checks

Use these source-linked tests for the routes and fixture states below. Run them from the checkout root with `DATABASE_URL` unset so the repository's test harness owns its PostgreSQL cluster. Use the embedded PostgreSQL tools if provided by the local environment. Record the exact test files and their results as server evidence.

| Check | Route and fixture evidence |
| --- | --- |
| Report library and runs | Use the signed-in site routes `GET /api/sites/:siteId/report-library`, `POST /api/sites/:siteId/report-runs`, and `GET /api/sites/:siteId/report-runs/:id/evidence`. Check the prior-period access and expiry cases using the [previous-period fixture](../../../../apps/server/test/report-previous-access-1269.test.ts). |
| Report exports | Use the [export routes](../../../../apps/server/src/report-export-routes.ts) under `/api/sites/:siteId/report-runs/:id/exports). Compare each period's records and dates, including downtime clipped to the previous period's cutoff. Inspect summary CSV, detail CSV and PDF for consistent labels when shifts share a name. Use the [source-period fixture](../../../../apps/server/test/report-export-source-periods-1269.test.ts) and [shift fixture](../../../../apps/server/test/report-export-shifts-1297.test.ts). |
| Home report pins | Read `GET /api/sites/:siteId/home-report-pins`. Use the [pin integration fixture](../../../../apps/server/test/report-integration-1277-1299.test.ts) for deletion preview, stale revision refusal, replacement destination and access loss for a pinned report's run and export. |
| Handover and scheduled delivery | Use the [handover routes](../../../../apps/server/src/report-handover-routes.ts) and the [supervisor journey fixture](../../../../apps/server/test/report-supervisor-journey-1300.test.ts). Compare the report figure with the handover PDF and the recipient-scoped summary. Revoke access between queueing and sending, then check the outcome and Admin delivery-log readback. Keep delivery in the injected test sender. |

For a focused report run:

```sh
env -u DATABASE_URL node --test --test-concurrency=1 \
  apps/server/test/report-previous-access-1269.test.ts \
  apps/server/test/report-export-source-periods-1269.test.ts \
  apps/server/test/report-export-shifts-1297.test.ts \
  apps/server/test/report-integration-1277-1299.test.ts
```
