import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistFindingWork,
  type ChecklistResult,
  type ChecklistStep,
  checklistFindings,
  type FindingResponse,
  findingAnswerProblem,
  findingAnswers,
  findingResponseOf,
  findingWords,
  linkableWork,
  MAX_FINDING_REASON,
  mayAnswerFinding,
  parseFindingResponseInput,
} from "../src/index.ts";

// Findings on an inspection (#1701). Sample: WO-1056 at Dallas Plant 02. Dana
// Reyes failed step 1 and read 12.4 mm/s on step 2, limit 11.

const site = "00000000-0000-4000-8000-000000000001";
const order = "00000000-0000-4000-8000-000000000002";
const dana = "00000000-0000-4000-8000-000000000003";
const luis = "00000000-0000-4000-8000-000000000004";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const step = (n: number, over: Partial<ChecklistStep> = {}): ChecklistStep => ({
  id: id(100 + n),
  site_id: site,
  work_order_id: order,
  position: n,
  section: "",
  kind: "pass_fail",
  title: `Step ${n}`,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  from_template_id: null,
  version: 1,
  ...over,
});
const guard = step(1, { title: "Guard in place" });
const vibration = step(2, {
  title: "Vibration",
  kind: "reading",
  reading_min: 2,
  reading_max: 11,
  reading_unit: "mm/s",
});
const note = step(3, { kind: "note" });
const steps = [guard, vibration, note];

const result = (
  n: number,
  of: ChecklistStep,
  value: ChecklistResult["value"],
  sync_seq: number | null = n,
): ChecklistResult => ({
  id: id(200 + n),
  site_id: site,
  work_order_id: order,
  step_id: of.id,
  value,
  recorded_at: `2026-12-29T10:0${n}:00.000Z`,
  recorded_by: dana,
  recorded_by_name: "Dana Reyes",
  made_offline: true,
  sync_seq,
});
const failed = result(1, guard, { kind: "pass_fail", outcome: "fail" });
const high = result(2, vibration, { kind: "reading", reading: 12.4 });

const response = (
  n: number,
  over: Partial<FindingResponse>,
): FindingResponse => ({
  id: id(300 + n),
  site_id: site,
  work_order_id: order,
  result_id: failed.id,
  kind: "link",
  linked_work_order_id: id(400),
  reason: null,
  decided_at: `2026-12-29T12:0${n}:00.000Z`,
  decided_by: dana,
  decided_by_name: "Dana Reyes",
  made_offline: false,
  created_at: `2026-12-29T12:0${n}:00.000Z`,
  ...over,
});
const work = (
  n: number,
  over: Partial<ChecklistFindingWork> = {},
): ChecklistFindingWork => ({
  id: id(n),
  status: "planned",
  lead_id: luis,
  follow_up_step_id: null,
  created_at: "2026-12-29T11:00:00.000Z",
  ...over,
});
const find = (
  responses: FindingResponse[] = [],
  orders: ChecklistFindingWork[] = [],
  results: ChecklistResult[] = [failed, high],
) => checklistFindings({ steps, results, responses, orders });

describe("findings on an inspection (#1701)", () => {
  it("names each failed step and out-of-range reading by its own result, and nothing else", () => {
    const passes = [
      result(3, guard, { kind: "pass_fail", outcome: "pass" }),
      result(4, vibration, { kind: "reading", reading: 11 }),
      result(5, note, { kind: "note", note: "Belt looks worn" }),
    ];
    assert.deepEqual(find([], [], passes), []);
    const found = find();
    assert.deepEqual(
      found.map((f) => [
        f.id,
        f.step_id,
        f.kind,
        f.status,
        f.open,
        f.responsible_id,
      ]),
      [
        [failed.id, guard.id, "failed_step", "needs_action", true, null],
        [high.id, vibration.id, "reading", "needs_action", true, null],
      ],
    );
    assert.equal(found[0]?.recorded_at, failed.recorded_at);
  });

  it("keeps one finding for a step two phones recorded, and a Fail beside a Pass", () => {
    const again = result(6, guard, { kind: "pass_fail", outcome: "fail" });
    assert.deepEqual(
      find([], [], [again, failed]).map((f) => f.id),
      [failed.id],
    );
    const pass = result(0, guard, { kind: "pass_fail", outcome: "pass" });
    assert.deepEqual(
      find([], [], [pass, failed]).map((f) => f.id),
      [failed.id],
    );
  });

  it("shows the lead of the linked work, and Unassigned when it has none", () => {
    const [f] = find([response(1, {})], [work(400)]);
    assert.equal(f?.status, "linked");
    assert.equal(f?.work_order_id, id(400));
    assert.equal(f?.responsible_id, luis);
    const [open] = find([response(1, {})], [work(400, { lead_id: null })]);
    assert.equal(open?.responsible_id, null);
  });

  it("counts a follow-up raised from the step as its link", () => {
    const raised = work(401, { follow_up_step_id: vibration.id });
    const reading = find([], [raised])[1];
    assert.equal(reading?.status, "linked");
    assert.equal(reading?.work_order_id, raised.id);
  });

  it("settles a failed step once its work is finished, and keeps a reading open until a recheck", () => {
    for (const status of ["complete", "closed"] as const) {
      const [step, reading] = find(
        [response(1, {}), response(2, { result_id: high.id })],
        [work(400, { status })],
      );
      assert.deepEqual([step?.status, step?.open], ["work_done", false]);
      assert.deepEqual([reading?.status, reading?.open], ["work_done", true]);
    }
  });

  it("needs action again when the linked work is cancelled, until something newer answers it", () => {
    const cancelled = work(400, { status: "cancelled" });
    const linked = response(1, {});
    assert.equal(find([linked], [cancelled])[0]?.status, "needs_action");
    const relinked = response(2, { linked_work_order_id: id(402) });
    const [f] = find([linked, relinked], [cancelled, work(402)]);
    assert.equal(f?.work_order_id, id(402));
    // An older no-action decision gave way to the link, so it doesn't come back.
    const decided = (n: number) =>
      response(n, {
        kind: "no_action",
        linked_work_order_id: null,
        reason: "Guard is out of use",
      });
    assert.equal(
      find([decided(0), linked], [cancelled])[0]?.status,
      "needs_action",
    );
    assert.equal(
      find([linked, decided(3)], [cancelled])[0]?.status,
      "no_action",
    );
  });

  it("tells a reason from the answer after it, however close together they reached Hum", () => {
    const cancelled = work(400, { status: "cancelled" });
    const link = (created_at: string) => response(1, { created_at });
    const reason = (created_at: string) =>
      response(2, {
        kind: "no_action",
        linked_work_order_id: null,
        reason: "Guard is out of use",
        created_at,
      });
    const raised = (created_at: string) =>
      work(401, {
        status: "cancelled",
        follow_up_step_id: guard.id,
        created_at,
      });
    const first = "2026-12-29T12:01:00.123456Z";
    // As Hum's rows reach a phone: another zone's form, no zeros at the end.
    const next = "2026-12-29T12:01:00.1239+00:00";
    const status = (
      responses: FindingResponse[],
      orders: ChecklistFindingWork[] = [cancelled],
    ) => find(responses, orders)[0]?.status;
    assert.equal(status([reason(first), link(next)]), "needs_action");
    assert.equal(status([link(first), reason(next)]), "no_action");
    // Even the same instant, in the order Hum stored them.
    assert.equal(status([reason(first), link(first)]), "needs_action");
    assert.equal(status([link(first), reason(first)]), "no_action");
    assert.equal(status([reason(first)], [raised(next)]), "needs_action");
    assert.equal(status([reason(next)], [raised(first)]), "no_action");
  });

  it("documents no action on a failed step only", () => {
    const decided = response(1, {
      kind: "no_action",
      linked_work_order_id: null,
      reason: "Guard is out of use",
    });
    const [f] = find([decided]);
    assert.deepEqual([f?.status, f?.open], ["no_action", false]);
    assert.equal(f?.decision?.reason, "Guard is out of use");
    const reading = find([{ ...decided, result_id: high.id }])[1];
    assert.deepEqual(
      [reading?.status, reading?.open, reading?.decision],
      ["needs_action", true, null],
    );
  });

  it("keeps a link whose work this reader can't see", () => {
    const [f] = find([response(1, {})], []);
    assert.deepEqual(
      [f?.status, f?.open, f?.responsible_id],
      ["linked", true, null],
    );
  });

  it("reads what a person sends, by shape", () => {
    const link = { kind: "link", linked_work_order_id: id(400).toUpperCase() };
    assert.deepEqual(parseFindingResponseInput(link), {
      kind: "link",
      linked_work_order_id: id(400),
    });
    assert.deepEqual(
      parseFindingResponseInput({ kind: "no_action", reason: "  Not in use " }),
      { kind: "no_action", reason: "Not in use" },
    );
    for (const bad of [
      null,
      {},
      { kind: "link" },
      { kind: "link", linked_work_order_id: "WO-1" },
      { ...link, reason: "both" },
      { kind: "no_action" },
      { kind: "no_action", reason: "   " },
      { kind: "no_action", reason: "x".repeat(2001) },
      { kind: "no_action", reason: "ok", linked_work_order_id: id(1) },
      { kind: "waive", reason: "ok" },
      { ...link, decided_at: "soon" },
      { ...link, site_id: site },
    ])
      assert.equal(parseFindingResponseInput(bad), null, JSON.stringify(bad));
  });

  it("reads a stored or queued row, and nothing malformed", () => {
    const row = {
      id: id(301),
      site_id: site,
      work_order_id: order,
      result_id: failed.id,
      kind: "link",
      linked_work_order_id: id(400),
      decided_at: "2026-12-29T12:01:00.000Z",
      created_by: dana,
    };
    assert.deepEqual(
      findingResponseOf(row),
      response(1, { decided_by_name: "", created_at: null }),
    );
    assert.equal(findingResponseOf({ ...row, result_id: null }), null);
    assert.equal(
      findingResponseOf({ ...row, linked_work_order_id: null }),
      null,
    );
    assert.equal(findingResponseOf({ ...row, kind: "no_action" }), null);
  });
});

describe("answering a finding", () => {
  it("offers no action on a failed step only", () => {
    assert.deepEqual(findingAnswers("failed_step"), ["link", "no_action"]);
    assert.deepEqual(findingAnswers("reading"), ["link"]);
  });

  it("needs a work order, or a reason that says something", () => {
    const link = (linked_work_order_id: string | null) =>
      findingAnswerProblem({ kind: "link", linked_work_order_id });
    const why = (reason: string) =>
      findingAnswerProblem({ kind: "no_action", reason });
    assert.equal(link(null), "Choose a work order.");
    assert.equal(link(id(400)), null);
    assert.equal(why(" \n "), "Say why no action is needed.");
    assert.match(why("x".repeat(MAX_FINDING_REASON + 1)) ?? "", /Keep/);
    assert.equal(why("Guard was off for the check"), null);
    assert.equal(findingWords.noActionTitle(4), "No action needed on step 4");
  });

  it("lets a Planner answer, and the person doing the inspection", () => {
    const plan = { lead_id: dana, assignee_ids: [], crew_id: null };
    const may = (
      person: string,
      role: Parameters<typeof mayAnswerFinding>[3],
    ) => mayAnswerFinding(plan, person, [], role);
    assert.equal(may(luis, ["Planner"]), true);
    assert.equal(may(dana, ["Technician"]), true);
    assert.equal(may(luis, ["Technician"]), false);
    assert.equal(may(dana, ["Requester"]), false);
  });

  it("lists live, numbered work at the site, nearest first", () => {
    const inspection = { id: order, site_id: site, location_id: "hall" };
    const work = (
      n: number,
      over: Partial<Parameters<typeof linkableWork>[0][number]> = {},
    ) => ({
      id: id(400 + n),
      site_id: site,
      code: `WO-10${n}`,
      status: "approved" as const,
      asset_id: null as string | null,
      location_id: "yard",
      created_at: `2026-12-${10 + n}T09:00:00.000Z`,
      ...over,
    });
    const listed = linkableWork(
      [
        work(1),
        work(2),
        work(3, { location_id: "hall" }),
        work(4, { asset_id: "pump" }),
        work(5, { status: "cancelled" }),
        work(6, { status: "closed" }),
        work(7, { site_id: luis }),
        work(8, { code: null }),
        { ...work(9), id: order },
        work(0, { status: "complete" }),
      ],
      inspection,
      "pump",
    );
    assert.deepEqual(
      listed.map((w) => w.code),
      ["WO-104", "WO-103", "WO-102", "WO-101", "WO-100"],
    );
  });
});
