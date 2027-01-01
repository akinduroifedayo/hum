import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type {
  ChecklistState,
  ChecklistStep,
  ChecklistTemplate,
  Role,
} from "@hum/session";
import {
  closeOutRuleAt,
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// Checklists through the API (#171; WO rule 22, PM rule 11). Sample: WO-1056
// Inspect drive motor, Case Packer CP-04. Priya Nair plans and builds the
// checklist; Dana Reyes leads, Marco Velez works with her; Ahmed Siddiqui
// isn't on it; Vic only views.

interface Answer {
  error?: string;
  field?: string;
  problem?: string;
  steps?: ChecklistStep[];
  results?: Array<{ id: string; step_id: string; recorded_by_name: string }>;
  signoff?: { signed_by_name: string } | null;
  state?: ChecklistState;
  may?: { build: boolean; record: boolean };
  template?: ChecklistTemplate;
  templates?: ChecklistTemplate[];
  work_order?: { id: string; status: string; follow_up_step_id: string | null };
}

async function setUp() {
  const h = await startSyncHarness();
  const roleOf: Record<string, Role> = {
    Planner: "Planner",
    Supervisor: "Supervisor",
    Viewer: "Viewer",
    Dana: "Technician",
    Marco: "Team lead",
    Ahmed: "Technician",
  };
  const names: Record<string, string> = {
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Viewer: "Vic Viewer",
    Dana: "Dana Reyes",
    Marco: "Marco Velez",
    Ahmed: "Ahmed Siddiqui",
  };
  const people = new Map<string, string>();
  for (const who of Object.keys(roleOf))
    people.set(who, await h.person(names[who] as string));
  const site = await h.createSite("Dallas Plant 02", []);
  await noCloseOutRequired(h.pool, site.id);
  const packer = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [roleOf[who]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  const tokens = new Map<string, string>();
  for (const [who, person] of people)
    tokens.set(who, (await h.signIn(person)).token);
  const call = async (
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };
  const id = (who: string) => people.get(who) as string;
  const newOrder = async (title = "Inspect drive motor") => {
    const made = await call(
      "Planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: packer.id,
        location_id: null,
        title,
        work_type: "inspection",
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const wo = made.body.work_order?.id as string;
    await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
    return wo;
  };
  const start = async (wo: string) => {
    await call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, id("Planner"), wo);
    await call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
      from: "planned",
    });
    const started = await call("Dana", "POST", `/api/work-orders/${wo}/start`, {
      from: "scheduled",
    });
    assert.equal(started.status, 200, JSON.stringify(started.body));
  };
  const addStep = (
    wo: string,
    step: Record<string, unknown>,
    who = "Planner",
  ) =>
    call(who, "POST", `/api/work-orders/${wo}/checklist/steps`, {
      kind: "pass_fail",
      required: true,
      ...step,
    });
  const record = (
    who: string,
    wo: string,
    step: string,
    value: Record<string, unknown>,
    resultId = randomUUID(),
  ) =>
    call(who, "POST", `/api/work-orders/${wo}/checklist/results`, {
      id: resultId,
      step_id: step,
      ...value,
    });
  const signOff = (who: string, wo: string) =>
    call(who, "POST", `/api/work-orders/${wo}/checklist/sign-off`, {
      id: randomUUID(),
    });
  const stepIds = (answer: Answer) => (answer.steps ?? []).map((s) => s.id);
  return {
    h,
    site,
    packer,
    call,
    id,
    newOrder,
    start,
    addStep,
    record,
    signOff,
    stepIds,
  };
}

test("only a Planner builds the checklist; everyone on the site reads it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  for (const who of ["Dana", "Marco", "Supervisor", "Viewer"]) {
    const refused = await s.addStep(wo, { title: "Guard in place" }, who);
    assert.equal(refused.status, 403, who);
    assert.equal(refused.body.error, "role_refused", who);
  }
  const made = await s.addStep(wo, {
    section: " Before start ",
    title: " Guard in place ",
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.steps?.[0]?.title, "Guard in place");
  assert.equal(made.body.steps?.[0]?.section, "Before start");
  assert.equal(made.body.steps?.[0]?.position, 1);
  const bad = await s.addStep(wo, {
    kind: "reading",
    title: "Vibration",
    reading_min: 11,
    reading_max: 2,
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.problem, "limits_reversed");
  const viewer = await s.call(
    "Viewer",
    "GET",
    `/api/work-orders/${wo}/checklist`,
  );
  assert.equal(viewer.status, 200);
  assert.deepEqual(viewer.body.may, {
    build: false,
    record: false,
    sign: false,
    recheck: false,
    waive: false,
  });
  assert.equal(viewer.body.state?.total, 1);
  const dana = await s.call("Dana", "GET", `/api/work-orders/${wo}/checklist`);
  assert.deepEqual(dana.body.may, {
    build: false,
    record: true,
    sign: false,
    recheck: true,
    waive: false,
  });
});

test("steps change freely before the first result and freeze after it; new steps still go on the end", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  await s.addStep(wo, { title: "Guard in place" });
  await s.addStep(wo, {
    kind: "reading",
    title: "Vibration",
    reading_min: 2,
    reading_max: 11,
    reading_unit: "mm/s",
  });
  const third = await s.addStep(wo, { kind: "note", title: "Anything else" });
  const [guard, vib, note] = s.stepIds(third.body) as [string, string, string];
  const edited = await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${wo}/checklist/steps/${vib}`,
    { reading_max: 12 },
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const reordered = await s.call(
    "Planner",
    "PUT",
    `/api/work-orders/${wo}/checklist/order`,
    { order: [vib, guard, note] },
  );
  assert.deepEqual(s.stepIds(reordered.body), [vib, guard, note]);
  const stale = await s.call(
    "Planner",
    "PUT",
    `/api/work-orders/${wo}/checklist/order`,
    { order: [vib, guard] },
  );
  assert.equal(stale.body.error, "checklist_order_changed");

  assert.equal(
    (await s.record("Dana", wo, guard, { outcome: "pass" })).status,
    201,
  );
  for (const [method, path, body] of [
    ["PATCH", `/checklist/steps/${vib}`, { title: "Vibration DE" }],
    ["POST", `/checklist/steps/${note}/remove`, {}],
    ["PUT", "/checklist/order", { order: [guard, vib, note] }],
  ] as const) {
    const frozen = await s.call(
      "Planner",
      method,
      `/api/work-orders/${wo}${path}`,
      body,
    );
    assert.equal(frozen.status, 409, method);
    assert.equal(frozen.body.error, "checklist_frozen", method);
  }
  const added = await s.addStep(wo, { title: "Belt tension", required: false });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.steps?.at(-1)?.title, "Belt tension");
  assert.equal(added.body.steps?.at(-1)?.position, 4);
});

test("only someone on the work records; two results for a step are both kept and the first counts", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  const made = await s.addStep(wo, { title: "Guard in place" });
  const [guard] = s.stepIds(made.body) as [string];
  const outsider = await s.record("Ahmed", wo, guard, { outcome: "pass" });
  assert.equal(outsider.body.error, "work_order_not_assigned");
  const viewer = await s.record("Viewer", wo, guard, { outcome: "pass" });
  assert.equal(viewer.body.error, "role_refused");
  const wrongKind = await s.record("Dana", wo, guard, { reading: 3 });
  assert.equal(wrongKind.body.error, "checklist_result_invalid");

  const firstId = randomUUID();
  const first = await s.record("Dana", wo, guard, { outcome: "fail" }, firstId);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  // The same result again (a retry) is the one Hum already holds.
  const again = await s.record("Dana", wo, guard, { outcome: "fail" }, firstId);
  assert.equal(again.status, 201, JSON.stringify(again.body));
  const second = await s.record("Marco", wo, guard, { outcome: "pass" });
  assert.equal(second.status, 201);
  const view = second.body;
  assert.equal(view.results?.length, 2);
  const step = view.state?.sections[0]?.steps[0];
  assert.equal(step?.status, "fail");
  assert.equal(step?.counted?.id, firstId);
  assert.equal(step?.results.length, 2);
  assert.equal(step?.offers_follow_up, true);
  const clashes = await s.h.pool.query(
    "SELECT 1 FROM sync_conflict WHERE route = 'conflict_inbox'",
  );
  assert.equal(clashes.rowCount, 0);
  // Someone else may not take the id Dana's result has.
  const taken = await s.record(
    "Marco",
    wo,
    guard,
    { outcome: "fail" },
    firstId,
  );
  assert.equal(taken.status, 409);
});

test("a blank required step holds Complete back; a Fail or a reading outside limits lets it go", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  await s.addStep(wo, { title: "Guard in place" });
  await s.addStep(wo, {
    kind: "reading",
    title: "Vibration",
    reading_min: 2,
    reading_max: 11,
    reading_unit: "mm/s",
  });
  const all = await s.addStep(wo, {
    kind: "note",
    title: "Anything else",
    required: false,
  });
  const [guard, vib] = s.stepIds(all.body) as [string, string];
  await s.start(wo);
  const complete = () =>
    s.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
      from: "in_progress",
    });
  const held = await complete();
  assert.equal(held.status, 409);
  assert.equal(held.body.error, "work_order_closeout_incomplete");
  const before = await s.call(
    "Dana",
    "GET",
    `/api/work-orders/${wo}/checklist`,
  );
  assert.equal(before.body.state?.required_left, 2);
  assert.equal(before.body.state?.first_missing_step_id, guard);
  await s.record("Dana", wo, guard, { outcome: "fail" });
  const out = await s.record("Dana", wo, vib, { reading: 12.4 });
  assert.equal(out.body.state?.sections[0]?.steps[1]?.outside?.side, "over");
  assert.equal(out.body.state?.done_for_complete, true);
  assert.equal(out.body.state?.required_left, 0);
  const done = await complete();
  assert.equal(done.status, 200, JSON.stringify(done.body));
});

test("with the work type's Checklist box on, Complete waits for a checklist on the work order (#400)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const complete = (wo: string) =>
    s.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
      from: "in_progress",
    });
  // Box off: a work order with no checklist completes.
  const free = await s.newOrder("Inspect conveyor belt");
  await s.start(free);
  assert.equal((await complete(free)).status, 200);

  await closeOutRuleAt(s.h.pool, s.site.id, "inspection", {
    required: ["checklist"],
    close_automatically: false,
  });
  const wo = await s.newOrder();
  await s.start(wo);
  const held = await complete(wo);
  assert.equal(held.status, 409);
  assert.equal(held.body.error, "work_order_closeout_no_checklist");
  // A blank required step is the other gap.
  const added = await s.addStep(wo, { title: "Guard in place" });
  const [guard] = s.stepIds(added.body) as [string];
  const blank = await complete(wo);
  assert.equal(blank.body.error, "work_order_closeout_incomplete");
  await s.record("Dana", wo, guard, { outcome: "pass" });
  const done = await complete(wo);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "complete");
});

test("the sign-off waits for every required step, comes once, stamps who signed, and shuts out later results here", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  assert.equal((await s.signOff("Dana", wo)).body.error, "checklist_empty");
  const made = await s.addStep(wo, { title: "Guard in place" });
  const [guard] = s.stepIds(made.body) as [string];
  assert.equal(
    (await s.signOff("Dana", wo)).body.error,
    "checklist_incomplete",
  );
  assert.equal(
    (await s.signOff("Ahmed", wo)).body.error,
    "work_order_not_assigned",
  );
  await s.record("Dana", wo, guard, { outcome: "pass" });
  assert.equal(
    (await s.signOff("Marco", wo)).body.error,
    "checklist_signer_required",
  );
  const signed = await s.signOff("Dana", wo);
  assert.equal(signed.status, 201, JSON.stringify(signed.body));
  assert.equal(signed.body.signoff?.signed_by_name, "Dana Reyes");
  assert.equal(signed.body.state?.signoff?.signed_by_name, "Dana Reyes");
  assert.equal(
    (await s.signOff("Marco", wo)).body.error,
    "checklist_signed_off",
  );
  const late = await s.record("Marco", wo, guard, { outcome: "fail" });
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "checklist_signed_off");
});

test("sign-off freezes steps and leaves the checklist available as a template", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  const added = await s.addStep(wo, {
    title: "Check the guard",
    required: false,
  });
  const [guard] = s.stepIds(added.body) as [string];
  assert.equal(
    (await s.signOff("Dana", wo)).body.error,
    "checklist_incomplete",
  );
  await s.record("Dana", wo, guard, { outcome: "pass" });
  await s.record("Marco", wo, guard, { outcome: "fail" });
  assert.equal(
    (await s.signOff("Dana", wo)).body.error,
    "checklist_signer_required",
  );
  assert.equal((await s.signOff("Marco", wo)).status, 201);

  const path = `/api/work-orders/${wo}/checklist`;
  const saved = await s.call("Planner", "POST", `${path}/template`, {
    name: "Guard inspection",
  });
  assert.equal(saved.status, 201);
  assert.ok(saved.body.template?.id);

  for (const [method, route, body] of [
    [
      "POST",
      "steps",
      { kind: "pass_fail", title: "Check the belt", required: true },
    ],
    ["PATCH", `steps/${guard}`, { title: "Check the belt" }],
    ["POST", "apply-template", { template_id: saved.body.template.id }],
  ] as const) {
    const refused = await s.call("Planner", method, `${path}/${route}`, body);
    assert.equal(refused.status, 409, route);
    assert.equal(refused.body.error, "checklist_signed_off", route);
  }
});

test("a template copies its steps; changing either after never touches the other", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const source = await s.newOrder();
  await s.addStep(source, { section: "Before start", title: "Guard in place" });
  await s.addStep(source, {
    kind: "reading",
    title: "Vibration",
    reading_min: 2,
    reading_max: 11,
    reading_unit: "mm/s",
  });
  const refused = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${source}/checklist/template`,
    { name: "Drive motor inspection" },
  );
  assert.equal(refused.body.error, "role_refused");
  const saved = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${source}/checklist/template`,
    { name: " Drive motor inspection " },
  );
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const template = saved.body.template as ChecklistTemplate;
  assert.equal(template.name, "Drive motor inspection");
  assert.equal(template.steps.length, 2);
  const twice = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${source}/checklist/template`,
    { name: "drive motor INSPECTION" },
  );
  assert.equal(twice.body.error, "checklist_template_name_taken");

  const target = await s.newOrder("Inspect conveyor motor");
  const applied = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${target}/checklist/apply-template`,
    { template_id: template.id },
  );
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.deepEqual(
    applied.body.steps?.map((st) => [
      st.section,
      st.title,
      st.from_template_id,
    ]),
    [
      ["Before start", "Guard in place", template.id],
      ["", "Vibration", template.id],
    ],
  );
  const [copied] = s.stepIds(applied.body) as [string];
  // The copy is the work order's own: editing it leaves the template and the source.
  await s.call(
    "Planner",
    "PATCH",
    `/api/work-orders/${target}/checklist/steps/${copied}`,
    { title: "Guard and interlock in place" },
  );
  const changed = await s.call(
    "Planner",
    "PATCH",
    `/api/checklist-templates/${template.id}`,
    { name: "Motor inspection", retired: true },
  );
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  const sourceView = await s.call(
    "Planner",
    "GET",
    `/api/work-orders/${source}/checklist`,
  );
  assert.equal(sourceView.body.steps?.[0]?.title, "Guard in place");
  const listed = await s.call(
    "Planner",
    "GET",
    `/api/sites/${s.site.id}/checklist-templates`,
  );
  assert.equal(listed.body.templates?.[0]?.steps[0]?.title, "Guard in place");
  assert.ok(listed.body.templates?.[0]?.retired_at);
  // A retired template is kept but not applied again.
  const retired = await s.call(
    "Planner",
    "POST",
    `/api/work-orders/${target}/checklist/apply-template`,
    { template_id: template.id },
  );
  assert.equal(retired.body.error, "checklist_template_retired");
  const audit = await s.h.pool.query<{ table_name: string; action: string }>(
    `SELECT table_name, action FROM audit_entry
     WHERE table_name IN ('checklist_template', 'checklist_step') ORDER BY id`,
  );
  assert.ok(audit.rows.some((r) => r.table_name === "checklist_template"));
});

test("someone on the work raises a follow-up from a failed step with no Planner; the link points back at the step", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.newOrder();
  const made = await s.addStep(wo, { title: "Guard in place" });
  const [guard] = s.stepIds(made.body) as [string];
  await s.record("Dana", wo, guard, { outcome: "fail" });
  const body = {
    asset_id: s.packer.id,
    location_id: null,
    title: "Failed: Guard in place",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    urgency: "normal",
    follow_up_of: wo,
    follow_up_step_id: guard,
  };
  const plain = await s.call(
    "Dana",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    { ...body, follow_up_step_id: undefined },
  );
  assert.equal(plain.body.error, "role_refused");
  const outsider = await s.call(
    "Ahmed",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    body,
  );
  assert.equal(outsider.body.error, "work_order_not_assigned");
  const raised = await s.call(
    "Dana",
    "POST",
    `/api/sites/${s.site.id}/work-orders`,
    body,
  );
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  assert.equal(raised.body.work_order?.follow_up_step_id, guard);
});
