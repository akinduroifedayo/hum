import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyPlan } from "../src/schedule.ts";
import {
  DEFAULT_HOLD_REASONS,
  defaultHoldReasons,
  holdReasonIconFor,
  holdReasonIconOf,
  holdReasonIcons,
  holdReasonsProblem,
  holdRule,
  isHoldReasonIcon,
  liveHoldReasons,
  mayLogTime,
  parseHoldCommand,
  parseHoldReasons,
  parseHoldReasonsInput,
  parseTimeEntryInput,
  savedHoldReasons,
  timeSheet,
  type WorkOrderHold,
  type WorkOrderTime,
  workOrderHoldOf,
  workOrderTimeOf,
} from "../src/work-order-time.ts";

// On hold with reasons, and each person's time (#158; WO rules 8, 9, 24).
// Sample: WO-1039 Replace inlet filter on AC-02, Dana Reyes (lead) and
// Marco Velez.

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000002";
const DANA = "00000000-0000-4000-8000-0000000000da";
const MARCO = "00000000-0000-4000-8000-0000000000ac";
const PRIYA = "00000000-0000-4000-8000-0000000000aa";
const H1 = "00000000-0000-4000-8000-0000000000b1";
const H2 = "00000000-0000-4000-8000-0000000000b2";

const at = (hhmm: string) => `2026-12-09T${hhmm}:00.000Z`;
let n = 0;
function entry(
  person: string,
  kind: WorkOrderTime["kind"],
  times: { started_at?: string; ended_at?: string },
  extra: Partial<WorkOrderTime> = {},
): WorkOrderTime {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    site_id: SITE,
    work_order_id: WO,
    person_id: person,
    kind,
    started_at: times.started_at ?? null,
    ended_at: times.ended_at ?? null,
    hold_id: null,
    stop_reason:
      kind === "stop" ? (extra.hold_id ? "hold" : "stopped_by_me") : null,
    created_by: person,
    created_at: times.ended_at ?? times.started_at ?? at("00:00"),
    ...extra,
  };
}

function hold(
  id: string,
  started: string,
  ended: string | null,
  end_kind: WorkOrderHold["end_kind"] = ended ? "resumed" : null,
): WorkOrderHold {
  return {
    id,
    site_id: SITE,
    work_order_id: WO,
    reason_key: "parts",
    reason: "Waiting for parts",
    note: null,
    from_status: "in_progress",
    started_at: started,
    held_by_name: "Priya Nair",
    ended_at: ended,
    end_kind,
    ended_by: ended ? PRIYA : null,
    ended_by_name: ended ? "Priya Nair" : null,
    created_by: PRIYA,
    created_at: started,
    version: 1,
  };
}

const minutes = (ms: number) => ms / 60_000;

describe("hold reasons (WO rule 9)", () => {
  it("ships the five defaults, all live, in the order people see them", () => {
    assert.deepEqual(
      liveHoldReasons(defaultHoldReasons.reasons).map((r) => r.name),
      [
        "Waiting for parts",
        "Waiting for machine access",
        "Waiting for vendor",
        "Waiting for approval",
        "Waiting for information",
      ],
    );
    assert.equal(defaultHoldReasons.version, 0);
    assert.equal(DEFAULT_HOLD_REASONS.length, 5);
  });

  it("an Admin adds, renames, retires and restores; nothing is ever removed", () => {
    const now = at("09:12");
    const saved = savedHoldReasons(
      defaultHoldReasons.reasons,
      [
        {
          key: "parts",
          name: "Waiting for spare parts",
          retired: false,
          icon_key: null,
        },
        {
          key: "machine_access",
          name: "Machine access",
          retired: false,
          icon_key: null,
        },
        { key: "vendor", name: "Vendor", retired: true, icon_key: null },
        { key: "approval", name: "Approval", retired: false, icon_key: null },
        {
          key: "information",
          name: "Information",
          retired: false,
          icon_key: null,
        },
        {
          key: null,
          name: "Permit or lockout",
          retired: false,
          icon_key: null,
        },
      ],
      { by: PRIYA, at: now, newKey: () => "k-permit" },
    );
    assert.ok(!("error" in saved));
    if ("error" in saved) return;
    assert.equal(saved[0]?.name, "Waiting for spare parts");
    assert.equal(saved[0]?.key, "parts");
    assert.deepEqual(saved[2], {
      key: "vendor",
      name: "Vendor",
      retired_at: now,
      retired_by: PRIYA,
      icon_key: null,
    });
    assert.equal(saved[5]?.key, "k-permit");

    // Retired stays retired with who and when; restoring clears both.
    const again = savedHoldReasons(
      saved,
      saved.map((r) => ({
        key: r.key,
        name: r.name,
        retired: r.key === "vendor",
        icon_key: null,
      })),
      { by: MARCO, at: at("10:00"), newKey: () => "unused" },
    );
    assert.ok(!("error" in again));
    if ("error" in again) return;
    assert.equal(again[2]?.retired_by, PRIYA);
    const restored = savedHoldReasons(
      again,
      again.map((r) => ({
        key: r.key,
        name: r.name,
        retired: false,
        icon_key: null,
      })),
      { by: MARCO, at: at("10:05"), newKey: () => "unused" },
    );
    assert.ok(!("error" in restored));
    if (!("error" in restored)) assert.equal(restored[2]?.retired_at, null);
  });

  it("refuses a list with no live reason, a blank or long name, a name twice, or a removed reason", () => {
    const base = defaultHoldReasons.reasons;
    const all = (retired: boolean) =>
      base.map((r) => ({ key: r.key, name: r.name, retired, icon_key: null }));
    const opts = { by: PRIYA, at: at("09:00"), newKey: () => "k-new" };
    assert.deepEqual(savedHoldReasons(base, all(true), opts), {
      error: "hold_reasons_none_live",
    });
    assert.deepEqual(
      savedHoldReasons(
        base,
        [
          ...all(false),
          { key: null, name: "  ", retired: false, icon_key: null },
        ],
        opts,
      ),
      { error: "invalid", field: "name", problem: "blank" },
    );
    assert.deepEqual(
      savedHoldReasons(
        base,
        [
          ...all(false),
          { key: null, name: "x".repeat(121), retired: false, icon_key: null },
        ],
        opts,
      ),
      { error: "invalid", field: "name", problem: "too_long" },
    );
    assert.deepEqual(
      savedHoldReasons(
        base,
        [
          ...all(false),
          {
            key: null,
            name: "waiting for vendor",
            retired: false,
            icon_key: null,
          },
        ],
        opts,
      ),
      { error: "hold_reason_name_taken" },
    );
    assert.deepEqual(savedHoldReasons(base, all(false).slice(1), opts), {
      error: "hold_reason_kept",
    });
    // A 110-character reason is fine (158-03).
    assert.equal(
      holdReasonsProblem([
        ...base,
        {
          key: "long",
          name: "y".repeat(110),
          retired_at: null,
          retired_by: null,
          icon_key: null,
        },
      ]),
      null,
    );
  });

  it("reads the list an Admin sends", () => {
    assert.deepEqual(
      parseHoldReasonsInput({
        version: 3,
        reasons: [{ key: "parts", name: "Parts", retired: false }],
      }),
      {
        version: 3,
        reasons: [
          { key: "parts", name: "Parts", retired: false, icon_key: null },
        ],
      },
    );
    assert.equal(parseHoldReasonsInput({ version: 1, reasons: [] }), null);
    assert.equal(
      parseHoldReasonsInput({ version: 1, reasons: [{ name: 3 }] }),
      null,
    );
  });

  it("reads an icon an Admin picks for a new reason, from a web that sends one or not (#356)", () => {
    const read = (row: Record<string, unknown>) =>
      parseHoldReasonsInput({ version: 1, reasons: [row] });
    assert.deepEqual(
      read({ key: null, name: "Crane", retired: false, icon_key: "vendor" })
        ?.reasons,
      [{ key: null, name: "Crane", retired: false, icon_key: "vendor" }],
    );
    assert.equal(
      read({ key: null, name: "Crane", retired: false, icon_key: null })
        ?.reasons[0]?.icon_key,
      null,
    );
    assert.equal(
      read({ key: null, name: "Crane", retired: false })?.reasons[0]?.icon_key,
      null,
    );
    assert.equal(
      read({ key: null, name: "Crane", retired: false, icon_key: "rocket" }),
      null,
    );
    assert.equal(
      read({ key: null, name: "Crane", retired: false, icon_key: 5 }),
      null,
    );
    assert.equal(
      read({
        key: null,
        name: "Crane",
        retired: false,
        icon_key: "vendor",
        colour: "red",
      }),
      null,
    );
  });

  it("a new reason keeps the icon it was added with; renaming, retiring or restoring never changes it", () => {
    const base = defaultHoldReasons.reasons;
    const rows = base.map((r) => ({
      key: r.key,
      name: r.name,
      retired: false,
      icon_key: null,
    }));
    const added = savedHoldReasons(
      base,
      [
        ...rows,
        { key: null, name: "Crane", retired: false, icon_key: "vendor" },
      ],
      { by: PRIYA, at: at("09:00"), newKey: () => "r-crane" },
    );
    assert.ok(!("error" in added));
    if ("error" in added) return;
    assert.equal(added[5]?.icon_key, "vendor");
    assert.ok(added.slice(0, 5).every((r) => r.icon_key === null));

    // Renamed and retired, sent with another icon: it keeps its own, and a
    // starter reason sent with one keeps none.
    const renamed = savedHoldReasons(
      added,
      added.map((r) => ({
        key: r.key,
        name: r.key === "r-crane" ? "Waiting for crane" : r.name,
        retired: r.key === "r-crane",
        icon_key: "approval" as const,
      })),
      { by: MARCO, at: at("10:00"), newKey: () => "unused" },
    );
    assert.ok(!("error" in renamed));
    if ("error" in renamed) return;
    assert.equal(renamed[5]?.name, "Waiting for crane");
    assert.equal(renamed[5]?.icon_key, "vendor");
    assert.equal(renamed[0]?.icon_key, null);
    const restored = savedHoldReasons(
      renamed,
      renamed.map((r) => ({
        key: r.key,
        name: r.name,
        retired: false,
        icon_key: null,
      })),
      { by: MARCO, at: at("10:05"), newKey: () => "unused" },
    );
    assert.ok(!("error" in restored));
    if (!("error" in restored)) assert.equal(restored[5]?.icon_key, "vendor");
  });

  it("reads a stored list's icons: a known one kept, a missing or unknown one as none picked", () => {
    const list = parseHoldReasons({
      reasons: [
        { key: "parts", name: "Parts", retired_at: null, retired_by: null },
        {
          key: "r-crane",
          name: "Crane",
          retired_at: null,
          retired_by: null,
          icon_key: "machine-access",
        },
        {
          key: "r-new",
          name: "Newer",
          retired_at: null,
          retired_by: null,
          icon_key: "rocket",
        },
      ],
      version: 4,
    });
    assert.deepEqual(
      list?.reasons.map((r) => r.icon_key),
      [null, "machine-access", null],
    );
    assert.ok(DEFAULT_HOLD_REASONS.every((r) => r.icon_key === null));
  });

  it("shows each reason's icon: the one picked, else its starter key's, else hold", () => {
    assert.equal(holdReasonIcons[0], "hold");
    assert.equal(holdReasonIcons.length, 6);
    assert.ok(isHoldReasonIcon("machine-access"));
    assert.ok(!isHoldReasonIcon("machine_access"));
    assert.ok(!isHoldReasonIcon(null));
    assert.deepEqual(
      DEFAULT_HOLD_REASONS.map((r) => holdReasonIconOf(r)),
      ["part", "machine-access", "vendor", "approval", "information"],
    );
    // A picked icon wins over the key's.
    assert.equal(
      holdReasonIconOf({ key: "parts", icon_key: "information" }),
      "information",
    );
    assert.equal(holdReasonIconOf({ key: "r-crane", icon_key: null }), "hold");
    assert.equal(
      holdReasonIconOf({ key: "constructor", icon_key: null }),
      "hold",
    );

    const reasons = [
      ...DEFAULT_HOLD_REASONS,
      {
        key: "r-crane",
        name: "Crane",
        retired_at: at("09:00"),
        retired_by: PRIYA,
        icon_key: "vendor" as const,
      },
    ];
    // Retired reasons still give their icon to the holds that named them.
    assert.equal(holdReasonIconFor(reasons, "r-crane"), "vendor");
    assert.equal(holdReasonIconFor(reasons, "approval"), "approval");
    // A key the list doesn't have: its starter icon, else hold.
    assert.equal(holdReasonIconFor([], "machine_access"), "machine-access");
    assert.equal(holdReasonIconFor(reasons, "r-gone"), "hold");
  });
});

describe("hold commands", () => {
  it("reads hold, resume and undo, and nothing else", () => {
    assert.deepEqual(
      parseHoldCommand({
        kind: "hold",
        from: "in_progress",
        hold_id: H1,
        reason_key: "parts",
        note: "Filter on back order",
      }),
      {
        kind: "hold",
        from: "in_progress",
        hold_id: H1,
        reason_key: "parts",
        note: "Filter on back order",
      },
    );
    assert.deepEqual(
      parseHoldCommand({
        kind: "hold",
        from: "planned",
        hold_id: H1,
        reason_key: "vendor",
        note: null,
      })?.kind,
      "hold",
    );
    assert.deepEqual(parseHoldCommand({ kind: "resume", hold_id: H1 }), {
      kind: "resume",
      hold_id: H1,
    });
    assert.deepEqual(parseHoldCommand({ kind: "undo_hold", hold_id: H1 }), {
      kind: "undo_hold",
      hold_id: H1,
    });
    assert.equal(parseHoldCommand({ kind: "resume" }), null);
    assert.equal(
      parseHoldCommand({ kind: "resume", hold_id: H1, extra: 1 }),
      null,
    );
    assert.equal(
      parseHoldCommand({
        kind: "hold",
        from: "complete",
        hold_id: H1,
        reason_key: "parts",
        note: null,
      }),
      null,
    );
  });

  it("puts on hold and resumes with the row that moves it forward from the status it leaves", () => {
    assert.deepEqual(holdRule("approved"), {
      action: "planWorkOrders",
      assigned: false,
    });
    assert.deepEqual(holdRule("planned"), {
      action: "planWorkOrders",
      assigned: false,
    });
    assert.deepEqual(holdRule("scheduled"), {
      action: "startAndCompleteWork",
      assigned: true,
    });
    assert.deepEqual(holdRule("in_progress"), {
      action: "startAndCompleteWork",
      assigned: true,
    });
    assert.equal(holdRule("complete"), null);
    assert.equal(holdRule("on_hold"), null);
    assert.equal(holdRule("closed"), null);
  });
});

describe("who logs time (WO rule 8)", () => {
  it("each assigned person, on assigned work; anyone who starts work when it has no one", () => {
    const plan = { ...emptyPlan, lead_id: DANA, assignee_ids: [MARCO] };
    assert.equal(mayLogTime(plan, DANA, [], ["Technician"]), true);
    assert.equal(mayLogTime(plan, MARCO, [], ["Team lead"]), true);
    assert.equal(mayLogTime(plan, PRIYA, [], ["Technician"]), false);
    assert.equal(mayLogTime(plan, PRIYA, [], ["Viewer"]), false);
    assert.equal(mayLogTime(emptyPlan, PRIYA, [], ["Technician"]), true);
    assert.equal(mayLogTime(emptyPlan, PRIYA, [], ["Manager"]), false);
  });

  it("reads a time entry: a start or stop, or a stretch added by hand", () => {
    assert.deepEqual(parseTimeEntryInput({ kind: "start" }), {
      kind: "start",
    });
    assert.deepEqual(
      parseTimeEntryInput({
        kind: "manual",
        started_at: at("07:00"),
        ended_at: at("08:30"),
      }),
      { kind: "manual", started_at: at("07:00"), ended_at: at("08:30") },
    );
    assert.equal(parseTimeEntryInput({ kind: "manual" }), null);
    assert.equal(
      parseTimeEntryInput({
        kind: "manual",
        started_at: at("08:30"),
        ended_at: at("07:00"),
      }),
      null,
    );
    assert.equal(
      parseTimeEntryInput({
        kind: "manual",
        started_at: "2026-12-08T07:00:00Z",
        ended_at: "2026-12-09T07:00:01Z",
      }),
      null,
      "at most 24 hours in one entry",
    );
    assert.equal(parseTimeEntryInput({ kind: "pause" }), null);
  });

  it("reads why a person stopped their own timer: by them, or switching work orders; Hum alone writes hold and completed", () => {
    assert.deepEqual(parseTimeEntryInput({ kind: "stop" }), { kind: "stop" });
    assert.deepEqual(
      parseTimeEntryInput({ kind: "stop", reason: "switched" }),
      { kind: "stop", reason: "switched" },
    );
    assert.deepEqual(
      parseTimeEntryInput({ kind: "stop", reason: "stopped_by_me" }),
      { kind: "stop", reason: "stopped_by_me" },
    );
    for (const reason of ["hold", "completed", "lunch", null])
      assert.equal(parseTimeEntryInput({ kind: "stop", reason }), null);
    assert.equal(
      parseTimeEntryInput({ kind: "start", reason: "switched" }),
      null,
    );
  });
});

describe("time sheet (WO rules 8 and 9)", () => {
  it("pairs each person's starts and stops; a running timer counts to now", () => {
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("08:00") }),
        entry(DANA, "stop", { ended_at: at("08:45") }),
        entry(MARCO, "start", { started_at: at("08:30") }),
      ],
      [],
      at("09:00"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.equal(minutes(dana?.total_ms ?? 0), 45);
    assert.equal(dana?.running, null);
    assert.equal(minutes(marco?.total_ms ?? 0), 30);
    assert.equal(marco?.running, at("08:30"));
    assert.equal(minutes(sheet.worked_ms), 75);
    assert.equal(sheet.hold_ms, 0);
  });

  it("a hold stops every running timer and its time counts apart; each person is told who and why", () => {
    const h = hold(H1, at("09:12"), null);
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("08:00") }),
        entry(MARCO, "start", { started_at: at("08:30") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("09:12") },
          { hold_id: H1, created_by: PRIYA },
        ),
        entry(
          MARCO,
          "stop",
          { ended_at: at("09:12") },
          { hold_id: H1, created_by: PRIYA },
        ),
      ],
      [h],
      at("10:12"),
    );
    for (const person of [DANA, MARCO]) {
      const p = sheet.people.find((x) => x.person_id === person);
      assert.equal(p?.running, null);
      assert.deepEqual(p?.stopped, { at: at("09:12"), hold_id: H1 });
      assert.equal(p?.intervals.at(-1)?.stopped_by_hold, H1);
    }
    assert.equal(minutes(sheet.worked_ms), 72 + 42);
    assert.equal(minutes(sheet.hold_ms), 60, "the open hold counts to now");
    assert.equal(sheet.hold_count, 1);
  });

  it("closes an on-the-spot initial timer switched at the same millisecond", () => {
    const when = at("09:12");
    const start = entry(DANA, "start", { started_at: when }, { id: WO });
    const stop = entry(
      DANA,
      "stop",
      { ended_at: when },
      { stop_reason: "switched" },
    );
    for (const rows of [
      [stop, start],
      [start, stop],
    ]) {
      const sheet = timeSheet(rows, [], at("10:00"));
      assert.equal(sheet.worked_ms, 0);
      assert.equal(sheet.people[0]?.running, null);
    }
  });

  it("closes a start at the same time as its hold stop, regardless of input order", () => {
    const when = at("09:12");
    const start = entry(DANA, "start", { started_at: when });
    const stop = entry(DANA, "stop", { ended_at: when }, { hold_id: H1 });
    for (const entries of [
      [start, stop],
      [stop, start],
    ]) {
      const sheet = timeSheet(entries, [hold(H1, when, null)], at("10:12"));
      assert.equal(sheet.people[0]?.running, null);
      assert.deepEqual(sheet.people[0]?.stopped, { at: when, hold_id: H1 });
      assert.equal(sheet.worked_ms, 0);
    }
  });

  it("each stretch keeps why its timer stopped: by the person, switching work orders, or a hold", () => {
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("07:00") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("07:30") },
          { stop_reason: "stopped_by_me" },
        ),
        entry(DANA, "start", { started_at: at("08:00") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("08:30") },
          { stop_reason: "switched" },
        ),
        entry(DANA, "start", { started_at: at("09:00") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("09:12") },
          { hold_id: H1, created_by: PRIYA, stop_reason: "hold" },
        ),
        entry(DANA, "manual", {
          started_at: at("06:00"),
          ended_at: at("06:30"),
        }),
      ],
      [hold(H1, at("09:12"), at("09:40"))],
      at("10:00"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.deepEqual(
      dana?.intervals.map((i) => i.stop_reason),
      [null, "stopped_by_me", "switched", "hold"],
    );
  });

  it("an undone hold's stops no longer count: the timers run on with no gap", () => {
    const h = hold(H1, at("09:12"), at("09:12"), "undone");
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("08:00") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("09:12") },
          { hold_id: H1, created_by: PRIYA },
        ),
      ],
      [h],
      at("09:30"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(dana?.running, at("08:00"));
    assert.equal(dana?.stopped, null);
    assert.equal(minutes(dana?.total_ms ?? 0), 90);
    assert.equal(sheet.hold_ms, 0);
    assert.equal(sheet.hold_count, 0);
  });

  it("offline time that overlaps a hold is kept as entered and marked logged while on hold", () => {
    const h = hold(H1, at("09:30"), at("10:30"));
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("09:00") }),
        entry(
          DANA,
          "stop",
          { ended_at: at("09:30") },
          { hold_id: H1, created_by: PRIYA },
        ),
        // Dana's phone never saw the hold: she stopped at 09:45.
        entry(DANA, "stop", { ended_at: at("09:45") }),
        entry(MARCO, "manual", {
          started_at: at("10:00"),
          ended_at: at("11:00"),
        }),
        entry(MARCO, "manual", {
          started_at: at("07:00"),
          ended_at: at("08:00"),
        }),
      ],
      [h],
      at("12:00"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(minutes(dana?.total_ms ?? 0), 45, "never trimmed");
    assert.equal(dana?.intervals[0]?.while_on_hold, true);
    assert.equal(dana?.stopped, null, "her own stop came after the hold's");
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.deepEqual(
      marco?.intervals.map((i) => [i.manual, i.while_on_hold]),
      [
        [true, false],
        [true, true],
      ],
    );
    assert.equal(minutes(sheet.hold_ms), 60);
  });

  it("a hold still on the phone stops the timers running when it began", () => {
    const pending = { ...hold(H2, at("11:00"), null), pending: true };
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("10:00") }),
        entry(MARCO, "start", { started_at: at("11:30") }),
      ],
      [pending],
      at("12:00"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(dana?.running, null);
    assert.deepEqual(dana?.stopped, { at: at("11:00"), hold_id: H2 });
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.equal(marco?.running, at("11:30"), "started during it, kept");
    assert.equal(marco?.intervals[0]?.while_on_hold, true);
  });

  it("Complete stops every running timer; a later stop from a phone that hadn't seen it adds no time (#383)", () => {
    const completed = { stop_reason: "completed" as const, created_by: PRIYA };
    const sheet = timeSheet(
      [
        entry(DANA, "start", { started_at: at("09:00") }),
        entry(MARCO, "start", { started_at: at("09:30") }),
        entry(DANA, "stop", { ended_at: at("10:00") }, completed),
        entry(MARCO, "stop", { ended_at: at("10:00") }, completed),
        // Marco's phone had no signal: his own stop reached Hum later.
        entry(MARCO, "stop", { ended_at: at("10:45") }),
      ],
      [],
      at("12:00"),
    );
    const dana = sheet.people.find((p) => p.person_id === DANA);
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.equal(dana?.running, null);
    assert.equal(dana?.intervals[0]?.stop_reason, "completed");
    assert.equal(minutes(dana?.total_ms ?? 0), 60);
    assert.equal(marco?.running, null);
    assert.equal(minutes(marco?.total_ms ?? 0), 30, "nothing after Complete");
    assert.equal(marco?.stopped, null, "not stopped by a hold");
  });

  it("a Complete still on the phone ends the timers running when it was made", () => {
    const entries = [
      entry(DANA, "start", { started_at: at("09:00") }),
      entry(MARCO, "start", { started_at: at("08:00") }),
      entry(MARCO, "stop", { ended_at: at("08:30") }),
      // A start after Complete is normal work (WO rule 18): it runs.
      entry(PRIYA, "start", { started_at: at("10:30") }),
    ];
    const sheet = timeSheet(entries, [], at("12:00"), [at("10:00")]);
    const dana = sheet.people.find((p) => p.person_id === DANA);
    assert.equal(dana?.running, null);
    assert.deepEqual(
      dana?.intervals.map((i) => [i.ended_at, i.stop_reason]),
      [[at("10:00"), "completed"]],
    );
    const marco = sheet.people.find((p) => p.person_id === MARCO);
    assert.equal(minutes(marco?.total_ms ?? 0), 30, "already stopped");
    assert.equal(marco?.intervals[0]?.stop_reason, "stopped_by_me");
    assert.equal(
      sheet.people.find((p) => p.person_id === PRIYA)?.running,
      at("10:30"),
    );
    assert.equal(minutes(sheet.worked_ms), 60 + 30 + 90);

    // A queued Complete never stretches a timer a hold already stopped.
    const held = timeSheet(
      [
        entry(DANA, "start", { started_at: at("09:00") }),
        entry(DANA, "stop", { ended_at: at("09:30") }, { hold_id: H1 }),
      ],
      [hold(H1, at("09:30"), at("09:45"))],
      at("12:00"),
      [at("10:00")],
    );
    assert.equal(minutes(held.people[0]?.total_ms ?? 0), 30);
  });

  it("reads holds and time rows as stored", () => {
    const row = {
      ...hold(H1, at("09:12"), null),
      created_at: new Date(at("09:12")),
    };
    assert.equal(workOrderHoldOf(row)?.reason, "Waiting for parts");
    assert.equal(workOrderHoldOf({ ...row, from_status: "complete" }), null);
    const time = entry(DANA, "start", { started_at: at("08:00") });
    assert.deepEqual(workOrderTimeOf(time), time);
    assert.equal(workOrderTimeOf({ ...time, kind: "pause" }), null);
    const stop = entry(
      DANA,
      "stop",
      { ended_at: at("09:00") },
      { stop_reason: "switched" },
    );
    assert.deepEqual(workOrderTimeOf(stop), stop);
    assert.equal(workOrderTimeOf({ ...stop, stop_reason: "lunch" }), null);
    assert.equal(workOrderTimeOf({ ...stop, stop_reason: null }), null);
  });
});
