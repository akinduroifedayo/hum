import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  DEFAULT_HOLD_REASONS,
  type HoldReason,
  type Role,
  timeSheet,
  type WorkOrder,
  type WorkOrderHold,
  type WorkOrderTime,
} from "@hum/session";
import {
  formatPhoneDuration,
  mayPhoneHold,
  mayPhoneLogTime,
  mayPhoneResume,
  parsePhoneManualTime,
  phoneHoldPanelOf,
  phoneHoldReasonIcon,
  phoneHoldToastText,
  phoneTimersWarning,
  phoneTimeStripOf,
} from "../src/work-orders/hold-model.ts";

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000010";
const DANA = "00000000-0000-4000-8000-000000000101";
const MARCO = "00000000-0000-4000-8000-000000000102";
const HOLD = "00000000-0000-4000-8000-000000000201";

const mayOf = (roles: readonly Role[]) => (action: Action) =>
  roles.some((r) => can(r, action));

const people = [
  { id: DANA, name: "Dana Reyes" },
  { id: MARCO, name: "Marco Vélez" },
];

const order: WorkOrder = {
  id: WO,
  site_id: SITE,
  code: "WO-1039",
  asset_id: null,
  location_id: "00000000-0000-4000-8000-000000000002",
  title: "Replace worn suction valve",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 3,
  status: "on_hold",
  status_since: "2026-12-06T10:00:00.000Z",
  urgency: "normal",
  priority: 2,
  priority_overridden: false,
  target_from: "2026-12-05T08:00:00.000Z",
  finish_by: "2026-12-06T08:00:00.000Z",
  lead_id: DANA,
  assignee_ids: [MARCO],
  crew_id: null,
  scheduled_day: "2026-12-06",
  scheduled_shift_id: null,
  scheduled_start_time: null,
  readiness: [],
  follow_up_of: null,
  created_by: DANA,
  created_at: "2026-12-05T08:00:00.000Z",
  version: 2,
};

const hold: WorkOrderHold = {
  id: HOLD,
  site_id: SITE,
  work_order_id: WO,
  reason_key: "parts",
  reason: "Waiting for parts",
  note: "Supplier ETA 14:00",
  from_status: "in_progress",
  started_at: "2026-12-06T10:00:00.000Z",
  held_by_name: "Dana Reyes",
  ended_at: null,
  end_kind: null,
  ended_by: null,
  ended_by_name: null,
  created_by: DANA,
  created_at: "2026-12-06T10:00:00.000Z",
  version: 1,
  pending: true,
};

const entries: WorkOrderTime[] = [
  {
    id: "00000000-0000-4000-8000-000000000301",
    site_id: SITE,
    work_order_id: WO,
    person_id: DANA,
    kind: "start",
    started_at: "2026-12-06T08:00:00.000Z",
    ended_at: null,
    hold_id: null,
    stop_reason: null,
    created_by: DANA,
    created_at: "2026-12-06T08:00:00.000Z",
  },
];

describe("mobile hold-model", () => {
  it("builds phone hold panel and separate time strip with pending offline hold", () => {
    const now = "2026-12-06T11:15:00.000Z";
    const sheet = timeSheet(entries, [hold], now);
    const viewer = {
      id: DANA,
      name: "Dana Reyes",
      roles: ["Technician"] as Role[],
    };

    const panel = phoneHoldPanelOf(
      order,
      [hold],
      DEFAULT_HOLD_REASONS,
      sheet,
      viewer,
      mayOf(viewer.roles),
      [],
      "UTC",
      now,
    );
    assert.ok(panel);
    assert.equal(panel.icon, "part");
    assert.equal(panel.duration, "1 h 15 min");
    assert.equal(panel.pending, true);
    assert.equal(panel.canResume, true);
    assert.equal(
      panel.resumeConsequence,
      "Back to In progress · timer stays stopped",
    );

    const strip = phoneTimeStripOf(
      order,
      [hold],
      sheet,
      viewer,
      people,
      [],
      "UTC",
    );
    assert.equal(strip.workedText, "2 h");
    assert.equal(strip.heldText, "1 h 15 min");
    assert.equal(strip.timersStopped, true);
    assert.equal(strip.myTimer.canStart, false);
    assert.ok(strip.myTimer.stoppedByHoldLine?.includes("Waiting for parts"));
  });

  it("shows a held reason's picked icon on the panel (#356)", () => {
    const now = "2026-12-06T11:15:00.000Z";
    const crane = { ...hold, reason_key: "r-crane", reason: "Crane" };
    const sheet = timeSheet(entries, [crane], now);
    const viewer = { id: DANA, roles: ["Technician"] as Role[] };
    const picked: HoldReason = {
      key: "r-crane",
      name: "Crane",
      retired_at: null,
      retired_by: null,
      icon_key: "vendor",
    };
    const panelWith = (list: readonly HoldReason[]) =>
      phoneHoldPanelOf(
        order,
        [crane],
        list,
        sheet,
        viewer,
        mayOf(viewer.roles),
        [],
        "UTC",
        now,
      );
    assert.equal(panelWith([picked])?.icon, "vendor");
    assert.equal(panelWith([{ ...picked, icon_key: null }])?.icon, "hold");
    assert.equal(panelWith([])?.icon, "hold");
  });

  it("checks phone permissions, timer stop warnings, toast copy, and manual duration", () => {
    const inProgress = { ...order, status: "in_progress" as const };
    const dana = { id: DANA, roles: ["Technician"] as Role[] };
    assert.equal(mayPhoneHold(inProgress, dana, mayOf(dana.roles), []), true);
    assert.equal(
      mayPhoneResume(order, hold, dana, mayOf(dana.roles), []),
      true,
    );
    assert.equal(mayPhoneLogTime(inProgress, dana, []), true);

    const runningSheet = timeSheet(entries, [], "2026-12-06T09:05:00.000Z");
    const warn = phoneTimersWarning(
      runningSheet,
      { id: DANA, name: "Dana Reyes" },
      people,
      "UTC",
      "2026-12-06T09:05:00.000Z",
    );
    assert.equal(warn.count, 1);
    assert.equal(warn.text, "Your timer stops at 09:05.");
    assert.equal(
      phoneHoldToastText("Waiting for parts", 2, "13:12"),
      "On hold · Waiting for parts. 2 timers stopped at 13:12.",
    );

    assert.equal(phoneHoldReasonIcon([], "vendor"), "vendor");
    assert.equal(formatPhoneDuration(45 * 60_000), "45 min");
    const manual = parsePhoneManualTime("0", "45", "2026-12-06T12:00:00.000Z");
    assert.equal(manual?.duration, "45 min");
    assert.equal(
      parsePhoneManualTime("0", "0", "2026-12-06T12:00:00.000Z"),
      null,
    );
  });
});

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("hold and manual time inputs (#648)", () => {
  const hold = read("../src/work-orders/HoldSection.tsx");
  const blocks = read("../src/work-orders/step-blocks.tsx");

  it("draw no field of their own: the shared StepInput and EntryField own border, height and label", () => {
    assert.match(
      hold,
      /import \{[^}]*EntryField,[^}]*StepInput,[^}]*\} from "\.\/step-blocks";/,
    );
    assert.doesNotMatch(hold, /<TextInput\b/);
    assert.doesNotMatch(hold, /noteInput|numInput/);
    // Both draw the 1px field outline that reads at 3:1 (#1345).
    assert.match(
      blocks,
      /\n {2}input: \{\s*minHeight: 48,\s*borderRadius: phoneSizes\.check\.buttonRadius,\s*borderWidth: 1,/,
    );
    assert.match(
      blocks,
      /\n {2}entry: \{\s*minHeight: 64,[^}]*borderWidth: 1,/,
    );
    assert.match(
      blocks,
      /borderColor:\s*error \|\| invalid\s*\? colors\.redline\s*:\s*focused\s*\? colors\.focus\s*:\s*highlighted\s*\? colors\.textPrimary\s*:\s*colors\.controlLine/,
    );
    assert.match(
      blocks,
      /borderColor: invalid \? colors\.redline : colors\.controlLine/,
    );
  });

  it("keeps the hold note's words, placeholder and inline error", () => {
    const note = hold.match(
      /<StepInput\s+label=\{t\("mobile\.work-orders\.HoldSection\.PutOnHoldSheet\.5"\)\}[\s\S]*?\/>/,
    );
    assert.ok(note, "the hold note is a shared StepInput");
    assert.match(note[0], /\bmultiline\b/);
    assert.match(note[0], /PutOnHoldSheet\.placeholder/);
    assert.match(note[0], /error=\{noteError\}/);
  });

  it("gives hours and minutes number pads and one shared error beneath the pair", () => {
    const pair = hold.match(
      /\[\s*\[\s*t\("[^"]*ManualTimeSheet\.3"\),\s*hours,\s*setHours,\s*\],\s*\[\s*t\("[^"]*ManualTimeSheet\.4"\),\s*minutes,\s*setMinutes,\s*\],\s*\][\s\S]*?<\/StepNote>/,
    );
    assert.ok(pair, "hours and minutes are drawn from one list");
    const field = pair[0].match(/<EntryField[\s\S]*?\/>/)?.[0] ?? "";
    assert.match(field, /label=\{label\}/);
    assert.match(field, /keyboard="number-pad"/);
    assert.match(field, /invalid=\{wrong\}/);
    assert.match(hold, /const wrong = tooLong \|\| !!error;/);
    // The rule stands under the pair from the start, and turns red with it.
    const under = pair[0].slice(pair[0].indexOf(field) + field.length);
    assert.match(under, /color=\{wrong \? colors\.redlineText : undefined\}/);
    assert.match(under, /ManualTimeSheet\.confirm/);
    assert.equal(pair[0].match(/<StepNote/g)?.length, 1);
  });
});
