import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type PmView, pmSkipTarget, pmView, readPmRow } from "../src/pms.ts";

const row = {
  id: "44444444-4444-4444-8444-000000000001",
  site_id: "11111111-1111-4111-8111-111111111111",
  code: "PM-0001",
  asset_id: "22222222-2222-4222-8222-222222222222",
  title: "Pump bearing check",
  work_type: "preventive",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2026-11-14",
  lead_days: 7,
  estimated_hours: "1.5",
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-14",
  cycle_index: 3,
  version: 2,
};

describe("pmSkipTarget on a view of any trigger (#519)", () => {
  it("takes a view of a PmRow, as a phone's synced PMs are read", () => {
    const pm = readPmRow(row);
    assert.ok(pm);
    const view: PmView<typeof pm> = pmView(pm, {
      assetState: "in_service",
      siteShare: 0.1,
      open: null,
      last: null,
    });
    assert.deepEqual(pmSkipTarget(view), {
      cycle_index: 3,
      due_on: "2026-12-14",
      order: null,
      pausedBy: null,
    });
  });
});
