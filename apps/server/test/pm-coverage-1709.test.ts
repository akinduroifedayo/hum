import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import type { PmCoverageAnswer, Role } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { hashPassword } from "../src/passwords.ts";
import { createPmCoverageService } from "../src/pm-coverage.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import {
  noCloseOutRequired,
  noonZone,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Preventive coverage (#1709) at the API. The counting rules on their own are
// in packages/session/test/pm-coverage-1709.test.ts.

const ZONE = noonZone();
const day = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let h: SyncHarness;
let site: string;
let line: string;

type Who = Role | "Other supervisor" | "Outsider";
const people = new Map<Who, { id: string; token: string }>();
const MEMBERS: [Who, Role[]][] = [
  ["Admin", ["Admin", "Planner"]],
  ["Manager", ["Manager"]],
  ["Planner", ["Planner"]],
  ["Supervisor", ["Supervisor"]],
  ["Other supervisor", ["Supervisor"]],
  ["Team lead", ["Team lead"]],
  ["Technician", ["Technician"]],
  ["Viewer", ["Viewer"]],
  ["Requester", ["Requester"]],
];
const person = (who: Who) => people.get(who)?.id ?? "";

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several response shapes
type Answer = Record<string, any>;

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as Answer };
}

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${who} ${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data;
}

const path = (at = site) => `/api/sites/${at}/pm-coverage`;
const exceptions = (at = site) => `${path(at)}/exceptions`;
const view = async (who: Who = "Supervisor") =>
  (await api(who, "GET", path())) as PmCoverageAnswer;
const names = (rows: { asset: { name: string } }[]) =>
  rows.map((r) => r.asset.name);
const machine = (v: PmCoverageAnswer | Answer, name: string) => {
  const found = (v as PmCoverageAnswer).machines.find(
    (m) => m.asset.name === name,
  );
  assert.ok(found, name);
  return found;
};
const exceptionOf = (v: PmCoverageAnswer | Answer, name: string) => {
  const { exception } = machine(v, name);
  assert.ok(exception, `${name} has an exception`);
  return exception;
};

async function newSite(name: string) {
  site = (await h.createSite(name, [], ["Viewer"], ZONE)).id;
  await noCloseOutRequired(h.appPool, site);
  line = await withActor(h.appPool, h.admin, async (tx) => {
    for (const [who, roles] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles,
      });
    return (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id as string;
  });
  return site;
}

const makeAsset = async (name: string) =>
  (
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord<RecordFields>(tx, "asset", {
        site_id: site,
        location_id: line,
        name,
      }),
    )
  ).id as string;

const makePm = async (asset_id: string, over: Answer = {}) =>
  (
    await api(
      "Planner",
      "POST",
      `/api/sites/${site}/pms`,
      {
        asset_id,
        title: "Inspect seals",
        interval_days: 30,
        start_on: day(0),
        lead_days: 2,
        ...over,
      },
      201,
    )
  ).pm.id as string;

const makeRoute = async (stops: string[]) =>
  (
    await api(
      "Planner",
      "POST",
      `/api/sites/${site}/routes`,
      {
        location_id: line,
        title: "Line 3 round",
        interval_days: 30,
        start_on: day(20),
        lead_days: 2,
        checkpoints: stops.map((asset_id) => ({ asset_id })),
      },
      201,
    )
  ).pm.id as string;

const setState = (asset: string, from: string, to: string) =>
  api("Planner", "POST", `/api/assets/${asset}/state`, { from, to });

const except = (asset_id: string, reason: string, who: Who = "Supervisor") =>
  api(who, "POST", exceptions(), { id: randomUUID(), asset_id, reason });

/** Filler has a PM, Capper a route stop, Labeller an exception, Palletiser nothing; Spare Mixer is stored. */
async function fourMachines(name: string) {
  await newSite(name);
  const [filler, capper, labeller, palletiser, spare] = await Promise.all(
    ["Filler", "Capper", "Labeller", "Palletiser", "Spare Mixer"].map(
      makeAsset,
    ),
  );
  assert.ok(filler && capper && labeller && palletiser && spare);
  const pm = await makePm(filler, { start_on: day(20) });
  const route = await makeRoute([capper]);
  await setState(spare, "in_service", "in_storage");
  await except(labeller, "Leased; the vendor maintains it");
  return { filler, capper, labeller, palletiser, spare, pm, route };
}

const COUNTS = {
  in_service: 4,
  covered: 2,
  excepted: 1,
  gaps: 1,
  in_storage: 1,
  out_of_service: 0,
};

before(async () => {
  h = await startSyncHarness();
  for (const [who] of [...MEMBERS, ["Outsider", []] as [Who, Role[]]]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("2 of 4 machines are covered while PM compliance reads 100%", async () => {
  await newSite("Example Bottling 1");
  const [filler, capper, labeller, , spare] = await Promise.all(
    ["Filler", "Capper", "Labeller", "Palletiser", "Spare Mixer"].map(
      makeAsset,
    ),
  );
  assert.ok(filler && capper && labeller && spare);
  const pm = await makePm(filler, { start_on: day(-30) });
  await makeRoute([capper]);
  await setState(spare, "in_service", "in_storage");
  await except(labeller, "Leased; the vendor maintains it");

  // The one cycle that fell due is done on its day.
  const { open_work_order } = await api(
    "Viewer",
    "GET",
    `/api/sites/${site}/pms/${pm}`,
  );
  const order = `/api/work-orders/${open_work_order.id}`;
  await api("Planner", "PATCH", order, {
    lead_id: person("Technician"),
    assignee_ids: [],
  });
  await api("Planner", "POST", `${order}/plan`, { from: "approved" });
  await readyToSchedule(h.appPool, person("Planner"), open_work_order.id);
  await api("Planner", "POST", `${order}/schedule`, { from: "planned" });
  await api("Technician", "POST", `${order}/start`, { from: "scheduled" });
  await api("Technician", "POST", `${order}/complete`, { from: "in_progress" });

  const compliance = await api(
    "Viewer",
    "GET",
    `/api/sites/${site}/pm-compliance`,
  );
  assert.deepEqual([compliance.site.due, compliance.site.rate], [1, 100]);

  const v = await view();
  assert.deepEqual(v.counts, COUNTS);
  assert.deepEqual(
    v.machines.map((m) => [m.asset.name, m.cover]),
    [
      ["Palletiser", "gap"],
      ["Labeller", "excepted"],
      ["Capper", "covered"],
      ["Filler", "covered"],
    ],
  );
  assert.equal(machine(v, "Capper").plans[0]?.kind, "route");
  assert.deepEqual(names(v.in_storage), ["Spare Mixer"]);
  assert.equal(v.as_of.time_zone, ZONE);
  assert.match(v.as_of.day, /^\d{4}-\d\d-\d\d$/);
  const { reason, by_name, at } = exceptionOf(v, "Labeller");
  assert.deepEqual(
    [reason, by_name],
    ["Leased; the vendor maintains it", "Sample Supervisor"],
  );
  assert.ok(Math.abs(Date.parse(at) - Date.now()) < 60_000);
});

it("a second plan, or a PM as well as a route stop, still counts its machine once", async () => {
  const { filler, capper } = await fourMachines("Example Bottling 2");
  await makePm(filler, { title: "Grease bearings", start_on: day(20) });
  await makePm(capper, { title: "Check torque", start_on: day(20) });
  const v = await view();
  assert.deepEqual(v.counts, COUNTS);
  assert.deepEqual(
    machine(v, "Capper")
      .plans.map((p) => [p.kind, p.covers])
      .sort(),
    [
      ["asset", true],
      ["route", true],
    ],
  );
});

it("a plan that is off, a stop taken off its route, and a machine not in service give no cover", async () => {
  const m = await fourMachines("Example Bottling 3");
  const base = `/api/sites/${site}`;
  await api("Planner", "POST", `${base}/pms/${m.pm}/switch-off`, {
    reason: "Seals on order",
  });
  let v = await view();
  assert.deepEqual([v.counts.covered, v.counts.gaps], [1, 2]);
  const [off] = machine(v, "Filler").plans;
  assert.deepEqual(
    [off?.state, off?.switched_off_because, off?.covers],
    ["switched_off", "person", false],
  );

  // The route goes on for another machine; the Capper is no longer a stop.
  const { pm: route } = await api("Viewer", "GET", `${base}/routes/${m.route}`);
  await api("Planner", "PATCH", `${base}/routes/${m.route}`, {
    location_id: route.location_id,
    title: route.title,
    interval_days: route.interval_days,
    start_on: route.start_on,
    lead_days: route.lead_days,
    version: route.version,
    checkpoints: [{ asset_id: m.palletiser }],
  });
  v = await view();
  assert.equal(machine(v, "Capper").cover, "gap");
  assert.equal(machine(v, "Palletiser").cover, "covered");

  await setState(m.palletiser, "in_service", "out_of_service");
  v = await view();
  assert.deepEqual(names(v.out_of_service), ["Palletiser"]);
  assert.deepEqual(
    v.out_of_service[0]?.plans.map((p) => [p.state, p.covers]),
    [["paused", false]],
  );
  assert.deepEqual(
    [v.counts.in_service, v.counts.covered, v.counts.out_of_service],
    [3, 0, 1],
  );

  await api("Admin", "POST", `/api/assets/${m.spare}/retire`, {
    reason: "Sold",
    children: "move_up",
    child_ids: [],
  });
  v = await view();
  assert.equal(v.counts.in_storage, 0);
  assert.doesNotMatch(JSON.stringify(v), /Spare Mixer/);
});

it("critical machines come first, unscored last, in the same order every time", async () => {
  await newSite("Example Bottling 4");
  const scored = (safety: number) => ({
    safety,
    production: 1,
    quality: 1,
    repairCost: 1,
  });
  for (const name of ["Pump 10", "Pump 2", "Boiler", "Chiller"])
    await makeAsset(name);
  await withActor(h.appPool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string; name: string }>(
      "SELECT id, name FROM asset WHERE site_id = $1",
      [site],
    );
    for (const { id, name } of rows)
      if (name === "Chiller" || name === "Boiler")
        await updateRecord(tx, "asset", id, {
          criticality: scored(name === "Chiller" ? 5 : 1),
        });
  });
  const first = await view();
  assert.deepEqual(names(first.machines), [
    "Chiller",
    "Boiler",
    "Pump 2",
    "Pump 10",
  ]);
  assert.deepEqual((await view()).machines, first.machines);
});

it("an exception needs a reason, a role that may give one, and an uncovered in-service machine here", async () => {
  const m = await fourMachines("Example Bottling 5");
  const here = site;
  const before = await view();
  const send = (who: Who, over: Answer = {}) =>
    call(who, "POST", exceptions(here), {
      id: randomUUID(),
      asset_id: m.palletiser,
      reason: "Scrapped next month",
      ...over,
    });
  for (const reason of [undefined, "", "  \n"]) {
    const { status, data } = await send("Supervisor", { reason });
    assert.deepEqual(
      [status, data.error, data.field],
      [400, "invalid", "reason"],
    );
  }
  for (const who of ["Planner", "Team lead", "Technician", "Viewer"] as const)
    assert.equal((await send(who)).status, 403, who);
  for (const who of ["Requester", "Outsider"] as const)
    assert.ok([403, 404].includes((await send(who)).status), who);
  // A role lost after the route let the call in: the change itself looks again.
  const service = createPmCoverageService({ pool: h.appPool });
  const late = { id: randomUUID(), asset_id: m.palletiser, reason: "Late" };
  assert.deepEqual(await service.add(person("Planner"), here, late), {
    error: "role_refused",
  });
  for (const [asset_id, error] of [
    [m.filler, "asset_covered"],
    [m.spare, "asset_not_in_service"],
    [m.labeller, "pm_exception_changed"],
  ]) {
    const { status, data } = await send("Supervisor", { asset_id });
    assert.deepEqual([status, data.error], [409, error]);
  }

  // Another site's machine, and this site's exception through another site.
  await newSite("Example Bottling 6");
  const elsewhere = await makeAsset("Oven");
  assert.equal(
    (await send("Supervisor", { asset_id: elsewhere })).status,
    404,
    "a machine at another site",
  );
  const labeller = exceptionOf(before, "Labeller");
  for (const [method, end, body] of [
    ["PUT", "", { version: labeller.version, reason: "Mine now" }],
    ["POST", "/withdraw", { version: labeller.version }],
  ] as const)
    assert.equal(
      (
        await call(
          "Supervisor",
          method,
          `${exceptions()}/${labeller.id}${end}`,
          body,
        )
      ).status,
      404,
    );
  site = here;
  assert.deepEqual((await view()).machines, before.machines, "nothing changed");
});

it("the same add sent again after a lost answer adds nothing, and is refused once the role is gone", async () => {
  const m = await fourMachines("Example Bottling 7");
  const sent = {
    id: randomUUID(),
    asset_id: m.palletiser,
    reason: "Scrapped next month",
  };
  const add = (who: Who = "Supervisor", over: Answer = {}) =>
    call(who, "POST", exceptions(), { ...sent, ...over });
  // Two at once, as a phone that gave up waiting sends it.
  const both = await Promise.all([add(), add()]);
  assert.deepEqual(
    both.map((r) => r.status),
    [200, 200],
  );
  const { rows } = await h.pool.query(
    `SELECT (SELECT count(*)::int FROM pm_coverage_exception WHERE asset_id = $1) AS made,
       (SELECT count(*)::int FROM audit_entry WHERE record_id = $2) AS told`,
    [m.palletiser, sent.id],
  );
  assert.deepEqual(rows, [{ made: 1, told: 1 }]);
  assert.equal((await add("Other supervisor")).data.error, "id_taken");
  assert.equal(
    (await add("Supervisor", { reason: "Other words" })).data.error,
    "id_taken",
  );

  // A late copy doesn't bring back an exception that was withdrawn since.
  const { id, version } = exceptionOf(await view(), "Palletiser");
  const withdraw = () =>
    api("Supervisor", "POST", `${exceptions()}/${id}/withdraw`, { version });
  await withdraw();
  assert.equal(machine(await withdraw(), "Palletiser").cover, "gap");
  assert.equal((await add()).status, 200);
  assert.equal(machine(await view(), "Palletiser").cover, "gap");

  const setRoles = (roles: Role[]) =>
    withActor(h.appPool, h.admin, async (tx) => {
      const found = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
        [site, person("Supervisor")],
      );
      await updateRecord(tx, "site_member", found.rows[0]?.id ?? "", { roles });
    });
  await setRoles(["Viewer"]);
  assert.equal((await add()).status, 403);
  assert.equal((await view()).may_except, false);
  await withActor(h.appPool, h.admin, async (tx) => {
    const found = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
      [site, person("Supervisor")],
    );
    await removeRecord(tx, "site_member", found.rows[0]?.id ?? "");
  });
  assert.ok([403, 404].includes((await add()).status));
});

it("two people changing one exception: the second is told who came first", async () => {
  const m = await fourMachines("Example Bottling 8");
  const { id, version } = exceptionOf(await view(), "Labeller");
  const save = (who: Who, reason: string, at = version) =>
    call(who, "PUT", `${exceptions()}/${id}`, { version: at, reason });
  const first = await save("Supervisor", "Vendor contract to June");
  assert.equal(first.status, 200);
  const late = await save("Other supervisor", "No longer used");
  assert.deepEqual(
    [late.status, late.data.error, late.data.by_name],
    [409, "pm_exception_changed", "Sample Supervisor"],
  );
  const stale = await call(
    "Other supervisor",
    "POST",
    `${exceptions()}/${id}/withdraw`,
    { version },
  );
  assert.equal(stale.status, 409);
  // The first person's own copy, sent again, is no conflict.
  assert.equal(
    (await save("Supervisor", "Vendor contract to June")).status,
    200,
  );
  const now = exceptionOf(await view(), "Labeller");
  assert.deepEqual(
    [now.reason, now.version],
    ["Vendor contract to June", version + 1],
  );

  const adds = await Promise.all(
    (["Supervisor", "Other supervisor"] as const).map((who) =>
      call(who, "POST", exceptions(), {
        id: randomUUID(),
        asset_id: m.palletiser,
        reason: `From ${who}`,
      }),
    ),
  );
  assert.deepEqual(adds.map((r) => r.status).sort(), [200, 409]);
});

it("a machine that gains cover counts as covered once, and its exception applies again if the cover goes", async () => {
  const m = await fourMachines("Example Bottling 9");
  const pm = await makePm(m.labeller, { start_on: day(20) });
  let v = await view();
  assert.deepEqual(
    [v.counts.in_service, v.counts.covered, v.counts.excepted, v.counts.gaps],
    [4, 3, 0, 1],
  );
  assert.equal(machine(v, "Labeller").cover, "covered");
  exceptionOf(v, "Labeller");
  await api("Planner", "POST", `/api/sites/${site}/pms/${pm}/switch-off`, {
    reason: "Vendor does it",
  });
  v = await view();
  assert.deepEqual(v.counts, COUNTS);
});

it("only people who read PMs at the site see its coverage, and no count holds another site's machines", async () => {
  await fourMachines("Example Bottling 10");
  const here = site;
  for (const who of [
    "Admin",
    "Manager",
    "Planner",
    "Supervisor",
    "Team lead",
    "Technician",
    "Viewer",
  ] as const)
    assert.deepEqual((await view(who)).counts, COUNTS, who);
  assert.equal((await view("Planner")).may_except, false);
  assert.equal((await view("Manager")).may_except, true);
  for (const who of ["Requester", "Outsider"] as const) {
    const { status, data } = await call(who, "GET", path());
    assert.ok([403, 404].includes(status), `${who} ${status}`);
    assert.deepEqual(Object.keys(data), ["error"], who);
  }
  await newSite("Example Bottling 11");
  await makeAsset("Oven");
  assert.equal((await view()).counts.in_service, 1);
  site = here;
  assert.deepEqual((await view()).counts, COUNTS);
});

it("reading coverage and changing exceptions writes no plan", async () => {
  const m = await fourMachines("Example Bottling 12");
  const plans = async () =>
    (
      await h.pool.query(
        "SELECT to_jsonb(p) AS row FROM pm p WHERE site_id = $1 ORDER BY id",
        [site],
      )
    ).rows;
  const before = await plans();
  const { id, version } = exceptionOf(
    await except(m.palletiser, "Scrapped next month"),
    "Palletiser",
  );
  await api("Manager", "PUT", `${exceptions()}/${id}`, {
    version,
    reason: "Scrapped in May",
  });
  await api("Admin", "POST", `${exceptions()}/${id}/withdraw`, {
    version: version + 1,
  });
  assert.deepEqual(await plans(), before);
});

it("the audit trail keeps each reason, with who gave it", async () => {
  const m = await fourMachines("Example Bottling 13");
  const { id, version } = exceptionOf(await view(), "Labeller");
  await api("Manager", "PUT", `${exceptions()}/${id}`, {
    version,
    reason: "Vendor contract to June",
  });
  await api("Manager", "POST", `${exceptions()}/${id}/withdraw`, {
    version: version + 1,
  });
  const { rows } = await h.pool.query(
    `SELECT action, created_by, after_value ->> 'reason' AS reason FROM audit_entry
     WHERE table_name = 'pm_coverage_exception' AND record_id = $1 ORDER BY id`,
    [id],
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.slice(0, 2), [
    {
      action: "create",
      created_by: person("Supervisor"),
      reason: "Leased; the vendor maintains it",
    },
    {
      action: "update",
      created_by: person("Manager"),
      reason: "Vendor contract to June",
    },
  ]);
  const said = JSON.stringify(
    await api("Admin", "GET", `/api/sites/${site}/audit`),
  );
  assert.match(said, /Vendor contract to June/);
  assert.match(said, new RegExp(m.labeller), "on the machine");
});

it("phones never store exceptions: the report and its changes need a connection", () => {
  assert.ok(
    !SYNC_REGISTRY.some((t) => (t.table as string) === "pm_coverage_exception"),
  );
});

it("a full export and restore bring back exceptions, withdrawn ones too, and the same coverage", async (t) => {
  const m = await fourMachines("Example Bottling 14");
  const { id, version } = exceptionOf(
    await except(m.palletiser, "Scrapped next month"),
    "Palletiser",
  );
  await api("Supervisor", "POST", `${exceptions()}/${id}/withdraw`, {
    version,
  });
  const dir = await mkdtemp(join(tmpdir(), "hum-restore-coverage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "export.zip");
  server.migrations = (
    await h.pool.query<{ name: string }>("SELECT name FROM schema_migration")
  ).rows.map((r) => r.name);
  await exported(h.pool, h.admin, file);

  const to = await restoreDatabase();
  const client = await to.owner.connect();
  t.after(async () => {
    client.release();
    await to.close();
  });
  const check = await checkRestore(file, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: h.admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  assert.ok(result.ok, JSON.stringify(result));

  const all =
    "SELECT to_jsonb(e) AS row FROM pm_coverage_exception e ORDER BY id";
  const { rows } = await h.pool.query(all);
  assert.ok(rows.some((r) => r.row.deleted_at));
  assert.deepEqual((await to.admin.query(all)).rows, rows);

  const restored = await createPmCoverageService({ pool: to.app }).read(
    person("Viewer"),
    site,
  );
  assert.ok(!("error" in restored), JSON.stringify(restored));
  const live = await view("Viewer");
  assert.deepEqual(restored.counts, live.counts);
  assert.deepEqual(restored.machines, live.machines);
});
