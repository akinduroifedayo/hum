import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { newReportChart } from "@hum/session";
import type { Receipt } from "@hum/sync";
import {
  createFirstWeekService,
  type FirstWeek,
  type FirstWeekStep,
  firstWeekList,
  firstWeekSteps,
} from "../src/first-week.ts";
import {
  callHeaders,
  closeOutRuleAt,
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// biome-ignore lint/suspicious/noExplicitAny: the helper reads many routes' answers
type Answer = any;
type Headers = Record<string, string>;
type Call = (
  who: Headers,
  method: string,
  path: string,
  body?: unknown,
  status?: number,
) => Promise<Answer>;

async function callOn(
  h: SyncHarness,
  who: Headers,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders(who),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const pdf = res.headers.get("content-type") === "application/pdf";
  const text = pdf ? "null" : await res.text();
  assert.equal(res.status, status, `${method} ${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function signInTo(
  h: SyncHarness,
  email: string,
  client: "web" | "phone",
): Promise<Headers> {
  const signed = await h.auth.signIn({
    email,
    password: PASSWORD,
    client,
    device_id: randomUUID(),
  });
  assert.ok(signed.ok);
  return h.bearer(signed.token);
}

describe("Your first week, from what happened in Hum (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let depot: string;
  let ada: Headers;
  let sam: Headers;
  let samId: string;
  let agent: Headers;
  let location: string;
  let pump: string;
  let service: ReturnType<typeof createFirstWeekService>;

  const call: Call = (...asked) => callOn(h, ...asked);
  const signIn = (email: string, client: "web" | "phone") =>
    signInTo(h, email, client);

  const read = async (): Promise<FirstWeek> => {
    const list = await service.read(h.admin);
    assert.ok(list);
    return list;
  };
  const step = async <S extends FirstWeekStep>(name: S) =>
    (await read()).steps[name];

  const invite = (name: string, site: string, role = "Technician") =>
    call(
      ada,
      "POST",
      "/api/people",
      {
        name,
        email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
        sites: [{ site_id: site, roles: [role] }],
        company_role: null,
      },
      201,
    );

  const print = (who: Headers, site: string, kind: string, id: string) =>
    call(who, "POST", `/api/sites/${site}/labels`, {
      entries: [{ kind, id, copies: 1 }],
      options: { size: "standard", stock: "avery_5163", cut_guides: false },
      handoff: "print",
    });

  const newPm = (site: string, asset: string) =>
    call(
      ada,
      "POST",
      `/api/sites/${site}/pms`,
      {
        asset_id: asset,
        title: "Inspect seals",
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      },
      201,
    ).then((made) => made.pm.id as string);

  async function startedOrder(site: string, asset: string): Promise<string> {
    const made = await call(
      sam,
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: asset,
        location_id: null,
        title: "Replace shaft seal",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
      201,
    );
    const { id, status } = made.work_order;
    const move = (kind: string, from: string) =>
      call(sam, "POST", `/api/work-orders/${id}/${kind}`, { from });
    if (status === "requested") await move("approve", "requested");
    await move("plan", "approved");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "work_order", id, { lead_id: samId }),
    );
    await readyToSchedule(h.pool, samId, id);
    await move("schedule", "planned");
    await move("start", "scheduled");
    return id;
  }

  async function completeOrder(site: string, asset: string): Promise<string> {
    const id = await startedOrder(site, asset);
    await call(sam, "POST", `/api/work-orders/${id}/complete`, {
      from: "in_progress",
    });
    return id;
  }

  async function push(
    who: Headers,
    site: string,
    id: string,
    kind: "complete" | "close",
  ) {
    const answer = await call(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          table: "work_order",
          record_id: id,
          op: "command",
          fields: {
            kind,
            from: kind === "close" ? "complete" : "in_progress",
          },
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    const [receipt] = answer.receipts as Receipt[];
    assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
  }

  before(async () => {
    h = await startSyncHarness();
    service = createFirstWeekService({ pool: h.appPool });
    const found = await h.pool.query("SELECT id FROM site");
    home = found.rows[0].id;
    depot = (await h.createSite("Example Depot", [])).id;
    for (const site of [home, depot]) await noCloseOutRequired(h.pool, site);
    ada = await signIn("ada@example.test", "web");
    const lead = await h.person("Sam Sample");
    await withActor(h.pool, h.admin, async (tx) => {
      for (const site_id of [home, depot])
        await createRecord(tx, "site_member", {
          site_id,
          person_id: lead,
          roles: ["Planner", "Supervisor", "Technician"],
        });
    });
    samId = lead;
    sam = await signIn("sam.sample@example.test", "web");
  });
  after(() => h?.close());

  it("finds nothing done on a fresh install", async () => {
    const list = await read();
    assert.equal(list.site_id, home);
    assert.deepEqual(list.steps, {
      data: { done: null, counts: { assets: 0, parts: 0 } },
      labels: { done: null, counts: { assets: 0, labelled: 0 } },
      people: { done: null, counts: { others: 1, invited: 0, joined: 0 } },
      pms: { done: null, counts: { pms: 0, on: 0, imported_off: 0 } },
      close: { done: null, counts: { work_orders: 0, complete: 0, closed: 0 } },
      report: { done: null, counts: { closed_this_week: 0 } },
    });
  });

  it("shows the list to the first Admin alone, while they are an Admin", async () => {
    const second = await h.person("Second Admin", "Admin");
    assert.equal(await service.read(second), null);
    assert.equal(await service.read(randomUUID()), null);

    // Someone else's organisation, not made by first run, names no first Admin.
    await withActor(h.pool, second, (tx) =>
      createRecord(tx, "organisation", { name: "Example Materials" }),
    );
    assert.equal(await service.read(second), null);

    const member = await h.pool.query(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [home, h.admin],
    );
    const roles = (company: string | null, site: string[]) =>
      withActor(h.pool, second, async (tx) => {
        await updateRecord(tx, "person", h.admin, { company_role: company });
        await updateRecord(tx, "site_member", member.rows[0].id, {
          roles: site,
        });
      });
    await roles(null, ["Admin"]);
    assert.ok(await service.read(h.admin));
    await roles(null, ["Manager"]);
    assert.equal(await service.read(h.admin), null);
    assert.equal(await service.read(second), null);
    await roles("Admin", ["Admin"]);
    assert.ok(await service.read(h.admin));
  });

  it("takes data as in with the first asset a person added at the first site", async () => {
    const asset = (who: Headers, site: string, place: string) =>
      call(
        who,
        "POST",
        `/api/sites/${site}/assets`,
        { name: "Transfer pump", location_id: place },
        201,
      );
    const place = async (site: string) =>
      (
        await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "location", { site_id: site, name: "Pump room" }),
        )
      ).id;
    location = await place(home);
    await asset(ada, depot, await place(depot));

    const added = await call(
      ada,
      "POST",
      "/api/agents",
      {
        name: "Example Agent",
        acts_for_id: null,
        sites: [{ site_id: home, roles: ["Planner"] }],
        company_role: null,
      },
      201,
    );
    agent = { authorization: `Bearer ${added.key.key}` };
    await call(ada, "PUT", `/api/agents/${added.agent.id}/grants`, {
      site_id: home,
      action: "editAssetsAndLocations",
      on: true,
    });
    const written = await call(agent, "POST", `/api/sites/${home}/assets`, {
      name: "Agent pump",
      location_id: location,
      reason: "Seen on the line walk",
    });
    assert.equal(written.written.target, "asset");
    await withActor(h.pool, h.admin, async (tx) => {
      await setAuditContext(tx, { source: "import" });
      await createRecord(tx, "asset", {
        site_id: home,
        location_id: location,
        name: "Imported pump",
      });
    });
    await withActor(h.pool, "system:test", (tx) =>
      createRecord(tx, "asset", {
        site_id: home,
        location_id: location,
        name: "Hum's pump",
      }),
    );
    assert.deepEqual(await step("data"), {
      done: null,
      counts: { assets: 3, parts: 0 },
    });

    pump = (await asset(ada, home, location)).asset.id;
    const data = await step("data");
    assert.equal(data.done?.by_name, "Ada Admin");
    assert.equal(data.counts.assets, 4);

    await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "asset", pump));
    assert.deepEqual(await step("data"), {
      done: data.done,
      counts: { assets: 3, parts: 0 },
    });
    pump = (await asset(ada, home, location)).asset.id;
  });

  it("takes labels as printed with a person's first file that has an asset in it", async () => {
    const elsewhere = await h.pool.query(
      "SELECT id FROM asset WHERE site_id = $1",
      [depot],
    );
    await print(ada, home, "location", location);
    await print(ada, depot, "asset", elsewhere.rows[0].id);
    assert.deepEqual(await step("labels"), {
      done: null,
      counts: { assets: 4, labelled: 0 },
    });
    await print(agent, home, "asset", pump);
    assert.deepEqual(await step("labels"), {
      done: null,
      counts: { assets: 4, labelled: 1 },
    });

    await print(ada, home, "asset", pump);
    const labels = await step("labels");
    assert.ok(labels.done);
    assert.equal(labels.counts.labelled, 1);

    await call(ada, "POST", `/api/assets/${pump}/retire`, {
      reason: "Replaced",
      children: "move_up",
      child_ids: [],
    });
    assert.deepEqual(await step("labels"), {
      done: labels.done,
      counts: { assets: 3, labelled: 0 },
    });
  });

  it("takes people as invited with an invitation to the first site, not a person or an agent there", async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      const person = await createRecord(tx, "person", {
        organisation_id: (
          await tx.client.query("SELECT organisation_id FROM site LIMIT 1")
        ).rows[0].organisation_id,
        name: "Imported Person",
      });
      await createRecord(tx, "site_member", {
        site_id: home,
        person_id: person.id,
        roles: ["Technician"],
      });
    });
    await invite("Depot Person", depot);
    // Sam and the second Admin have logins no invitation made; the third has none.
    assert.deepEqual(await step("people"), {
      done: null,
      counts: { others: 3, invited: 0, joined: 0 },
    });

    const lee = await invite("Lee Sample", home);
    const people = await step("people");
    assert.equal(people.done?.by_name, "Ada Admin");
    assert.deepEqual(people.counts, { others: 4, invited: 1, joined: 0 });

    await call({}, "POST", `/api/links/${lee.link.token}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.equal((await step("people")).counts.joined, 1);

    await call(ada, "POST", `/api/people/${lee.person.id}/end-access`, {});
    assert.deepEqual(await step("people"), {
      done: people.done,
      counts: { others: 3, invited: 0, joined: 0 },
    });
  });

  it("takes PMs as on when a person switches one on, not when one comes in off", async () => {
    const asset = (
      await call(
        ada,
        "POST",
        `/api/sites/${home}/assets`,
        { name: "Case packer", location_id: location },
        201,
      )
    ).asset.id;
    const elsewhere = await h.pool.query(
      "SELECT id FROM asset WHERE site_id = $1",
      [depot],
    );
    await newPm(depot, elsewhere.rows[0].id);
    const imported = await withActor(h.pool, h.admin, async (tx) => {
      await setAuditContext(tx, { source: "import" });
      return createRecord(tx, "pm", {
        site_id: home,
        asset_id: asset,
        title: "Grease bearings",
        interval_days: 30,
        start_on: "2099-01-05",
        lead_days: 2,
      });
    });
    const path = `/api/sites/${home}/pms/${imported.id}`;
    await call(ada, "PATCH", path, {
      version: imported.version,
      title: "Grease the bearings",
    });
    assert.deepEqual(await step("pms"), {
      done: null,
      counts: { pms: 1, on: 0, imported_off: 1 },
    });

    await call(ada, "POST", `${path}/switch-on`, {});
    const pms = await step("pms");
    assert.equal(pms.done?.by_name, "Ada Admin");
    assert.deepEqual(pms.counts, { pms: 1, on: 1, imported_off: 0 });

    await call(ada, "POST", `${path}/switch-off`, { reason: "Not yet" });
    assert.deepEqual(await step("pms"), {
      done: pms.done,
      counts: { pms: 1, on: 0, imported_off: 0 },
    });
    await newPm(home, asset);
    assert.deepEqual((await step("pms")).counts, {
      pms: 2,
      on: 1,
      imported_off: 0,
    });
  });

  it("takes a work order as closed from a phone only when a phone's session closed it", async () => {
    const phone = await signIn("sam.sample@example.test", "phone");
    const asset = (
      await h.pool.query("SELECT id FROM asset WHERE name = 'Case packer'")
    ).rows[0].id;
    const elsewhere = (
      await h.pool.query("SELECT id FROM asset WHERE site_id = $1", [depot])
    ).rows[0].id;
    await push(phone, depot, await completeOrder(depot, elsewhere), "close");
    const onWeb = await completeOrder(home, asset);
    assert.deepEqual((await step("close")).counts, {
      work_orders: 1,
      complete: 1,
      closed: 0,
    });
    await call(sam, "POST", `/api/work-orders/${onWeb}/close`, {
      from: "complete",
    });
    // The web can push too, so having a device isn't being a phone.
    await push(sam, home, await completeOrder(home, asset), "close");
    // Completed on a phone, then closed by Hum.
    const rule = { required: [], close_automatically: true };
    await closeOutRuleAt(h.pool, home, "corrective", rule);
    await push(phone, home, await startedOrder(home, asset), "complete");
    await closeOutRuleAt(h.pool, home, "corrective", {
      ...rule,
      close_automatically: false,
    });
    assert.deepEqual(await step("close"), {
      done: null,
      counts: { work_orders: 3, complete: 0, closed: 3 },
    });

    const id = await completeOrder(home, asset);
    await push(phone, home, id, "close");
    const { code } = (
      await h.pool.query("SELECT code FROM work_order WHERE id = $1", [id])
    ).rows[0];
    const close = await step("close");
    assert.equal(close.done?.by_name, "Sam Sample");
    assert.equal(close.done?.record, code);
    assert.equal((await step("report")).counts.closed_this_week, 4);

    await call(sam, "POST", `/api/work-orders/${id}/reopen`, {
      from: "closed",
      reason: "Still leaking",
    });
    const reopened = await read();
    assert.deepEqual(reopened.steps.close, {
      done: close.done,
      counts: { work_orders: 4, complete: 0, closed: 3 },
    });
    assert.equal(reopened.steps.report.counts.closed_this_week, 3);
  });

  it("takes a report as looked at when the first Admin opens it, not when one is prepared", async () => {
    const definition = {
      charts: [newReportChart(randomUUID(), "backlog_count")],
    };
    const report = async (who: Headers, site: string) => {
      const id = randomUUID();
      await call(who, "PUT", `/api/sites/${site}/reports/${id}`, {
        name: `Work closed by week ${id}`,
        revision: 0,
        definition,
      });
      return id;
    };
    const open = (who: Headers, site: string, id: string) =>
      call(who, "PATCH", `/api/sites/${site}/report-library/${id}`, {
        opened: true,
      });

    const second = await signIn("second.admin@example.test", "web");
    await open(second, home, await report(second, home));
    await open(ada, depot, await report(ada, depot));
    const mine = await report(ada, home);
    await call(ada, "GET", `/api/sites/${home}/reports/${mine}`);
    await call(ada, "PATCH", `/api/sites/${home}/report-library/${mine}`, {
      favorite: true,
    });
    await call(
      ada,
      "POST",
      `/api/sites/${home}/report-runs`,
      {
        id: randomUUID(),
        source: { kind: "report", report_id: mine, view_id: null },
      },
      202,
    );
    assert.equal((await step("report")).done, null);

    await open(ada, home, mine);
    const { done } = await step("report");
    assert.equal(done?.record, `Work closed by week ${mine}`);
    await call(ada, "POST", `/api/sites/${home}/reports/${mine}/trash`, {
      revision: 1,
      choices: [],
    });
    // Nobody may read a trashed report, its owner included, so its name goes.
    const access = await h.pool.query(
      "SELECT hum_report_access($1, $2) AS access",
      [mine, h.admin],
    );
    assert.equal(access.rows[0].access, null);
    assert.deepEqual((await step("report")).done, { ...done, record: null });
  });

  it("keeps every step done while the first site stands, and goes with it", async () => {
    const { steps } = await read();
    for (const name of firstWeekSteps) assert.ok(steps[name].done, name);
    await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "site", home));
    assert.equal(await service.read(h.admin), null);
  });
});

describe("first week steps one thing alone does, each on a fresh install (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let ada: Headers;
  const call: Call = (...asked) => callOn(h, ...asked);
  const step = async <S extends FirstWeekStep>(name: S) => {
    const list = await createFirstWeekService({ pool: h.appPool }).read(
      h.admin,
    );
    assert.ok(list);
    return list.steps[name];
  };

  beforeEach(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    ada = await signInTo(h, "ada@example.test", "web");
  });
  afterEach(() => h?.close());

  it("takes people as invited with a person given a company role and no site", async () => {
    const { person } = await call(
      ada,
      "POST",
      "/api/people",
      {
        name: "Company Viewer",
        email: "company.viewer@example.test",
        sites: [],
        company_role: "Viewer",
      },
      201,
    );
    const people = await step("people");
    assert.equal(people.done?.by_name, "Ada Admin");
    assert.deepEqual(people.counts, { others: 1, invited: 1, joined: 0 });

    await call(ada, "POST", `/api/people/${person.id}/end-access`, {});
    assert.deepEqual(await step("people"), {
      done: people.done,
      counts: { others: 0, invited: 0, joined: 0 },
    });
  });

  it("takes people as invited with a contractor guest at the first site, not at another", async () => {
    const depot = (await h.createSite("Example Depot", [])).id;
    const guest = (site: string, name: string) =>
      call(
        ada,
        "POST",
        `/api/sites/${site}/guests`,
        { name, email: `${name}@example.test`, ends_on: "2099-12-31" },
        201,
      );
    await guest(depot, "depot-guest");
    assert.deepEqual(await step("people"), {
      done: null,
      counts: { others: 0, invited: 0, joined: 0 },
    });

    const made = await guest(home, "home-guest");
    const people = await step("people");
    assert.equal(people.done?.by_name, "Ada Admin");
    assert.deepEqual(people.counts, { others: 1, invited: 1, joined: 0 });

    await call(ada, "POST", `/api/people/${made.guest.id}/end-access`, {});
    assert.deepEqual(await step("people"), {
      done: people.done,
      counts: { others: 0, invited: 0, joined: 0 },
    });
  });

  it("keeps a report looked at once it is no longer shared, without its name", async () => {
    await h.person("Second Admin", "Admin");
    const second = await signInTo(h, "second.admin@example.test", "web");
    const path = `/api/sites/${home}/reports/${randomUUID()}`;
    const definition = {
      charts: [newReportChart(randomUUID(), "backlog_count")],
    };
    const save = (name: string, revision: number) =>
      call(second, "PUT", path, { name, revision, definition });
    const grant = `${path}/grants/${h.admin}`;
    await save("Shared backlog", 0);
    await call(second, "PUT", grant, { access: "viewer" });
    await call(ada, "PATCH", path.replace("/reports/", "/report-library/"), {
      opened: true,
    });
    const { done } = await step("report");
    assert.equal(done?.record, "Shared backlog");

    await call(second, "DELETE", grant, {});
    await save("Private backlog", 1);
    assert.deepEqual((await step("report")).done, { ...done, record: null });
  });
});

describe("the first week list's order (#1493)", () => {
  const facts = (...done: FirstWeekStep[]) =>
    Object.fromEntries(
      firstWeekSteps.map((name) => [
        name,
        { done: done.includes(name) || null },
      ]),
    ) as Record<FirstWeekStep, { done: true | null }>;

  it("moves on past a skipped step without counting it as done", () => {
    const list = firstWeekList(facts("people"), new Set(["data"]));
    assert.deepEqual(
      list.steps.map(({ step, state }) => [step, state]),
      [
        ["data", "skipped"],
        ["labels", "to_do"],
        ["people", "done"],
        ["pms", "to_do"],
        ["close", "to_do"],
        ["report", "to_do"],
      ],
    );
    assert.deepEqual([list.next, list.done, list.skipped], ["labels", 1, 1]);
  });

  it("turns a skipped step done when the real thing happens", () => {
    const list = firstWeekList(facts("data"), new Set(["data"]));
    assert.deepEqual([list.next, list.done, list.skipped], ["labels", 1, 0]);
  });

  it("has no next step when the rest are skipped", () => {
    const list = firstWeekList(
      facts("data"),
      new Set(firstWeekSteps.filter((name) => name !== "data")),
    );
    assert.deepEqual([list.next, list.done, list.skipped], [null, 1, 5]);
  });
});
