import assert from "node:assert/strict";
import { type Pm, readPm } from "@hum/session";
import type { PmDetail } from "../src/pms-api.ts";

export const SITE = "11111111-1111-4111-8111-111111111111";
export const PM_ID = "33333333-3333-4333-8333-333333333333";
export const ORDER = "44444444-4444-4444-8444-444444444444";

export const pmBody = (extra: Record<string, unknown> = {}) => ({
  id: PM_ID,
  site_id: SITE,
  code: "PM-0142",
  asset_id: "22222222-2222-4222-8222-222222222222",
  title: "Inspect air intake and filters",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2026-11-14",
  lead_days: 7,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2026-12-14",
  cycle_index: 1,
  version: 2,
  asset_state: "in_service",
  state: "on",
  asset_name: "Drive Motor M-304",
  asset_code: "AST-0304",
  ...extra,
});

export function pmRow(extra: Record<string, unknown> = {}): Pm {
  const pm = readPm(pmBody(extra));
  assert.ok(pm);
  return pm;
}

export const orderBody = {
  id: ORDER,
  code: "WO-1130",
  status: "scheduled",
  pm_cycle_index: 1,
  pm_due_on: "2026-12-14",
  pm_version: 2,
  pm_on_time_from: "2026-12-11",
  pm_on_time_through: "2026-12-17",
};

export function pmDetail(
  extra: Record<string, unknown> = {},
  open: PmDetail["open"] = null,
): PmDetail {
  return {
    pm: pmRow(extra),
    version: null,
    instructions: [],
    ai_drafted: null,
    linked_procedures: [],
    outcomes: [],
    open,
    meter_note: null,
  };
}

export const openOrder: NonNullable<PmDetail["open"]> = {
  id: ORDER,
  code: "WO-1130",
  status: "scheduled",
  cycle_index: 1,
  due_on: "2026-12-14",
  due_reading: null,
  tolerance_reading: null,
  reading_from: null,
  reading_through: null,
  version: 2,
  on_time_from: "2026-12-11",
  on_time_through: "2026-12-17",
  group_key: null,
};

export const PAUSED = { asset_state: "out_of_service", state: "paused" };
export const BY_PERSON = {
  switched_off: true,
  switched_off_by_name: "Sam Rivera",
  switched_off_at: "2026-12-08T20:05:00.000Z",
  switched_off_reason: "Seasonal shutdown",
};
export const IMPORTED = {
  switched_off: true,
  switched_off_by_import: true,
  switched_off_by_name: "Sam Rivera",
  switched_off_reason: "import",
};
export const COPIED = {
  switched_off: true,
  not_switched_on_yet: true,
  start_on_chosen: false,
  copied_from_type_name: "Conveyor",
};
