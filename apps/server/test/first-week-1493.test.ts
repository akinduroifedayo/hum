import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  firstWeekSteps,
  newReportChart,
  parseFirstWeek,
} from "@hum/session";
import type { Receipt } from "@hum/sync";
import pg from "pg";
import { createAuthService } from "../src/auth.ts";
import { createFirstWeekService, doneByNow } from "../src/first-week.ts";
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

type Service = ReturnType<typeof createFirstWeekService>;

/** The list as a client reads it: through JSON and its parser. */
async function listOf(service: Service, person: string): Promise<FirstWeek> {
  const list = await service.read(person);
  assert.ok(list);
  return parseFirstWeek(JSON.parse(JSON.stringify(list)));
}

function stepOf<S extends FirstWeekStep>(list: FirstWeek, name: S) {
  const state = list.steps.find(({ step }) => step === name);
  assert.ok(state?.known, `${name} is known`);
  const { done, counts } = state as Extract<
    FirstWeekStepState<S>,
    { known: true }
  >;
  return { done, counts };
}

/** What an export would put in each list, read as an export reads. */
async function byNow(pool: pg.Pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await doneByNow(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

/** What a done step says once its record can't be read. */
const NOTHING = { at: null, by_name: null, record: null };

describe("Your first week, from what happened in Hum (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let depot: string;
  let ada: Headers;
  let sam: Headers;
  let samId: string;
  let agent: Headers;
  let agentId: string;
  let location: string;
  let pump: string;
  let service: Service;
  let install: string;

  const call: Call = (...asked) => callOn(h, ...asked);
  const signIn = (email: string, client: "web" | "phone") =>
    signInTo(h, email, client);

  const read = () => listOf(service, h.admin);
  const step = async <S extends FirstWeekStep>(name: S) =>
    stepOf(await read(), name);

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
    install = (await listOf(service, h.admin)).install;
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
    const nothing = { known: true, done: null, skipped: false };
    assert.deepEqual(list, {
      install,
      site_id: home,
      hidden: false,
      completion_seen: false,
      steps: [
        {
          step: "data",
          ...nothing,
          counts: { assets: 0, parts: 0, imports: 0 },
        },
        { step: "labels", ...nothing, counts: { assets: 0, labelled: 0 } },
        {
          step: "people",
          ...nothing,
          counts: { others: 1, invited: 0, joined: 0 },
        },
        {
          step: "pms",
          ...nothing,
          counts: { pms: 0, on: 0, imported_off: 0 },
        },
        {
          step: "close",
          ...nothing,
          counts: { work_orders: 0, complete: 0, closed: 0 },
        },
        { step: "report", ...nothing, counts: { closed_this_week: 0 } },
      ],
    });
  });

  it("shows the list to the first Admin alone, while they are an Admin", async () => {
    const second = await h.person("Second Admin", "Admin");
    assert.equal(await service.read(second), null);
    assert.equal(await service.read(randomUUID()), null);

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
    agentId = added.agent.id;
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
      counts: { assets: 3, parts: 0, imports: 0 },
    });

    pump = (await asset(ada, home, location)).asset.id;
    const data = await step("data");
    assert.equal(data.done?.by_name, "Ada Admin");
    assert.equal(data.counts.assets, 4);

    await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "asset", pump));
    assert.deepEqual(await step("data"), {
      done: NOTHING,
      counts: { assets: 3, parts: 0, imports: 0 },
    });
    pump = (await asset(ada, home, location)).asset.id;
  });

  it("takes labels as printed with the first file that has an asset in it, an agent's too", async () => {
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
    const labels = await step("labels");
    assert.equal(labels.done?.by_name, "Example Agent");
    assert.deepEqual(labels.counts, { assets: 4, labelled: 1 });
    await print(ada, home, "asset", pump);
    assert.deepEqual(await step("labels"), labels);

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

  it("takes people as invited only by an invitation that itself gave access to the first site", async () => {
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
    const elsewhere = await invite("Depot Person", depot);
    // Sam and the second Admin have logins no invitation made; the third has none.
    assert.deepEqual(await step("people"), {
      done: null,
      counts: { others: 3, invited: 0, joined: 0 },
    });

    // Given a role here later, their invitation was still to the depot.
    const { id } = elsewhere.person;
    await call(ada, "PATCH", `/api/people/${id}/roles`, {
      scope: "site",
      site_id: home,
      from: [],
      roles: ["Technician"],
    });
    await withActor(h.pool, h.admin, async (tx) => {
      const login = await tx.client.query(
        "SELECT id FROM login WHERE person_id = $1",
        [id],
      );
      await updateRecord(tx, "login", login.rows[0].id, {
        email: "depot.renamed@example.test",
      });
    });
    assert.deepEqual(await step("people"), {
      done: null,
      counts: { others: 4, invited: 0, joined: 0 },
    });
    await call(ada, "POST", `/api/people/${id}/link`, {});
    const people = await step("people");
    assert.equal(people.done?.by_name, "Ada Admin");
    assert.deepEqual(people.counts, { others: 4, invited: 1, joined: 0 });
    await call(ada, "POST", `/api/people/${id}/end-access`, {});

    const lee = await invite("Lee Sample", home);
    assert.deepEqual(await step("people"), people);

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

  it("takes PMs as on when a person or an agent switches one on, not when one comes in off", async () => {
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

    const turn = (who: string, off: boolean) =>
      withActor(h.pool, who, (tx) =>
        updateRecord(tx, "pm", imported.id, {
          switched_off: off,
          switched_off_reason: off ? "Not yet" : null,
        }),
      );
    await turn("system:test", false);
    assert.equal((await step("pms")).done, null);
    await turn("system:test", true);
    await turn(agentId, false);
    const pms = await step("pms");
    assert.equal(pms.done?.by_name, "Example Agent");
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
    // Completed on a phone, then closed on the web.
    const both = await startedOrder(home, asset);
    await push(phone, home, both, "complete");
    await call(sam, "POST", `/api/work-orders/${both}/close`, {
      from: "complete",
    });
    // Closed with a key, naming a phone's device.
    const device = await h.pool.query(
      `SELECT device_id FROM auth_session
       WHERE client = 'phone' AND person_id = $1`,
      [samId],
    );
    for (const as of [agentId, samId]) {
      const keyed = await completeOrder(home, asset);
      await withActor(h.pool, as, async (tx) => {
        await setAuditContext(tx, {
          source: "agent",
          device: {
            id: device.rows[0].device_id,
            changeId: randomUUID(),
            madeAt: new Date(),
          },
        });
        await updateRecord(tx, "work_order", keyed, { status: "closed" });
      });
    }
    assert.deepEqual(await step("close"), {
      done: null,
      counts: { work_orders: 6, complete: 0, closed: 6 },
    });

    const id = await completeOrder(home, asset);
    await push(phone, home, id, "close");
    const { code } = (
      await h.pool.query("SELECT code FROM work_order WHERE id = $1", [id])
    ).rows[0];
    const close = await step("close");
    assert.equal(close.done?.by_name, "Sam Sample");
    assert.equal(close.done?.record, code);
    assert.equal((await step("report")).counts.closed_this_week, 7);

    await call(sam, "POST", `/api/work-orders/${id}/reopen`, {
      from: "closed",
      reason: "Still leaking",
    });
    const reopened = await read();
    assert.deepEqual(stepOf(reopened, "close"), {
      done: close.done,
      counts: { work_orders: 7, complete: 0, closed: 6 },
    });
    assert.equal(stepOf(reopened, "report").counts.closed_this_week, 6);
  });

  it("takes a report as looked at when the first Admin opens it, not when Hum reads or prepares one", async () => {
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
    const sent = await report(ada, home);
    const runs = `/api/sites/${home}/report-runs`;
    const run = randomUUID();
    const source = { kind: "report", report_id: mine, view_id: null };
    await call(ada, "POST", runs, { id: run, source }, 202);
    while ((await call(ada, "GET", `${runs}/${run}`)).state === "running")
      await new Promise((resolve) => setTimeout(resolve, 10));
    // Ask Hum calls this too.
    await call(ada, "GET", `${runs}/${run}/opened`);
    const charts = definition.charts.map(({ id }) => id);
    await call(
      ada,
      "POST",
      `${runs}/${run}/exports`,
      {
        id: randomUUID(),
        format: "summary_csv",
        handoff: "download",
        charts,
      },
      202,
    );
    await call(
      ada,
      "PUT",
      `/api/sites/${home}/reports/${sent}/schedules/${randomUUID()}`,
      {
        cadence: { kind: "daily" },
        time: "07:30",
        recipient_ids: [h.admin],
        ai_summary: false,
        revision: 0,
      },
    );
    await call(
      ada,
      "PUT",
      `/api/sites/${home}/home-report-pins/${randomUUID()}`,
      { report_id: sent, chart_id: charts[0] },
    );
    await call(ada, "GET", `/api/sites/${home}/home-report-pins`);
    await call(ada, "GET", `/api/sites/${home}/report-library`);
    await call(
      agent,
      "PATCH",
      `/api/sites/${home}/report-library/${mine}`,
      { opened: true },
      403,
    );
    assert.equal((await step("report")).done, null);

    await open(ada, home, mine);
    const { done } = await step("report");
    assert.equal(done?.by_name, "Ada Admin");
    assert.equal(done?.record, `Work closed by week ${mine}`);
    await open(ada, home, mine);
    await open(ada, home, await report(ada, home));
    assert.deepEqual(
      await service.recordReportOpened(h.admin, install, home, { own: null }),
      { saved: true },
      "a later open is fine",
    );
    assert.deepEqual((await step("report")).done, done);

    await call(ada, "POST", `/api/sites/${home}/reports/${mine}/trash`, {
      revision: 1,
      choices: [],
    });
    // Nobody may read a trashed report, its owner included.
    const access = await h.pool.query(
      "SELECT hum_report_access($1, $2) AS access",
      [mine, h.admin],
    );
    assert.equal(access.rows[0].access, null);
    assert.deepEqual((await step("report")).done, NOTHING);
  });

  it("keeps every step done while the first site stands, and goes with it", async () => {
    const list = await read();
    assert.equal(firstWeekProgress(list.steps).finished, true);
    await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "site", home));
    assert.equal(await service.read(h.admin), null);
    assert.deepEqual(await service.hide(h.admin, install), {
      error: "not_found",
    });
    assert.deepEqual(await service.markCompletionSeen(h.admin, install), {
      error: "not_found",
    });
  });
});

describe("first week steps one thing alone does, each on a fresh install (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let ada: Headers;
  const call: Call = (...asked) => callOn(h, ...asked);
  let service: Service;
  let install: string;
  const read = () => listOf(service, h.admin);
  const step = async <S extends FirstWeekStep>(name: S) =>
    stepOf(await read(), name);

  beforeEach(async () => {
    h = await startSyncHarness();
    service = createFirstWeekService({ pool: h.appPool });
    install = (await listOf(service, h.admin)).install;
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
    assert.deepEqual((await step("report")).done, NOTHING);
  });

  it("records a report opened elsewhere only as the first Admin's own at the first site", async () => {
    const depot = (await h.createSite("Example Depot", [])).id;
    const second = await h.person("Second Admin", "Admin");
    const refused = { error: "not_found" };
    const opened = service.recordReportOpened;
    const own = { own: "backlog" } as const;
    assert.deepEqual(await opened(second, install, home, own), refused);
    assert.deepEqual(await opened(h.admin, install, depot, own), refused);
    assert.deepEqual(
      await opened(h.admin, install, home, randomUUID()),
      refused,
    );
    assert.equal((await step("report")).done, null);

    assert.deepEqual(await opened(h.admin, install, home, own), {
      saved: true,
    });
    const { done } = await step("report");
    assert.ok(done?.at);
    assert.deepEqual(
      [done.by_name, done.record, done.own_report],
      ["Ada Admin", null, "backlog"],
    );
    // A later one changes nothing.
    await opened(h.admin, install, home, { own: "overview" });
    assert.deepEqual((await step("report")).done, done);
  });
});

describe("the first week list Hum keeps (#1493)", () => {
  let h: SyncHarness;
  let home: string;
  let service: Service;
  let install: string;
  const refused = { error: "not_found" };
  const saved = { saved: true };
  const read = () => listOf(service, h.admin);
  const row = async () =>
    (await h.pool.query("SELECT * FROM first_week_list")).rows[0];
  const audited = async () =>
    (
      await h.pool.query(
        "SELECT count(*)::int AS n FROM audit_entry WHERE table_name = 'first_week_list'",
      )
    ).rows[0].n;
  /** Every step done, as a restored package brings it: no record behind it here. */
  const allDone = (...left: FirstWeekStep[]) =>
    Object.fromEntries(
      firstWeekSteps
        .filter((name) => !left.includes(name))
        .map((name) => [
          name,
          {
            at: "2026-12-21T09:00:00.000Z",
            by_name: "Sam Sample",
            record_id: name === "report" ? null : randomUUID(),
          },
        ]),
    );
  const write = (fields: Record<string, unknown>, actor = "system:test") =>
    withActor(h.pool, actor, async (tx) =>
      updateRecord(tx, "first_week_list", (await row()).id, fields),
    );
  const addAsset = async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "location", {
        site_id: home,
        name: "Pump room",
      });
      await createRecord(tx, "asset", {
        site_id: home,
        location_id: id,
        name: "Transfer pump",
      });
    });
  };

  beforeEach(async () => {
    h = await startSyncHarness();
    service = createFirstWeekService({ pool: h.appPool });
    install = (await listOf(service, h.admin)).install;
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
  });
  afterEach(() => h?.close());

  it("keeps skipping and hiding, and writes nothing for a repeat", async () => {
    for (const time of ["first", "again"]) {
      assert.deepEqual(
        await service.skip(h.admin, install, "labels"),
        saved,
        time,
      );
      assert.deepEqual(
        await service.skip(h.admin, install, "data"),
        saved,
        time,
      );
      assert.deepEqual(await service.hide(h.admin, install), saved, time);
      assert.equal(await audited(), 4, time);
    }
    await addAsset();
    const list = await read();
    assert.equal(list.hidden, true);
    // Skipped, then done by itself.
    const progress = firstWeekProgress(list.steps);
    assert.deepEqual(
      [progress.next, progress.done, progress.skipped],
      ["people", 1, 1],
    );

    for (const time of ["first", "again"]) {
      assert.deepEqual(
        await service.putBack(h.admin, install, "labels"),
        saved,
        time,
      );
      assert.deepEqual(await service.show(h.admin, install), saved, time);
    }
    assert.equal(await audited(), 7);
    // The person's own choices are theirs; noting a done step is Hum's.
    const { rows } = await h.pool.query(
      `SELECT DISTINCT created_by, source FROM audit_entry
       WHERE table_name = 'first_week_list' AND action = 'update'`,
    );
    assert.deepEqual(
      new Map(rows.map((e) => [e.created_by, e.source])),
      new Map([
        [h.admin, "person"],
        ["system:first-week", "hum"],
      ]),
    );
    const back = await read();
    assert.equal(back.hidden, false);
    assert.equal(firstWeekProgress(back.steps).next, "labels");
  });

  it("refuses everyone else every change, an agent acting for the first Admin included", async () => {
    const second = await h.person("Second Admin", "Admin");
    const ada = await signInTo(h, "ada@example.test", "web");
    const added = await callOn(
      h,
      ada,
      "POST",
      "/api/agents",
      {
        name: "Example Agent",
        acts_for_id: h.admin,
        sites: [{ site_id: home, roles: ["Planner"] }],
        company_role: null,
      },
      201,
    );
    await write({ done: allDone() });
    const before = await row();
    for (const who of [second, added.agent.id, randomUUID(), "system:test"]) {
      assert.equal(await service.read(who), null);
      for (const answer of [
        await service.skip(who, install, "data"),
        await service.putBack(who, install, "data"),
        await service.hide(who, install),
        await service.show(who, install),
        await service.markCompletionSeen(who, install),
        await service.recordReportOpened(who, install, home, { own: null }),
      ])
        assert.deepEqual(answer, refused);
    }
    assert.deepEqual(await row(), before);
    // The row itself refuses them too.
    await assert.rejects(write({ hidden: true }, second), /not_owner/);
  });

  it("goes with the first Admin's access and comes back as they left it, passing to nobody", async () => {
    const second = await h.person("Second Admin", "Admin");
    const other = await signInTo(h, "second.admin@example.test", "web");
    await service.skip(h.admin, install, "labels");
    await callOn(h, other, "POST", `/api/people/${h.admin}/end-access`, {});
    assert.equal(await service.read(h.admin), null);
    assert.equal(await service.read(second), null);
    for (const answer of [
      await service.hide(h.admin, install),
      await service.skip(h.admin, install, "data"),
      await service.markCompletionSeen(h.admin, install),
      await service.recordReportOpened(h.admin, install, home, { own: null }),
    ])
      assert.deepEqual(answer, refused);
    await callOn(h, other, "POST", `/api/people/${h.admin}/restore`, {});
    const list = await read();
    assert.equal(list.hidden, false);
    assert.equal(firstWeekProgress(list.steps).skipped, 1);
  });

  it("refuses a change that waited while the first Admin's access ended", async () => {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('hum.actor', $1, true)", [
        "system:test",
      ]);
      await client.query(
        "UPDATE person SET access_ended_at = now(), access_ended_by = id::text WHERE id = $1",
        [h.admin],
      );
      const hiding = service.hide(h.admin, install);
      const until = Date.now() + 5000;
      for (;;) {
        assert.ok(Date.now() < until, "the change waits for the person");
        const waiting = await h.pool.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (waiting.rowCount) break;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await client.query("COMMIT");
      assert.deepEqual(await hiding, refused);
    } finally {
      client.release();
    }
    assert.equal((await row()).hidden, false);
  });

  it("keeps one first real one when several readers find it at once", async () => {
    await addAsset();
    const lists = await Promise.all(Array.from({ length: 6 }, () => read()));
    const [first] = lists;
    assert.ok(first && stepOf(first, "data").done?.at);
    for (const list of lists) assert.deepEqual(list, first);
    assert.equal(await audited(), 2);
    await addAsset();
    assert.deepEqual(
      stepOf(await read(), "data").done,
      stepOf(first, "data").done,
    );
    const { done } = await row();
    await assert.rejects(write({ done: {} }), /done_kept/);
    await assert.rejects(
      write({ done: { data: { ...done.data, by_name: "Someone Else" } } }),
      /done_kept/,
    );
  });

  it("reads five steps when one fails, says which, and never finishes on it", async () => {
    await write({ done: allDone() });
    const failed: string[] = [];
    service = createFirstWeekService({
      pool: h.appPool,
      onStepError: (step, err) => failed.push(`${step}: ${err}`),
    });
    const role = (await h.appPool.query("SELECT current_user AS name")).rows[0]
      .name;
    await h.pool.query(`REVOKE SELECT ON label_print FROM ${role}`);
    try {
      const list = await read();
      assert.deepEqual(
        list.steps.map(({ step, known }) => [step, known]),
        firstWeekSteps.map((step) => [step, step !== "labels"]),
      );
      assert.equal(failed.length, 1);
      assert.match(failed[0] ?? "", /^labels: .*permission denied/);
      const progress = firstWeekProgress(list.steps);
      assert.deepEqual([progress.done, progress.finished], [null, false]);
      assert.deepEqual(await service.markCompletionSeen(h.admin, install), {
        error: "not_finished",
      });
    } finally {
      await h.pool.query(`GRANT SELECT ON label_print TO ${role}`);
    }
    assert.deepEqual(await service.markCompletionSeen(h.admin, install), saved);
  });

  it("tells nobody: no event, notification or mail for a found step, a skip, a hide or the finish", async () => {
    await addAsset();
    await write({ done: allDone("data") });
    const told = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*)::int FROM hum_event) AS events,
             (SELECT count(*)::int FROM notification) AS notices,
             (SELECT count(*)::int FROM mail_queue) AS mail`,
        )
      ).rows[0];
    const before = await told();
    assert.ok(stepOf(await read(), "data").done?.at, "found now");
    for (const change of [
      service.skip(h.admin, install, "labels"),
      service.putBack(h.admin, install, "labels"),
      service.hide(h.admin, install),
      service.show(h.admin, install),
      service.markCompletionSeen(h.admin, install),
      service.recordReportOpened(h.admin, install, home, { own: null }),
    ])
      assert.deepEqual(await change, saved);
    assert.deepEqual(await told(), before);
  });

  it("marks the finished list as seen once, and only when all six are done", async () => {
    const unfinished = { error: "not_finished" };
    assert.deepEqual(
      await service.markCompletionSeen(h.admin, install),
      unfinished,
    );
    for (const step of firstWeekSteps)
      await service.skip(h.admin, install, step);
    assert.deepEqual(
      await service.markCompletionSeen(h.admin, install),
      unfinished,
    );
    await write({ done: allDone("close") });
    assert.deepEqual(
      await service.markCompletionSeen(h.admin, install),
      unfinished,
    );
    await write({
      done: {
        ...(await row()).done,
        ...allDone("data", "labels", "people", "pms", "report"),
      },
    });
    for (const time of ["first", "again"])
      assert.deepEqual(
        await service.markCompletionSeen(h.admin, install),
        saved,
        time,
      );
    assert.equal((await read()).completion_seen, true);
    await assert.rejects(
      write({ completion_seen: false }, h.admin),
      /done_kept/,
    );
  });

  it("shows a restored list as it stood, with no record or sign-in behind it", async () => {
    await write({ done: allDone("people", "report") });
    await write({ skipped: ["people"], hidden: true }, h.admin);
    const list = await read();
    assert.equal(list.hidden, true);
    const progress = firstWeekProgress(list.steps);
    assert.deepEqual(
      [progress.done, progress.skipped, progress.next],
      [4, 1, "report"],
    );
    assert.deepEqual(stepOf(list, "close").done, NOTHING);
  });

  it("goes back in from a backup, which PostgreSQL restores with an empty search path", async () => {
    await write({ done: allDone() });
    await write({ skipped: ["people"], completion_seen: true }, h.admin);
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('search_path', '', true)");
      await client.query(
        "CREATE TABLE public.restored (LIKE public.first_week_list INCLUDING CONSTRAINTS)",
      );
      const { rowCount } = await client.query(
        "INSERT INTO public.restored SELECT * FROM public.first_week_list",
      );
      assert.equal(rowCount, 1);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("tells an export what nobody has read, even while the first Admin has no access, and writes nothing", async () => {
    await addAsset();
    await withActor(h.pool, "system:test", (tx) =>
      updateRecord(tx, "person", h.admin, {
        access_ended_at: new Date(),
        access_ended_by: h.admin,
      }),
    );
    const was = await row();
    const trail = await audited();
    const lists = await byNow(h.appPool);
    assert.deepEqual(Object.keys(lists), [was.id]);
    assert.deepEqual(Object.keys(lists[was.id] ?? {}), ["data"]);
    assert.deepEqual([await row(), await audited()], [was, trail]);
  });

  it("can't hold an unknown step, a half first one, or another organisation's site or person", async () => {
    const first = allDone().data;
    for (const [fields, why] of [
      [{ skipped: ["tour"] }, /first_week_list_skipped/],
      [{ skipped: ["data", "data"] }, /first_week_list_skipped/],
      [{ done: { tour: first } }, /first_week_list_done/],
      [{ done: { data: { at: first?.at } } }, /first_week_list_done/],
      [{ done: { data: { ...first, at: "today" } } }, /first_week_list_done/],
      [
        { done: { data: { ...first, record_id: null } } },
        /first_week_list_done/,
      ],
      // Only a report of Hum's own has a key, and only one Hum knows.
      [
        { done: { data: { ...first, own_report: "backlog" } } },
        /first_week_list_done/,
      ],
      ...[
        { record_id: randomUUID(), own_report: "backlog" },
        { own_report: "Costs at Example Foods" },
        { own_report: null },
      ].map(
        (wrong) =>
          [
            { done: { report: { ...allDone().report, ...wrong } } },
            /first_week_list_done/,
          ] as const,
      ),
      [{ completion_seen: true }, /first_week_list_seen_when_done/],
      [{ person_id: randomUUID() }, /first_week_list_scope_kept/],
    ] as const)
      await assert.rejects(write(fields, h.admin), why);
    const { organisation_id } = await row();
    await withActor(h.pool, h.admin, async (tx) => {
      const other = await createRecord(tx, "organisation", {
        name: "Example Materials",
      });
      for (const [organisation, why] of [
        [other.id, /not_in_organisation/],
        [organisation_id, /first_week_list_once/],
      ] as const) {
        await tx.client.query("SAVEPOINT made");
        await assert.rejects(
          createRecord(tx, "first_week_list", {
            organisation_id: organisation,
            site_id: home,
            person_id: h.admin,
          }),
          why,
        );
        await tx.client.query("ROLLBACK TO made");
      }
    });
  });
});

describe("the first week list after a restore (#1493, #1487)", () => {
  let h: SyncHarness;
  let home: string;
  const rotate = () =>
    h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  const row = async () =>
    (await h.pool.query("SELECT * FROM first_week_list")).rows[0];
  const addAsset = (name: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "location", {
        site_id: home,
        name: `${name} room`,
      });
      await createRecord(tx, "asset", {
        site_id: home,
        location_id: id,
        name,
      });
    });

  beforeEach(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
  });
  afterEach(() => h?.close());

  it("marks its Hum the same until the sync identity is rotated", async () => {
    const installNow = async () => {
      // As after a restart: nothing kept in memory, on new connections.
      const pool = new pg.Pool(h.appPool.options);
      try {
        return (await listOf(createFirstWeekService({ pool }), h.admin))
          .install;
      } finally {
        await pool.end();
      }
    };
    const install = await installNow();
    assert.equal(await installNow(), install, "a restart");

    await h.pool.query("UPDATE sync_epoch SET base_seq = base_seq + 1");
    assert.equal(await installNow(), install, "base_seq alone");
    await h.pool.query("UPDATE sync_epoch SET id = id");
    assert.equal(await installNow(), install, "the same identity again");

    await addAsset("Transfer pump");
    assert.equal(await installNow(), install, "new records");

    await h.person("Second Admin", "Admin");
    const other = await signInTo(h, "second.admin@example.test", "web");
    const end = `/api/people/${h.admin}/end-access`;
    await callOn(h, other, "POST", end, {});
    await callOn(h, other, "POST", `/api/people/${h.admin}/restore`, {});
    assert.equal(await installNow(), install, "access lost and regained");

    const pull = (cursors: object, status: number) =>
      callOn(h, other, "POST", "/api/sync/pull", { cursors }, status);
    const { pages } = await pull({}, 200);
    const page = pages.find((each: Answer) => each.site_id === home);
    const stale = page.cursor.replace(/^[^:]+/, randomUUID());
    const refused = await pull({ [home]: stale }, 400);
    assert.equal(refused.error, "cursor_refused");
    await pull({}, 200);
    assert.equal(await installNow(), install, "a site pulled from the start");

    await rotate();
    const rotated = await installNow();
    assert.notEqual(rotated, install);
    assert.equal(await installNow(), rotated);
  });

  it("never says, keeps or audits the identity its mark comes from", async (t) => {
    const logged: unknown[] = [];
    for (const level of ["error", "warn", "log", "info"] as const)
      t.mock.method(console, level, (...said: unknown[]) => logged.push(said));
    const service = createFirstWeekService({ pool: h.appPool });
    await addAsset("Transfer pump");
    const list = await listOf(service, h.admin);
    await service.skip(h.admin, list.install, "labels");
    await service.skip(h.admin, "0".repeat(64), "labels");
    const { rows } = await h.pool.query("SELECT id::text FROM sync_epoch");
    const { rows: audited } = await h.pool.query(
      "SELECT * FROM audit_entry WHERE table_name = 'first_week_list'",
    );
    assert.ok(audited.length > 1);
    // Phones keep this mark with what they queue, so it can't change by accident.
    assert.equal(
      list.install,
      createHmac("sha256", rows[0].id)
        .update("first-week-install:v1")
        .digest("hex"),
    );
    const kept = JSON.stringify([list, await row(), audited, logged]);
    assert.ok(!kept.includes(rows[0].id));
    const notList = JSON.stringify([await row(), audited, logged]);
    assert.ok(!notList.includes(list.install));
  });

  it("reads one moment, and keeps nothing it found once Hum was restored meanwhile", async () => {
    await addAsset("Transfer pump");
    const { install } = await listOf(
      createFirstWeekService({ pool: h.appPool }),
      h.admin,
    );
    await h.pool.query("ALTER TABLE first_week_list DISABLE TRIGGER USER");
    await h.pool.query("UPDATE first_week_list SET done = '{}'");
    await h.pool.query("ALTER TABLE first_week_list ENABLE TRIGGER USER");

    let steps = 0;
    const between = async () => {
      await addAsset("Dosing pump");
      await withActor(h.pool, h.admin, async (tx) =>
        updateRecord(tx, "first_week_list", (await row()).id, {
          skipped: ["labels"],
          hidden: true,
        }),
      );
      await rotate();
    };
    const pool = Object.create(h.appPool, {
      connect: {
        value: async () => {
          const client = await h.appPool.connect();
          return new Proxy(client, {
            get(target, key) {
              const value = Reflect.get(target, key);
              if (key !== "query")
                return typeof value === "function" ? value.bind(target) : value;
              return async (sql: string, ...values: [unknown[]?]) => {
                if (sql === "SAVEPOINT step" && ++steps === 2) await between();
                return target.query(sql, ...values);
              };
            },
          });
        },
      },
    });
    const list = await listOf(createFirstWeekService({ pool }), h.admin);
    assert.equal(steps, 6);
    assert.equal(list.install, install);
    assert.equal(list.hidden, false);
    assert.equal(firstWeekProgress(list.steps).skipped, 0);
    assert.ok(stepOf(list, "data").done?.at);
    assert.equal(stepOf(list, "labels").counts.assets, 1);
    assert.deepEqual((await row()).done, {});

    const after = await listOf(
      createFirstWeekService({ pool: h.appPool }),
      h.admin,
    );
    assert.notEqual(after.install, install);
    assert.equal(after.hidden, true);
    assert.equal(stepOf(after, "labels").counts.assets, 2);
    assert.deepEqual(Object.keys((await row()).done), ["data"]);
  });

  it("doesn't take a new membership for part of an old invitation whose transaction ID it got", async () => {
    const service = createFirstWeekService({ pool: h.appPool });
    const people = async () => stepOf(await listOf(service, h.admin), "people");
    const depot = (await h.createSite("Example Depot", [])).id;
    const ada = await signInTo(h, "ada@example.test", "web");
    const invite = async (name: string, site_id: string) => {
      const made = await callOn(
        h,
        ada,
        "POST",
        "/api/people",
        {
          name,
          email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
          sites: [{ site_id, roles: ["Technician"] }],
          company_role: null,
        },
        201,
      );
      return made.person.id as string;
    };
    const person = await invite("Depot Person", depot);
    await rotate();
    await callOn(h, ada, "PATCH", `/api/people/${person}/roles`, {
      scope: "site",
      site_id: home,
      from: [],
      roles: ["Technician"],
    });
    // The restored server's next transaction happened to get the old one's ID.
    const loader = await h.pool.connect();
    try {
      await loader.query("BEGIN");
      await loader.query("SET LOCAL session_replication_role = replica");
      const { rowCount } = await loader.query(
        `UPDATE audit_entry m SET sync_txid = l.sync_txid FROM audit_entry l
         WHERE m.table_name = 'site_member' AND m.site_id = $1
           AND m.after_value ->> 'person_id' = $2
           AND l.table_name = 'login' AND l.after_value ->> 'person_id' = $2`,
        [home, person],
      );
      assert.equal(rowCount, 1);
      await loader.query("COMMIT");
    } finally {
      loader.release();
    }
    assert.deepEqual(await people(), {
      done: null,
      counts: { others: 1, invited: 0, joined: 0 },
    });

    await invite("Home Person", home);
    const invited = await people();
    assert.ok(invited.done?.at);
    assert.deepEqual(invited.counts, { others: 2, invited: 1, joined: 0 });
  });
});

describe("the first week list and finished imports (#1493, #1471)", () => {
  let h: SyncHarness;
  let home: string;
  let ada: Headers;
  let service: Service;
  const data = async () => stepOf(await listOf(service, h.admin), "data");
  const FILE = "sample-plant-register.csv";
  const csv = (kind: "asset" | "location", text: string) => ({
    file_name: FILE,
    file: Buffer.from(text).toString("base64"),
    mapping: {
      kind,
      columns: [null, "name", ...(kind === "asset" ? ["location"] : [])],
      identify: 0,
    },
  });
  const places = csv("location", "ID,Name\nL1,Pump room\n");
  const pumps = csv(
    "asset",
    "ID,Name,Location\nA1,Transfer pump,Pump room\nA2,Dosing pump,Pump room\n",
  );
  const preview = (send: object, site = home) =>
    callOn(h, ada, "POST", `/api/sites/${site}/imports/preview`, send);
  async function bringIn(send: object, site = home, id = randomUUID()) {
    const { digest } = await preview(send, site);
    const body = { ...send, id, digest };
    await callOn(h, ada, "POST", `/api/sites/${site}/imports`, body, 201);
    return body;
  }
  const byHand = () =>
    withActor(h.pool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: home,
        name: "Boiler room",
      });
      const { id } = await createRecord(tx, "asset", {
        site_id: home,
        location_id: place.id,
        name: "Feed pump",
      });
      return id;
    });
  const kept = async () =>
    (await h.pool.query("SELECT done -> 'data' AS data FROM first_week_list"))
      .rows[0].data;

  beforeEach(async () => {
    h = await startSyncHarness();
    service = createFirstWeekService({ pool: h.appPool });
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    ada = await signInTo(h, "ada@example.test", "web");
  });
  afterEach(() => h?.close());

  it("doesn't count a preview, a refused import or one at another site", async () => {
    const { digest } = await preview(places);
    const nothing = {
      done: null,
      counts: { assets: 0, parts: 0, imports: 0 },
    };
    assert.deepEqual(await data(), nothing);

    const imports = `/api/sites/${home}/imports`;
    const wrong = { ...places, id: randomUUID(), digest: "0".repeat(64) };
    await callOn(h, ada, "POST", imports, wrong, 409);
    const unread = { ...places, file: "", id: randomUUID(), digest };
    await callOn(h, ada, "POST", imports, unread, 422);
    assert.deepEqual(await data(), nothing);

    const depot = await h.createSite("Example Depot", []);
    await bringIn(places, depot.id);
    await bringIn(pumps, depot.id);
    assert.deepEqual(await data(), nothing);
  });

  it("takes data as in with an import of locations only, once however often it is sent", async () => {
    const sent = await bringIn(places);
    const first = await data();
    assert.ok(first.done?.at);
    assert.deepEqual(
      [first.done.by_name, first.done.record],
      ["Ada Admin", null],
    );
    assert.deepEqual(first.counts, {
      assets: 0,
      parts: 0,
      imports: 1,
      imported: {
        assets: 0,
        locations: 1,
        first_at: first.done.at,
        last_at: first.done.at,
      },
    });
    assert.equal((await kept()).record_id, sent.id);
    await callOn(h, ada, "POST", `/api/sites/${home}/imports`, sent, 201);
    assert.deepEqual(await data(), first);
    // Sending the same file again brings in nothing new, and is refused.
    const { digest } = await preview(places);
    await callOn(
      h,
      ada,
      "POST",
      `/api/sites/${home}/imports`,
      { ...places, id: randomUUID(), digest },
      409,
    );
    assert.deepEqual(await data(), first);
    assert.equal(
      JSON.stringify([await service.read(h.admin), await kept()]).includes(
        FILE,
      ),
      false,
      "the file's name stays out",
    );
  });

  it("keeps an asset import as the first, not an asset added by hand after it", async () => {
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: home, name: "Pump room" }),
    );
    const { id } = await bringIn(pumps);
    await byHand();
    const { done, counts } = await data();
    assert.equal(done?.by_name, "Ada Admin");
    const { imported, ...there } = counts;
    assert.deepEqual(there, { assets: 3, parts: 0, imports: 1 });
    // Two of the three came in; the third was made by hand.
    assert.deepEqual(imported, {
      assets: 2,
      locations: 0,
      first_at: done.at,
      last_at: done.at,
    });
    assert.equal((await kept()).record_id, id);
  });

  it("keeps an asset added by hand as the first, not an import after it", async () => {
    const asset = await byHand();
    await bringIn(places);
    await bringIn(pumps);
    const { done, counts } = await data();
    assert.ok(done?.at);
    const { imported, ...there } = counts;
    assert.deepEqual(there, { assets: 3, parts: 0, imports: 2 });
    assert.deepEqual([imported?.assets, imported?.locations], [2, 1]);
    const { rows } = await h.pool.query<{ created_at: Date }>(
      "SELECT created_at FROM import_batch ORDER BY number",
    );
    assert.deepEqual(
      [imported?.first_at, imported?.last_at],
      rows.map(({ created_at }) => created_at.toISOString()),
    );
    assert.equal((await kept()).record_id, asset);
  });

  it("counts a record once, by the import that made it, while it is still there", async () => {
    await bringIn(places);
    // The next file has the Pump room again, and one place Hum doesn't know.
    await bringIn(csv("location", "ID,Name\nL1,Pump room\nL2,Packing hall\n"));
    await bringIn(pumps);
    const imported = async () => {
      const { counts } = await data();
      return [counts.imported?.assets, counts.imported?.locations];
    };
    assert.deepEqual(await imported(), [2, 2]);
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM asset WHERE name = 'Dosing pump'",
    );
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "asset", rows[0]?.id as string),
    );
    assert.deepEqual(await imported(), [1, 2]);
  });

  it("says nothing came in once everything an import made is removed", async () => {
    await bringIn(places);
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM location WHERE name = 'Pump room'",
    );
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "location", rows[0]?.id as string),
    );
    const { done, counts } = await data();
    assert.ok(done);
    assert.deepEqual(counts, { assets: 0, parts: 0, imports: 1 });
  });

  it("leaves the other steps as they are when what came in can't be read", async () => {
    await bringIn(places);
    await h.pool.query("ALTER TABLE import_batch_row RENAME TO moved_away");
    const failed: FirstWeekStep[] = [];
    const quiet = createFirstWeekService({
      pool: h.appPool,
      onStepError: (step) => failed.push(step),
    });
    const { steps } = await listOf(quiet, h.admin);
    assert.deepEqual(failed, ["data"]);
    assert.deepEqual(
      steps.map(({ known }) => known),
      [false, true, true, true, true, true],
    );
  });
});

describe("first run and the first week list (#1493)", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  const setup = (client: "web" | "phone", name = "Ada Admin") =>
    createAuthService({ pool: db.appPool }).setup({
      organisation: { name: "Example Foods Ltd", units: "metric" },
      admin: { name, email: "ada@example.test", password: PASSWORD },
      site: {
        name: "Home Plant",
        code: "HOME",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      },
      client,
      device_id: randomUUID(),
    });
  const lists = async () =>
    (
      await db.pool.query(
        `SELECT l.person_id, l.site_id, l.skipped, l.hidden, l.completion_seen, l.done
         FROM first_week_list l`,
      )
    ).rows;

  beforeEach(async () => {
    db = await freshDatabase();
  });
  afterEach(() => db?.close());

  for (const client of ["web", "phone"] as const)
    it(`writes one new list from the ${client}, for its site and Admin`, async () => {
      const made = await setup(client);
      assert.ok(made.ok);
      assert.deepEqual(await lists(), [
        {
          person_id: made.view.person.id,
          site_id: made.view.sites[0]?.id,
          skipped: [],
          hidden: false,
          completion_seen: false,
          done: {},
        },
      ]);
    });

  it("leaves no list when first run fails, and one when it is run again", async () => {
    await assert.rejects(setup("tablet" as "phone"), /client/);
    assert.deepEqual(await lists(), []);
    assert.ok((await setup("phone")).ok);
    assert.equal((await lists()).length, 1);
  });

  it("writes one list for the winner of two first runs", async () => {
    const made = await Promise.all([
      setup("web", "Ada Admin"),
      setup("phone", "Bo Example"),
    ]);
    const [winner, ...others] = made.filter((each) => each.ok);
    assert.ok(winner?.ok);
    assert.equal(others.length, 0);
    assert.deepEqual(
      (await lists()).map(({ person_id }) => person_id),
      [winner.view.person.id],
    );
  });

  it("shows an organisation set up before this no list, whatever happens in it", async () => {
    const admin = randomUUID();
    const site = await withActor(db.pool, admin, async (tx) => {
      const { id: organisation_id } = await createRecord(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      await createRecord(tx, "person", {
        id: admin,
        organisation_id,
        name: "Ada Admin",
        company_role: "Admin",
      });
      const { id } = await createRecord(tx, "site", {
        organisation_id,
        name: "Home Plant",
        code: "HOME",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
      return id;
    });
    const service = createFirstWeekService({ pool: db.appPool });
    assert.equal(await service.read(admin), null);
    const install = "0".repeat(64);
    for (const answer of [
      await service.skip(admin, install, "data"),
      await service.markCompletionSeen(admin, install),
      await service.recordReportOpened(admin, install, site, { own: null }),
    ])
      assert.deepEqual(answer, { error: "not_found" });
    assert.deepEqual(await byNow(db.appPool), {});
    assert.equal((await setup("web")).ok, false);
    assert.deepEqual(await lists(), []);
  });
});
