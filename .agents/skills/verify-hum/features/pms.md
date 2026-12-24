# PMs

A preventive maintenance schedule (PM) raises work orders on a calendar, a meter, or whichever comes first.

## Sub-features

Browse and filter PMs, create or edit one, preview its due dates, skip a cycle, switch it off and on, and read its cycle history. PM routes cover several assets with one schedule.

## How to get to it (user POV)

Web: Priya opens `PMs` in the sidebar, or an asset's `Maintenance` tab. iPhone and Pixel: `More` → `PMs`, or the PMs section on an asset.

## Driving it with the browser and native controls

Preconditions: Priya (Planner) and Sam (Supervisor) at D02, online. The base fixture has no PMs. Start with `HUM_FIXTURE=pms` for calendar PMs that are paused, ended, switched off or late, or `HUM_FIXTURE=meter-pms` for meter PMs. The header of each fixture script lists its records: [dev-fixture-pms.mjs](../../../../scripts/dev-fixture-pms.mjs) and [dev-fixture-meter-pms.mjs](../../../../scripts/dev-fixture-meter-pms.mjs).

1. As Priya, choose `New PM`. Pick `Palletizer PZ-1`, title it `Verification belt check`, repeat every 30 days and create the work order 5 days before. Before saving, record the first due date, the order creation date and the on-time window from the preview. Work out the same three dates by hand. Save and note the PM code.
2. As Sam, open the PM and choose `Skip cycle`. Read the due date in the dialog's title, enter a reason and confirm. The next due date moves on by one interval and `Cycle history` shows the skip with its reason.
3. As Priya, choose `Switch off`, enter a reason and confirm. The record offers `Switch on`. Switch it on again and check the next due date in the message that follows.
4. Compare each result with this PM in `GET /api/sites/:siteId/pms`: `next_due_on`, `cycle_index`, `switched_off` and `switched_off_reason`.

## Gotchas

A skipped cycle counts as missed in PM compliance, even when no work order was open. If the asset is paused, Hum records the cycle as paused and leaves it out of compliance. The base tolerance is 10% of the interval, so a 30-day PM is on time from 3 days before to 3 days after. PM scheduling is a risky area under [AGENTS.md](../../../../AGENTS.md), so this journey does not replace [verify-sync-model](../../verify-sync-model/SKILL.md) or the full checks there.
