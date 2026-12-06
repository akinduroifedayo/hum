import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  type ReadinessCheck,
  type Role,
  type WorkOrder,
} from "@hum/session";
import { readinessCopy } from "../src/readiness-copy.ts";
import {
  choiceChanges,
  choiceOf,
  mayChooseChecks,
  noteError,
  readinessRows,
  readinessText,
  startPrompt,
} from "../src/readiness-model.ts";
import { refusalText } from "../src/work-orders-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const TZ = "UTC";
const as =
  (...roles: Role[]) =>
  (a: Action) =>
    roles.some((r) => can(r, a));

function check(
  name: ReadinessCheck["check"],
  over: Partial<ReadinessCheck> = {},
): ReadinessCheck {
  return {
    check: name,
    met: false,
    note: null,
    applied_by_name: "Pat Planner",
    applied_by_role: "Planner",
    applied_at: "2026-12-06T08:00:00.000Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
    ...over,
  };
}

const order = (
  readiness: ReadinessCheck[],
  status: WorkOrder["status"] = "scheduled",
) => ({ readiness, status });

describe("readiness on the web work order page (#159)", () => {
  it("reads Ready with no checks, and Not ready with the unmet checks named", () => {
    assert.equal(readinessText(order([])), "Ready");
    assert.equal(
      readinessText(
        order([
          check("machine_available", { met: true }),
          check("permit_or_lockout"),
        ]),
      ),
      "Not ready: Permit or lockout",
    );
  });

  it("shows who and when for each check, with the note, and hides controls a role may not use", () => {
    const checks = [
      check("machine_available"),
      check("permit_or_lockout", {
        met: true,
        marked_by: "t-1",
        marked_by_name: "Tia Tech",
        marked_by_role: "Technician",
        marked_at: "2026-12-06T09:30:00.000Z",
      }),
      check("parts_kitted", {
        marked_by: "p-1",
        marked_by_name: "Pat Planner",
        marked_by_role: "Planner",
        marked_at: "2026-12-06T10:15:00.000Z",
        note: "Bearing is back-ordered",
      }),
    ];
    const tech = readinessRows(order(checks), as("Technician"), TZ);
    assert.deepEqual(
      tech.map((r) => [r.label, r.state, r.by, r.note, r.action]),
      [
        [
          "Machine available",
          "Not met",
          "Added by Pat Planner, Planner · 08:00",
          null,
          null,
        ],
        [
          "Permit or lockout",
          "Met",
          "Met by Tia Tech, Technician · 09:30",
          null,
          "unmark",
        ],
        [
          "Parts kitted",
          "Not met",
          "Set back to not met by Pat Planner, Planner · 10:15",
          "“Bearing is back-ordered”",
          null,
        ],
      ],
    );
    const store = readinessRows(order(checks), as("Storekeeper"), TZ);
    assert.deepEqual(
      store.map((r) => r.action),
      [null, null, "mark"],
    );
    for (const role of ["Manager", "Admin", "Viewer", "Requester"] as const)
      assert.ok(
        readinessRows(order(checks), as(role), TZ).every(
          (r) => r.action === null,
        ),
        role,
      );
    assert.ok(
      readinessRows(order(checks, "closed"), as("Supervisor"), TZ).every(
        (r) => r.action === null,
      ),
    );
  });

  it("lets a Planner or Supervisor choose checks only before work starts", () => {
    for (const status of ["approved", "planned", "scheduled"] as const) {
      assert.equal(mayChooseChecks({ status }, as("Planner")), true);
      assert.equal(mayChooseChecks({ status }, as("Supervisor")), true);
    }
    assert.equal(
      mayChooseChecks({ status: "in_progress" }, as("Planner")),
      false,
    );
    for (const role of [
      "Technician",
      "Manager",
      "Admin",
      "Storekeeper",
    ] as const)
      assert.equal(mayChooseChecks({ status: "approved" }, as(role)), false);
    const now = order([check("permit_or_lockout")]);
    const ticked = { ...choiceOf(now), machine_available: true };
    ticked.permit_or_lockout = false;
    assert.deepEqual(choiceChanges(now, ticked), [
      { check: "machine_available", applies: true },
      { check: "permit_or_lockout", applies: false },
    ]);
  });

  it("warns on a Not ready start and holds it while permit or lockout isn't met", () => {
    assert.deepEqual(startPrompt(order([]), "WO-1041"), { kind: "ready" });
    assert.deepEqual(
      startPrompt(
        order([
          check("machine_available"),
          check("tools_or_contractor_booked"),
        ]),
        "WO-1041",
      ),
      {
        kind: "warn",
        title: "Start WO-1041 while not ready?",
        body: "These checks aren’t met: Machine available, Tools or contractor booked. You can still start it.",
      },
    );
    assert.deepEqual(
      startPrompt(
        order([check("machine_available"), check("permit_or_lockout")]),
        "WO-1041",
      ),
      {
        kind: "held",
        title: "WO-1041 can’t start yet",
        body: "Permit or lockout isn’t met. A person must meet it before work starts. Also not met: Machine available.",
      },
    );
  });

  it("puts readiness refusals and a long note into words", () => {
    assert.equal(
      refusalText({ error: "work_order_permit_not_met" }, "WO-1041", null),
      "WO-1041 can’t start until Permit or lockout is met. Nothing was changed.",
    );
    assert.equal(
      refusalText(
        { error: "work_order_readiness_not_applicable" },
        "WO-1041",
        null,
      ),
      "That check no longer applies to WO-1041. Nothing was changed.",
    );
    assert.equal(
      refusalText(
        { error: "invalid", field: "note", problem: "too_long" },
        "WO-1041",
        null,
      ),
      readinessCopy.noteLong,
    );
    assert.equal(noteError("x".repeat(500)), null);
    assert.equal(noteError("x".repeat(501)), readinessCopy.noteLong);
  });

  it("keeps readiness words plain: never a status, never Blocked or Gated", () => {
    const texts = Object.values(readinessCopy).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : typeof v === "function"
          ? [(v as (...a: string[]) => string)("A", "B", "C")]
          : Object.values(v).map((f) => (f as (c: string) => string)("WO-1")),
    );
    assertNoBannedTerms(texts);
  });
});
