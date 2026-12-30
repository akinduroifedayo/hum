import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  CloseOut,
  CloseOutSetting,
  FailedComponent,
  WorkOrderDetail,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { PASSWORD, readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// The failed component and an unknown cause (#1725). Sample: Flow Wrapper
// FW-02 with its seal jaw and, inside that, a heater; Case Packer CP-04
// beside it. Dana Reyes and Marco Velez do the work, Sam Kim supervises,
// Theo Novak is a contractor.

type Answer = Partial<WorkOrderDetail> &
  Partial<CloseOutSetting> & { error?: string; field?: string };

async function setUp() {
  const h = await startSyncHarness();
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
