import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roles } from "../src/roles.ts";
import {
  applyReadiness,
  isReady,
  mayChooseReadiness,
  mayMarkCheckOn,
  mayMarkReadiness,
  parseReadinessCommand,
  permitBlocksStart,
  type ReadinessCheck,
  readinessChecks,
  readinessChoiceOpen,
  readinessCommandProblem,
  readinessLine,
  readinessNoteProblem,
  readinessOf,
  readinessStored,
  startMoveNotice,
  startReadiness,
} from "../src/work-order-readiness.ts";
import {
  applyWorkOrderCommands,
  type WorkOrder,
  workOrderOf,
} from "../src/work-orders.ts";

const PLANNER = { id: "p-1", name: "Pat Planner", role: "Planner" as const };
const TECH = { id: "t-1", name: "Tia Tech", role: "Technician" as const };
const AT = "2026-12-06T10:00:00.000Z";

function applied(...checks: ReadinessCheck["check"][]): ReadinessCheck[] {
  return checks.reduce<ReadinessCheck[]>(
    (list, check) =>
      applyReadiness(
        list,
        { kind: "readiness_applies", check, applies: true },
        PLANNER,
        AT,
      ),
    [],
  );
}

describe("readiness checks (#159)", () => {
  it("is Ready with no checks: nothing applies by default", () => {
    assert.equal(isReady([]), true);
    assert.equal(readinessLine([]), "Ready");
    assert.deepEqual(startReadiness([]), { kind: "ready" });
  });

  it("names the unmet checks in the spec's order, never as a status", () => {
    const checks = applied("tools_or_contractor_booked", "machine_available");
    assert.deepEqual(
      checks.map((c) => c.check),
      ["machine_available", "tools_or_contractor_booked"],
    );
    assert.equal(
      readinessLine(checks),
      "Not ready: Machine available, Tools or contractor booked",
    );
    for (const word of ["Blocked", "Gated"])
      assert.ok(!readinessLine(checks).includes(word));
  });

  it("gives Change status the same start requirement as the record", () => {
    assert.equal(startMoveNotice([]), null);
    assert.deepEqual(startMoveNotice(applied("machine_available")), {
      kind: "warn",
      text: "Not ready: Machine available",
    });
    const both = applied("machine_available", "permit_or_lockout");
    assert.deepEqual(startMoveNotice(both), {
      kind: "blocked",
      text: "Permit or lockout not met",
    });
    const signed = both.map((check) =>
      check.check === "permit_or_lockout" ? { ...check, met: true } : check,
    );
    assert.equal(startMoveNotice(signed)?.kind, "warn");
    assert.equal(
      startMoveNotice(signed.map((check) => ({ ...check, met: true }))),
      null,
    );
  });

  it("warns on start for unmet checks, and blocks only on permit or lockout", () => {
    const machine = applied("machine_available");
    assert.deepEqual(startReadiness(machine), {
      kind: "warn",
      unmet: ["machine_available"],
    });
    const permit = applied("machine_available", "permit_or_lockout");
    assert.equal(permitBlocksStart(permit), true);
    assert.deepEqual(startReadiness(permit), {
      kind: "blocked",
      unmet: ["machine_available", "permit_or_lockout"],
    });
    const met = applyReadiness(
      permit,
      {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: true,
        note: null,
      },
      TECH,
      AT,
    );
    assert.equal(permitBlocksStart(met), false);
    assert.deepEqual(startReadiness(met), {
      kind: "warn",
      unmet: ["machine_available"],
    });
  });

  it("stamps who marked a check, keeps the note, and forgets marks when taken off", () => {
    const checks = applied("permit_or_lockout");
    const met = applyReadiness(
      checks,
      {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: true,
        note: "  ",
      },
      TECH,
      AT,
    );
    assert.equal(met[0]?.marked_by_name, "Tia Tech");
    assert.equal(met[0]?.marked_by_role, "Technician");
    assert.equal(met[0]?.note, null);
    const back = applyReadiness(
      met,
      {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: false,
        note: " Lock was removed ",
      },
      PLANNER,
      AT,
    );
    assert.equal(back[0]?.met, false);
    assert.equal(back[0]?.note, "Lock was removed");
    const off = applyReadiness(
      back,
      { kind: "readiness_applies", check: "permit_or_lockout", applies: false },
      PLANNER,
      AT,
    );
    assert.deepEqual(off, []);
    const repeat = applyReadiness(
      back,
      {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: false,
        note: "again",
      },
      PLANNER,
      AT,
    );
    assert.deepEqual(repeat, back);
  });

  it("round-trips the stored shape, from JSON or its text", () => {
    const checks = applied("parts_kitted", "permit_or_lockout");
    const stored = readinessStored(checks);
    assert.deepEqual(Object.keys(stored), [
      "parts_kitted",
      "permit_or_lockout",
    ]);
    assert.deepEqual(readinessOf(stored), checks);
    assert.deepEqual(readinessOf(JSON.stringify(stored)), checks);
    assert.deepEqual(readinessOf({ nonsense: { met: true } }), []);
    assert.deepEqual(readinessOf(null), []);
  });

  it("refuses a mark on a check that doesn't apply, choices after start, and anything once locked", () => {
    const checks = applied("machine_available");
    const mark = (check: ReadinessCheck["check"]) =>
      ({ kind: "readiness_mark", check, met: true, note: null }) as const;
    assert.equal(
      readinessCommandProblem("scheduled", checks, mark("permit_or_lockout")),
      "work_order_readiness_not_applicable",
    );
    assert.equal(
      readinessCommandProblem("in_progress", checks, mark("machine_available")),
      null,
    );
    const choose = {
      kind: "readiness_applies",
      check: "permit_or_lockout",
      applies: true,
    } as const;
    for (const status of [
      "requested",
      "approved",
      "planned",
      "scheduled",
    ] as const) {
      assert.equal(readinessChoiceOpen(status), true);
      assert.equal(readinessCommandProblem(status, checks, choose), null);
    }
    for (const status of ["in_progress", "on_hold", "complete"] as const)
      assert.equal(
        readinessCommandProblem(status, checks, choose),
        "work_order_readiness_choice_status",
      );
    for (const status of ["closed", "cancelled"] as const)
      assert.equal(
        readinessCommandProblem(status, checks, mark("machine_available")),
        "work_order_locked",
      );
  });

  it("gives each check to the roles the product lead named, and none to Manager, Admin, Requester or Viewer", () => {
    const markers = (check: ReadinessCheck["check"]) =>
      roles.filter((r) => mayMarkReadiness([r], check));
    assert.deepEqual(markers("machine_available"), ["Planner", "Supervisor"]);
    assert.deepEqual(markers("tools_or_contractor_booked"), [
      "Planner",
      "Supervisor",
    ]);
    assert.deepEqual(markers("permit_or_lockout"), [
      "Technician",
      "Team lead",
      "Planner",
      "Supervisor",
    ]);
    assert.deepEqual(markers("parts_kitted"), [
      "Planner",
      "Storekeeper",
      "Supervisor",
    ]);
    assert.deepEqual(
      roles.filter((r) => mayChooseReadiness([r])),
      ["Planner", "Supervisor"],
    );
    for (const role of ["Manager", "Admin", "Requester", "Viewer"] as const)
      for (const check of readinessChecks)
        assert.equal(mayMarkReadiness([role], check), false, role);
  });

  it("parses only whole commands", () => {
    assert.deepEqual(
      parseReadinessCommand({
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: true,
      }),
      {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: true,
        note: null,
      },
    );
    assert.deepEqual(
      parseReadinessCommand({
        kind: "readiness_applies",
        check: "parts_kitted",
        applies: false,
      }),
      { kind: "readiness_applies", check: "parts_kitted", applies: false },
    );
    for (const bad of [
      { kind: "readiness_mark", check: "permit", met: true },
      { kind: "readiness_mark", check: "parts_kitted", met: "yes" },
      { kind: "readiness_mark", check: "parts_kitted", met: true, by: "AI" },
      { kind: "readiness_applies", check: "parts_kitted" },
      { kind: "readiness_mark", check: "parts_kitted", met: true, note: 3 },
    ])
      assert.equal(parseReadinessCommand(bad), null, JSON.stringify(bad));
    assert.equal(readinessNoteProblem("x".repeat(500)), null);
    assert.equal(readinessNoteProblem("x".repeat(501)), "too_long");
  });
});

describe("a phone's queued readiness changes (#159)", () => {
  const base = workOrderOf({
    id: "00000000-0000-4000-8000-000000000001",
    site_id: "00000000-0000-4000-8000-000000000d02",
    code: "WO-0001",
    asset_id: null,
    location_id: "00000000-0000-4000-8000-0000000000aa",
    title: "Replace belt",
    work_type: "corrective",
    status: "scheduled",
    status_since: AT,
    urgency: "normal",
    priority: 3,
    target_from: AT,
    finish_by: AT,
    readiness: readinessStored(applied("permit_or_lockout")),
    created_by: "planner",
    created_at: AT,
    version: 3,
  }) as WorkOrder;

  it("reads the checks back from the API's JSON, as the web does (#322 verifier)", () => {
    // The server sends `workOrderOf(row)`, whose readiness is the checks
    // array; the web parses that JSON with `workOrderOf` again.
    const wire = JSON.parse(JSON.stringify(base));
    assert.ok(Array.isArray(wire.readiness));
    const parsed = workOrderOf(wire) as WorkOrder;
    assert.deepEqual(parsed.readiness, base.readiness);
    assert.deepEqual(
      parsed.readiness.map((c) => c.check),
      ["permit_or_lockout"],
    );
  });

  it("holds back a queued start until the permit or lockout check is met before it", () => {
    const start = {
      work_order_id: base.id,
      change_id: "c-2",
      command: { kind: "start", from: "scheduled" } as const,
      at: AT,
    };
    const blocked = applyWorkOrderCommands([base], [start], TECH, {
      1: 240,
      2: 1440,
      3: 10080,
      4: 43200,
    });
    assert.equal(blocked.orders[0]?.status, "scheduled");
    const shown = applyWorkOrderCommands(
      [base],
      [
        {
          work_order_id: base.id,
          change_id: "c-1",
          command: {
            kind: "readiness_mark",
            check: "permit_or_lockout",
            met: true,
            note: null,
          },
          at: AT,
        },
        start,
      ],
      TECH,
      { 1: 240, 2: 1440, 3: 10080, 4: 43200 },
    );
    assert.equal(shown.orders[0]?.status, "in_progress");
    assert.equal(shown.orders[0]?.readiness[0]?.met, true);
    assert.equal(shown.orders[0]?.readiness[0]?.marked_by, "t-1");
  });

  it("narrows Permit or lockout for Technicians to assigned work's people once it is assigned (WO rule 8)", () => {
    const none = { lead_id: null, assignee_ids: [], crew_id: null };
    const assigned = { lead_id: "lead", assignee_ids: ["two"], crew_id: "c1" };
    const crews = [{ id: "c1", member_ids: ["crewie"] }];
    const tech = ["Technician"] as const;
    assert.equal(
      mayMarkCheckOn(none, "permit_or_lockout", "x", crews, tech),
      true,
    );
    for (const who of ["lead", "two", "crewie"])
      assert.equal(
        mayMarkCheckOn(assigned, "permit_or_lockout", who, crews, tech),
        true,
        who,
      );
    assert.equal(
      mayMarkCheckOn(assigned, "permit_or_lockout", "x", crews, tech),
      false,
    );
    for (const role of ["Team lead", "Planner", "Supervisor"] as const)
      assert.equal(
        mayMarkCheckOn(assigned, "permit_or_lockout", "x", crews, [role]),
        true,
        role,
      );
    assert.equal(
      mayMarkCheckOn(assigned, "permit_or_lockout", "x", crews, [
        "Technician",
        "Planner",
      ]),
      true,
    );
    assert.equal(mayMarkCheckOn(none, "parts_kitted", "x", crews, tech), false);
    assert.equal(
      mayMarkCheckOn(assigned, "parts_kitted", "x", crews, ["Storekeeper"]),
      true,
    );
  });
});
