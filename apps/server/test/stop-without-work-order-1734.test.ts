import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, withActor } from "@hum/db";
import {
  isReportReliabilityChart,
  newReportChart,
  parseReportExport,
  parseReportRun,
  type Role,
} from "@hum/session";
import { projectReliabilityReading } from "@hum/session/report-reliability";
import type { Json } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";
import {
  type Device,
  noCloseOutRequired,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

const MINUTE = 60_000;
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * MINUTE).toISOString();

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Answer; text: string }> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let parsed: Answer = {};
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, body: parsed, text };
}

const STAFF = {
  viewer: "Viewer",
  tech: "Technician",
  other: "Technician",
  planner: "Planner",
  supervisor: "Supervisor",
  requester: "Requester",
} as const satisfies Record<string, Role>;
type Who = keyof typeof STAFF | "admin";

const orderFields = (asset_id: string) => ({
  asset_id,
  location_id: null,
  title: `Clear jam ${randomUUID().slice(0, 6)}`,
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 1,
  urgency: "normal",
});

/** One plant with a case packer, its work orders and one person of each role. */
async function plant() {
  const site = await h.createSite(
    `Dallas Plant ${randomUUID().slice(0, 6)}`,
    [],
    ["Viewer"],
    "UTC",
  );
  await noCloseOutRequired(h.pool, site.id);
  const people = {} as Record<Who, { id: string; token: string }>;
  people.admin = { id: h.admin, token: (await h.signIn(h.admin)).token };
  for (const [who, role] of Object.entries(STAFF)) {
    const id = await h.person(`${who} ${randomUUID()}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as Who] = { id, token: (await h.signIn(id)).token };
  }
  const { packer, filler } = await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const machine = (name: string) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        name,
        location_id: line.id,
      });
    return {
      packer: await machine("Case Packer CP-04"),
      filler: await machine("Filler F-02"),
    };
  });
  const as = (
    who: Who,
    method: string,
    path: string,
    body?: unknown,
  ): ReturnType<typeof call> => call(people[who].token, method, path, body);
  const grant = async (who: Who, on = true) => {
    const role = STAFF[who as keyof typeof STAFF];
    const res = await as(
      "admin",
      "PATCH",
      `/api/people/${people[who].id}/roles`,
      {
        scope: "site",
        site_id: site.id,
        from: [role],
        roles: [role],
        may_record_stops: on,
      },
    );
    return res;
  };
  const order = async (lead: Who | null = null, asset = packer.id) => {
    const made = await as(
      "planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      orderFields(asset),
    );
    assert.equal(made.status, 201, made.text);
    const id = made.body.work_order.id as string;
    if (lead) {
      const set = await as("planner", "PATCH", `/api/work-orders/${id}`, {
        lead_id: people[lead].id,
      });
      assert.equal(set.status, 200, set.text);
    }
    return id;
  };
  const stop = (over: Record<string, Json> = {}) => ({
    id: randomUUID(),
    asset_id: packer.id,
    work_order_id: null,
    stopped_at: ago(30),
    restarted_at: null,
    planned: "unknown",
    start_uncertain: false,
    ...over,
  });
  const record = (who: Who, body: ReturnType<typeof stop>) =>
    as(who, "POST", `/api/sites/${site.id}/asset-downtime`, body);
  const command = (who: Who, id: string, body: object) =>
    as(who, "POST", `/api/asset-downtime/${id}/command`, body);
  const stops = async (asset = packer.id) =>
    (
      await h.pool.query<Answer>(
        "SELECT * FROM asset_downtime WHERE asset_id = $1 ORDER BY stopped_at",
        [asset],
      )
    ).rows;
  const orders = async () =>
    Number(
      (
        await h.pool.query<{ n: string }>(
          "SELECT count(*) AS n FROM work_order WHERE site_id = $1",
          [site.id],
        )
      ).rows[0]?.n,
    );
  return {
    site,
    people,
    packer,
    filler,
    as,
    grant,
    order,
    stop,
    record,
    command,
    stops,
    orders,
    device: (who: Who) => h.device(people[who].id, `phone-${randomUUID()}`),
  };
}
type Plant = Awaited<ReturnType<typeof plant>>;

const queue = (
  p: Plant,
  store: DeviceStore,
  over: Record<string, Json> = {},
): string => {
  const { id: _, ...fields } = p.stop(over);
  return store.create("asset_downtime", p.site.id, fields).record_id;
};
const restartOn = (
  p: Plant,
  store: DeviceStore,
  id: string,
  restarted_at: string,
) =>
  store.command(
    "asset_downtime",
    id,
    { kind: "downtime_restart", restarted_at },
    p.site.id,
  );
const sync = (device: Device) => device.engine.syncUntilDrained();

/** An undone work order: today's only one a person at the site can't open. */
async function hide(order: string) {
  await h.pool.query("ALTER TABLE work_order DISABLE TRIGGER USER");
  await h.pool.query("UPDATE work_order SET undone_at = now() WHERE id = $1", [
    order,
  ]);
  await h.pool.query("ALTER TABLE work_order ENABLE TRIGGER USER");
}

describe("who may record a stop without a work order", () => {
  it("nobody, until an Admin gives it to them at that site", async () => {
    const p = await plant();
    for (const who of ["viewer", "tech", "planner", "supervisor"] as const)
      assert.deepEqual(
        [(await p.record(who, p.stop())).status, who],
        [403, who],
      );
    assert.deepEqual(await p.stops(), []);
    for (const who of ["viewer", "supervisor", "planner"] as const) {
      const denied = await p.as(
        who,
        "PATCH",
        `/api/people/${p.people.viewer.id}/roles`,
        {
          scope: "site",
          site_id: p.site.id,
          from: ["Viewer"],
          roles: ["Viewer"],
          may_record_stops: true,
        },
      );
      assert.equal(denied.status, 403, who);
    }
  });

  it("lets a Viewer record and restart, and do nothing more", async () => {
    const p = await plant();
    const order = await p.order();
    assert.equal((await p.grant("viewer")).status, 200);
    const before = await p.orders();
    const stop = p.stop({ planned: "planned", start_uncertain: true });
    const made = await p.record("viewer", stop);
    assert.equal(made.status, 200, made.text);
    assert.equal(made.body.downtime.work_order_id, null);
    assert.equal(made.body.downtime.planned, "planned");
    assert.equal(made.body.downtime.start_uncertain, true);
    const restarted = await p.command("viewer", stop.id, {
      kind: "downtime_restart",
      restarted_at: ago(10),
    });
    assert.equal(restarted.status, 200, restarted.text);
    const { version } = restarted.body.downtime;
    for (const refused of [
      { kind: "downtime_link", work_order_id: order },
      { kind: "downtime_unlink", reason: "Wrong job", from_version: version },
      {
        kind: "downtime_correct",
        from_version: version,
        stopped_at: ago(40),
        restarted_at: ago(5),
        reason: "Wrong time",
      },
    ])
      assert.equal(
        (await p.command("viewer", stop.id, refused)).status,
        403,
        refused.kind,
      );
    const jobbed = await p.record("viewer", p.stop({ work_order_id: order }));
    assert.equal(jobbed.status, 403, jobbed.text);
    const newOrder = await p.as(
      "viewer",
      "POST",
      `/api/sites/${p.site.id}/work-orders`,
      orderFields(p.packer.id),
    );
    assert.equal(newOrder.status, 403);
    assert.equal(await p.orders(), before);
    assert.equal((await p.stops()).length, 1);
  });

  it("does nothing for a Requester or a guest, even with the grant stored", async () => {
    const p = await plant();
    assert.equal((await p.grant("requester")).status, 400);
    await h.pool.query(
      "ALTER TABLE site_member DISABLE TRIGGER USER; UPDATE site_member SET may_record_stops = true; ALTER TABLE site_member ENABLE TRIGGER USER",
    );
    const asked = await p.record("requester", p.stop());
    assert.ok([403, 404].includes(asked.status), asked.text);
    const phone = await p.device("requester");
    const { id: _, ...fields } = p.stop();
    const pushed = await phone.transport.push({
      changes: [
        {
          change_id: randomUUID(),
          op: "create",
          table: "asset_downtime",
          record_id: randomUUID(),
          site_id: p.site.id,
          made_at: ago(1),
          made_offline: true,
          base: {},
          fields,
        },
      ],
    });
    assert.equal(pushed.receipts[0]?.outcome, "refused");

    const invited = await p.as(
      "planner",
      "POST",
      `/api/sites/${p.site.id}/guests`,
      {
        name: "Kai Brandt",
        email: `kai.${randomUUID().slice(0, 6)}@example.test`,
        ends_on: "2099-12-31",
      },
    );
    assert.equal(invited.status, 201, invited.text);
    const link = await call(
      "",
      "POST",
      `/api/links/${invited.body.link.token}`,
      {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      },
    );
    assert.ok(link.body.token, link.text);
    await h.pool.query("ALTER TABLE site_member DISABLE TRIGGER USER");
    await h.pool.query(
      `INSERT INTO site_member (site_id, person_id, roles, may_record_stops)
       VALUES ($1, $2, '{}', true)`,
      [p.site.id, invited.body.guest.id],
    );
    await h.pool.query("ALTER TABLE site_member ENABLE TRIGGER USER");
    const guest = await call(
      link.body.token,
      "POST",
      `/api/sites/${p.site.id}/asset-downtime`,
      p.stop(),
    );
    assert.ok([403, 404].includes(guest.status), guest.text);
    assert.deepEqual(await p.stops(), []);
  });

  it("holds at its own site only, and goes with the role that carried it", async () => {
    const here = await plant();
    const there = await plant();
    await here.grant("viewer");
    const wrong = await call(
      here.people.viewer.token,
      "POST",
      `/api/sites/${there.site.id}/asset-downtime`,
      there.stop(),
    );
    assert.ok([403, 404].includes(wrong.status), wrong.text);
    const crossed = await here.record(
      "viewer",
      here.stop({ asset_id: there.packer.id }),
    );
    assert.equal(crossed.status, 404);
    assert.deepEqual(await there.stops(), []);
    const view = await here.as("viewer", "GET", "/api/session");
    assert.equal(
      view.body.sites.find((s: Answer) => s.id === here.site.id)
        .may_record_stops,
      true,
    );
    // Roles saved without the field keep the grant; turned off, it's gone.
    const path = `/api/people/${here.people.viewer.id}/roles`;
    const kept = {
      scope: "site",
      site_id: here.site.id,
      from: ["Viewer"],
      roles: ["Storekeeper"],
    };
    assert.equal((await here.as("admin", "PATCH", path, kept)).status, 200);
    assert.equal((await here.record("viewer", here.stop())).status, 200);
    const off = await here.as("admin", "PATCH", path, {
      scope: "site",
      site_id: here.site.id,
      from: ["Storekeeper"],
      roles: ["Storekeeper"],
      may_record_stops: false,
    });
    assert.equal(off.status, 200, off.text);
    assert.equal(
      (
        await here.record(
          "viewer",
          here.stop({ stopped_at: ago(90), restarted_at: ago(80) }),
        )
      ).status,
      403,
    );
  });

  it("leaves the assigned technician's path as it was", async () => {
    const p = await plant();
    const order = await p.order("tech");
    const {
      planned: _p,
      start_uncertain: _s,
      ...old
    } = p.stop({
      work_order_id: order,
    });
    const made = await p.record("tech", old as never);
    assert.equal(made.status, 200, made.text);
    assert.equal(made.body.downtime.planned, "unknown");
    assert.equal(
      (await p.record("other", p.stop({ work_order_id: order }))).status,
      403,
    );
    const ended = await p.command("tech", old.id, {
      kind: "downtime_restart",
      restarted_at: ago(5),
    });
    assert.equal(ended.status, 200, ended.text);
    // On the web a stop with no job still needs the grant.
    assert.equal(
      (await p.record("tech", p.stop({ stopped_at: ago(4) }))).status,
      403,
    );
  });
});

describe("linking, correcting and unlinking", () => {
  it("goes by role, adds no time and keeps the first account", async () => {
    const p = await plant();
    await p.grant("viewer");
    const order = await p.order("tech");
    const stop = p.stop({ restarted_at: ago(10) });
    await p.record("viewer", stop);
    const link = { kind: "downtime_link", work_order_id: order };
    assert.equal((await p.command("other", stop.id, link)).status, 403);
    const linked = await p.command("tech", stop.id, link);
    assert.equal(linked.status, 200, linked.text);
    assert.equal(linked.body.downtime.work_order_id, order);
    assert.equal(linked.body.downtime.stopped_at, stop.stopped_at);
    assert.equal(linked.body.downtime.restarted_at, stop.restarted_at);
    assert.equal((await p.command("tech", stop.id, link)).status, 200, "again");

    const second = await p.order();
    assert.equal(
      (
        await p.command("planner", stop.id, {
          kind: "downtime_link",
          work_order_id: second,
        })
      ).status,
      409,
      "a linked stop is unlinked first",
    );
    const { version } = linked.body.downtime;
    const unlink = {
      kind: "downtime_unlink",
      reason: "Belonged to another job",
      from_version: version,
    };
    for (const who of ["tech", "planner", "viewer"] as const)
      assert.equal((await p.command(who, stop.id, unlink)).status, 403, who);
    assert.equal(
      (await p.command("supervisor", stop.id, { ...unlink, reason: " " }))
        .status,
      400,
    );
    const off = await p.command("supervisor", stop.id, unlink);
    assert.equal(off.status, 200, off.text);
    assert.equal(off.body.downtime.work_order_id, null);
    const again = await p.command("planner", stop.id, {
      kind: "downtime_link",
      work_order_id: second,
    });
    assert.equal(again.status, 200, again.text);
    const corrected = await p.command("supervisor", stop.id, {
      kind: "downtime_correct",
      from_version: again.body.downtime.version,
      stopped_at: ago(35),
      restarted_at: ago(10),
      planned: "planned",
      reason: "Read from the line log",
    });
    assert.equal(corrected.status, 200, corrected.text);
    assert.equal((await p.stops()).length, 1);

    const { rows } = await h.pool.query<{
      action: string;
      before_value: Answer | null;
      after_value: Answer;
    }>(
      `SELECT action, before_value, after_value FROM audit_entry
       WHERE table_name = 'asset_downtime' AND record_id = $1 ORDER BY id`,
      [stop.id],
    );
    assert.equal(rows.length, 5);
    assert.equal(rows[0]?.action, "create");
    assert.equal(
      Date.parse(rows[0]?.after_value.stopped_at),
      Date.parse(stop.stopped_at),
    );
    assert.equal(rows[2]?.after_value.correction_reason, unlink.reason);
  });

  it("won't correct a stop into running beside another one", async () => {
    const p = await plant();
    await p.grant("viewer");
    const over = p.stop({ stopped_at: ago(60), restarted_at: ago(50) });
    const made = await p.record("viewer", over);
    await p.record("viewer", p.stop());
    const res = await p.command("supervisor", over.id, {
      kind: "downtime_correct",
      from_version: made.body.downtime.version,
      stopped_at: over.stopped_at,
      restarted_at: null,
      reason: "It never restarted",
    });
    assert.equal(res.status, 409, res.text);
    assert.equal(res.body.error, "downtime_already_stopped");
  });

  it("keeps the asset's published downtime to stops with a work order", async () => {
    const p = await plant();
    await p.grant("viewer");
    const order = await p.order("tech");
    const linked = p.stop({
      work_order_id: order,
      stopped_at: ago(60),
      restarted_at: ago(50),
    });
    await p.record("tech", linked);
    const alone = p.stop();
    await p.record("viewer", alone);
    const list = await p.as("viewer", "GET", `/api/sites/${p.site.id}/assets`);
    const one = await p.as("viewer", "GET", `/api/assets/${p.packer.id}`);
    for (const asset of [
      list.body.assets.find((a: Answer) => a.id === p.packer.id),
      one.body.asset,
    ]) {
      assert.equal(asset.downtime.id, linked.id);
      assert.equal(asset.downtime.work_order_id, order);
      assert.equal(asset.latest_stop.id, alone.id);
      assert.equal(asset.latest_stop.work_order_id, null);
    }
    await hide(order);
    const hidden = await p.as("viewer", "GET", `/api/assets/${p.packer.id}`);
    assert.equal(hidden.body.asset.downtime, null);
  });

  it("refuses a job on another machine or one they can't open in the same words as one that isn't there", async () => {
    const p = await plant();
    const elsewhere = await plant();
    await p.grant("viewer");
    const stop = p.stop({ restarted_at: ago(10) });
    await p.record("viewer", stop);
    const hidden = await p.order();
    await hide(hidden);
    const answers = [];
    for (const order of [
      randomUUID(),
      await p.order(null, p.filler.id),
      await elsewhere.order(),
      hidden,
    ]) {
      const res = await p.command("planner", stop.id, {
        kind: "downtime_link",
        work_order_id: order,
      });
      answers.push([res.status, res.text]);
    }
    assert.equal(answers[0]?.[0], 404);
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    assert.equal((await p.stops())[0]?.work_order_id, null);
  });

  it("never names a linked job the reader can't open, on any read", async () => {
    const p = await plant();
    await p.grant("viewer");
    const order = await p.order("tech");
    const title = (
      await h.pool.query<{ title: string; code: string }>(
        "SELECT title, code FROM work_order WHERE id = $1",
        [order],
      )
    ).rows[0]?.title as string;
    const stop = p.stop({ restarted_at: ago(10) });
    await p.record("viewer", stop);
    await p.command("tech", stop.id, {
      kind: "downtime_link",
      work_order_id: order,
    });
    const history = `/api/assets/${p.packer.id}/downtime`;
    const seen = await p.as("viewer", "GET", history);
    assert.equal(seen.body.stops[0].work_order.id, order);
    await hide(order);
    const day = new Date().toISOString().slice(0, 10);
    for (const who of ["viewer", "supervisor", "planner"] as const) {
      for (const path of [
        history,
        `/api/assets/${p.packer.id}`,
        `/api/sites/${p.site.id}/assets`,
        `/api/assets/${p.packer.id}/activity`,
        `/api/sites/${p.site.id}/performance?from=${day}&to=${day}`,
      ]) {
        const read = await p.as(who, "GET", path);
        assert.ok(!read.text.includes(order), `${who} ${path}`);
        assert.ok(!read.text.includes(title), `${who} ${path}`);
      }
      const kept = await p.as(who, "GET", history);
      assert.equal(kept.body.stops.length, 1, "the stop itself stays");
      assert.equal(kept.body.stops[0].work_order, null);
    }
    const audit = await p.as("admin", "GET", `/api/sites/${p.site.id}/audit`);
    const about = JSON.stringify(
      (audit.body.entries ?? []).filter(
        (e: Answer) => e.table_name === "asset_downtime",
      ),
    );
    assert.ok(!about.includes(order) && !about.includes(title), about);
    const phone = await p.device("viewer");
    await sync(phone);
    const row = phone.store.record("asset_downtime", stop.id);
    assert.ok(row);
    assert.ok(!JSON.stringify(row).includes(order));
    assert.ok(!("work_order_id" in row.field_versions));
  });
});

describe("recorded with no signal", () => {
  it("sends a stop and its restart twice and makes one interval and no work order", async () => {
    const p = await plant();
    await p.grant("viewer");
    const before = await p.orders();
    const lost: { drop: boolean } = { drop: true };
    const phone = await h.device(
      p.people.viewer.id,
      `phone-${randomUUID()}`,
      (t) => ({
        ...t,
        push: async (body) => {
          const answer = await t.push(body);
          if (lost.drop) {
            lost.drop = false;
            throw new Error("the answer never arrived");
          }
          return answer;
        },
      }),
    );
    await sync(phone);
    const id = queue(p, phone.store, { stopped_at: ago(20) });
    restartOn(p, phone.store, id, ago(0.1));
    lost.drop = true;
    await sync(phone).catch(() => {});
    await sync(phone);
    await sync(phone);
    assert.deepEqual(phone.store.notApplied(), []);
    const rows = await p.stops();
    assert.equal(rows.length, 1);
    assert.ok(rows[0]?.restarted_at);
    assert.equal(rows[0]?.work_order_id, null);
    assert.equal(await p.orders(), before);
    const second = await p.device("planner");
    await sync(second);
    assert.equal(second.store.records("asset_downtime").length, 1);
  });

  it("keeps one stop and both accounts when two people record the same machine", async () => {
    const p = await plant();
    await p.grant("viewer");
    await p.grant("supervisor");
    const mine = await p.device("viewer");
    const theirs = await p.device("supervisor");
    await sync(mine);
    await sync(theirs);
    const first = queue(p, mine.store, { stopped_at: ago(20) });
    const again = queue(p, theirs.store, {
      stopped_at: ago(18),
      start_uncertain: true,
    });
    await sync(mine);
    await sync(theirs);
    assert.equal((await p.stops()).length, 1);
    assert.equal(theirs.store.sharedStops().get(again)?.stop, first);
    assert.ok(theirs.store.record("asset_downtime", first));
    const told = await h.pool.query<Answer>(
      "SELECT * FROM stop_observation WHERE id = $1",
      [again],
    );
    assert.equal(told.rows[0]?.downtime_id, first);
    assert.equal(told.rows[0]?.start_uncertain, true);
    assert.equal(told.rows[0]?.created_by, p.people.supervisor.id);
    // Either of them can end it, under the ID their own phone knows.
    const end = ago(2);
    restartOn(p, theirs.store, again, end);
    await sync(theirs);
    await sync(mine);
    assert.deepEqual(theirs.store.notApplied(), []);
    const [only, ...more] = await p.stops();
    assert.deepEqual(more, []);
    assert.equal(only?.restarted_at.toISOString(), end);
    assert.equal(only?.created_by, p.people.viewer.id);
  });

  it("lets a second Technician end the shared stop from their own work order", async () => {
    const p = await plant();
    const [one, two] = [await p.order("tech"), await p.order("other")];
    const mine = await p.device("tech");
    const theirs = await p.device("other");
    await sync(mine);
    await sync(theirs);
    const first = queue(p, mine.store, {
      stopped_at: ago(20),
      work_order_id: one,
    });
    const again = queue(p, theirs.store, {
      stopped_at: ago(18),
      work_order_id: two,
    });
    await sync(mine);
    for (let i = 0; i < 3; i++) await sync(theirs);
    // Their own report stays on the phone for as long as the stop runs.
    assert.deepEqual(theirs.store.sharedStops().get(again), {
      stop: first,
      work_order_id: two,
    });
    const end = ago(2);
    restartOn(p, theirs.store, again, end);
    for (let i = 0; i < 3; i++) await sync(theirs);
    assert.deepEqual(theirs.store.notApplied(), []);
    const [only, ...more] = await p.stops();
    assert.deepEqual(more, []);
    assert.equal(only?.restarted_at.toISOString(), end);
    assert.equal(only?.work_order_id, one);
    assert.equal(theirs.store.sharedStops().size, 0);
    assert.deepEqual(theirs.store.outbox(), []);
  });

  it("keeps a second person's own restart when the two disagree", async () => {
    const p = await plant();
    await p.grant("viewer");
    await p.grant("supervisor");
    const mine = await p.device("viewer");
    const theirs = await p.device("supervisor");
    const first = queue(p, mine.store, { stopped_at: ago(20) });
    restartOn(p, mine.store, first, ago(10));
    const again = queue(p, theirs.store, { stopped_at: ago(18) });
    restartOn(p, theirs.store, again, ago(5));
    await sync(mine);
    await sync(theirs);
    assert.deepEqual(theirs.store.notApplied(), []);
    const rows = await p.stops();
    assert.equal(rows.length, 2);
    // Overlapping accounts are counted once in every total (15 minutes).
    const minutes = await downtimeMinutes(p);
    assert.ok(Math.abs(minutes - 15) < 0.1, String(minutes));
  });

  it("still answers a phone that doesn't know the job is optional", async () => {
    const p = await plant();
    await p.grant("viewer");
    await p.record("viewer", p.stop({ stopped_at: ago(20) }));
    const order = await p.order("tech");
    const old = await p.device("tech");
    const {
      planned: _p,
      start_uncertain: _s,
      id,
      ...fields
    } = p.stop({
      work_order_id: order,
    });
    const made = (over: object) => ({
      change_id: randomUUID(),
      op: "create" as const,
      table: "asset_downtime",
      record_id: id,
      site_id: p.site.id,
      made_at: ago(1),
      made_offline: true,
      base: {},
      fields: { ...fields, ...over },
    });
    const clash = await old.transport.push({ changes: [made({})] });
    assert.equal(clash.receipts[0]?.outcome, "refused");
    assert.equal(
      (clash.receipts[0] as { detail?: string }).detail,
      "downtime_already_stopped",
    );
    const whole = await old.transport.push({
      changes: [
        {
          ...made({ stopped_at: ago(90), restarted_at: ago(80) }),
          record_id: randomUUID(),
        },
      ],
    });
    assert.equal(whole.receipts[0]?.outcome, "applied");
    await sync(old);
    assert.equal(old.store.records("asset_downtime").length, 2);
  });
});

describe("rights that went before the phone synced", () => {
  it("refuses the stop and keeps it on the phone when the permission is gone", async () => {
    const p = await plant();
    await p.grant("viewer");
    const phone = await p.device("viewer");
    await sync(phone);
    const id = queue(p, phone.store);
    await p.grant("viewer", false);
    await sync(phone);
    assert.deepEqual(await p.stops(), []);
    const [refused] = phone.store.notApplied();
    assert.equal(refused?.change.record_id, id);
    assert.equal(refused?.reason, "not_allowed");
    await sync(phone);
    assert.equal(phone.store.notApplied().length, 1);
  });

  it("keeps it too when the person lost the whole site, and lets them discard it", async () => {
    const p = await plant();
    await p.grant("viewer");
    const phone = await p.device("viewer");
    await sync(phone);
    const id = queue(p, phone.store);
    restartOn(p, phone.store, id, ago(1));
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE site_member SET roles = '{}', may_record_stops = false, deleted_at = now() WHERE site_id = $1 AND person_id = $2",
        [p.site.id, p.people.viewer.id],
      ),
    );
    await sync(phone);
    await sync(phone);
    assert.deepEqual(await p.stops(), []);
    const waiting = phone.store.notApplied();
    assert.deepEqual(
      waiting.map((r) => r.change.record_id),
      [id, id],
    );
    for (const { change } of waiting) phone.store.discard(change.change_id);
    await sync(phone);
    assert.deepEqual(phone.store.notApplied(), []);
  });
});

const TODAY = () => new Date().toISOString().slice(0, 10);

const YESTERDAY = () =>
  new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

async function downtimeMinutes(p: Plant): Promise<number> {
  const { result } = await reportOf(p);
  assert.equal(result.source, "asset_stops");
  const chart = {
    measure: "downtime" as const,
    filters: { asset: null },
    group: null,
  };
  const { total } = projectReliabilityReading(result.reliability, chart);
  const hours = result.reliability.events.reduce(
    (sum: number, event: { from: string; to: string }) =>
      sum + (Date.parse(event.to) - Date.parse(event.from)) / 3_600_000,
    0,
  );
  // The report shows hours to one decimal place.
  assert.equal(total.value, Math.round(hours * 10) / 10);
  return hours * 60;
}

/** The reliability report as its reader gets it, and its CSV of source records. */
async function reportOf(p: Plant) {
  const chart = newReportChart(randomUUID(), "downtime");
  assert.ok(isReportReliabilityChart(chart));
  const id = randomUUID();
  const base = `/api/sites/${p.site.id}/report-runs`;
  const started = await p.as("supervisor", "POST", base, {
    id,
    source: {
      kind: "definition",
      name: "Stops",
      definition: {
        charts: [
          {
            ...chart,
            dates: { kind: "fixed", from: YESTERDAY(), to: TODAY() },
          },
        ],
      },
    },
  });
  assert.equal(started.status, 202, started.text);
  const ready = async (
    path: string,
    parse: (b: unknown) => { state: string },
  ) => {
    for (let tries = 0; tries < 300; tries += 1) {
      const res = await p.as("supervisor", "GET", path);
      if (parse(res.body).state === "ready") return res.body;
      await sleep(10);
    }
    throw new Error(`${path} never finished`);
  };
  const run = parseReportRun(await ready(`${base}/${id}`, parseReportRun));
  const file = async (format: string) => {
    const made = await p.as("supervisor", "POST", `${base}/${id}/exports`, {
      id: randomUUID(),
      format,
      handoff: "download",
      charts: [chart.id],
    });
    assert.equal(made.status, 202, made.text);
    const path = `${base}/${id}/exports/${made.body.id ?? made.body.export?.id}`;
    await ready(path, parseReportExport);
    return (await p.as("supervisor", "GET", `${path}/file`)).text;
  };
  return { result: run.results?.[0] as Answer, file };
}

describe("totals", () => {
  it("counts two 20-minute stops as 40, and still 40 once the second is linked", async () => {
    const p = await plant();
    await p.grant("viewer");
    const order = await p.order("tech");
    const phone = await p.device("viewer");
    await sync(phone);
    const linked = p.stop({
      work_order_id: order,
      stopped_at: ago(120),
      restarted_at: ago(100),
    });
    assert.equal((await p.record("tech", linked)).status, 200);
    const start = Date.now() - 60 * MINUTE;
    const id = queue(p, phone.store, {
      stopped_at: new Date(start).toISOString(),
      restarted_at: new Date(start + 20 * MINUTE).toISOString(),
    });
    await sync(phone);
    const forty = async (why: string) => {
      const minutes = await downtimeMinutes(p);
      assert.ok(Math.abs(minutes - 40) < 0.01, `${why}: ${minutes}`);
    };
    await forty("one linked, one with no job");
    /** What the export gives: hours in all, then each stop's work order and hours. */
    const exported = async () => {
      const { file } = await reportOf(p);
      const cells = (text: string) =>
        text
          .trim()
          .split(/\r?\n/)
          .slice(1)
          .map((line) => line.slice(1, -1).split('","'));
      return {
        total: cells(await file("summary_csv")).map((c) => c[10]),
        stops: cells(await file("detail_csv")).map((c) => [c[2], c[18]]),
      };
    };
    assert.deepEqual(await exported(), {
      total: ["0.7"],
      stops: [
        ["", "0.33"],
        ["WO-0001", "0.33"],
      ],
    });
    const link = await p.command("planner", id, {
      kind: "downtime_link",
      work_order_id: order,
    });
    assert.equal(link.status, 200, link.text);
    await sync(phone);
    await sync(phone);
    await forty("linked later");
    assert.deepEqual(await exported(), {
      total: ["0.7"],
      stops: [
        ["WO-0001", "0.33"],
        ["WO-0001", "0.33"],
      ],
    });
    assert.equal(
      phone.store.record("asset_downtime", id)?.data.work_order_id,
      order,
    );
    assert.equal((await p.stops()).length, 2);
    await hide(order);
    assert.deepEqual(await exported(), {
      total: ["0.7"],
      stops: [
        ["", "0.33"],
        ["", "0.33"],
      ],
    });
    await forty("with the job hidden");
  });
});

describe("the machine's records", () => {
  it("keeps a retired machine's stops and takes no new ones", async () => {
    const p = await plant();
    await p.grant("viewer");
    const stop = p.stop({ restarted_at: ago(10) });
    await p.record("viewer", stop);
    const order = await p.order();
    await h.pool.query("ALTER TABLE asset DISABLE TRIGGER USER");
    await h.pool.query("UPDATE asset SET state = 'retired' WHERE id = $1", [
      p.packer.id,
    ]);
    await h.pool.query("ALTER TABLE asset ENABLE TRIGGER USER");
    const late = p.stop({ stopped_at: ago(5) });
    const refused = await p.record("viewer", late);
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.body.error, "downtime_asset_retired");
    assert.equal(
      (
        await p.command("planner", stop.id, {
          kind: "downtime_link",
          work_order_id: order,
        })
      ).status,
      409,
    );
    const history = await p.as(
      "viewer",
      "GET",
      `/api/assets/${p.packer.id}/downtime`,
    );
    assert.equal(history.body.stops.length, 1);
  });

  it("shows who gave the permission and who recorded the stop in the audit trail", async () => {
    const p = await plant();
    await p.grant("viewer");
    await p.record("viewer", p.stop());
    const audit = await p.as("admin", "GET", `/api/sites/${p.site.id}/audit`);
    assert.equal(audit.status, 200, audit.text);
    assert.match(audit.text, /may_record_stops|without a work order/i);
    const { rows } = await h.pool.query<Answer>(
      `SELECT actor_role AS role, action FROM audit_entry e JOIN asset_downtime d ON d.id::text = e.record_id::text
       WHERE e.table_name = 'asset_downtime' AND d.asset_id = $1`,
      [p.packer.id],
    );
    assert.deepEqual(
      rows.map((r) => [r.action, r.role]),
      [["create", "Viewer"]],
    );
  });
});
