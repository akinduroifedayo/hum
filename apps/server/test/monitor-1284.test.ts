import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogFilters,
  backlogViewSettings,
  type MonitorWidget,
  monitorPath,
  monitorPinCard,
  monitorPinPath,
  monitorView,
  monitorWidgets,
  openingBacklogView,
  openingPmComplianceView,
  parseMonitorAnswer,
  parseMonitorPinAnswer,
  parsePmRecoveryAnswer,
  pmDay,
  pmIsoDay,
  type Role,
  siteToday,
} from "@hum/session";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const ROLES = [
  "Technician",
  "Planner",
  "Supervisor",
  "Viewer",
  "Requester",
] as const satisfies readonly Role[];
type Who = (typeof ROLES)[number];

const NONE = openingBacklogView.filters;
const ZONE = noonZone();
const on = (n: number) => pmIsoDay(pmDay(siteToday(new Date(), ZONE)) + n);

let h: SyncHarness;
let site = "";
let otherSite = "";
let hall = "";
let filler = "";
let capper = "";
let lowTarget = "";
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";
const token = (who: Who) => people.get(who)?.token ?? "";

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token(who)), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as unknown,
  };
}

async function read<W extends MonitorWidget>(
  who: Who,
  widget: W,
  given: Partial<BacklogFilters> = {},
) {
  const filters = { ...NONE, ...given };
  const res = await call(who, "GET", monitorPath(site, widget, filters));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.cache, "no-store");
  return parseMonitorAnswer(widget, res.body, { site, filters }).data;
}

const titles = async (who: Who, given?: Partial<BacklogFilters>) => {
  const { scope, orders } = await read(who, "assigned_work", given);
  return [scope, ...orders.map((order) => order.title)];
};

function addOrder(
  tx: Parameters<typeof createRecord>[0],
  at: string,
  title: string,
  fields: Record<string, unknown> = {},
) {
  return createRecord(tx, "work_order", {
    id: randomUUID(),
    site_id: at,
    title,
    work_type: "corrective",
    urgency: "normal",
    priority: 3,
    target_from: "2026-12-01T00:00:00Z",
    finish_by: "2026-12-31T00:00:00Z",
    ...fields,
  });
}

before(async () => {
  h = await startSyncHarness();
  const made = await h.createSite("Example Bottling 1", [], [], ZONE);
  site = made.id;
  otherSite = (await h.createSite("Example Bottling 2", [])).id;
  for (const who of ROLES) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
  await withActor(h.appPool, h.admin, async (tx) => {
    for (const who of ROLES)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles: [who],
      });
    const place = async (name: string, parent_id: string | null, at = site) => {
      const fields = { site_id: at, name, parent_id };
      return (await createRecord(tx, "location", fields)).id;
    };
    hall = await place("Packaging", null);
    const line = await place("Line 3", hall);
    const yard = await place("Yard", null);
    const asset = async (name: string, location_id: string) => {
      const fields = { site_id: site, location_id, name };
      return (await createRecord(tx, "asset", fields)).id;
    };
    filler = await asset("Filler F-1", line);
    capper = await asset("Capper C-1", yard);
    const crew = await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Day crew",
      member_ids: JSON.stringify([person("Technician")]),
    });
    await addOrder(tx, site, "Led by technician", {
      asset_id: filler,
      lead_id: person("Technician"),
      priority: 1,
    });
    await addOrder(tx, site, "With their crew", {
      asset_id: capper,
      crew_id: crew.id,
      priority: 2,
    });
    await addOrder(tx, site, "Someone else's", {
      asset_id: filler,
      lead_id: person("Supervisor"),
    });
    await addOrder(tx, site, "Given to no one", { asset_id: filler });
    const away = await place("Line 9", null, otherSite);
    await addOrder(tx, otherSite, "Other site's job", { location_id: away });

    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Store",
    });
    const stock = async (name: string, on_hand: number) => {
      const part = await createRecord(tx, "part", {
        organisation_id: made.organisation_id,
        site_id: site,
        name,
        stock_unit: "each",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: room.id,
        name: `${name} shelf`,
      });
      await createRecord(tx, "part_bin", {
        site_id: site,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
        on_hand,
      });
      return createRecord(tx, "part_stock_target", {
        site_id: site,
        part_id: part.id,
        storeroom_id: room.id,
        minimum: 4,
        maximum: 9,
      });
    };
    lowTarget = (await stock("Seal", 3)).id;
    await stock("Belt", 4);
  });
  for (const [asset_id, title] of [
    [filler, "Inspect seals"],
    [capper, "Grease bearings"],
  ]) {
    const pm = await call("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id,
      title,
      interval_days: 10,
      start_on: on(-6),
      lead_days: 4,
    });
    assert.equal(pm.status, 201, JSON.stringify(pm.body));
  }
});
after(() => h?.close());

it("shows a technician their own and their crew's work, and the site's to those who run it", async () => {
  assert.deepEqual(await titles("Technician"), [
    "mine",
    "Led by technician",
    "With their crew",
  ]);
  for (const who of ["Planner", "Supervisor", "Viewer"] as const)
    assert.deepEqual(
      await titles(who),
      ["site", "Led by technician", "With their crew", "Someone else's"],
      who,
    );
});

it("keeps started work and leaves out finished work", async () => {
  const id = await withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (
        await addOrder(tx, site, "Started and finished", {
          asset_id: capper,
          lead_id: person("Technician"),
          priority: 4,
        })
      ).id,
  );
  const setStatus = async (status: string) => {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        id,
        status,
      ]);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  };
  await setStatus("in_progress");
  assert.equal((await titles("Technician")).at(-1), "Started and finished");
  for (const status of ["complete", "closed", "cancelled"]) {
    await setStatus(status);
    assert.equal((await titles("Technician")).length, 3, status);
  }
});

it("applies Home filters on the server, down through a location", async () => {
  assert.deepEqual(await titles("Viewer", { location: hall }), [
    "site",
    "Led by technician",
    "Someone else's",
  ]);
  assert.deepEqual(
    await titles("Viewer", { assignee: person("Technician"), asset: capper }),
    ["site", "With their crew"],
  );
  assert.deepEqual(await titles("Viewer", { priority: "1" }), [
    "site",
    "Led by technician",
  ]);
  assert.deepEqual(await titles("Viewer", { asset: randomUUID() }), ["site"]);
});

it("reads overdue and upcoming maintenance as Reports does, and narrows it", async () => {
  const report = await call(
    "Viewer",
    "GET",
    `/api/sites/${site}/pm-compliance/recovery`,
  );
  const all = await read("Viewer", "maintenance");
  assert.deepEqual(all, parsePmRecoveryAnswer(report.body));
  assert.equal(all.rows.length, 2);
  const narrowed = await read("Viewer", "maintenance", { asset: filler });
  assert.deepEqual(
    narrowed.rows.map((row) => row.pm.name),
    ["Inspect seals"],
  );
});

it("lists only stock below its minimum, with the figures behind it", async () => {
  const { items } = await read("Viewer", "low_stock");
  assert.equal(items.length, 1);
  assert.partialDeepStrictEqual(items[0], {
    target_id: lowTarget,
    part: { name: "Seal", stock_unit: "each" },
    storeroom: { name: "Store" },
    available: 3,
    minimum: 4,
    maximum: 9,
  });
});

it("lists this site's recent activity, newest first", async () => {
  await withActor(h.appPool, h.admin, (tx) =>
    addOrder(tx, site, "Just raised", { asset_id: capper }),
  );
  const { events } = await read("Viewer", "recent_activity");
  assert.equal(events[0]?.order.title, "Just raised");
  assert.ok(events.every(({ event }) => event.site_id === site));
  const narrowed = await read("Viewer", "recent_activity", { asset: filler });
  assert.ok(narrowed.events.length > 0);
  assert.ok(narrowed.events.every((e) => e.order.title !== "Just raised"));
});

it("warns about the whole site and keeps the evidence with AI off", async () => {
  const setLimit = (backlog_count_limit: number | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { backlog_count_limit }),
    );
  await setLimit(1);
  try {
    const answer = await read("Viewer", "backlog");
    assert.deepEqual(answer.insight, {
      ai: false,
      hidden: false,
      offered: false,
    });
    const view = monitorView(answer);
    assert.deepEqual(view.warnings, [{ measure: "count", limit: 1 }]);
    assert.equal(view.insight, null);
    assert.ok(answer.after.orders.length > 1);
  } finally {
    await setLimit(null);
  }
});

it("reads each of a person's pins with its own settings, for them alone", async () => {
  const pinned = async (
    kind: "backlog" | "pm_compliance",
    settings: unknown,
  ) => {
    const view = randomUUID();
    const pin = randomUUID();
    const views = kind === "backlog" ? "backlog-views" : "pm-compliance-views";
    for (const [path, body] of [
      [`${views}/${view}`, { name: `View ${view}`, revision: 0, settings }],
      [`home-pins/${pin}`, { kind, view_id: view }],
    ] as const) {
      const to = `/api/sites/${site}/${path}`;
      const res = await call("Viewer", "PUT", to, body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    return pin;
  };
  const card = async (id: string) => {
    const res = await call("Viewer", "GET", monitorPinPath(site, id));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.cache, "no-store");
    return monitorPinCard(parseMonitorPinAnswer(res.body, { site, id }).data);
  };
  const bars = await pinned(
    "backlog",
    backlogViewSettings({ ...openingBacklogView, presentation: "bars" }),
  );
  const compliance = await pinned("pm_compliance", openingPmComplianceView);

  assert.deepEqual(
    (await read("Viewer", "pins")).map((pin) => pin.id),
    [bars, compliance],
  );
  const shownBars = await card(bars);
  assert.ok(shownBars.state === "shown" && "report" in shownBars);
  assert.equal(shownBars.view.presentation, "bars");
  const shownCompliance = await card(compliance);
  assert.ok(shownCompliance.state === "shown" && "answer" in shownCompliance);

  assert.deepEqual(await read("Planner", "pins"), []);
  const other = await call("Planner", "GET", monitorPinPath(site, bars));
  assert.deepEqual([other.status, other.body], [404, { error: "not_found" }]);
});

it("refuses a filter the widget can't apply, and a widget it doesn't have", async () => {
  const at = (rest: string) =>
    call("Viewer", "GET", `/api/sites/${site}/monitor/${rest}`);
  for (const [rest, field] of [
    [`low_stock?asset=${filler}`, "asset"],
    [`maintenance?assignee=${person("Technician")}`, "assignee"],
    ["assigned_work?priority=9", "filters"],
    ["assigned_work?unknown=1", "filters"],
  ] as const) {
    const res = await at(rest);
    assert.equal(res.status, 400, rest);
    assert.deepEqual(res.body, { error: "bad_request", field });
  }
  assert.equal((await at("weather")).status, 404);
  assert.equal((await at("pins/not-an-id")).status, 404);
});

it("checks access on every read", async () => {
  for (const widget of monitorWidgets) {
    const own = await call("Requester", "GET", monitorPath(site, widget, NONE));
    assert.deepEqual([own.status, own.body], [404, { error: "not_found" }]);
    const away = await call(
      "Viewer",
      "GET",
      monitorPath(otherSite, widget, NONE),
    );
    assert.equal(away.status, 404, widget);
  }
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person("Supervisor")],
  );
  const setRoles = (roles: Role[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Technician"]);
  assert.deepEqual(await titles("Supervisor"), ["mine", "Someone else's"]);
  await setRoles(["Requester"]);
  const lost = await call(
    "Supervisor",
    "GET",
    monitorPath(site, "assigned_work", NONE),
  );
  assert.equal(lost.status, 404);
  await setRoles(["Supervisor"]);
});

it("lets a session expire under automatic refresh", async () => {
  const session = await h.signIn(person("Viewer"));
  const setSeen = (ago: string) =>
    withActor(h.pool, "test:clock", (tx) =>
      tx.client.query(
        `UPDATE auth_session SET last_seen_at = now() - $2::interval
         WHERE device_id = $1`,
        [session.device_id, ago],
      ),
    );
  const seen = async () =>
    (
      await h.pool.query<{ last_seen_at: Date }>(
        "SELECT last_seen_at FROM auth_session WHERE device_id = $1",
        [session.device_id],
      )
    ).rows[0]?.last_seen_at.getTime();
  const get = (path: string) =>
    h.app.request(path, { headers: h.bearer(session.token) });

  await setSeen("2 hours");
  const old = await seen();
  for (const widget of monitorWidgets)
    assert.equal((await get(monitorPath(site, widget, NONE))).status, 200);
  assert.equal(await seen(), old);
  assert.equal((await get(`/api/sites/${site}/backlog`)).status, 200);
  assert.notEqual(await seen(), old);

  await setSeen("31 days");
  const ended = await get(monitorPath(site, "assigned_work", NONE));
  assert.equal(ended.status, 401);
  assert.partialDeepStrictEqual(await ended.json(), { error: "session_ended" });
});
