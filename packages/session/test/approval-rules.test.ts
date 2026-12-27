import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  type ApprovalPlace,
  approvalOverlap,
  approvalRoles,
  approvalRuleAsked,
  approvalRuleMatches,
  readApprovalRuleInput,
} from "../src/approval-rules.ts";

const ANY = { work_type: null, cost_over: null, place: null };
const at = (id: string) => ({
  kind: "location" as const,
  id,
  code: "",
  name: "",
});
const work = (over: object = {}) => ({
  work_type: "corrective" as const,
  estimated_cost: 5000 as number | null,
  within: new Set(["line", "plant"]),
  ...over,
});

test("a cost limit matches only a cost over it, never one that wasn't typed", () => {
  const over = (limit: number, estimated_cost: number | null) =>
    approvalRuleMatches({ ...ANY, cost_over: limit }, work({ estimated_cost }));
  assert.equal(over(5000, 5000.01), true);
  assert.equal(over(5000, 5000), false);
  assert.equal(over(0, 0.01), true);
  assert.equal(over(0, 0), false);
  assert.equal(over(0, null), false);
  assert.equal(approvalRuleMatches(ANY, work({ estimated_cost: null })), true);
});

test("every condition must match", () => {
  const rule = {
    work_type: "corrective" as const,
    cost_over: 100,
    place: at("plant"),
  };
  assert.equal(approvalRuleMatches(rule, work()), true);
  assert.equal(approvalRuleMatches(rule, work({ work_type: "safety" })), false);
  assert.equal(approvalRuleMatches(rule, work({ estimated_cost: 100 })), false);
  assert.equal(
    approvalRuleMatches(rule, work({ within: new Set(["elsewhere"]) })),
    false,
  );
});

test("a move asks by what it changes, or by what it crosses into", () => {
  const rule = { ...ANY, id: "plant", enabled: true, place: at("plant") };
  const asked = (
    from: string[],
    to: string[],
    asks_on: "change" | "crossing",
  ) =>
    approvalRuleAsked([rule], work({ within: new Set(to) }), {
      before: work({ within: new Set(from) }),
      asks_on,
    })?.id ?? null;
  const [line, bay] = [
    ["line", "plant"],
    ["bay", "plant"],
  ];
  assert.equal(asked(line, bay, "change"), "plant");
  assert.equal(asked(line, bay, "crossing"), null, "it was in the plant");
  assert.equal(asked(line, ["plant", "line"], "change"), null, "no move");
  for (const asks_on of ["change", "crossing"] as const) {
    assert.equal(asked(["yard"], bay, asks_on), "plant");
    assert.equal(asked(line, ["yard"], asks_on), null);
  }
});

test("rules overlap when one work order could match both", () => {
  const place = (
    kind: ApprovalPlace["kind"],
    id: string,
    parent_id: string | null,
    location_id: string | null = null,
  ): ApprovalPlace => ({
    kind,
    id,
    code: "",
    name: "",
    parent_id,
    location_id,
    retired: false,
  });
  const overlap = approvalOverlap([
    place("location", "plant", null),
    place("location", "line", "plant"),
    place("location", "store", "plant"),
    place("asset", "filler", null, "line"),
    place("asset", "pump", "filler", "line"),
  ]);
  const under = (a: string, b: string) =>
    overlap({ ...ANY, place: at(a) }, { ...ANY, place: at(b) });
  assert.equal(overlap(ANY, ANY), true);
  assert.equal(under("plant", "pump"), true);
  assert.equal(under("pump", "plant"), true);
  assert.equal(under("filler", "pump"), true);
  assert.equal(under("store", "line"), false);
  assert.equal(under("store", "pump"), false);
  assert.equal(overlap({ ...ANY, place: at("line") }, ANY), true);
  assert.equal(
    overlap(
      { ...ANY, work_type: "safety" },
      { ...ANY, work_type: "breakdown" },
    ),
    false,
  );
  assert.equal(
    overlap({ ...ANY, work_type: "safety" }, { ...ANY, cost_over: 9000 }),
    true,
  );
  assert.equal(
    overlap({ ...ANY, cost_over: 10 }, { ...ANY, cost_over: 9000 }),
    true,
  );
});

test("a rule as sent is read whole or refused by its first bad field", () => {
  const backup = randomUUID();
  const body = {
    name: "  Big jobs ",
    work_type: null,
    cost_over: 0,
    location_id: null,
    asset_id: null,
    approver_person_id: null,
    approver_role: "Manager",
    backup_person_id: backup,
    forbid_own_request: true,
  };
  assert.deepEqual(readApprovalRuleInput({ ...body, position: 9 }), {
    rule: { ...body, name: "Big jobs" },
  });
  const refused = (change: object) => {
    const read = readApprovalRuleInput({ ...body, ...change });
    return "field" in read ? read.field : null;
  };
  assert.equal(refused({ name: " " }), "name");
  assert.equal(refused({ name: "x".repeat(101) }), "name");
  assert.equal(refused({ work_type: "urgent" }), "work_type");
  for (const cost_over of [-1, 1.005, "5", undefined])
    assert.equal(refused({ cost_over }), "cost_over");
  assert.equal(
    refused({ asset_id: randomUUID(), location_id: randomUUID() }),
    "place",
  );
  for (const approver_role of ["Requester", "Viewer", null])
    assert.equal(refused({ approver_role }), "approver");
  assert.equal(refused({ approver_person_id: randomUUID() }), "approver");
  assert.equal(
    refused({ approver_role: null, approver_person_id: backup }),
    "backup",
  );
  assert.equal(refused({ backup_person_id: null }), "backup");
  assert.equal(refused({ forbid_own_request: "yes" }), "forbid_own_request");
  assert.equal("field" in readApprovalRuleInput(null), true);
});

test("Requesters and Viewers decide nothing", () => {
  assert.deepEqual(approvalRoles, [
    "Technician",
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ]);
});
