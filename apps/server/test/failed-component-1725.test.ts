import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { before, mock, test } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  CloseOut,
  CloseOutSetting,
  ComponentsKnown,
  FailedComponent,
  WorkOrderDetail,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";
import { PASSWORD, readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// The failed component and an unknown cause (#1725). Sample: Flow Wrapper
// FW-02 with its seal jaw and, inside that, a heater; Case Packer CP-04
// beside it. Dana Reyes and Marco Velez do the work, Sam Kim supervises,
// Theo Novak is a contractor.

// The phone's samples stop the clock for the whole process as they load, and a
// test already running would wait for good on a real wait. So no test starts
// until this file has loaded and the clock runs.
let start = () => {};
const loaded = new Promise<void>((resolve) => {
  start = resolve;
});
before(() => loaded);

type Answer = Partial<WorkOrderDetail> &
  Partial<CloseOutSetting> & { error?: string; field?: string };

async function setUp() {
  const harness = await startSyncHarness();
  // Closing waits on the clock, which a drawn page stopped (`onScreen`).
  const close = () => {
    mock.timers.reset();
    return harness.close();
  };
  const h = { ...harness, close };
  const people = {
    ana: await h.person("Ana Admin"),
    dana: await h.person("Dana Reyes"),
    marco: await h.person("Marco Velez"),
    sam: await h.person("Sam Kim"),
    vic: await h.person("Vic Viewer"),
  };
  type Who = keyof typeof people;
  const site = await h.createSite("Dallas Plant 02", []);
  const other = await h.createSite("Reno Plant 05", []);
  const assets = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [people.ana, "Admin"],
      [people.dana, "Technician"],
      [people.marco, "Technician"],
      [people.sam, "Supervisor"],
      [people.vic, "Viewer"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const far = await createRecord(tx, "location", {
      site_id: other.id,
      name: "Line 1",
    });
    const asset = (name: string, parent_id: string | null = null) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        name,
        location_id: line.id,
        parent_id,
      });
    const wrapper = await asset("Flow Wrapper FW-02");
    const jaw = await asset("Seal jaw", wrapper.id);
    const heater = await asset("Jaw heater", jaw.id);
    const packer = await asset("Case Packer CP-04");
    const reno = await createRecord(tx, "asset", {
      site_id: other.id,
      name: "Reno seal jaw",
      location_id: far.id,
    });
    return {
      line: line.id,
      wrapper: wrapper.id,
      jaw: jaw.id,
      heater: heater.id,
      packer: packer.id,
      reno: reno.id,
    };
  });
  const sessions = new Map<Who, { token: string; device_id: string }>();
  const session = async (who: Who) => {
    const known = sessions.get(who);
    if (known) return known;
    const made = await h.signIn(people[who]);
    sessions.set(who, made);
    return made;
  };
  const call = async (
    who: Who,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: {
        ...h.bearer((await session(who)).token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  };
  /** A job on the flow wrapper, In progress. */
  const job = async (workType = "breakdown") => {
    const id = await withActor(h.pool, people.sam, async (tx) => {
      const made = await createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id: assets.wrapper,
        location_id: assets.line,
        title: "Seal not holding on the flow wrapper",
        work_type: workType,
        status: "approved",
        urgency: "high",
        priority: 1,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 4 * 3_600_000).toISOString(),
        lead_id: people.dana,
        assignee_ids: JSON.stringify([people.marco]),
      });
      await tx.client.query(
        "UPDATE work_order SET status = 'planned' WHERE id = $1",
        [made.id],
      );
      return made.id;
    });
    await readyToSchedule(h.pool, people.sam, id);
    for (const status of ["scheduled", "in_progress"])
      await withActor(h.pool, people.dana, (tx) =>
        tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
          id,
          status,
        ]),
      );
    return id;
  };
  const phoneChange = (
    record: string,
    op: "create" | "update" | "command",
    fields: Record<string, unknown>,
    base: Record<string, number> = {},
  ): Change => ({
    change_id: randomUUID(),
    site_id: site.id,
    table: "work_order_closeout",
    record_id: record,
    op,
    fields: fields as Record<string, Json>,
    base,
    made_at: new Date().toISOString(),
    made_offline: true,
  });
  const push = async (who: Who, change: Change): Promise<Receipt> => {
    const [receipt] = await h.sync.push(
      {
        person_id: people[who],
        device_id: (await session(who)).device_id,
        client: "phone",
      },
      [change],
    );
    assert.ok(receipt);
    return receipt;
  };
  /** The site's list: Casing on it, saved by the Admin. */
  const listCasing = async () => {
    const path = `/sites/${site.id}/close-out-settings`;
    const { body } = await call("ana", "GET", path);
    const saved = await call(
      "ana",
      "PUT",
      path,
      settingInput(body, ["Casing"]),
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    return saved.body.components?.[0]?.key as string;
  };
  const row = async (id: string) =>
    (
      await h.pool.query("SELECT * FROM work_order_closeout WHERE id = $1", [
        id,
      ])
    ).rows[0];
  const count = async (table: string) =>
    Number((await h.pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
  return {
    h,
    site,
    people,
    assets,
    call,
    job,
    phoneChange,
    push,
    listCasing,
    row,
    count,
  };
}

function settingInput(setting: Answer, added: string[] = []) {
  const { rules, lists, components, version } = setting as CloseOutSetting;
  const entry = (e: CloseOutSetting["components"][number]) => ({
    key: e.key as string | null,
    name: e.name,
    retired: e.retired_at !== null,
  });
  return {
    version,
    rules,
    lists: Object.fromEntries(
      Object.entries(lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([which, list]) => [
            which,
            list.map(entry),
          ]),
        ),
      ]),
    ),
    components: [
      ...components.map(entry),
      ...added.map((name) => ({ key: null, name, retired: false })),
    ],
  };
}

const jawOf = (asset_id: string): FailedComponent => ({
  kind: "asset",
  asset_id,
  text: "Seal jaw",
});

test("the machine's component and a listed casing are saved on separate repairs, make no asset and move no job", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const assets = await s.count("asset");
  const first = await s.job();
  const second = await s.job("corrective");
  const orderBefore = await s.h.pool.query(
    "SELECT asset_id, location_id, work_type FROM work_order WHERE id = $1",
    [first],
  );

  const sealed = await s.call(
    "dana",
    "PATCH",
    `/work-orders/${first}/close-out`,
    {
      component: { kind: "asset", asset_id: s.assets.heater, text: "typed" },
    },
  );
  assert.equal(sealed.status, 200, JSON.stringify(sealed.body));
  assert.deepEqual(sealed.body.closeout?.component, {
    kind: "asset",
    asset_id: s.assets.heater,
    text: "Jaw heater",
  });
  const cased = await s.call(
    "dana",
    "PATCH",
    `/work-orders/${second}/close-out`,
    {
      component: { kind: "entry", key: casing, text: "typed" },
    },
  );
  assert.deepEqual(cased.body.closeout?.component, {
    kind: "entry",
    key: casing,
    text: "Casing",
  });

  assert.equal(await s.count("asset"), assets);
  assert.deepEqual(
    (
      await s.h.pool.query(
        "SELECT asset_id, location_id, work_type FROM work_order WHERE id = $1",
        [first],
      )
    ).rows,
    orderBefore.rows,
  );

  // Renamed and retired later: the record keeps the name it was given.
  const path = `/sites/${s.site.id}/close-out-settings`;
  const now = settingInput((await s.call("ana", "GET", path)).body);
  const renamed = await s.call("ana", "PUT", path, {
    ...now,
    components: [{ key: casing, name: "Outer casing", retired: true }],
  });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "asset", s.assets.heater, { name: "Lower heater" }),
  );
  assert.equal((await s.row(first)).component.text, "Jaw heater");
  assert.equal((await s.row(second)).component.text, "Casing");

  // Both are in the work order's history, and the list change in the site's.
  const audit = async (record: string) =>
    (
      await s.call(
        "sam",
        "GET",
        `/sites/${s.site.id}/audit?table=work_order&record=${record}`,
      )
    ).body as unknown as {
      entries: { fields: { name: string; after: string | null }[] }[];
    };
  assert.ok(
    (await audit(first)).entries.some((e) =>
      e.fields.some(
        (f) => f.name === "Failed component" && f.after === "Jaw heater",
      ),
    ),
  );
  const site = (await s.call("ana", "GET", `/sites/${s.site.id}/audit`))
    .body as unknown as Awaited<ReturnType<typeof audit>>;
  assert.ok(
    site.entries.some((e) =>
      e.fields.some(
        (f) =>
          f.name === "Failed component list" &&
          f.after === "Outer casing (retired)",
      ),
    ),
    JSON.stringify(site.entries[0]),
  );
});

test("another machine, another site, an unlisted name, the machine itself and work that doesn't ask are refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const wo = await s.job();
  for (const component of [
    jawOf(s.assets.packer),
    jawOf(s.assets.wrapper),
    jawOf(s.assets.reno),
    jawOf(randomUUID()),
    { kind: "entry", key: "gearbox", text: "Gearbox" },
  ]) {
    const no = await s.call("dana", "PATCH", `/work-orders/${wo}/close-out`, {
      component,
    });
    assert.equal(no.status, 409, JSON.stringify(component));
    assert.equal(no.body.error, "work_order_closeout_entry_invalid");
  }
  const pm = await s.job("inspection");
  for (const component of [
    jawOf(s.assets.jaw),
    { kind: "entry", key: casing, text: "Casing" },
  ])
    assert.equal(
      (
        await s.call("dana", "PATCH", `/work-orders/${pm}/close-out`, {
          component,
        })
      ).body.error,
      "work_order_closeout_entry_invalid",
    );
  const viewer = await s.call("vic", "PATCH", `/work-orders/${wo}/close-out`, {
    component: jawOf(s.assets.jaw),
  });
  assert.equal(viewer.status, 403);
  assert.equal(await s.row(wo), undefined);
});

test("a contractor names only what the site lists", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const wo = await s.job();
  const invited = (
    await s.call("ana", "POST", `/sites/${s.site.id}/guests`, {
      name: "Theo Novak",
      email: "theo@example.test",
      ends_on: "2099-12-31",
    })
  ).body as unknown as { guest: { id: string }; link: { token: string } };
  const device_id = randomUUID();
  const joined = await s.h.app.request(
    `http://hum.test/api/links/${invited.link.token}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ device_id, client: "phone", password: PASSWORD }),
    },
  );
  assert.equal(joined.status, 200, await joined.clone().text());
  await withActor(s.h.pool, s.people.sam, (tx) =>
    updateRecord(tx, "work_order", wo, {
      assignee_ids: JSON.stringify([invited.guest.id]),
    }),
  );
  // Catalogue part movements are the site's own people's, so their phone
  // shows a guest no list to retry.
  const { token } = (await joined.json()) as { token: string };
  const parts = await s.h.app.request(
    `http://hum.test/api/sites/${s.site.id}/part-issues?work_order_id=${wo}`,
    { headers: s.h.bearer(token) },
  );
  assert.equal(parts.status, 404);
  const name = async (component: unknown) =>
    (
      await s.h.sync.push(
        { person_id: invited.guest.id, device_id, client: "phone" },
        [s.phoneChange(wo, "create", { component })],
      )
    )[0];
  const jaw = await name(jawOf(s.assets.jaw));
  assert.equal(
    jaw?.outcome === "refused" && jaw.detail,
    "work_order_closeout_entry_invalid",
  );
  const listed = await name({ kind: "entry", key: casing, text: "Casing" });
  assert.equal(listed?.outcome, "applied", JSON.stringify(listed));
});

test("an unknown cause saved with no signal answers the required cause; a retry changes nothing", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.job();
  const typed = {
    problem: { key: "leaking", text: "Leaking" },
    cause: { key: "unknown", text: "Cause unknown" },
    remedy: { key: "replaced", text: "Replaced part" },
    parts_used: [],
    component: jawOf(s.assets.jaw),
  };
  const missing = await s.call("dana", "GET", `/work-orders/${wo}`);
  assert.equal(missing.body.closeout, null);
  const change = s.phoneChange(wo, "create", typed);
  assert.equal((await s.push("dana", change)).outcome, "applied");
  const saved = await s.row(wo);
  assert.deepEqual(saved.cause, { key: "unknown", text: "Cause unknown" });
  assert.deepEqual(saved.component, jawOf(s.assets.jaw));
  const again = await s.push("dana", change);
  assert.notEqual(again.outcome, "refused", JSON.stringify(again));
  assert.equal((await s.row(wo)).version, saved.version);

  // An older phone, which never showed the component, can't confirm past it.
  const { component, ...older } = { ...typed, note: null };
  const blind = await s.push(
    "dana",
    s.phoneChange(wo, "command", { kind: "confirm", seen: older }),
  );
  assert.equal(
    blind.outcome === "refused" && blind.detail,
    "work_order_closeout_changed",
  );
  const confirmed = await s.push(
    "dana",
    s.phoneChange(wo, "command", {
      kind: "confirm",
      seen: { ...older, component },
    }),
  );
  assert.equal(confirmed.outcome, "applied", JSON.stringify(confirmed));

  // Read from Marco's session: the same answers.
  const read = (await s.call("marco", "GET", `/work-orders/${wo}`)).body
    .closeout as CloseOut;
  assert.equal(read.cause?.key, "unknown");
  assert.deepEqual(read.component, jawOf(s.assets.jaw));
});

test("unknown is a cause only, and no list can take its place", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.job();
  for (const field of ["problem", "remedy"])
    assert.equal(
      (
        await s.call("dana", "PATCH", `/work-orders/${wo}/close-out`, {
          [field]: { key: "unknown", text: "Unknown" },
        })
      ).body.error,
      "work_order_closeout_entry_invalid",
    );
});

test("two phones naming different components clash and neither is lost", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const wo = await s.job();
  await s.push(
    "dana",
    s.phoneChange(wo, "create", { component: jawOf(s.assets.jaw) }),
  );
  const second = await s.push(
    "marco",
    s.phoneChange(wo, "create", {
      component: { kind: "entry", key: casing, text: "Casing" },
      note: "Casing cracked near the hinge",
    }),
  );
  assert.equal(second.outcome, "merged", JSON.stringify(second));
  assert.deepEqual(
    second.conflicts.map((c) => c.field),
    ["component"],
  );
  assert.deepEqual((await s.row(wo)).component, jawOf(s.assets.jaw));
  const clash = await s.h.pool.query(
    "SELECT * FROM sync_conflict WHERE record_id = $1 AND field = 'component'",
    [wo],
  );
  assert.equal(clash.rowCount, 1);
  assert.match(JSON.stringify(clash.rows[0]), /Casing/);
});

test("access ended before the phone sent it: nothing is recorded", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const wo = await s.job();
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const member = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
      [s.people.marco, s.site.id],
    );
    await removeRecord(tx, "site_member", member.rows[0]?.id as string);
  });
  const late = await s.push(
    "marco",
    s.phoneChange(wo, "create", { component: jawOf(s.assets.jaw) }),
  );
  assert.equal(late.outcome, "refused", JSON.stringify(late));
  assert.equal(await s.row(wo), undefined);
});

test("a setting saved by an older web keeps the component list; a dropped name is refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const path = `/sites/${s.site.id}/close-out-settings`;
  const { components: _, ...older } = settingInput(
    (await s.call("ana", "GET", path)).body,
  );
  const saved = await s.call("ana", "PUT", path, older);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.components?.[0]?.key, casing);
  const dropped = await s.call("ana", "PUT", path, {
    ...settingInput(saved.body),
    components: [],
  });
  assert.equal(dropped.body.error, "closeout_entry_kept");
  assert.equal(
    (await s.call("dana", "PUT", path, settingInput(saved.body))).status,
    403,
  );
});

// The real phone store and engine against Hum: what an offline technician
// named, moved out of the machine before the phone reconnected. The phone
// checks its types with its own globals, so the server's leave them out.
const PHONE = "../../mobile/src";
type Order = { id: string; site_id: string; work_type: string; status: string };
type Done = { ok: boolean; field?: string; moved?: true };
const {
  closeOutShown,
  completeWithCloseOut,
  componentsKnownOf,
  correctCloseOut,
  putOnHold,
  resumeWork,
  workOrdersOf,
} = (await import(`${PHONE}/work-orders/store.ts`)) as {
  putOnHold: (
    store: DeviceStore,
    order: Order,
    reason: string,
    note: null,
  ) => { ok: boolean; hold_id: string };
  resumeWork: (store: DeviceStore, id: string, hold: string) => string;
  workOrdersOf: (
    store: DeviceStore,
    site: string,
    actor: object,
    assets: [],
  ) => { orders: Order[] };
  closeOutShown: (store: DeviceStore, id: string) => object | null;
  completeWithCloseOut: (
    store: DeviceStore,
    order: Order,
    reviewed: object | null,
    changes: object,
    holds: [],
    now: string,
  ) => Done;
  componentsKnownOf: (store: DeviceStore, order: Order) => ComponentsKnown;
  correctCloseOut: (
    store: DeviceStore,
    order: Order,
    component: FailedComponent | null,
    holds: [],
    now: string,
    known: ComponentsKnown,
    promised?: boolean,
  ) => Done;
};

const answers = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "unknown", text: "Cause unknown" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [],
  note: "Seal split along the jaw.",
};

/** Dana's phone completed the job naming the jaw, which has since left the wrapper. */
async function movedJaw(
  s: Awaited<ReturnType<typeof setUp>>,
  phone: Awaited<ReturnType<typeof s.h.device>>,
) {
  const id = await s.job();
  const order: Order = {
    id,
    site_id: s.site.id,
    work_type: "breakdown",
    status: "in_progress",
  };
  await withActor(s.h.pool, s.people.dana, (tx) =>
    createRecord(tx, "work_order_time", {
      site_id: s.site.id,
      work_order_id: id,
      person_id: s.people.dana,
      kind: "manual",
      started_at: new Date(Date.now() - 7_200_000).toISOString(),
      ended_at: new Date(Date.now() - 3_600_000).toISOString(),
    }),
  );
  await phone.engine.syncUntilDrained();
  const typed = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    { ...answers, component: jawOf(s.assets.jaw) },
    [],
    new Date().toISOString(),
  );
  assert.equal(typed.ok, true, JSON.stringify(typed));
  const place = (parent: string | null) =>
    withActor(s.h.pool, s.people.ana, (tx) =>
      updateRecord(tx, "asset", s.assets.jaw, { parent_id: parent }),
    );
  await place(s.assets.packer);
  await phone.engine.syncUntilDrained();
  return { order, place };
}

const waiting = (store: DeviceStore) =>
  store
    .notApplied()
    .map(({ change, detail }) => [
      change.table,
      change.op === "command" ? change.fields.kind : change.op,
      detail,
    ]);

const statusOf = async (s: Awaited<ReturnType<typeof setUp>>, id: string) =>
  (await s.h.pool.query("SELECT status FROM work_order WHERE id = $1", [id]))
    .rows[0].status;

const fix = (
  store: DeviceStore,
  order: Order,
  component: FailedComponent | null,
  promised?: boolean,
) =>
  correctCloseOut(
    store,
    order,
    component,
    [],
    new Date().toISOString(),
    componentsKnownOf(store, order),
    promised,
  );

test("a component moved before the phone reconnected: correcting it once sends everything typed and completes the job", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  let drop = false;
  const phone = await s.h.device(s.people.dana, "dana", (inner) => ({
    ...inner,
    async push(changes) {
      const answer = await inner.push(changes);
      if (drop) {
        drop = false;
        throw new Error("the reply was lost");
      }
      return answer;
    },
  }));
  const { order } = await movedJaw(s, phone);
  assert.deepEqual(waiting(phone.store), [
    ["work_order_closeout", "create", "work_order_closeout_entry_invalid"],
    ["work_order_closeout", "confirm", "work_order_closeout_changed"],
    ["work_order", "complete", "work_order_closeout_incomplete"],
  ]);
  assert.equal(await s.row(order.id), undefined);
  assert.equal(await statusOf(s, order.id), "in_progress");

  // The refusal outlives the app, and so does the correction.
  phone.restart();
  assert.equal(waiting(phone.store).length, 3);
  const heater: FailedComponent = {
    kind: "asset",
    asset_id: s.assets.wrapper,
    text: "Flow Wrapper FW-02",
  };
  assert.equal(fix(phone.store, order, heater).ok, false);
  assert.equal(waiting(phone.store).length, 3, "a bad pick clears nothing");
  assert.equal(fix(phone.store, order, null).ok, true);
  assert.deepEqual(waiting(phone.store), []);
  phone.restart();
  assert.deepEqual(waiting(phone.store), []);

  drop = true;
  await phone.engine.syncUntilDrained().catch(() => {});
  phone.restart();
  await phone.engine.syncUntilDrained();
  await phone.engine.syncUntilDrained();
  const saved = await s.row(order.id);
  assert.deepEqual(
    {
      problem: saved.problem,
      cause: saved.cause,
      remedy: saved.remedy,
      parts_used: saved.parts_used,
      note: saved.note,
      component: saved.component,
    },
    { ...answers, component: null },
  );
  assert.equal(saved.confirmed_by, s.people.dana);
  assert.equal(await statusOf(s, order.id), "complete");
  assert.deepEqual(waiting(phone.store), []);
  assert.equal(
    phone.store.recordSyncState("work_order", order.id),
    "synced",
    "no old refusal beside Complete",
  );
  phone.restart();
  assert.deepEqual(waiting(phone.store), []);
  const events = await s.h.pool.query(
    "SELECT 1 FROM work_order_event WHERE work_order_id = $1 AND to_status = 'complete'",
    [order.id],
  );
  assert.equal(events.rowCount, 1);
  // Hum keeps the refused ones, and which the correction answers.
  const kept = await s.h.pool.query<{ outcome: string; resends: boolean }>(
    `SELECT outcome, payload ? 'resends' AS resends FROM sync_change
     WHERE record_id = $1 ORDER BY sync_seq`,
    [order.id],
  );
  assert.deepEqual(
    [
      kept.rows.filter((r) => r.outcome === "refused").length,
      kept.rows.filter((r) => r.outcome === "applied" && r.resends).length,
    ],
    [3, 3],
    "each refusal has its own accepted answer, and none is a discard",
  );
  assert.deepEqual(await discards(s, order.id), []);
});

test("a correction refused again shows only the new refusal, and still holds what was typed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order, place } = await movedJaw(s, phone);
  const first = phone.store.notApplied().map((r) => r.change.change_id);
  await place(s.assets.wrapper);
  await phone.engine.syncUntilDrained();
  assert.equal(fix(phone.store, order, jawOf(s.assets.jaw)).ok, true);
  await place(s.assets.packer);
  await phone.engine.syncUntilDrained();
  const again = phone.store.notApplied();
  assert.deepEqual(waiting(phone.store), [
    ["work_order_closeout", "create", "work_order_closeout_entry_invalid"],
    ["work_order_closeout", "confirm", "work_order_closeout_changed"],
    ["work_order", "complete", "work_order_closeout_incomplete"],
  ]);
  assert.ok(again.every((r) => !first.includes(r.change.change_id)));
  assert.equal(again[0]?.change.fields.note, answers.note);
});

test("completing again without fixing the component stops on the phone; what a colleague saved meanwhile is never overwritten", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const stuck = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    {},
    [],
    new Date().toISOString(),
  );
  assert.deepEqual([stuck.ok, stuck.field], [false, "component"]);
  assert.equal(waiting(phone.store).length, 3);

  const other = await s.push(
    "marco",
    s.phoneChange(order.id, "create", {
      cause: { key: "wear", text: "Wear" },
    }),
  );
  assert.equal(other.outcome, "applied");
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  const saved = await s.row(order.id);
  assert.equal(saved.cause.key, "wear");
  assert.equal(saved.note, answers.note);
  const clash = await s.h.pool.query(
    "SELECT field FROM sync_conflict WHERE record_id = $1 AND status = 'open'",
    [order.id],
  );
  assert.deepEqual(clash.rows, [{ field: "cause" }]);
  // The confirm saw the other cause, so it and Complete are the current refusals.
  assert.deepEqual(
    waiting(phone.store).map(([, kind]) => kind),
    ["confirm", "complete"],
  );
  assert.equal(await statusOf(s, order.id), "in_progress");
});

test("a correction made after access ended changes nothing on Hum", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  assert.equal(fix(phone.store, order, null).ok, true);
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const member = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
      [s.people.dana, s.site.id],
    );
    await updateRecord(tx, "site_member", member.rows[0]?.id as string, {
      roles: ["Viewer"],
    });
  });
  await phone.engine.syncUntilDrained();
  assert.equal(await s.row(order.id), undefined);
  assert.equal(await statusOf(s, order.id), "in_progress");
  assert.ok(phone.store.notApplied().every((r) => r.reason === "not_allowed"));
  assert.equal(phone.store.notApplied()[0]?.change.fields.note, answers.note);
});

test("leaving it out on the reopened job completes it and clears only its own old refusals", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  // Refused for a reason of its own: a Technician can't change the priority.
  phone.store.command("work_order", order.id, {
    kind: "priority",
    from: 1,
    to: 3,
    reason: "Running again",
  });
  await phone.engine.syncUntilDrained();
  const own = phone.store
    .notApplied()
    .filter((r) => r.change.fields.kind === "priority");
  assert.equal(own.length, 1);
  const done = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    { component: null },
    [],
    new Date().toISOString(),
  );
  assert.equal(done.ok, true, JSON.stringify(done));
  await phone.engine.syncUntilDrained();
  phone.restart();
  assert.equal(await statusOf(s, order.id), "complete");
  assert.equal((await s.row(order.id)).note, answers.note);
  assert.deepEqual(
    phone.store.notApplied().map((r) => r.change.change_id),
    own.map((r) => r.change.change_id),
  );
});

/**
 * Dana typed two notes with no signal on a close-out Hum already has, each
 * naming the jaw. It left the wrapper, so Hum refused both.
 */
async function twoRefusedNotes(
  s: Awaited<ReturnType<typeof setUp>>,
  phone: Awaited<ReturnType<typeof s.h.device>>,
) {
  const id = await s.job();
  const order: Order = {
    id,
    site_id: s.site.id,
    work_type: "breakdown",
    status: "in_progress",
  };
  const first = await s.push(
    "marco",
    s.phoneChange(id, "create", {
      note: "First look",
      problem: answers.problem,
      cause: { key: "wear", text: "Wear" },
    }),
  );
  assert.equal(first.outcome, "applied", JSON.stringify(first));
  await phone.engine.syncUntilDrained();
  for (const note of ["Earlier offline note", "Latest offline note"])
    phone.store.update("work_order_closeout", id, {
      note,
      component: jawOf(s.assets.jaw) as unknown as Json,
    });
  await withActor(s.h.pool, s.people.ana, (tx) =>
    updateRecord(tx, "asset", s.assets.jaw, { parent_id: s.assets.packer }),
  );
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 2);
  /** A colleague's save, which the phone then pulls. */
  const colleague = async (fields: Record<string, unknown>) => {
    const row = await s.row(id);
    const saved = await s.push(
      "marco",
      s.phoneChange(id, "update", fields, row.field_versions),
    );
    assert.equal(saved.outcome, "applied", JSON.stringify(saved));
    await phone.engine.syncUntilDrained();
  };
  const clashes = async () =>
    (
      await s.h.pool.query<{ field: string; client: Json; server: Json }>(
        `SELECT field, client_value AS client, server_value AS server
         FROM sync_conflict WHERE record_id = $1 AND status = 'open'
         ORDER BY created_at, id`,
        [id],
      )
    ).rows;
  return { order, colleague, clashes };
}

for (const choice of ["another", "none"] as const) {
  test(`correcting the component never overwrites what a colleague typed meanwhile: ${choice}`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const casing = await s.listCasing();
    const phone = await s.h.device(s.people.dana, "dana");
    const { order, colleague, clashes } = await twoRefusedNotes(s, phone);
    await colleague({ note: "Colleague's note" });
    const component: FailedComponent | null =
      choice === "none" ? null : { kind: "entry", key: casing, text: "Casing" };
    assert.equal(fix(phone.store, order, component).ok, true);
    await phone.engine.syncUntilDrained();
    const saved = await s.row(order.id);
    assert.equal(saved.note, "Colleague's note");
    assert.deepEqual(saved.component, component);
    const open = await clashes();
    assert.ok(open.length > 0, "the notes wait for a person");
    for (const clash of open)
      assert.deepEqual(clash, {
        field: "note",
        client: "Latest offline note",
        server: "Colleague's note",
      });
    assert.deepEqual(saved.cause, { key: "wear", text: "Wear" });
    // Both refusals are answered by a resend each, in Hum's own record.
    const answered = await s.h.pool.query(
      `SELECT 1 FROM sync_change WHERE record_id = $1 AND payload ? 'resends'`,
      [order.id],
    );
    assert.equal(answered.rowCount, 2);
    assert.deepEqual(waiting(phone.store), []);
  });
}

test("a colleague's own component meets the correction as a clash, not an overwrite", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const casing = await s.listCasing();
  const phone = await s.h.device(s.people.dana, "dana");
  const { order, colleague, clashes } = await twoRefusedNotes(s, phone);
  const theirs = { kind: "entry", key: casing, text: "Casing" };
  await colleague({ component: theirs });
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  assert.deepEqual((await s.row(order.id)).component, theirs);
  assert.ok((await clashes()).every((c) => c.field === "component"));
  assert.ok((await clashes()).length > 0);
});

test("with nothing competing, two refused notes end as the latest and open no clash", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order, colleague, clashes } = await twoRefusedNotes(s, phone);
  await colleague({ problem: { key: "other", text: "Noisy" } });
  assert.equal(fix(phone.store, order, null).ok, true);
  phone.restart();
  await phone.engine.syncUntilDrained();
  const saved = await s.row(order.id);
  assert.equal(saved.note, "Latest offline note");
  assert.equal(saved.component, null);
  assert.equal(saved.problem.text, "Noisy", "an edit it never held is kept");
  assert.deepEqual(await clashes(), []);
  assert.deepEqual(waiting(phone.store), []);
});

test("refused again, the correction still knows what was typed against", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order, colleague, clashes } = await twoRefusedNotes(s, phone);
  const place = (parent: string) =>
    withActor(s.h.pool, s.people.ana, (tx) =>
      updateRecord(tx, "asset", s.assets.jaw, { parent_id: parent }),
    );
  await place(s.assets.wrapper);
  await colleague({ note: "Colleague's note" });
  assert.equal(fix(phone.store, order, jawOf(s.assets.jaw)).ok, true);
  await place(s.assets.packer);
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length, 2);
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal((await s.row(order.id)).note, "Colleague's note");
  assert.ok((await clashes()).some((c) => c.field === "note"));
});

/** Every discard Hum holds for a work order: only a person's own choice makes one. */
const discards = async (s: Awaited<ReturnType<typeof setUp>>, id: string) =>
  (
    await s.h.pool.query<{ of: string }>(
      `SELECT payload -> 'fields' ->> 'change_id' AS of FROM sync_change
       WHERE record_id = $1 AND payload ->> 'op' = 'discard'`,
      [id],
    )
  ).rows.map((r) => r.of);

test("a replacement Hum refuses too, its reply lost, drops nothing the technician didn't drop", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  let signal: "on" | "off" | "reply lost" = "on";
  const phone = await s.h.device(s.people.dana, "dana", (inner) => ({
    ...inner,
    async push(changes) {
      if (signal === "off") throw new Error("no signal");
      const answer = await inner.push(changes);
      if (signal === "reply lost") throw new Error("the reply was lost");
      return answer;
    },
  }));
  const { order, place } = await movedJaw(s, phone);
  const old = phone.store.notApplied().map((r) => r.change.change_id);
  await place(s.assets.wrapper);
  await phone.engine.syncUntilDrained();
  signal = "off";
  assert.equal(fix(phone.store, order, jawOf(s.assets.jaw)).ok, true);
  await phone.engine.syncUntilDrained().catch(() => {});
  phone.restart();
  // Each refused step goes again as itself, naming the one it corrects.
  const line = phone.store.outbox().filter((e) => e.state !== "sent");
  assert.deepEqual(
    line.map((e) => [e.change.fields.kind ?? e.change.op, e.change.resends]),
    [
      ["create", old[0]],
      ["confirm", old[1]],
      ["complete", old[2]],
    ],
  );
  await place(s.assets.packer);
  signal = "reply lost";
  await phone.engine.syncUntilDrained().catch(() => {});
  phone.restart();
  for (const id of old)
    assert.ok(
      phone.store.outbox().some((e) => e.change.change_id === id),
      "the phone holds the old one until it hears the answer",
    );
  signal = "on";
  await phone.engine.syncUntilDrained();
  await phone.engine.syncUntilDrained();
  assert.deepEqual(await discards(s, order.id), []);
  assert.deepEqual(
    phone.store.notApplied().map((r) => r.change.resends),
    old,
  );
  assert.equal(phone.store.notApplied()[0]?.change.fields.note, answers.note);
  assert.equal(await statusOf(s, order.id), "in_progress");

  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  phone.restart();
  assert.equal(await statusOf(s, order.id), "complete");
  assert.deepEqual(waiting(phone.store), []);
  assert.equal(phone.store.recordSyncState("work_order", order.id), "synced");
  assert.deepEqual(await discards(s, order.id), []);
  // Every try is in Hum's audit trail with what it held, under its author.
  const trail = await s.h.pool.query<{ outcome: string; by: string }>(
    `SELECT after_value ->> 'outcome' AS outcome, created_by AS by FROM audit_entry
     WHERE table_name = 'sync_change' AND record_id = $1
       AND after_value -> 'fields' ->> 'kind' = 'complete' ORDER BY sync_seq`,
    [order.id],
  );
  assert.deepEqual(trail.rows, [
    { outcome: "refused", by: s.people.dana },
    { outcome: "refused", by: s.people.dana },
    { outcome: "applied", by: s.people.dana },
  ]);
});

test("a Complete refused for another reason stays until the technician drops it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  phone.store.command("work_order", order.id, {
    kind: "complete",
    from: "scheduled",
  });
  await phone.engine.syncUntilDrained();
  const other = phone.store
    .notApplied()
    .filter((r) => r.change.fields.from === "scheduled");
  assert.equal(other.length, 1);
  assert.notEqual(other[0]?.detail, "work_order_closeout_incomplete");
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "complete");
  assert.deepEqual(
    phone.store.notApplied().map((r) => r.change.change_id),
    other.map((r) => r.change.change_id),
  );
  phone.store.discard(other[0]?.change.change_id as string);
  await phone.engine.syncUntilDrained();
  assert.deepEqual(waiting(phone.store), []);
  assert.deepEqual(await discards(s, order.id), [other[0]?.change.change_id]);
});

test("Hum takes one answer for a refused command, and only from the same command", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  await movedJaw(s, phone);
  const complete = phone.store.notApplied()[2]?.change as Change;
  const again = (fields: Record<string, Json>, who: "dana" | "marco") =>
    s.push(who, {
      ...complete,
      change_id: randomUUID(),
      fields,
      resends: complete.change_id,
    });
  const refusal = (r: Receipt) => (r.outcome === "refused" ? r.detail : r);
  assert.equal(
    refusal(await again({ kind: "hold", from: "in_progress" }, "dana")),
    "not_resendable",
  );
  assert.equal(
    refusal(await again(complete.fields, "marco")),
    "not_resendable",
    "another person's",
  );
  assert.equal(
    refusal(await again(complete.fields, "dana")),
    "work_order_closeout_incomplete",
  );
  assert.equal(
    refusal(await again(complete.fields, "dana")),
    "not_resendable",
    "already answered",
  );
});

const { componentCorrectionOf } = (await import(
  `${PHONE}/work-orders/close-out-correction.ts`
)) as {
  componentCorrectionOf: (
    store: DeviceStore,
    change: Pick<Change, "table" | "record_id">,
    from: object,
  ) => { completes: boolean } | null;
};

const { notAppliedReason } = (await import(`${PHONE}/inbox/copy.ts`)) as {
  notAppliedReason: (refusal: unknown) => string;
};

/** What Settle offers Dana for the refused component, with the job as the phone has it. */
const offered = (
  s: Awaited<ReturnType<typeof setUp>>,
  store: DeviceStore,
  order: Order,
) =>
  componentCorrectionOf(
    store,
    { table: "work_order_closeout", record_id: order.id },
    {
      orders: [
        {
          ...store.record("work_order", order.id)?.data,
          ...order,
          asset_id: s.assets.wrapper,
          lead_id: s.people.dana,
          assignee_ids: [],
          crew_id: null,
        },
      ],
      crews: [],
      viewer: { id: s.people.dana, roles: ["Technician"] },
      assetName: () => undefined,
      siteName: "Dallas Plant 02",
    },
  );

/** The moves this phone has made on a work order, refused ones and all. */
const moves = (store: DeviceStore, id: string) =>
  store
    .outbox()
    .filter((e) => e.change.table === "work_order" && e.change.record_id === id)
    .map((e) => `${e.change.fields.kind} from ${e.change.fields.from}`);

for (const screen of ["in_progress", "complete"])
  test(`correcting what an earlier build left behind never completes the job twice, from a screen showing ${screen}`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const phone = await s.h.device(s.people.dana, "dana");
    const { order } = await movedJaw(s, phone);
    const old = phone.store.notApplied().map((r) => r.change.change_id);
    assert.equal(offered(s, phone.store, order)?.completes, true);
    // The earlier build sent it all again with no link to what Hum refused.
    const seen = { ...answers, component: null };
    phone.store.update("work_order_closeout", order.id, seen);
    phone.store.command("work_order_closeout", order.id, {
      kind: "confirm",
      seen: { ...answers },
    });
    phone.store.command("work_order", order.id, {
      kind: "complete",
      from: "in_progress",
    });
    await phone.engine.syncUntilDrained();
    phone.restart();
    assert.equal(await statusOf(s, order.id), "complete");
    const confirmed = (await s.row(order.id)).confirmed_at;
    assert.ok(confirmed);
    assert.deepEqual(
      phone.store.notApplied().map((r) => r.change.change_id),
      old,
    );
    const made = moves(phone.store, order.id);

    const now = { ...order, status: screen };
    assert.equal(offered(s, phone.store, now)?.completes, false);
    assert.equal(fix(phone.store, now, null).ok, true);
    assert.deepEqual(moves(phone.store, order.id), made, "no move is queued");
    await phone.engine.syncUntilDrained();
    phone.restart();
    // Only the close-out was answered. The other two wait for Dana's Discard.
    assert.deepEqual(
      phone.store.notApplied().map((r) => r.change.change_id),
      old.slice(1),
    );
    assert.deepEqual(await discards(s, order.id), []);
    const saved = await s.row(order.id);
    assert.equal(saved.note, answers.note);
    assert.equal(saved.component, null);
    assert.deepEqual(saved.confirmed_at, confirmed);
    assert.equal(await statusOf(s, order.id), "complete");
    for (const id of old.slice(1)) phone.store.discard(id as string);
    await phone.engine.syncUntilDrained();
    phone.restart();
    assert.deepEqual(waiting(phone.store), []);
    assert.equal(phone.store.recordSyncState("work_order", order.id), "synced");
  });

/** Marco writes the job up, with another cause unless told, confirms and completes it. */
async function colleagueCompletes(
  s: Awaited<ReturnType<typeof setUp>>,
  id: string,
  over: Partial<typeof answers> = {},
) {
  const theirs = {
    problem: answers.problem,
    cause: { key: "wear", text: "Wear" },
    remedy: answers.remedy,
    parts_used: [],
    ...over,
  };
  const done = async (change: Change) => {
    const receipt = await s.push("marco", change);
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  };
  await done(s.phoneChange(id, "create", theirs));
  await done(
    s.phoneChange(id, "command", {
      kind: "confirm",
      seen: { note: null, ...theirs },
    }),
  );
  await done({
    ...s.phoneChange(id, "command", {
      kind: "complete",
      from: "in_progress",
    }),
    table: "work_order",
  });
}

test("a colleague completes the job first: the correction sends the close-out and no Complete", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const [, , complete] = phone.store.notApplied();
  await colleagueCompletes(s, order.id);

  // Settle was open before the phone heard: the send looks again.
  const promised = offered(s, phone.store, order);
  assert.equal(promised?.completes, true);
  await phone.engine.syncUntilDrained();
  const made = phone.store.outbox().length;
  const stopped = correctCloseOut(
    phone.store,
    order,
    null,
    [],
    new Date().toISOString(),
    componentsKnownOf(phone.store, order),
    promised?.completes,
  );
  assert.deepEqual(stopped, { ok: false, moved: true });
  assert.equal(phone.store.outbox().length, made, "nothing is queued");

  assert.equal(offered(s, phone.store, order)?.completes, false);
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  assert.deepEqual(moves(phone.store, order.id), ["complete from in_progress"]);
  assert.ok(
    phone.store
      .notApplied()
      .some((r) => r.change.change_id === complete?.change.change_id),
    "her own Complete stays until she drops it",
  );
  assert.ok(
    phone.store
      .notApplied()
      .every((r) => r.detail !== "work_order_move_invalid"),
  );
  const saved = await s.row(order.id);
  assert.equal(saved.cause.key, "wear", "theirs is kept");
  assert.equal(saved.note, answers.note);
  assert.equal(await statusOf(s, order.id), "complete");
});

test("a job locked since takes no correction", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const cancelled = await s.push("sam", {
    ...s.phoneChange(order.id, "command", {
      kind: "cancel",
      from: "in_progress",
      reason: "Machine replaced",
    }),
    table: "work_order",
  });
  assert.equal(cancelled.outcome, "applied", JSON.stringify(cancelled));
  await phone.engine.syncUntilDrained();
  const made = phone.store.outbox().length;
  assert.deepEqual(fix(phone.store, order, null), { ok: false, moved: true });
  assert.equal(phone.store.outbox().length, made);
  assert.equal(waiting(phone.store).length, 3);
});

test("a refused confirm for one technician is answered only by a confirm for the same one", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const id = await s.job();
  const values = { ...answers, component: null };
  const typed = await s.push("dana", s.phoneChange(id, "create", values));
  assert.equal(typed.outcome, "applied", JSON.stringify(typed));
  const confirmFor = (over: Record<string, unknown>, resends?: string) => ({
    ...s.phoneChange(id, "command", {
      kind: "confirm_for",
      for: s.people.dana,
      reason: "has_left",
      note: null,
      seen: { ...answers },
      ...over,
    }),
    ...(resends && { resends }),
  });
  const refusal = (r: Receipt) => (r.outcome === "refused" ? r.detail : r);
  const stale = confirmFor({ seen: { ...answers, note: "What Sam saw" } });
  assert.equal(
    refusal(await s.push("sam", stale)),
    "work_order_closeout_changed",
  );
  const before = await s.row(id);
  for (const target of [
    { for: s.people.marco },
    { for: undefined },
    { for: null },
    { for: "" },
    { for: "dana" },
    { for: [s.people.dana] },
    { for: s.people.dana, kind: "confirm" },
  ]) {
    const { for: person, ...rest } = target;
    const change = confirmFor(target, stale.change_id);
    if (person === undefined) delete change.fields.for;
    assert.equal(
      refusal(await s.push("sam", change)),
      "not_resendable",
      JSON.stringify({ person, ...rest }),
    );
  }
  assert.equal(
    refusal(await s.push("dana", confirmFor({}, stale.change_id))),
    "not_resendable",
    "another author's",
  );
  const other = await s.job();
  assert.equal(
    refusal(
      await s.push("sam", {
        ...confirmFor({}, stale.change_id),
        record_id: other,
      }),
    ),
    "not_resendable",
    "another work order's",
  );
  assert.deepEqual(await s.row(id), before, "none of them wrote anything");
  // None of them used the refusal up: the right one still answers it.
  const right = confirmFor({}, stale.change_id);
  const taken = await s.push("sam", right);
  assert.equal(taken.outcome, "applied", JSON.stringify(taken));
  assert.equal((await s.row(id)).confirmed_for, s.people.dana);
  assert.equal(
    refusal(await s.push("sam", confirmFor({}, stale.change_id))),
    "not_resendable",
    "answered once",
  );
  const trail = await s.h.pool.query<{ resends: string; by: string }>(
    `SELECT after_value ->> 'resends' AS resends, created_by AS by FROM audit_entry
     WHERE table_name = 'sync_change' AND record_id = $1
       AND after_value ->> 'change_id' = $2`,
    [id, right.change_id],
  );
  assert.deepEqual(trail.rows, [
    { resends: stale.change_id, by: s.people.sam },
  ]);
});

test("a refused confirm that names nobody is never answered by another", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const id = await s.job();
  const broken = {
    kind: "confirm_for",
    reason: "has_left",
    note: null,
    seen: { ...answers },
  };
  const first = s.phoneChange(id, "command", broken);
  assert.equal((await s.push("sam", first)).outcome, "refused");
  for (const fields of [broken, { ...broken, for: s.people.dana }]) {
    const again = await s.push("sam", {
      ...s.phoneChange(id, "command", fields),
      resends: first.change_id,
    });
    assert.equal(again.outcome === "refused" && again.detail, "not_resendable");
  }
});

/** The job as Dana's screens show it, her unsent steps included. */
const screenOf = (
  s: Awaited<ReturnType<typeof setUp>>,
  store: DeviceStore,
  id: string,
) => {
  const actor = { id: s.people.dana, name: "Dana Reyes", role: "Technician" };
  const shown = workOrdersOf(store, s.site.id, actor, []).orders.find(
    (o) => o.id === id,
  );
  assert.ok(shown);
  return shown;
};

for (const back of ["resume", "undo_hold"])
  test(`a job on hold with its ${back} still unsent is completed by the correction, as its screen shows it`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const phone = await s.h.device(s.people.dana, "dana");
    const { order } = await movedJaw(s, phone);
    const held = putOnHold(phone.store, order, "parts", null);
    assert.equal(held.ok, true);
    await phone.engine.syncUntilDrained();
    assert.equal(await statusOf(s, order.id), "on_hold");
    assert.equal(offered(s, phone.store, order)?.completes, false);

    if (back === "resume") resumeWork(phone.store, order.id, held.hold_id);
    else
      phone.store.command("work_order", order.id, {
        kind: "undo_hold",
        hold_id: held.hold_id,
      });
    phone.restart();
    const screen = screenOf(s, phone.store, order.id);
    assert.equal(screen.status, "in_progress");
    assert.equal(offered(s, phone.store, screen)?.completes, true);
    assert.equal(fix(phone.store, screen, null, true).ok, true);
    assert.equal(
      moves(phone.store, order.id).at(-1),
      "complete from in_progress",
    );
    await phone.engine.syncUntilDrained();
    phone.restart();
    assert.equal(await statusOf(s, order.id), "complete");
    assert.deepEqual(waiting(phone.store), []);
    assert.deepEqual(await discards(s, order.id), []);
  });

test("the correction completes the job only while the screen shows it In progress, whatever is queued", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const move = (fields: Record<string, Json>) =>
    phone.store.command("work_order", order.id, fields);
  let hold = "";
  const steps: [string, () => void][] = [
    ["in_progress", () => {}],
    [
      "on_hold",
      () => {
        hold = putOnHold(phone.store, order, "parts", null).hold_id;
      },
    ],
    // A Resume of another hold, and a move from a status it isn't at, change nothing.
    ["on_hold", () => resumeWork(phone.store, order.id, randomUUID())],
    ["on_hold", () => move({ kind: "complete", from: "in_progress" })],
    ["in_progress", () => resumeWork(phone.store, order.id, hold)],
    [
      "scheduled",
      () => move({ kind: "back", from: "in_progress", reason: "Wrong job" }),
    ],
    ["in_progress", () => move({ kind: "start", from: "scheduled" })],
    ["complete", () => move({ kind: "complete", from: "in_progress" })],
    ["closed", () => move({ kind: "close", from: "complete" })],
  ];
  for (const [status, step] of steps) {
    step();
    const screen = screenOf(s, phone.store, order.id);
    assert.equal(screen.status, status);
    const completes = status === "in_progress";
    assert.equal(
      offered(s, phone.store, { ...screen, status: "in_progress" })?.completes,
      completes,
      status,
    );
    // What was agreed to no longer holds: nothing at all is written.
    const before = phone.store.outbox();
    assert.deepEqual(fix(phone.store, order, null, !completes), {
      ok: false,
      moved: true,
    });
    assert.deepEqual(phone.store.outbox(), before, status);
  }
});

/** Sam finds it still leaking and moves the job back to In progress. */
async function reopened(s: Awaited<ReturnType<typeof setUp>>, id: string) {
  const back = await s.push("sam", {
    ...s.phoneChange(id, "command", {
      kind: "back",
      from: "complete",
      reason: "Still leaking",
    }),
    table: "work_order",
  });
  assert.equal(back.outcome, "applied", JSON.stringify(back));
}

test("a job moved back since is completed again only once that is agreed to", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  // Marco wrote what Dana had confirmed, so she has seen all Hum will hold.
  await colleagueCompletes(s, order.id, { cause: answers.cause });
  await phone.engine.syncUntilDrained();
  const reviewed = offered(s, phone.store, order);
  assert.equal(reviewed?.completes, false);
  await reopened(s, order.id);
  await phone.engine.syncUntilDrained();
  const before = phone.store.outbox();
  assert.deepEqual(fix(phone.store, order, null, reviewed?.completes), {
    ok: false,
    moved: true,
  });
  assert.deepEqual(phone.store.outbox(), before);

  const again = offered(s, phone.store, order);
  assert.equal(again?.completes, true);
  assert.equal(fix(phone.store, order, null, again?.completes).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "complete");
  const saved = await s.row(order.id);
  assert.equal(saved.note, answers.note);
  assert.equal(saved.confirmed_by, s.people.dana);
  assert.deepEqual(waiting(phone.store), []);
});

test("a colleague completes the job after the correction is queued: it is completed once, and the refusal stays in plain words", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const first = phone.store
    .notApplied()
    .find((r) => r.change.fields.kind === "complete")?.change.change_id;
  assert.equal(fix(phone.store, order, null, true).ok, true);
  await colleagueCompletes(s, order.id);
  await phone.engine.syncUntilDrained();
  phone.restart();

  const mine = phone.store
    .notApplied()
    .filter((r) => r.change.table === "work_order");
  assert.deepEqual(
    mine.map((r) => [r.change.fields.kind, r.detail, r.change.resends]),
    [["complete", "work_order_status_changed", first]],
  );
  assert.equal(
    notAppliedReason(mine[0]),
    "The job’s status had already changed, so this step no longer fits.",
  );
  assert.deepEqual(await discards(s, order.id), []);
  const completions = await s.h.pool.query<{ by: string }>(
    `SELECT created_by AS by FROM work_order_event
     WHERE work_order_id = $1 AND to_status = 'complete'`,
    [order.id],
  );
  assert.deepEqual(completions.rows, [{ by: s.people.marco }]);
  assert.equal(offered(s, phone.store, order)?.completes, false);

  // Only her own Discard settles it.
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.notApplied().length > 0, true);
  for (const r of phone.store.notApplied())
    phone.store.discard(r.change.change_id);
  await phone.engine.syncUntilDrained();
  assert.deepEqual(waiting(phone.store), []);
  assert.equal(await statusOf(s, order.id), "complete");
});

const { stage } = (await import(`${PHONE}/../test/draw-part.ts`)) as {
  stage: (
    file: string,
    name: string,
    look: object,
  ) => (props: object) => unknown;
};
const { files, phone: standIns } = (await import(
  `${PHONE}/../test/inbox-1352.ts`
)) as { files: string[]; phone: object };
const { button, screen, tap } = (await import(
  `${PHONE}/../test/inbox-screen.ts`
)) as {
  button: (drawn: unknown, label: string) => unknown;
  screen: (drawn: unknown) => string[];
  tap: (part: unknown) => void;
};
const { inboxOf, settleFields } = (await import(`${PHONE}/inbox/model.ts`)) as {
  inboxOf: (
    store: DeviceStore,
    site: string,
    roles: string[],
  ) => { items: { kind: string; id: string; conflict: { field: string } }[] };
  settleFields: (
    item: object,
    keep: "device" | "server",
  ) => Record<string, Json>;
};

const REVIEW =
  /Someone else changed this close-out too, so check it on the work order before you complete the job\./;

type Phone = Awaited<
  ReturnType<Awaited<ReturnType<typeof setUp>>["h"]["device"]>
>;

/** Settle open on Dana's refused close-out, on her real store as SignedIn wires it. */
function settleSheet(
  s: Awaited<ReturnType<typeof setUp>>,
  phone: Phone,
  order: Order,
) {
  const refusal = phone.store
    .notApplied()
    .find((r) => r.change.fields.component);
  assert.ok(refusal);
  let closed = false;
  const draw = stage("inbox/InboxTab.tsx", "NotAppliedSheet", {
    extra: standIns,
    more: files,
  });
  const props = {
    item: { kind: "not_applied", id: "r", refusal, record: null },
    discardOnly: false,
    show: String,
    onChanged: () => {},
    leave: (onLeave: () => void) => onLeave(),
    onDone: () => {
      closed = true;
    },
    actions: {
      componentCorrection: () => offered(s, phone.store, order),
      correctComponent: (
        _: Change,
        component: FailedComponent | null,
        agreed: { known: ComponentsKnown; completes: boolean },
      ) => {
        const sent = correctCloseOut(
          phone.store,
          order,
          component,
          [],
          new Date().toISOString(),
          agreed.known,
          agreed.completes,
        );
        return sent.ok ? null : sent.moved ? { moved: true } : "stopped";
      },
    },
  };
  return {
    words: () => screen(draw(props)).join(" | "),
    tap: (label: string) => tap(button(draw(props), label)),
    closed: () => closed,
  };
}

/**
 * What a person does when Hum holds two answers: settles the clash as they
 * choose, reads the close-out Hum then has, and completes it from the job.
 */
async function settleAndComplete(
  s: Awaited<ReturnType<typeof setUp>>,
  phone: Phone,
  order: Order,
  keep: "device" | "server",
) {
  const clash = inboxOf(phone.store, s.site.id, ["Technician"]).items.find(
    (i) => i.kind === "clash",
  );
  assert.equal(clash?.conflict.field, "cause");
  phone.store.command("sync_conflict", clash.id, settleFields(clash, keep));
  await phone.engine.syncUntilDrained();
  phone.restart();
  const cause = keep === "device" ? "unknown" : "wear";
  const seen = phone.store.record("work_order_closeout", order.id)?.data;
  assert.equal((seen?.cause as { key: string } | undefined)?.key, cause);
  const done = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    {},
    [],
    new Date().toISOString(),
  );
  assert.equal(done.ok, true, JSON.stringify(done));
  await phone.engine.syncUntilDrained();
  phone.restart();
  assert.equal(await statusOf(s, order.id), "complete");
  const saved = await s.row(order.id);
  assert.equal(saved.cause.key, cause);
  assert.equal(saved.note, answers.note);
  assert.equal(saved.component, null);
  assert.equal(saved.confirmed_by, s.people.dana);
  // The corrections were linked, so nothing is left to settle or discard.
  assert.deepEqual(waiting(phone.store), []);
  assert.deepEqual(await discards(s, order.id), []);
}

const clashesOn = async (s: Awaited<ReturnType<typeof setUp>>, id: string) =>
  (
    await s.h.pool.query(
      `SELECT field, client_value ->> 'key' AS mine, server_value ->> 'key' AS theirs
       FROM sync_conflict WHERE record_id = $1 AND status = 'open'`,
      [id],
    )
  ).rows;

for (const [timing, keep] of [
  ["a refresh", "server"],
  ["a refresh", "device"],
  ["the send", "server"],
  ["the send", "device"],
] as const)
  test(`a colleague's other cause, then reopened, found by ${timing}: both are kept, nothing unseen is confirmed, and keeping the ${keep} one completes the job`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const phone = await s.h.device(s.people.dana, "dana");
    const { order } = await movedJaw(s, phone);
    const sheet = settleSheet(s, phone, order);
    const old = phone.store.notApplied().map((r) => r.change.change_id);
    const hear = async () => {
      await colleagueCompletes(s, order.id);
      await reopened(s, order.id);
      await phone.engine.syncUntilDrained();
    };
    if (timing === "a refresh") await hear();
    else assert.match(sheet.words(), /and the job is completed\./);
    sheet.tap("Correct and resend");
    sheet.tap("Leave out");
    if (timing === "the send") {
      await hear();
      const before = phone.store.outbox();
      sheet.tap("Send again");
      assert.deepEqual(phone.store.outbox(), before, "nothing is written");
      assert.match(sheet.words(), /nothing was sent/);
      assert.match(sheet.words(), REVIEW);
      sheet.tap("Correct and resend");
    }
    const sent = phone.store.outbox().length;
    sheet.tap("Send again");
    assert.equal(sheet.closed(), true);
    // Only what she entered goes: no confirm, and no Complete it couldn't keep.
    const line = phone.store.outbox().slice(sent);
    assert.deepEqual(
      line.map((e) => [e.change.op, e.change.resends]),
      [["create", old[0]]],
    );
    await phone.engine.syncUntilDrained();
    phone.restart();

    const receipt = phone.store
      .outbox()
      .find((e) => e.change.change_id === line[0]?.change.change_id)?.receipt;
    assert.equal(receipt?.outcome ?? "merged", "merged");
    assert.equal(await statusOf(s, order.id), "in_progress");
    assert.deepEqual(await clashesOn(s, order.id), [
      { field: "cause", mine: "unknown", theirs: "wear" },
    ]);
    const saved = await s.row(order.id);
    assert.equal(saved.cause.key, "wear");
    assert.equal(saved.note, answers.note);
    assert.equal(saved.confirmed_at, null, "the edit asks for a new confirm");
    // Hum refused nothing new; her first confirm and Complete still wait.
    assert.deepEqual(
      phone.store.notApplied().map((r) => r.change.change_id),
      old.slice(1),
    );
    await settleAndComplete(s, phone, order, keep);
  });

test("a colleague's other cause and a reopening after the correction is queued: Hum refuses the confirm of what she hadn't seen, and she completes it after a look", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  const old = phone.store.notApplied().map((r) => r.change.change_id);
  const sheet = settleSheet(s, phone, order);
  sheet.tap("Correct and resend");
  sheet.tap("Leave out");
  sheet.tap("Send again");
  assert.equal(sheet.closed(), true);
  await colleagueCompletes(s, order.id);
  await reopened(s, order.id);
  await phone.engine.syncUntilDrained();
  phone.restart();
  assert.equal(await statusOf(s, order.id), "in_progress");
  assert.equal((await s.row(order.id)).cause.key, "wear");
  assert.deepEqual(await clashesOn(s, order.id), [
    { field: "cause", mine: "unknown", theirs: "wear" },
  ]);
  assert.deepEqual(
    phone.store
      .notApplied()
      .map((r) => [r.detail, r.change.resends, notAppliedReason(r)]),
    [
      [
        "work_order_closeout_changed",
        old[1],
        "The close-out in Hum wasn’t the one you confirmed.",
      ],
      [
        "work_order_closeout_unconfirmed",
        old[2],
        "Hum didn’t have its confirmed close-out yet.",
      ],
    ],
  );
  await settleAndComplete(s, phone, order, "server");
});

for (const [what, theirs, completes] of [
  ["the same answers", {}, true],
  ["another component", { component: true }, false],
  ["another part", { parts_used: [{ name: "Belt", quantity: 1 }] }, false],
] as const)
  test(`with ${what} from a colleague, the correction ${completes ? "completes the job" : "waits for a look at the work order"}`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const casing = await s.listCasing();
    const phone = await s.h.device(s.people.dana, "dana");
    const { order } = await movedJaw(s, phone);
    const saved = await s.push(
      "marco",
      s.phoneChange(order.id, "create", {
        problem: answers.problem,
        cause: answers.cause,
        ...theirs,
        ...("component" in theirs && {
          component: { kind: "entry", key: casing, text: "Casing" },
        }),
      }),
    );
    assert.equal(saved.outcome, "applied", JSON.stringify(saved));
    await phone.engine.syncUntilDrained();
    assert.equal(offered(s, phone.store, order)?.completes, completes);
    assert.equal(fix(phone.store, order, null, completes).ok, true);
    await phone.engine.syncUntilDrained();
    assert.equal(
      await statusOf(s, order.id),
      completes ? "complete" : "in_progress",
    );
    const row = await s.row(order.id);
    assert.equal(row.note, answers.note);
    if ("component" in theirs) assert.equal(row.component.key, casing);
    assert.equal((await clashesOn(s, order.id)).length, completes ? 0 : 1);
    assert.equal(waiting(phone.store).length, completes ? 0 : 2);
  });

test("a value a colleague wrote in a field she left alone isn't confirmed for her", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const { order } = await movedJaw(s, phone);
  // The same refusal from a phone that sent no remedy: Marco's is new to her.
  const seen = { ...answers, remedy: null, component: jawOf(s.assets.jaw) };
  for (const { change } of phone.store.notApplied())
    phone.store.discard(change.change_id);
  const { remedy: _, ...typed } = answers;
  phone.store.create(
    "work_order_closeout",
    s.site.id,
    { ...typed, component: jawOf(s.assets.jaw) as unknown as Json },
    undefined,
    order.id,
  );
  phone.store.command("work_order_closeout", order.id, {
    kind: "confirm",
    seen: seen as unknown as Json,
  });
  phone.store.command("work_order", order.id, {
    kind: "complete",
    from: "in_progress",
  });
  await phone.engine.syncUntilDrained();
  assert.equal(waiting(phone.store).length, 3);
  const theirs = await s.push(
    "marco",
    s.phoneChange(order.id, "create", { remedy: answers.remedy }),
  );
  assert.equal(theirs.outcome, "applied", JSON.stringify(theirs));
  await phone.engine.syncUntilDrained();
  assert.equal(offered(s, phone.store, order)?.completes, false);
  assert.equal(fix(phone.store, order, null).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "in_progress");
  const row = await s.row(order.id);
  assert.equal(row.confirmed_at, null);
  assert.equal(row.remedy.key, answers.remedy.key);
});

/**
 * A close-out saved with its time but not confirmed, then finished offline
 * naming the jaw, which left the machine before the phone reconnected: an
 * update of what Hum holds, where `movedJaw` makes the close-out.
 */
async function prefilledJaw(
  s: Awaited<ReturnType<typeof setUp>>,
  phone: Phone,
) {
  const id = await s.job();
  const order: Order = {
    id,
    site_id: s.site.id,
    work_type: "breakdown",
    status: "in_progress",
  };
  await withActor(s.h.pool, s.people.dana, (tx) =>
    createRecord(tx, "work_order_time", {
      site_id: s.site.id,
      work_order_id: id,
      person_id: s.people.dana,
      kind: "manual",
      started_at: new Date(Date.now() - 7_200_000).toISOString(),
      ended_at: new Date(Date.now() - 3_600_000).toISOString(),
    }),
  );
  const { note: _, ...prefilled } = answers;
  const saved = await s.push("dana", s.phoneChange(id, "create", prefilled));
  assert.equal(saved.outcome, "applied", JSON.stringify(saved));
  await phone.engine.syncUntilDrained();
  const typed = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    { component: jawOf(s.assets.jaw) },
    [],
    new Date().toISOString(),
  );
  assert.equal(typed.ok, true, JSON.stringify(typed));
  await withActor(s.h.pool, s.people.ana, (tx) =>
    updateRecord(tx, "asset", s.assets.jaw, { parent_id: s.assets.packer }),
  );
  await phone.engine.syncUntilDrained();
  assert.deepEqual(waiting(phone.store), PREFILLED);
  return order;
}

const PREFILLED = [
  ["work_order_closeout", "update", "work_order_closeout_entry_invalid"],
  ["work_order_closeout", "confirm", "work_order_closeout_changed"],
  ["work_order", "complete", "work_order_closeout_unconfirmed"],
];

/** What Hum recorded for each change that answers a refused one. */
const answeredBy = async (s: Awaited<ReturnType<typeof setUp>>, id: string) =>
  (
    await s.h.pool.query<{ of: string; outcome: string; by: string }>(
      `SELECT after_value ->> 'resends' AS of, after_value ->> 'outcome' AS outcome,
              created_by AS by
       FROM audit_entry WHERE table_name = 'sync_change' AND record_id = $1
         AND after_value ->> 'resends' IS NOT NULL ORDER BY sync_seq`,
      [id],
    )
  ).rows;

for (const path of ["In progress", "a Resume unsent", "reopened since"])
  for (const from of ["the Inbox", "the work order"])
    test(`a prefilled close-out corrected from ${from}, ${path}: Complete answers the refused one and no refusal is left`, async (t) => {
      const s = await setUp();
      t.after(() => s.h.close());
      const phone = await s.h.device(s.people.dana, "dana");
      const order = await prefilledJaw(s, phone);
      const old = phone.store.notApplied().map((r) => r.change.change_id);
      // A Complete made from a status the job never had: its own to discard.
      phone.store.command("work_order", order.id, {
        kind: "complete",
        from: "scheduled",
      });
      await phone.engine.syncUntilDrained();
      const other = phone.store.notApplied().at(-1)?.change.change_id;
      if (path === "a Resume unsent") {
        const held = putOnHold(phone.store, order, "parts", null);
        await phone.engine.syncUntilDrained();
        assert.equal(await statusOf(s, order.id), "on_hold");
        resumeWork(phone.store, order.id, held.hold_id);
      }
      if (path === "reopened since") {
        const { note: _, ...prefilled } = answers;
        for (const [table, fields] of [
          [
            "work_order_closeout",
            { kind: "confirm", seen: { ...prefilled, note: null } },
          ],
          ["work_order", { kind: "complete", from: "in_progress" }],
        ] as const) {
          const done = await s.push("marco", {
            ...s.phoneChange(order.id, "command", fields),
            table,
          });
          assert.equal(done.outcome, "applied", JSON.stringify(done));
        }
        await reopened(s, order.id);
        await phone.engine.syncUntilDrained();
      }

      if (from === "the Inbox") {
        const sheet = settleSheet(s, phone, order);
        assert.match(sheet.words(), /and the job is completed\./);
        sheet.tap("Correct and resend");
        sheet.tap("Leave out");
        sheet.tap("Send again");
        assert.equal(sheet.closed(), true);
      } else {
        const done = completeWithCloseOut(
          phone.store,
          screenOf(s, phone.store, order.id),
          closeOutShown(phone.store, order.id),
          { component: null },
          [],
          new Date().toISOString(),
        );
        assert.equal(done.ok, true, JSON.stringify(done));
      }
      phone.restart();
      const queued = phone.store
        .outbox()
        .filter((e) => e.state !== "sent" && e.change.fields.kind !== "resume");
      assert.deepEqual(
        queued.map((e) => [
          e.change.fields.kind ?? e.change.op,
          e.change.resends,
        ]),
        [
          ["update", old[0]],
          ["confirm", old[1]],
          ["complete", old[2]],
        ],
      );
      for (const id of old)
        assert.ok(
          phone.store.outbox().some((e) => e.change.change_id === id),
          "kept until Hum answers",
        );

      await phone.engine.syncUntilDrained();
      phone.restart();
      assert.equal(await statusOf(s, order.id), "complete");
      const saved = await s.row(order.id);
      assert.equal(saved.component, null);
      assert.equal(saved.confirmed_by, s.people.dana);
      assert.deepEqual(
        await answeredBy(s, order.id),
        old.map((of) => ({ of, outcome: "applied", by: s.people.dana })),
      );
      // Only the unrelated one is left, and only her Discard clears it.
      assert.deepEqual(
        phone.store.notApplied().map((r) => r.change.change_id),
        [other],
      );
      phone.store.discard(other as string);
      await phone.engine.syncUntilDrained();
      phone.restart();
      assert.deepEqual(waiting(phone.store), []);
      assert.equal(
        phone.store.recordSyncState("work_order", order.id),
        "synced",
      );
      assert.deepEqual(await discards(s, order.id), [other]);
    });

test("a refused Complete the correction can't answer promises nothing and is never doubled", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const order = await prefilledJaw(s, phone);
  phone.store.command("work_order", order.id, {
    kind: "complete",
    from: "scheduled",
  });
  await phone.engine.syncUntilDrained();
  const [, , complete, other] = phone.store.notApplied();
  phone.store.discard(complete?.change.change_id as string);
  assert.equal(offered(s, phone.store, order)?.completes, false);
  const made = moves(phone.store, order.id).length;
  assert.equal(fix(phone.store, order, null, false).ok, true);
  assert.equal(moves(phone.store, order.id).length, made);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "in_progress");
  assert.deepEqual(
    phone.store.notApplied().map((r) => r.change.change_id),
    [other?.change.change_id],
  );
});

test("refusals from before a restore are not answered, nor the job completed behind them", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const order = await prefilledJaw(s, phone);
  const old = phone.store.notApplied().map((r) => r.change.change_id);
  const db = new DatabaseSync(phone.dbPath);
  db.exec(
    "UPDATE outbox SET change = json_set(change, '$.before_restore', json('true')) WHERE json_extract(change, '$.op') = 'command'",
  );
  db.close();
  phone.restart();
  assert.equal(offered(s, phone.store, order)?.completes, false);
  assert.equal(fix(phone.store, order, null, false).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "in_progress");
  assert.deepEqual(
    phone.store.notApplied().map((r) => r.change.change_id),
    old.slice(1),
  );
});

test("a prefilled close-out a colleague changed since is still theirs to read before the job is completed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.people.dana, "dana");
  const order = await prefilledJaw(s, phone);
  const theirs = await s.push(
    "marco",
    s.phoneChange(order.id, "update", { cause: { key: "wear", text: "Wear" } }),
  );
  assert.equal(theirs.outcome, "applied", JSON.stringify(theirs));
  await phone.engine.syncUntilDrained();
  assert.equal(offered(s, phone.store, order)?.completes, false);
  assert.equal(fix(phone.store, order, null, false).ok, true);
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(s, order.id), "in_progress");
  assert.deepEqual(waiting(phone.store), PREFILLED.slice(1));
  // She reads Hum's close-out on the work order, and completes it there.
  const seen = phone.store.record("work_order_closeout", order.id)?.data;
  assert.deepEqual(seen?.cause, { key: "wear", text: "Wear" });
  const done = completeWithCloseOut(
    phone.store,
    order,
    closeOutShown(phone.store, order.id),
    {},
    [],
    new Date().toISOString(),
  );
  assert.equal(done.ok, true, JSON.stringify(done));
  await phone.engine.syncUntilDrained();
  phone.restart();
  assert.equal(await statusOf(s, order.id), "complete");
  assert.deepEqual(waiting(phone.store), []);
});

const { platforms } = (await import(`${PHONE}/../test/draw-part.ts`)) as {
  platforms: string[];
};
const { shellOn } = (await import(`${PHONE}/../test/shell-inbox-1725.ts`)) as {
  shellOn: (
    phone: Phone,
    who: {
      site: object;
      person: { id: string; name: string };
      roles: string[];
    },
    platform: string,
  ) => Promise<{
    press: (words: string) => Promise<void>;
    synced: () => Promise<void>;
    says: () => string[];
  }>;
};

for (const platform of platforms)
  for (const keep of ["device", "server"] as const)
    test(`the clash a corrected close-out makes names its job in the Inbox, opens it and comes Back, and keeping the ${keep} one completes it, ${platform}`, async (t) => {
      const s = await setUp();
      t.after(() => s.h.close());
      const casing = await s.listCasing();
      const phone = await s.h.device(s.people.dana, "dana");
      const { order } = await movedJaw(s, phone);
      await colleagueCompletes(s, order.id);
      await reopened(s, order.id);
      await phone.engine.syncUntilDrained();
      assert.equal(
        fix(phone.store, order, { kind: "entry", key: casing, text: "Casing" })
          .ok,
        true,
      );
      await phone.engine.syncUntilDrained();
      phone.restart();
      assert.deepEqual(await clashesOn(s, order.id), [
        { field: "cause", mine: "unknown", theirs: "wear" },
      ]);

      const job = phone.store.record("work_order", order.id)?.data;
      const code = String(job?.code);
      const title = String(job?.title);
      assert.match(code, /^WO-/);
      const shell = await shellOn(
        phone,
        {
          site: s.site,
          person: { id: s.people.dana, name: "Dana Reyes" },
          roles: ["Technician"],
        },
        platform,
      );
      const shows = (words: string) =>
        assert.ok(
          shell.says().some((said) => said.includes(words)),
          `no ${words} in ${shell.says().join(" | ")}`,
        );
      await shell.press("More");
      await shell.press("Inbox");
      await shell.press("Conflicts and review");
      // The row's own words, as a screen reader says them.
      await shell.press(`${code}, ${title}, Cause · `);
      shows("[Keep device]");
      shows(code);
      shows(title);
      await shell.press("Open work order");
      shows("Settle in Conflict Inbox");
      shows(title);
      assert.ok(!shell.says().some((said) => said.includes("Assets list")));
      await shell.press("Back to Inbox");
      shows("[Keep device]");
      await shell.press(`Keep ${keep}`);
      await phone.engine.syncUntilDrained();
      phone.restart();
      await shell.synced();
      assert.deepEqual(await clashesOn(s, order.id), []);

      const done = completeWithCloseOut(
        phone.store,
        screenOf(s, phone.store, order.id),
        closeOutShown(phone.store, order.id),
        {},
        [],
        new Date().toISOString(),
      );
      assert.equal(done.ok, true, JSON.stringify(done));
      await phone.engine.syncUntilDrained();
      phone.restart();
      assert.equal(await statusOf(s, order.id), "complete");
      const saved = await s.row(order.id);
      assert.equal(saved.cause.key, keep === "device" ? "unknown" : "wear");
      assert.equal(saved.component.key, casing);
      assert.deepEqual(waiting(phone.store), []);
    });

// Someone else's close-out lands between reading this one and confirming it.
// Drawn from the shipped page over the real store, and settled by Hum.
const { jobOn } = (await import(`${PHONE}/../test/close-out-race-1725.ts`)) as {
  jobOn: (
    phone: Phone,
    id: string,
    who: {
      site: object;
      person: { id: string; name: string };
      people: { id: string; name: string }[];
      roles: string[];
    },
    platform?: string,
  ) => Promise<{
    says: () => string[];
    press: (words: string) => Promise<void>;
    refresh: () => Promise<void>;
    pressOnTop: (words: string) => Promise<void>;
    type: (label: string, text: string) => Promise<unknown>;
    reopen: () => Promise<void>;
    answer: (words: string) => void;
    asked: () => number;
  }>;
};
const CHANGED = "The close-out changed since you opened it";

/** Dana's phone holds a close-out ready to confirm, naming the jaw, and shows its job. */
async function onScreen(
  s: Awaited<ReturnType<typeof setUp>>,
  {
    who = "dana",
    complete = false,
    platform,
  }: { who?: "dana" | "ana"; complete?: boolean; platform?: string } = {},
) {
  const id = await s.job();
  await withActor(s.h.pool, s.people.dana, (tx) =>
    createRecord(tx, "work_order_time", {
      site_id: s.site.id,
      work_order_id: id,
      person_id: s.people.dana,
      kind: "manual",
      started_at: new Date(Date.now() - 7_200_000).toISOString(),
      ended_at: new Date(Date.now() - 3_600_000).toISOString(),
    }),
  );
  const typed = { ...answers, component: jawOf(s.assets.jaw) };
  const saved = await s.push("dana", s.phoneChange(id, "create", typed));
  assert.equal(saved.outcome, "applied", JSON.stringify(saved));
  if (complete) {
    for (const [table, fields] of [
      ["work_order_closeout", { kind: "confirm", seen: typed }],
      ["work_order", { kind: "complete", from: "in_progress" }],
    ] as const) {
      const done = await s.push("dana", {
        ...s.phoneChange(id, "command", fields),
        table,
      });
      assert.equal(done.outcome, "applied", JSON.stringify(done));
    }
    // Edited since, so it waits for a confirm again.
    await colleague(s, id, { note: "Seal split at the corner." });
  }
  const phone = await s.h.device(s.people[who], who);
  await phone.engine.syncUntilDrained();
  const names = { dana: "Dana Reyes", ana: "Ana Admin" };
  // The page's own tick stays stopped, or the tests never end.
  mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const job = await jobOn(
    phone,
    id,
    {
      site: s.site,
      person: { id: s.people[who], name: names[who] },
      people: [
        { id: s.people.dana, name: names.dana },
        { id: s.people.ana, name: names.ana },
      ],
      roles: [who === "dana" ? "Technician" : "Admin"],
    },
    platform,
  );
  return { id, phone, job };
}

/** Marco edits the same close-out from his own phone. */
async function colleague(
  s: Awaited<ReturnType<typeof setUp>>,
  id: string,
  fields: Record<string, unknown>,
) {
  const { field_versions } = await s.row(id);
  const receipt = await s.push(
    "marco",
    s.phoneChange(id, "update", fields, field_versions),
  );
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
}

const wear = { cause: { key: "wear", text: "Wear" } };
const theirs = {
  cause: wear,
  problem: { problem: { key: "noise", text: "Noise or vibration" } },
  remedy: { remedy: { key: "adjusted", text: "Adjusted or aligned" } },
  parts: { parts_used: [{ name: "Seal", quantity: 1 }] },
  note: { note: "Marco: corner seal split." },
  component: { component: null },
};
const changedOn = (job: { says: () => string[] }) =>
  job.says().some((said) => said.includes(CHANGED));

for (const platform of platforms)
  for (const redrawn of [true, false])
    test(`Complete accepted from a prompt opened before a colleague's change ${redrawn ? "reached the screen" : "was drawn"} writes nothing until Close out is opened again, ${platform}`, async (t) => {
      const s = await setUp();
      t.after(() => s.h.close());
      const { id, phone, job } = await onScreen(s, { platform });
      await job.press("Continue");
      await job.press("Failed component");
      await job.press("Leave out");
      await job.press("Complete");
      assert.equal(job.asked(), 1);
      await colleague(s, id, wear);
      await phone.engine.syncUntilDrained();
      if (redrawn) await job.refresh();
      const before = phone.store.outbox();
      job.answer("Complete");
      assert.deepEqual(phone.store.outbox(), before, "nothing is queued");
      await job.refresh();
      assert.ok(changedOn(job), job.says().join(" | "));
      await phone.engine.syncUntilDrained();
      let saved = await s.row(id);
      assert.equal(saved.confirmed_by, null);
      assert.deepEqual(saved.component, jawOf(s.assets.jaw));
      assert.equal(await statusOf(s, id), "in_progress");

      // Saying so read nothing: the same press still goes nowhere.
      const still = phone.store.outbox();
      await job.press("Complete");
      job.answer("Complete");
      assert.deepEqual(phone.store.outbox(), still, "nothing is queued");
      assert.equal(await statusOf(s, id), "in_progress");

      // Leaving keeps hers, and opening it again shows his.
      await job.press("Cancel");
      await job.press("Continue");
      assert.ok(job.says().some((said) => said.includes("Wear")));
      await job.press("Complete");
      job.answer("Complete");
      await job.refresh();
      await phone.engine.syncUntilDrained();
      saved = await s.row(id);
      assert.equal(saved.component, null);
      assert.equal(saved.cause.key, "wear");
      assert.equal(saved.confirmed_by, s.people.dana);
      assert.equal(await statusOf(s, id), "complete");
      assert.deepEqual(waiting(phone.store), []);
    });

for (const [field, change] of Object.entries(theirs))
  for (const step of ["Slide", "Confirm"])
    test(`${step} on what was on screen is refused once a colleague changes the ${field}`, async (t) => {
      const s = await setUp();
      t.after(() => s.h.close());
      const complete = step === "Confirm";
      const { id, phone, job } = await onScreen(s, { complete });
      await job.press(complete ? "Review" : "Continue");
      await colleague(s, id, change);
      await phone.engine.syncUntilDrained();
      // Drawn under them already: they have not read it.
      await job.refresh();
      const before = phone.store.outbox();
      await job.press(step);
      assert.deepEqual(phone.store.outbox(), before, "nothing is queued");
      await job.refresh();
      assert.ok(changedOn(job), job.says().join(" | "));
      await phone.engine.syncUntilDrained();
      assert.equal((await s.row(id)).confirmed_by, null);

      await job.press(step);
      assert.deepEqual(phone.store.outbox(), before, "a second press neither");
      await job.press("Cancel");
      await job.press(complete ? "Review" : "Continue");
      await job.press(step);
      await phone.engine.syncUntilDrained();
      const saved = await s.row(id);
      assert.equal(saved.confirmed_by, s.people.dana);
      for (const [name, value] of Object.entries(change))
        assert.deepEqual(saved[name], value);
      assert.equal(await statusOf(s, id), "complete");
      assert.deepEqual(waiting(phone.store), []);
    });

test("confirming for someone speaks for the close-out read before the reason was asked", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id, phone, job } = await onScreen(s, { who: "ana", complete: true });
  await job.press("Confirm for Dana");
  await colleague(s, id, wear);
  await phone.engine.syncUntilDrained();
  await job.refresh();
  await job.press("Has left");
  const before = phone.store.outbox();
  await job.press("Confirm for Dana");
  assert.deepEqual(phone.store.outbox(), before, "nothing is queued");
  assert.ok(changedOn(job), job.says().join(" | "));
  await job.press("Cancel");
  job.answer("Discard");
  // Back at the job, and nobody opened it again.
  for (let i = 0; i < 2; i += 1) {
    await job.press("Confirm for Dana");
    await job.refresh();
    assert.ok(!job.says().some((said) => said.includes("Has left")));
  }
  assert.deepEqual(phone.store.outbox(), before, "nothing is queued");
  await job.reopen();
  await job.press("Confirm for Dana");
  await job.press("Has left");
  await job.press("Confirm for Dana");
  await phone.engine.syncUntilDrained();
  const saved = await s.row(id);
  assert.deepEqual(
    [saved.confirmed_by, saved.confirmed_for, saved.cause.key],
    [s.people.ana, s.people.dana, "wear"],
  );
});

for (const platform of platforms)
  test(`a stand-in reads the change from the reason, and Hum records that reason with what they read, ${platform}`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const { id, phone, job } = await onScreen(s, {
      who: "ana",
      complete: true,
      platform,
    });
    await job.press("Confirm for Dana");
    await job.press("Other");
    await job.type("Reason, Required", "Off sick today");
    await colleague(s, id, wear);
    await phone.engine.syncUntilDrained();
    await job.refresh();
    const before = phone.store.outbox();
    await job.pressOnTop("Confirm for Dana");
    await job.pressOnTop("Review close-out");
    // Another lands while they read.
    await colleague(s, id, theirs.note);
    await phone.engine.syncUntilDrained();
    await job.refresh();
    await job.pressOnTop("Back");
    await job.pressOnTop("Confirm for Dana");
    assert.deepEqual(phone.store.outbox(), before, "nothing is queued");
    await job.pressOnTop("Review close-out");
    await job.pressOnTop("Back");
    await job.pressOnTop("Confirm for Dana");
    await phone.engine.syncUntilDrained();
    const saved = await s.row(id);
    assert.deepEqual(
      [saved.confirmed_by, saved.confirmed_for, saved.confirm_reason],
      [s.people.ana, s.people.dana, "other"],
    );
    assert.deepEqual(
      [saved.confirm_note, saved.cause.key, saved.note],
      ["Off sick today", "wear", theirs.note.note],
    );
    assert.deepEqual(waiting(phone.store), []);
  });

test("what this person saves in the sheet is theirs to confirm, with no second reading", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id, phone, job } = await onScreen(s);
  await job.press("Continue");
  await job.press("No parts used");
  // Saved with the parts still to say, and Hum has it before they go on.
  await job.press("Slide");
  await phone.engine.syncUntilDrained();
  assert.equal((await s.row(id)).parts_used, null);
  await job.refresh();
  await job.press("No parts used");
  await job.press("Slide");
  await phone.engine.syncUntilDrained();
  assert.equal((await s.row(id)).confirmed_by, s.people.dana);
  assert.equal(await statusOf(s, id), "complete");
});

test("Complete with no signal, nothing changed since, goes in one press and is hers", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { id, phone, job } = await onScreen(s);
  await job.press("Continue");
  await job.press("Failed component");
  await job.press("Leave out");
  await job.press("Complete");
  // The page draws again under the prompt with the same close-out.
  await job.refresh();
  job.answer("Complete");
  assert.equal(phone.store.outbox().filter((e) => !e.receipt).length, 3);
  phone.restart();
  await phone.engine.syncUntilDrained();
  const saved = await s.row(id);
  assert.equal(saved.component, null);
  assert.equal(saved.confirmed_by, s.people.dana);
  assert.equal(await statusOf(s, id), "complete");
  assert.deepEqual(waiting(phone.store), []);
});

mock.timers.reset();
start();

for (const first of ["component", "stop"] as const)
  test(`a refused stop and a refused component wait together, and fixing the ${first} first leaves the other (#1734)`, async (t) => {
    const s = await setUp();
    t.after(() => s.h.close());
    const phone = await s.h.device(s.people.dana, "dana");
    // Dana may record no stop without a work order here.
    const stop = phone.store.create("asset_downtime", s.site.id, {
      asset_id: s.assets.packer,
      work_order_id: null,
      stopped_at: new Date(Date.now() - 7_200_000).toISOString(),
      restarted_at: null,
      planned: "unplanned",
      start_uncertain: true,
    });
    const { order } = await movedJaw(s, phone);
    const stopWaits = ["asset_downtime", "create", undefined];
    const jobWaits = [
      ["work_order_closeout", "create", "work_order_closeout_entry_invalid"],
      ["work_order_closeout", "confirm", "work_order_closeout_changed"],
      ["work_order", "complete", "work_order_closeout_incomplete"],
    ];
    const held = () =>
      phone.store
        .notApplied()
        .find((r) => r.change.record_id === stop.record_id);
    const drain = async () => {
      await phone.engine.syncUntilDrained();
      await phone.engine.syncUntilDrained();
      phone.restart();
    };
    assert.deepEqual(waiting(phone.store), [stopWaits, ...jobWaits]);
    const entered = held()?.change;
    assert.equal(held()?.reason, "not_allowed");

    const steps = {
      component: async () => {
        assert.equal(fix(phone.store, order, null).ok, true);
        await drain();
        const saved = await s.row(order.id);
        assert.equal(saved.note, answers.note);
        assert.deepEqual(saved.cause, answers.cause);
        assert.equal(await statusOf(s, order.id), "complete");
      },
      stop: async () => {
        assert.ok(entered);
        phone.store.discard(entered.change_id);
        await drain();
      },
    };
    await steps[first]();
    if (first === "component") {
      assert.deepEqual(waiting(phone.store), [stopWaits]);
      assert.deepEqual(held()?.change, entered, "as it was recorded");
      await steps.stop();
    } else {
      assert.deepEqual(waiting(phone.store), jobWaits);
      await steps.component();
    }
    assert.deepEqual(waiting(phone.store), []);
    const stops = await s.h.pool.query("SELECT 1 FROM asset_downtime");
    assert.equal(stops.rowCount, 0);
    // The stop was dropped by its author; no component refusal ever was.
    assert.deepEqual(await discards(s, order.id), []);
    assert.equal((await discards(s, stop.record_id)).length, 1);
  });
