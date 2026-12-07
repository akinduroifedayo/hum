import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type CloseOut,
  type CloseOutSetting,
  type CloseOutValues,
  DEFAULT_CLOSE_OUT_RULES,
  defaultCloseOutSetting,
  type Role,
  type WorkOrderDetail,
} from "@hum/session";
import { readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// Close-out by hand (#162; WO rules 10, 11 and 23). Sample: WO-1048
// Pneumatic gripper air leak at manifold, Case Packer CP-04; Dana Reyes
// leads, Marco Velez works with her; Ahmed Siddiqui isn't on it; Priya Nair
// plans; Sam Kim supervises.

type Answer = Partial<WorkOrderDetail> &
  Partial<CloseOutSetting> & {
    error?: string;
    field?: string;
    problem?: string;
    closeout?: CloseOut | null;
    suggestions?: string[];
  };

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<string, string>();
  const roleOf: Record<string, Role> = {
    Admin: "Admin",
    Planner: "Planner",
    Supervisor: "Supervisor",
    Manager: "Manager",
    Viewer: "Viewer",
    Dana: "Technician",
    Marco: "Team lead",
    Ahmed: "Technician",
  };
  const names: Record<string, string> = {
    Admin: "Ana Admin",
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Manager: "Mia Manager",
    Viewer: "Vic Viewer",
    Dana: "Dana Reyes",
    Marco: "Marco Velez",
    Ahmed: "Ahmed Siddiqui",
  };
  for (const who of Object.keys(roleOf))
    people.set(who, await h.person(names[who] as string));
  const site = await h.createSite("Dallas Plant 02", []);
  const made = await withActor(h.pool, h.admin, async (tx) => {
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
    const packer = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
    return { packer };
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
  /** A work order of this type In progress, Dana leading and Marco with her. */
  const inProgress = async (
    workType = "breakdown",
    title = "Pneumatic gripper air leak at manifold",
  ) => {
    const made_ = await call(
      "Planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: made.packer.id,
        location_id: null,
        title,
        work_type: workType,
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "high",
      },
    );
    const wo = made_.body.work_order?.id as string;
    await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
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
    assert.equal(started.status, 200);
    return wo;
  };
  const logTime = (who: string, wo: string) =>
    call(who, "POST", `/api/work-orders/${wo}/time`, {
      kind: "manual",
      started_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      ended_at: new Date(Date.now() - 3_600_000).toISOString(),
    });
  return { h, site, call, id, inProgress, logTime };
}

const filled: CloseOutValues = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "other", text: "Hose rubbed on the guard" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
  note: null,
};

test("Complete waits for every field Breakdown requires, typed by hand, then for the technician's confirm", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  const complete = () =>
    s.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
      from: "in_progress",
    });

  const none = await complete();
  assert.equal(none.status, 409);
  assert.equal(none.body.error, "work_order_closeout_incomplete");

  // Dana types it by hand; a list entry takes its name, Other its words.
  const typed = await s.call(
    "Dana",
    "PATCH",
    `/api/work-orders/${wo}/close-out`,
    {
      ...filled,
      problem: { key: "leaking", text: "" },
      cause: { key: "other", text: " Hose rubbed on the guard " },
    },
  );
  assert.equal(typed.status, 200, JSON.stringify(typed.body));
  assert.deepEqual(typed.body.closeout?.problem, filled.problem);
  assert.deepEqual(typed.body.closeout?.cause, filled.cause);
  assert.equal(typed.body.closeout?.confirmed_at, null);

  // Time worked comes from the time logged.
  assert.equal((await complete()).body.error, "work_order_closeout_incomplete");
  assert.equal((await s.logTime("Dana", wo)).status, 201);
  assert.equal(
    (await complete()).body.error,
    "work_order_closeout_unconfirmed",
  );

  // A confirm names what Dana saw; a stale one is refused.
  const stale = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/close-out/confirm`,
    { seen: { ...filled, parts_used: [] } },
  );
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "work_order_closeout_changed");
  const confirmed = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${wo}/close-out/confirm`,
    { seen: filled },
  );
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.closeout?.confirmed_by, s.id("Dana"));
  assert.equal(confirmed.body.closeout?.confirmed_by_name, "Dana Reyes");

  const done = await complete();
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.work_order?.status, "complete");

  // A Complete work order stays editable until Closed (WO rule 18); an edit
  // needs a new confirm before Close.
  await s.call("Marco", "PATCH", `/api/work-orders/${wo}/close-out`, {
    note: "Fitting was cracked",
  });
  const close = () =>
    s.call("Supervisor", "POST", `/api/work-orders/${wo}/close`, {
      from: "complete",
    });
  assert.equal((await close()).body.error, "work_order_closeout_unconfirmed");
  await s.call("Marco", "POST", `/api/work-orders/${wo}/close-out/confirm`, {
    seen: { ...filled, note: "Fitting was cracked" },
  });
  const closed = await close();
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.work_order?.status, "closed");

  // Closed work is locked.
  const locked = await s.call(
    "Dana",
    "PATCH",
    `/api/work-orders/${wo}/close-out`,
    { note: "One more thing" },
  );
  assert.equal(locked.body.error, "work_order_locked");

  const detail = await s.call("Viewer", "GET", `/api/work-orders/${wo}`);
  assert.equal(detail.body.closeout?.note, "Fitting was cracked");
});

test("No parts used is an answer; Preventive needs its checklist and time; the site's own fields rule", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.logTime("Dana", wo);
  await s.call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, {
    ...filled,
    parts_used: [],
  });
  await s.call("Dana", "POST", `/api/work-orders/${wo}/close-out/confirm`, {
    seen: { ...filled, parts_used: [] },
  });
  const done = await s.call("Dana", "POST", `/api/work-orders/${wo}/complete`, {
    from: "in_progress",
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));

  const route = await s.inProgress("preventive", "Line 3 lube route");
  const completeRoute = () =>
    s.call("Dana", "POST", `/api/work-orders/${route}/complete`, {
      from: "in_progress",
    });
  // Preventive requires Checklist (#400): first a checklist, then time.
  assert.equal(
    (await completeRoute()).body.error,
    "work_order_closeout_no_checklist",
  );
  await s.call("Planner", "POST", `/api/work-orders/${route}/checklist/steps`, {
    kind: "note",
    title: "Grease points done",
    required: false,
  });
  assert.equal(
    (await completeRoute()).body.error,
    "work_order_closeout_incomplete",
  );
  await s.logTime("Dana", route);
  const routeDone = await s.call(
    "Dana",
    "POST",
    `/api/work-orders/${route}/complete`,
    { from: "in_progress" },
  );
  assert.equal(routeDone.status, 200, JSON.stringify(routeDone.body));
});

test("only the work order's own people and a Supervisor type the close-out, from the site's lists", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  const edit = (who: string, body: unknown) =>
    s.call(who, "PATCH", `/api/work-orders/${wo}/close-out`, body);

  assert.equal((await edit("Viewer", { note: "x" })).status, 403);
  assert.equal(
    (await edit("Ahmed", { note: "x" })).body.error,
    "work_order_not_assigned",
  );
  assert.equal((await edit("Supervisor", { note: "Checked" })).status, 200);
  const unknown = await edit("Dana", {
    problem: { key: "melted", text: "Melted" },
  });
  assert.equal(unknown.status, 409);
  assert.equal(unknown.body.error, "work_order_closeout_entry_invalid");
  const blank = await edit("Dana", { cause: { key: "other", text: "  " } });
  assert.equal(blank.status, 400);
  assert.deepEqual(
    [blank.body.error, blank.body.field, blank.body.problem],
    ["invalid", "cause", "blank"],
  );
  const zero = await edit("Dana", {
    parts_used: [{ name: "Fitting", quantity: 0 }],
  });
  assert.deepEqual(
    [zero.body.error, zero.body.field, zero.body.problem],
    ["invalid", "parts_used", "quantity"],
  );
  assert.equal((await edit("Dana", { confirmed_at: "now" })).status, 400);
});

test("a Planner, Supervisor, Manager or Admin confirms for a technician who can't, with why (Q8)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.logTime("Dana", wo);
  await s.call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, filled);
  const confirmFor = (who: string, body: Record<string, unknown>) =>
    s.call(who, "POST", `/api/work-orders/${wo}/close-out/confirm-for`, {
      seen: filled,
      for: s.id("Dana"),
      reason: "other",
      note: "Off sick today",
      ...body,
    });

  assert.equal((await confirmFor("Dana", {})).status, 403);
  assert.equal((await confirmFor("Marco", {})).status, 403);
  const noWhy = await confirmFor("Manager", { note: " " });
  assert.equal(noWhy.status, 400);
  assert.equal(noWhy.body.field, "note");
  assert.equal(
    (await confirmFor("Manager", { for: s.id("Ahmed") })).body.error,
    "work_order_closeout_confirm_for_invalid",
  );
  const done = await confirmFor("Manager", {});
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.closeout?.confirmed_by_name, "Mia Manager");
  assert.equal(done.body.closeout?.confirmed_for_name, "Dana Reyes");
  assert.equal(done.body.closeout?.confirm_reason, "other");
  assert.equal(done.body.closeout?.confirm_note, "Off sick today");

  const complete = await s.call(
    "Supervisor",
    "POST",
    `/api/work-orders/${wo}/complete`,
    { from: "in_progress" },
  );
  assert.equal(complete.status, 200, JSON.stringify(complete.body));

  // Activity and the audit trail record who confirmed, for whom and why.
  const activity = await s.call(
    "Supervisor",
    "GET",
    `/api/sites/${s.site.id}/audit?${new URLSearchParams({ table: "work_order", record: wo })}`,
  );
  assert.equal(activity.status, 200, JSON.stringify(activity.body));
  const entries = (
    activity.body as unknown as {
      entries: Array<{
        table: string;
        action: string;
        fields: Array<{ name: string; after: string | null }>;
      }>;
    }
  ).entries.filter((e) => e.table === "work_order_closeout");
  assert.deepEqual(entries.map((e) => e.action).reverse(), [
    "Close-out edited",
    "Close-out confirmed for Dana Reyes",
  ]);
  const confirmedEntry = entries[0];
  assert.deepEqual(
    confirmedEntry?.fields
      .filter((f) => ["Why they couldn't", "Reason"].includes(f.name))
      .map((f) => [f.name, f.after])
      .sort(),
    [
      ["Reason", "Off sick today"],
      ["Why they couldn't", "Other"],
    ],
  );
});

test("a Planner or Supervisor confirms for a technician too, and those who only confirm never edit (product lead, #162)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.inProgress();
  await s.call("Dana", "PATCH", `/api/work-orders/${wo}/close-out`, filled);
  for (const who of ["Planner", "Supervisor", "Admin"]) {
    const done = await s.call(
      who,
      "POST",
      `/api/work-orders/${wo}/close-out/confirm-for`,
      { seen: filled, for: s.id("Dana"), reason: "has_left", note: null },
    );
    assert.equal(done.status, 200, `${who} ${JSON.stringify(done.body)}`);
    assert.equal(done.body.closeout?.confirmed_for_name, "Dana Reyes");
  }
  // Editing is marking Complete's row, on the work (WO rule 8).
  const edit = (who: string) =>
    s.call(who, "PATCH", `/api/work-orders/${wo}/close-out`, {
      note: "Checked",
    });
  assert.equal((await edit("Manager")).status, 403);
  assert.equal((await edit("Admin")).status, 403);
  assert.equal((await edit("Planner")).body.error, "work_order_not_assigned");
});

test("close-out settings: everyone reads the site's, an Admin changes the fields per work type and the lists, nothing is removed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const path = `/api/sites/${s.site.id}/close-out-settings`;

  const read = await s.call("Dana", "GET", path);
  assert.equal(read.status, 200);
  assert.equal(read.body.version, 0);
  assert.deepEqual(read.body.rules, defaultCloseOutSetting.rules);

  // The database's defaults are WO rule 11's, the same as the session's.
  const sql = await s.h.pool.query<{ rules: unknown }>(
    "SELECT hum_default_closeout_rules() AS rules",
  );
  assert.deepEqual(sql.rows[0]?.rules, DEFAULT_CLOSE_OUT_RULES);

  const input = (version: number, setting: CloseOutSetting) => ({
    version,
    rules: {
      ...setting.rules,
      safety: { required: ["remedy", "time"], close_automatically: true },
    },
    lists: Object.fromEntries(
      Object.entries(setting.lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([which, list]) => [
            which,
            list.map((e) => ({
              key: e.key,
              name: e.name,
              retired: e.retired_at !== null,
            })),
          ]),
        ),
      ]),
    ),
  });
  const body = input(0, read.body as CloseOutSetting);
  (body.lists.safety as { remedy: unknown[] }).remedy.push({
    key: null,
    name: "Fitted a new guard",
    retired: false,
  });

  assert.equal((await s.call("Planner", "PUT", path, body)).status, 403);
  const saved = await s.call("Admin", "PUT", path, body);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.version, 1);
  assert.deepEqual(saved.body.rules?.safety, {
    required: ["remedy", "time"],
    close_automatically: true,
  });
  assert.equal(
    saved.body.lists?.safety.remedy.at(-1)?.name,
    "Fitted a new guard",
  );
  assert.equal((await s.call("Admin", "PUT", path, body)).status, 409);

  const dropped = input(1, saved.body as CloseOutSetting);
  (dropped.lists.safety as { remedy: unknown[] }).remedy.pop();
  const kept = await s.call("Admin", "PUT", path, dropped);
  assert.equal(kept.status, 409);
  assert.equal(kept.body.error, "closeout_entry_kept");

  // The site's new entry is offered on its Safety close-outs.
  const guard = saved.body.lists?.safety.remedy.at(-1)?.key as string;
  const wo = await s.inProgress("safety", "Guard missing on CP-04 infeed");
  const picked = await s.call(
    "Dana",
    "PATCH",
    `/api/work-orders/${wo}/close-out`,
    { remedy: { key: guard, text: "" } },
  );
  assert.equal(picked.status, 200, JSON.stringify(picked.body));
  assert.equal(picked.body.closeout?.remedy?.text, "Fitted a new guard");
});

test("parts typed earlier at the site are suggested, kept as typed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const one = await s.inProgress();
  await s.call("Dana", "PATCH", `/api/work-orders/${one}/close-out`, {
    parts_used: [
      { name: "6 mm push-in fitting", quantity: 2 },
      { name: "Air hose 6 mm", quantity: 1 },
    ],
  });
  const two = await s.inProgress("corrective", "Gripper slow to close");
  await s.call("Dana", "PATCH", `/api/work-orders/${two}/close-out`, {
    parts_used: [{ name: "6 mm push-in fitting", quantity: 1 }],
  });
  const found = await s.call(
    "Marco",
    "GET",
    `/api/sites/${s.site.id}/part-suggestions?q=6`,
  );
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.suggestions, [
    "6 mm push-in fitting",
    "Air hose 6 mm",
  ]);
});
