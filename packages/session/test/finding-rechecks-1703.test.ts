import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistFindingWork,
  type ChecklistResult,
  type ChecklistStep,
  checklistFindingOf,
  checklistFindings,
  type FindingRecheck,
  findingLines,
  findingRecheckOf,
  MAX_FINDING_REASON,
  mayRecheckFinding,
  mayWaiveRecheck,
  parseFindingRecheckInput,
} from "../src/index.ts";

// Rechecks of an abnormal reading (#1703). Sample: an inspection at Sample
// Works read 12.5 mm/s at 10:00, limit 11. Its repair was Complete at 12:00.

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [site, order, dana, luis, job] = [id(1), id(2), id(3), id(4), id(5)];
const at = (time: string) => `2026-12-29T${time}:00.000Z`;

const step: ChecklistStep = {
  id: id(100),
  site_id: site,
  work_order_id: order,
  position: 1,
  section: "",
  kind: "reading",
  title: "Vibration",
  required: true,
  reading_min: 2,
  reading_max: 11,
  reading_unit: "mm/s",
  from_template_id: null,
  version: 1,
};
const high: ChecklistResult = {
  id: id(200),
  site_id: site,
  work_order_id: order,
  step_id: step.id,
  value: { kind: "reading", reading: 12.5 },
  recorded_at: at("10:00"),
  recorded_by: dana,
  recorded_by_name: "Dana Reyes",
  made_offline: false,
  sync_seq: 1,
};
const repair = (
  over: Partial<ChecklistFindingWork> = {},
): ChecklistFindingWork => ({
  id: job,
  status: "complete",
  lead_id: luis,
  follow_up_step_id: step.id,
  created_at: at("10:30"),
  moves: [
    { to: "approved", at: at("10:30") },
    { to: "in_progress", at: at("11:00") },
    { to: "complete", at: at("12:00") },
  ],
  ...over,
});
let made = 0;
const recheck = (
  time: string,
  value: number | string,
  over: Partial<FindingRecheck> = {},
): FindingRecheck => ({
  id: id(300 + made++),
  site_id: site,
  work_order_id: order,
  result_id: high.id,
  kind: typeof value === "number" ? "reading" : "waiver",
  reading: typeof value === "number" ? value : null,
  reason: typeof value === "string" ? value : null,
  recorded_at: at(time),
  recorded_by: dana,
  recorded_by_name: "Dana Reyes",
  made_offline: false,
  created_at: at(time),
  ...over,
});
const find = (
  rechecks: FindingRecheck[],
  orders: ChecklistFindingWork[] = [repair()],
  more: Partial<Parameters<typeof checklistFindings>[0]> = {},
) => {
  const found = checklistFindings({
    steps: [step],
    results: [high],
    responses: [],
    rechecks,
    orders,
    noRepair: "known",
    ...more,
  });
  assert.equal(found.length, 1, "one finding, whatever was read since");
  const [one] = found;
  assert.ok(one);
  assert.equal(one.id, high.id);
  return one;
};
const stands = (...given: Parameters<typeof find>) => {
  const f = find(...given);
  return [f.status, f.open];
};
function orders<T>(all: readonly T[]): T[][] {
  return all.length < 2
    ? [[...all]]
    : all.flatMap((one, i) =>
        orders(all.filter((_, j) => j !== i)).map((rest) => [one, ...rest]),
      );
}

describe("what settles an abnormal reading (#1703)", () => {
  it("is a normal reading after the repair, and not the finished repair alone", () => {
    assert.deepEqual(stands([]), ["work_done", true]);
    assert.deepEqual(stands([], [repair({ status: "closed" })]), [
      "work_done",
      true,
    ]);
    const normal = recheck("12:30", 2.1);
    const f = find([normal]);
    assert.deepEqual(
      [f.status, f.open, f.settled_by, f.work_order_id, f.responsible_id],
      ["verified", false, normal.id, job, luis],
    );
    assert.deepEqual(f.outside, {
      within: false,
      side: "over",
      limit: 11,
      by: 1.5,
    });
  });

  it("judges each reading by the original step's limits, with the limits themselves normal", () => {
    for (const [reading, status] of [
      [2, "verified"],
      [11, "verified"],
      [11.1, "work_done"],
      [1.9, "work_done"],
    ] as const)
      assert.equal(find([recheck("12:30", reading)]).status, status);
  });

  it("is never a reading from before the repair, during it, or after one that was cancelled", () => {
    for (const time of ["09:00", "10:30", "11:30", "12:00"])
      assert.deepEqual(stands([recheck(time, 3)]), ["work_done", true], time);
    for (const gone of [{}, { removed: true }])
      assert.deepEqual(
        stands(
          [recheck("12:30", 3)],
          [repair({ status: "cancelled", ...gone })],
        ),
        ["needs_action", true],
      );
    // Work finished before the reading was taken repaired nothing of it yet.
    const early = repair({ moves: [{ to: "complete", at: at("08:00") }] });
    assert.deepEqual(stands([recheck("09:00", 3)], [early]), [
      "work_done",
      true,
    ]);
    // A phone that holds no history of the work can't say it is verified.
    const { moves: _, ...unknown } = repair();
    assert.deepEqual(stands([recheck("12:30", 3)], [unknown]), [
      "work_done",
      true,
    ]);
  });

  it("is a normal reading taken after it when no repair was ever linked", () => {
    const normal = recheck("10:10", 3);
    const f = find([normal], []);
    assert.deepEqual(
      [f.status, f.open, f.settled_by, f.work_order_id],
      ["verified", false, normal.id, null],
    );
    for (const time of ["09:59", "10:00"])
      assert.deepEqual(stands([recheck(time, 3)], []), ["needs_action", true]);
    for (const arrived of orders([normal, recheck("10:20", 14)]))
      assert.deepEqual(stands(arrived, []), ["needs_action", true]);
    // Work raised after the reading takes it back, until one after that work.
    const later = repair({ status: "in_progress", moves: [] });
    assert.deepEqual(stands([normal], [later]), ["linked", true]);
    assert.deepEqual(stands([normal], [repair()]), ["work_done", true]);
    for (const [time, status] of [
      ["11:59", "work_done"],
      ["12:00", "work_done"],
      ["12:01", "verified"],
    ] as const)
      assert.equal(find([normal, recheck(time, 3)]).status, status, time);
    // A follow-up made with no signal counts from then, not from its arrival.
    const offline = repair({
      created_at: at("13:00"),
      moves: [{ to: "approved", at: at("10:05") }],
    });
    assert.deepEqual(stands([normal], [offline]), ["work_done", true]);
  });

  it("is never again a reading from before a later repair, also once that is cancelled", () => {
    const [read, again] = [recheck("12:30", 3), recheck("13:30", 3)];
    const second = (status: "in_progress" | "cancelled") =>
      repair({
        id: id(6),
        status,
        created_at: at("13:00"),
        moves: [{ to: status, at: at("13:00") }],
      });
    assert.deepEqual(stands([read]), ["verified", false]);
    assert.deepEqual(stands([read], [repair(), second("in_progress")]), [
      "linked",
      true,
    ]);
    const cancelled = [repair(), second("cancelled")];
    assert.deepEqual(stands([read], cancelled), ["work_done", true]);
    assert.equal(find([read, again], cancelled).settled_by, again.id);
  });

  it("isn't said to be verified by a device that can't tell whether there was a repair", () => {
    const normal = recheck("10:10", 3);
    const on = (noRepair: ReadonlySet<string>) => {
      const f = find([normal], [], { noRepair });
      return [f.status, f.open];
    };
    assert.deepEqual(on(new Set()), ["needs_action", true]);
    assert.deepEqual(on(new Set([normal.id])), ["verified", false]);
    // A link names its work order even where the device doesn't hold that.
    const link = {
      id: id(400),
      site_id: site,
      work_order_id: order,
      result_id: high.id,
      kind: "link",
      linked_work_order_id: job,
      reason: null,
      decided_at: at("10:05"),
      decided_by: dana,
      decided_by_name: "Dana Reyes",
      made_offline: true,
      created_at: at("11:00"),
    } as const;
    assert.deepEqual(stands([normal], [], { responses: [link] }), [
      "linked",
      true,
    ]);
  });

  it("is ordered to the microsecond, as the database keeps times", () => {
    const micro = (n: number, zone = "Z") =>
      `2026-12-29T10:00:00.${String(n).padStart(6, "0")}${zone}`;
    const results = [{ ...high, recorded_at: micro(100_900) }];
    for (const [n, zone, status] of [
      [100_500, "Z", "needs_action"],
      [100_900, "+00:00", "needs_action"],
      [100_901, "Z", "verified"],
    ] as const)
      assert.equal(
        find([recheck("10:00", 3, { recorded_at: micro(n, zone) })], [], {
          results,
        }).status,
        status,
      );
    const done = repair({
      created_at: micro(100_000),
      moves: [
        { to: "approved", at: micro(100_000) },
        { to: "complete", at: micro(200_900) },
      ],
    });
    for (const [n, status] of [
      [200_500, "work_done"],
      [200_901, "verified"],
    ] as const)
      assert.equal(
        find([recheck("10:00", 3, { recorded_at: micro(n) })], [done], {
          results: [{ ...high, recorded_at: micro(50) }],
        }).status,
        status,
      );
  });

  it("keeps what was read after the repair when the repair is reopened, and not what is read while it is open", () => {
    const open = repair({
      status: "in_progress",
      moves: [
        ...(repair().moves ?? []),
        { to: "in_progress", at: at("13:00") },
      ],
    });
    assert.deepEqual(stands([recheck("12:30", 3)], [open]), [
      "verified",
      false,
    ]);
    assert.deepEqual(stands([recheck("13:30", 3)], [open]), ["linked", true]);
  });

  it("opens again on an abnormal reading made later, and gives one answer in any order of arrival", () => {
    for (const [made, status] of [
      [[recheck("12:30", 9), recheck("12:10", 14)], "verified"],
      [[recheck("12:30", 9), recheck("12:40", 14)], "work_done"],
      [
        [recheck("12:30", 9), recheck("12:40", 14), recheck("12:50", 9)],
        "verified",
      ],
      [[recheck("12:30", "Out of use"), recheck("12:20", 14)], "waived"],
      [[recheck("12:30", "Out of use"), recheck("12:40", 14)], "work_done"],
      // At one instant the abnormal one decides.
      [[recheck("12:30", 9), recheck("12:30", 14)], "work_done"],
      [[recheck("12:30", "Out of use"), recheck("12:30", 9)], "verified"],
    ] as const)
      for (const arrived of orders<FindingRecheck>(made)) {
        const f = find(arrived);
        assert.equal(f.status, status);
        assert.equal(f.open, status === "work_done");
        assert.deepEqual(
          f.rechecks.map((r) => r.recorded_at),
          made.map((r) => r.recorded_at).sort(),
          "every one is kept, oldest first",
        );
      }
    const [first] = find([recheck("12:40", 14)]).rechecks;
    assert.equal(first?.outside?.within, false);
  });

  it("is a waiver at any point, told apart from a normal reading", () => {
    const waiver = recheck("10:10", "Machine is being scrapped");
    for (const work of [[], [repair()], [repair({ status: "in_progress" })]]) {
      const f = find([waiver], work);
      assert.deepEqual(
        [f.status, f.open, f.settled_by, f.decision],
        ["waived", false, waiver.id, null],
      );
    }
    assert.deepEqual(
      findingLines(find([waiver]), {
        finished: true,
        timeZone: "UTC",
        nameOf: () => "Luis",
      }),
      [],
    );
  });

  it("shows who has the open recheck, or Unassigned", () => {
    const shown = (lead_id: string | null) =>
      findingLines(find([recheck("12:30", 14)], [repair({ lead_id })]), {
        finished: true,
        timeZone: "UTC",
        nameOf: () => "Luis Ortega",
      });
    assert.deepEqual(shown(luis), ["Responsible: Luis Ortega"]);
    assert.deepEqual(shown(null), ["Unassigned"]);
  });
});

describe("a recheck as it is sent and kept (#1703)", () => {
  it("takes one reading or one reason", () => {
    const parse = parseFindingRecheckInput;
    assert.deepEqual(parse({ kind: "reading", reading: 0 }), {
      kind: "reading",
      reading: 0,
    });
    assert.deepEqual(
      parse({ kind: "waiver", reason: "  Spare \n", recorded_at: at("12:00") }),
      { kind: "waiver", reason: "Spare", recorded_at: at("12:00") },
    );
    for (const bad of [
      null,
      {},
      { kind: "reading" },
      { kind: "reading", reading: "3" },
      { kind: "reading", reading: Number.NaN },
      { kind: "reading", reading: 1e13 },
      { kind: "reading", reading: 3, reason: "Fine" },
      { kind: "waiver" },
      { kind: "waiver", reason: "" },
      { kind: "waiver", reason: " \t\n\u00a0" },
      { kind: "waiver", reason: "x".repeat(MAX_FINDING_REASON + 1) },
      { kind: "waiver", reason: "Fine", reading: 3 },
      { kind: "no_action", reason: "Fine" },
      { kind: "reading", reading: 3, recorded_at: "soon" },
      { kind: "reading", reading: 3, created_by: dana },
    ])
      assert.equal(parse(bad), null, JSON.stringify(bad));
  });

  it("is read from a row, and a kind this app doesn't know is left out", () => {
    const row = {
      ...recheck("12:30", 3),
      reading: "3",
      created_by: dana,
      recorded_by: undefined,
    };
    assert.equal(findingRecheckOf(row)?.reading, 3);
    assert.equal(findingRecheckOf(row)?.recorded_by, dana);
    assert.equal(findingRecheckOf({ ...row, kind: "photo" }), null);
    assert.equal(findingRecheckOf({ ...row, kind: "waiver" }), null);
  });

  it("comes back whole from Hum's answer, and an older Hum's has none", () => {
    const f = find([recheck("12:30", 14), recheck("12:40", 3)]);
    assert.deepEqual(checklistFindingOf(JSON.parse(JSON.stringify(f))), f);
    const { rechecks: _, settled_by: __, ...older } = f;
    const read = checklistFindingOf({ ...older, status: "work_done" });
    assert.deepEqual([read?.rechecks, read?.settled_by], [[], null]);
  });
});

describe("who may recheck and who may waive (#1703)", () => {
  it("is whoever may record on the inspection, and only a person who may Close", () => {
    const plan = { lead_id: dana, assignee_ids: [], crew_id: null };
    assert.equal(mayRecheckFinding(plan, dana, [], ["Technician"]), true);
    assert.equal(mayRecheckFinding(plan, luis, [], ["Technician"]), false);
    assert.equal(mayRecheckFinding(plan, luis, [], ["Supervisor"]), true);
    for (const [role, may] of [
      ["Technician", false],
      ["Team lead", false],
      ["Planner", false],
      ["Viewer", false],
      ["Supervisor", true],
      ["Manager", true],
      ["Admin", true],
    ] as const)
      assert.equal(mayWaiveRecheck([role]), may, role);
  });
});
