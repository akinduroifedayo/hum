import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import {
  addDays,
  DEFAULT_CLOSE_OUT_RULES,
  defaultPrioritySetting,
  type Role,
  siteToday,
  weekStartOf,
  workTypes,
} from "@hum/session";
import { createTimeSheetExports } from "../../src/time-sheet-exports.ts";
import { noonZone, PASSWORD, type SyncHarness } from "../sync-harness.ts";
import { Answer, installOf } from "./answer.ts";

// The work of an invented plant (#1507): WP Fernbrook Dairy, whose orders sit
// in every status Hum can store, with their holds, time, costs, close-outs,
// route stops, locked weeks and time sheet exports. People do it all through
// the app; only the master data has no call used here.

const STAFF = {
  planner: ["WP Priya Lind", "Planner"],
  supervisor: ["WP Sam Oduya", "Supervisor"],
  fitter: ["WP Dana Holt", "Technician"],
  electrician: ["WP Ines Marsh", "Technician"],
  manager: ["WP Mo Farrow", "Manager"],
  deputy: ["WP Lee Castell", "Manager"],
  admin: ["WP Ana Quill", "Admin"],
} as const satisfies Record<string, readonly [string, Role]>;
type Who = keyof typeof STAFF | "contractor";

export async function seedWork(h: SyncHarness): Promise<void> {
  const zone = noonZone();
  const today = siteToday(new Date(), zone);
  const week = weekStartOf(today);
  const nextWeek = addDays(week, 7);
  const ago = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000).toISOString();

  const site = await h.createSite("WP Fernbrook Dairy", [], undefined, zone);
  const people = {} as Record<Who, { id: string; token: string }>;
  for (const [who, [name, role]] of Object.entries(STAFF)) {
    const id = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as Who] = { id, token: (await h.signIn(id)).token };
  }

  async function api(
    who: Who | null,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> {
    const res = await h.app.request(path, {
      method,
      headers: {
        ...(who ? h.bearer(people[who].token) : {}),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.ok(res.ok, `${who} ${method} ${path}: ${res.status} ${text}`);
    return new Answer(JSON.parse(text), `${who} ${method} ${path}: answer`);
  }
  const at = (path: string) => `/api/sites/${site.id}/${path}`;
  const on = (order: string, path = "") =>
    `/api/work-orders/${order}${path && `/${path}`}`;

  const { hall, plantRoom, filler, pump, fan, mixer, runHours, subType } =
    await withActor(h.pool, h.admin, async (tx) => {
      const make = async (table: string, fields: object) =>
        (await createRecord(tx, table, { site_id: site.id, ...fields })).id;
      const hall = await make("location", { name: "Filling hall" });
      const plantRoom = await make("location", {
        name: "Plant room",
        parent_id: hall,
      });
      const asset = (name: string, location_id: string) =>
        make("asset", { name, location_id });
      const pump = await asset("Glycol pump", plantRoom);
      const subTypes = new Map<string, string>();
      for (const work_type of workTypes)
        subTypes.set(
          work_type,
          (
            await createRecord(tx, "work_sub_type", {
              organisation_id: site.organisation_id,
              work_type,
              name: `WP Special ${work_type}`,
            })
          ).id,
        );
      return {
        hall,
        plantRoom,
        filler: await asset("Bottle filler", hall),
        pump,
        fan: await asset("Extract fan", plantRoom),
        mixer: await asset("Dosing mixer", plantRoom),
        runHours: await make("meter", {
          asset_id: pump,
          name: "Run hours",
          kind: "counter",
          unit: "h",
        }),
        fanHours: await make("meter", {
          asset_id: pump,
          name: "Pump hours",
          kind: "hours",
          unit: "hr",
        }),
        subType: subTypes.get("inspection"),
      };
    });
  const invited = await api("planner", "POST", at("guests"), {
    name: "WP Kai Brandt",
    email: "wp.kai.brandt@example.test",
    ends_on: addDays(today, 60),
  });
  const contractor = invited.get("guest").get("id").text();
  const link = invited.get("link").get("token").text();
  const joined = await api(null, "POST", `/api/links/${link}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  people.contractor = { id: contractor, token: joined.get("token").text() };

  // The site's own settings, with an entry added and one retired on its lists.
  const named = (list: Answer) =>
    list.list().map((entry) => ({
      key: entry.get("key").text(),
      name: entry.get("name").text(),
    }));
  const lastKey = (list: Answer) => list.get(-1).get("key").text();
  const edited = (list: Answer, retire: string, add: string) => [
    ...named(list).map((entry) => ({
      ...entry,
      retired: entry.key === retire,
    })),
    { key: null, name: add, retired: false },
  ];
  const holdList = await api("admin", "GET", at("hold-reasons"));
  const holdReasons = await api("admin", "PUT", at("hold-reasons"), {
    version: holdList.get("version").number(),
    reasons: edited(
      holdList.get("reasons"),
      "information",
      "Line in production",
    ),
  });
  const inProduction = lastKey(holdReasons.get("reasons"));
  const costList = await api("admin", "GET", at("other-cost-categories"));
  const categories = costList.get("categories");
  const costCategories = await api(
    "admin",
    "PUT",
    at("other-cost-categories"),
    {
      version: costList.get("version").number(),
      categories: edited(categories, lastKey(categories), "Crane hire"),
    },
  );
  const craneHire = lastKey(costCategories.get("categories"));
  const closeOut = await api("admin", "GET", at("close-out-settings"));
  const lists = Object.fromEntries(
    closeOut
      .get("lists")
      .entries()
      .map(([type, three]) => [
        type,
        Object.fromEntries(
          three
            .entries()
            .map(([which, list]) => [
              which,
              type === "corrective" && which === "cause"
                ? edited(list, "design", "Washdown water")
                : named(list).map((entry) => ({ ...entry, retired: false })),
            ]),
        ),
      ]),
  );
  await api("admin", "PUT", at("close-out-settings"), {
    version: closeOut.get("version").number(),
    rules: {
      ...DEFAULT_CLOSE_OUT_RULES,
      improvement: { required: [], close_automatically: true },
    },
    lists,
  });
  await api("admin", "PUT", at("priority-setting"), {
    ...defaultPrioritySetting,
    targets: { ...defaultPrioritySetting.targets, 2: 36 * 60 },
  });
  const created = await api("admin", "POST", at("shifts"), {
    name: "Days",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    effective_on: "2000-01-01",
  });
  const shift = created.get("id").text();
  const crewed = await api("admin", "POST", at("crews"), {
    name: "Utilities",
    shift_id: shift,
    member_ids: [people.fitter.id, people.electrician.id],
  });
  const crew = crewed.get("id").text();

  const create = async (fields: object, who: Who = "planner") =>
    (
      await api(who, "POST", at("work-orders"), {
        asset_id: null,
        location_id: null,
        urgency: "normal",
        ...fields,
      })
    )
      .get("work_order")
      .get("id")
      .text();
  const plan = (order: string, changes: object) =>
    api("planner", "PATCH", on(order), changes);
  const move = (
    who: Who,
    order: string,
    kind: string,
    from: string,
    reason?: string,
  ) => api(who, "POST", on(order, kind), { from, reason });
  const time = (who: Who, order: string, entry: object) =>
    api(who, "POST", on(order, "time"), entry);
  const hold = async (
    who: Who,
    order: string,
    from: string,
    reason_key: string,
    note: string | null = null,
  ) => {
    const hold_id = randomUUID();
    await api(who, "POST", on(order, "hold"), {
      hold_id,
      from,
      reason_key,
      note,
    });
    return hold_id;
  };
  /** Planned and scheduled for `day`, with the fitter leading. */
  const scheduled = async (order: string, day = today, changes = {}) => {
    await plan(order, {
      lead_id: people.fitter.id,
      scheduled_day: day,
      scheduled_shift_id: shift,
      ...changes,
    });
    await move("planner", order, "plan", "approved");
    await move("planner", order, "schedule", "planned");
  };
  const started = async (order: string, changes = {}) => {
    await scheduled(order, today, changes);
    await move("fitter", order, "start", "scheduled");
  };

  // A corrective job from plan to Closed, reopened once, with everyone's time.
  const seal = await create({
    asset_id: filler,
    title: "Replace the infeed seal",
    work_type: "corrective",
    urgency: "high",
    description: "Weeps onto the guard after washdown.",
    estimated_hours: 3,
  });
  await started(seal, {
    assignee_ids: [people.electrician.id, people.contractor.id],
    estimated_cost: 420.5,
  });
  const survey = await create({
    location_id: plantRoom,
    title: "Survey the switchgear",
    work_type: "inspection",
    sub_type_id: subType,
    estimated_hours: 2,
    planned_headcount: 2,
    labour_hours_override: 5.5,
  });
  await scheduled(survey, nextWeek);
  for (const start of [week, nextWeek])
    await api("planner", "POST", at(`weeks/${start}/lock`));
  await api("planner", "POST", at(`weeks/${nextWeek}/unlock`), {
    reason: "Dairy audit moved the shutdown",
  });

  // Rates start today at the earliest, so yesterday's time has none.
  await time("fitter", seal, {
    kind: "manual",
    started_at: ago(26 * 60),
    ended_at: ago(25 * 60),
  });
  const labour = (await api("admin", "GET", at("labour"))).get("setting");
  const saved = await api("admin", "PUT", at("labour"), {
    version: labour.get("version").number(),
    labour_cost_open: true,
    categories: [
      ...labour
        .get("categories")
        .list()
        .map((c) => ({
          key: c.get("key").text(),
          name: c.get("name").text(),
          multiplier: c.get("multiplier").text(),
          retired: false,
        })),
      { key: null, name: "Call-out", multiplier: "2.5", retired: false },
    ],
  });
  const callOut = lastKey(saved.get("setting").get("categories"));
  const rate = (target: object, amount: string | null, from = today) =>
    api("admin", "POST", at("labour-rates"), { target, rate: amount, from });
  const fitter = { kind: "person", person_id: people.fitter.id };
  await rate(fitter, "38.50");
  await rate(fitter, null, addDays(today, 30));
  await rate({ kind: "site_default" }, "31.00");
  await rate({ kind: "guest_default" }, "55.00");
  await time("contractor", seal, {
    kind: "manual",
    started_at: ago(40),
    ended_at: ago(30),
  });
  await rate({ kind: "person", person_id: people.contractor.id }, "62.00");
  await time("contractor", seal, {
    kind: "manual",
    started_at: ago(30),
    ended_at: ago(20),
    category: callOut,
  });
  await time("fitter", seal, { kind: "start" });
  await time("fitter", seal, { kind: "stop", category: callOut });
  await time("electrician", seal, { kind: "start" });
  await time("electrician", seal, { kind: "stop", reason: "switched" });
  await time("fitter", seal, { kind: "start" });
  const waited = await hold("fitter", seal, "in_progress", "parts", "Seal kit");
  await api("fitter", "POST", on(seal, "resume"), { hold_id: waited });
  await time("fitter", seal, { kind: "start" });

  const cost = {
    description: "Crane for the infeed guard",
    category_key: craneHire,
    receipt_media_id: null,
  };
  const costLine = randomUUID();
  await api("fitter", "POST", on(seal, "other-costs"), {
    ...cost,
    id: costLine,
    amount: "180.00",
  });
  await api("supervisor", "POST", `/api/other-costs/${costLine}/correct`, {
    ...cost,
    replaces: costLine,
    amount: "165.00",
    reason: "Invoice came in lower",
  });
  const labourLines = await api("supervisor", "GET", on(seal, "labour"));
  const line = labourLines
    .get("lines")
    .list()
    .find((l) => {
      const category = l.get("category");
      return category.value !== null && category.get("key").text() === callOut;
    });
  assert.ok(line, "no labour line in the call-out category");
  await api(
    "supervisor",
    "POST",
    `/api/work-order-time/${line.get("time_id").text()}/category`,
    {
      category: "normal",
      reason: "Worked inside the shift",
      replaces: line.get("cost_id").text(),
    },
  );
  const fillIn = async (order: string, values: object) => {
    await api("fitter", "PATCH", on(order, "close-out"), values);
    const closeout = (await api("fitter", "GET", on(order))).get("closeout");
    return Object.fromEntries(
      Object.keys(values).map((field) => [field, closeout.get(field).value]),
    );
  };
  const repaired = {
    problem: { key: "leaking", text: "Leaking" },
    cause: { key: "other", text: "Seal fitted dry" },
    remedy: { key: "replaced", text: "Replaced" },
    parts_used: [{ name: "Lip seal 40 mm", quantity: 2 }],
    note: "Greased the new seal before fitting.",
  };
  const seen = await fillIn(seal, repaired);
  await api("fitter", "POST", on(seal, "close-out/confirm"), { seen });
  await move("fitter", seal, "complete", "in_progress");
  await move("supervisor", seal, "close", "complete");
  await move("supervisor", seal, "reopen", "closed", "Seal weeps again");
  await move("fitter", seal, "complete", "in_progress");
  await move("supervisor", seal, "close", "complete");

  // Complete, waiting for its close: the Supervisor confirmed for the fitter,
  // for each reason Hum offers.
  for (const [reason, title, note] of [
    ["other", "Reset the pump coupling", "On leave until Monday"],
    ["has_left", "Clean the pump strainer", null],
    ["access_ended", "Tighten the pump base", null],
  ] as const) {
    const coupling = await create({
      asset_id: pump,
      title,
      work_type: "corrective",
    });
    await started(coupling);
    await time("fitter", coupling, { kind: "start" });
    const reset = await fillIn(coupling, {
      problem: { key: "noise", text: "Noise" },
      cause: { key: "misalignment", text: "Misaligned" },
      remedy: { key: "adjusted", text: "Adjusted" },
      parts_used: [],
      note: null,
    });
    await api("supervisor", "POST", on(coupling, "close-out/confirm-for"), {
      seen: reset,
      for: people.fitter.id,
      reason,
      note,
    });
    await move("fitter", coupling, "complete", "in_progress");
  }

  // Closed by itself: its work type needs no close-out.
  const steps = await create({
    location_id: hall,
    title: "Paint the platform steps",
    work_type: "improvement",
    urgency: "low",
  });
  await started(steps);
  await move("fitter", steps, "complete", "in_progress");

  // On hold, for a reason the site added.
  const drive = await create({
    asset_id: filler,
    title: "Align the capper drive",
    work_type: "corrective",
  });
  await started(drive);
  await time("fitter", drive, { kind: "start" });
  await hold(
    "fitter",
    drive,
    "in_progress",
    inProduction,
    "Until the run ends",
  );

  const screen = await create({
    location_id: hall,
    title: "Move the wash screen",
    work_type: "safety",
  });
  await hold("planner", screen, "approved", "approval");
  await move("supervisor", screen, "cancel", "on_hold", "Line layout changed");
  const drain = await create({
    location_id: hall,
    title: "Clear the floor drain",
    work_type: "improvement",
  });
  await move("planner", drain, "plan", "approved");
  await hold("planner", drain, "planned", "parts");

  // Scheduled for the crew, following up the seal; put on hold by mistake,
  // then moved a day after its week was locked.
  const guard = await create({
    location_id: hall,
    title: "Fit a splash guard",
    work_type: "safety",
    follow_up_of: seal,
  });
  await scheduled(guard, today, {
    crew_id: crew,
    scheduled_start_time: "07:30",
  });
  const mistaken = await hold("fitter", guard, "scheduled", "parts");
  await api("fitter", "POST", on(guard, "undo-hold"), { hold_id: mistaken });
  await plan(guard, {
    scheduled_day: addDays(today, 1),
    reason: "Guard arrives tomorrow",
  });

  await move("supervisor", survey, "back", "scheduled", "Camera is on loan");
  const priority = (await api("planner", "GET", on(survey)))
    .get("work_order")
    .get("priority")
    .number();
  await api("planner", "POST", on(survey, "priority"), {
    from: priority,
    to: priority === 1 ? 2 : priority - 1,
    reason: "Insurer asked for it",
  });

  // To plan.
  await create({
    location_id: hall,
    title: "Label the drain valves",
    work_type: "improvement",
    urgency: "low",
  });

  // Unplanned work two phones started offline, and their timers still running.
  for (const [who, work_type, title] of [
    ["electrician", "breakdown", "Pump tripped on overload"],
    ["fitter", "safety", "Glycol on the walkway"],
  ] as const) {
    const pushed = await api(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          record_id: randomUUID(),
          site_id: site.id,
          table: "work_order",
          op: "create",
          base: {},
          made_at: ago(5),
          made_offline: true,
          queued_install: await installOf(h.pool),
          fields: {
            asset_id: pump,
            location_id: plantRoom,
            title,
            work_type,
            urgency: "emergency",
          },
          on_the_spot: {
            person_id: people[who].id,
            machine_stopped: false,
            timer_snapshot: [],
          },
        },
      ],
    });
    const receipts = pushed.get("receipts");
    assert.equal(
      receipts.get(0).get("outcome").text(),
      "applied",
      JSON.stringify(receipts.value),
    );
  }

  await walkRoute();
  await exportTimeSheets();
  await assertStates(h, site.id);

  /** A route in progress with a stop in every state, one done and one skipped. */
  async function walkRoute() {
    const route = await api("planner", "POST", at("routes"), {
      location_id: hall,
      title: "Weekly plant round",
      interval_days: 7,
      start_on: addDays(today, -4),
      // Due in three days, so its first work order opens now.
      lead_days: 3,
      checkpoints: [
        { asset_id: filler },
        {
          asset_id: pump,
          readings: [{ meter_id: runHours, required: false }],
          checklist: [
            {
              section: "",
              kind: "pass_fail",
              title: "Coupling guard secure",
              required: true,
              reading_min: null,
              reading_max: null,
              reading_unit: null,
            },
          ],
        },
        { asset_id: fan },
        { asset_id: mixer },
      ],
    });
    const pm = route.get("pm").get("id").text();
    const detail = await api("planner", "GET", at(`routes/${pm}`));
    const round = detail.get("open_work_order").get("id").text();
    await started(round);
    const checklist = await api("fitter", "GET", on(round, "checklist"));
    const checkpoint = (index: number) =>
      checklist.get("checkpoints").get(index).get("id").text();
    const [first, second] = [checkpoint(0), checkpoint(1)];
    const step = checklist.get("steps").get(0).get("id").text();
    const decide = (checkpoint_id: string, result: object) =>
      api("fitter", "POST", on(round, "checkpoints/results"), {
        id: randomUUID(),
        checkpoint_id,
        ...result,
      });
    await decide(first, { status: "done" });
    await decide(second, {
      status: "skipped",
      reason: "Pump isolated for repair",
    });
    await create(
      {
        asset_id: pump,
        title: "Secure the coupling guard",
        work_type: "corrective",
        follow_up_of: round,
        follow_up_step_id: step,
      },
      "fitter",
    );
    await api("planner", "POST", `/api/assets/${fan}/state`, {
      from: "in_service",
      to: "out_of_service",
    });
    await api("manager", "POST", `/api/assets/${mixer}/retire`, {
      reason: "Replaced by inline dosing",
      children: "move_up",
      child_ids: [],
    });
  }

  /**
   * Presses that end in every state. Counting and Preparing stay unfinished,
   * as on a server stopped halfway, so a restore settles both to Failed.
   */
  async function exportTimeSheets() {
    const pool = h.appPool;
    const press = async (
      service: ReturnType<typeof createTimeSheetExports>,
      who: Who,
      over = {},
      decision = "accepted",
    ) => {
      const answer = await service.press(people[who].id, site.id, {
        pressId: randomUUID(),
        from: addDays(today, -7),
        to: today,
        people: "everyone",
        ...over,
      });
      assert.ok(!("error" in answer), JSON.stringify(answer));
      assert.equal(answer.decision, decision);
    };
    const usual = createTimeSheetExports({ pool });
    const shortLived = createTimeSheetExports({ pool, lifeMs: 0 });
    const stopped = createTimeSheetExports({ pool, schedule: () => {} });
    // Reads a second from now, when a stopped export counts as stale.
    const later = createTimeSheetExports({
      pool,
      staleAfterMs: 0,
      now: () => Date.now() + 1000,
    });

    await press(usual, "manager", {
      from: addDays(today, 7),
      to: addDays(today, 8),
    });
    await usual.idle();
    await press(shortLived, "manager");
    await shortLived.idle();
    await press(stopped, "manager");
    await later.latest(people.manager.id, site.id);
    await press(usual, "manager", { people: [people.fitter.id] });
    await usual.idle();

    await press(stopped, "deputy");
    await press(usual, "deputy", {}, "refused");

    let reachPreparing = () => {};
    const preparing = new Promise<void>((resolve) => {
      reachPreparing = resolve;
    });
    const halfway = createTimeSheetExports({
      pool,
      preparingAbove: 0,
      async step(reached) {
        if (reached !== "render") return;
        reachPreparing();
        await new Promise(() => {});
      },
    });
    await press(halfway, "admin");
    await preparing;
  }
}

async function assertStates(h: SyncHarness, site: string) {
  const states: Record<string, (string | null)[]> = {
    // Hum has no way to make a Requested order, so none is stored.
    "work_order.status": [
      "approved",
      "cancelled",
      "closed",
      "complete",
      "in_progress",
      "on_hold",
      "planned",
      "scheduled",
    ],
    "work_order_event.kind": [
      "cancelled",
      "closed",
      "created",
      "held",
      "hold_undone",
      "moved",
      "moved_back",
      "priority_changed",
      "reopened",
      "resumed",
    ],
    "work_order_hold.from_status": [
      "approved",
      "in_progress",
      "planned",
      "scheduled",
    ],
    "work_order_hold.end_kind": ["cancelled", "resumed", "undone", null],
    "work_order_time.kind": ["manual", "start", "stop"],
    "work_order_time.stop_reason": [
      "completed",
      "hold",
      "stopped_by_me",
      "switched",
      null,
    ],
    "work_order_time_cost.kind": ["corrected", "recorded"],
    "work_order_time_cost.rate_source": [
      "guest",
      "guest_default",
      "none",
      "person",
      "site_default",
      null,
    ],
    "work_order_other_cost.kind": ["added", "corrected"],
    "work_order_checkpoint.state": ["active", "dropped", "left_out"],
    "checkpoint_result.status": ["done", "skipped"],
    "labour_rate.kind": ["guest_default", "person", "site_default"],
    "planner_week.locked": ["false", "true"],
    "planner_week_event.kind": ["locked", "unlocked"],
    "time_sheet_export.state": [
      "counting",
      "empty",
      "expired",
      "failed",
      "preparing",
      "ready",
      null,
    ],
  };
  const stored: typeof states = {};
  for (const name of Object.keys(states)) {
    const [table, column] = name.split(".");
    const { rows } = await h.pool.query<{ state: string | null }>(
      `SELECT DISTINCT ${column}::text COLLATE "C" AS state FROM ${table}
       WHERE site_id = $1 ORDER BY 1`,
      [site],
    );
    stored[name] = rows.map((row) => row.state);
  }
  assert.deepEqual(stored, states);
}
