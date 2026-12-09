import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { dayIn, type Role } from "@hum/session";
import { createApp } from "../src/app.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import {
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Time sheet export presses (#691): admission, deduplication and the
// person's record, through the real app on PostgreSQL. Sample: Lakeside
// Plant and Ridge Plant; Mo Manager and Ana Admin export, Dana Reyes works
// "Realign conveyor drive", Priya Nair plans.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = any;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type Step = "count" | "render";
/** Every step a job reached, in order. */
const reached: { at: Step; pressId: string }[] = [];
const gates = new Map<
  string,
  { reached: Deferred<void>; release: Deferred<boolean> }
>();
/** Holds the job of `pressId` at `at` until released, failing it when asked. */
function hold(at: Step, pressId: string) {
  const gate = { reached: deferred(), release: deferred<boolean>() };
  gates.set(`${at}:${pressId}`, gate);
  return {
    reached: gate.reached.promise,
    release: (fail = false) => gate.release.resolve(fail),
  };
}
const runs = (pressId: string) =>
  reached.filter((r) => r.at === "count" && r.pressId === pressId).length;

const clockOffset = 0;
let scheduleFails = false;

function exportsService(h: SyncHarness, offset = () => clockOffset) {
  return createTimeSheetExports({
    pool: h.appPool,
    now: () => Date.now() + offset(),
    schedule: (job) => {
      if (scheduleFails) throw new Error("no worker");
      setImmediate(job);
    },
    async step(at, pressId) {
      reached.push({ at, pressId });
      const gate = gates.get(`${at}:${pressId}`);
      if (!gate) return;
      gates.delete(`${at}:${pressId}`);
      gate.reached.resolve();
      if (await gate.release.promise) throw new Error("injected failure");
    },
  });
}

let h: SyncHarness;
let exportsA: ReturnType<typeof createTimeSheetExports>;
let appA: ReturnType<typeof createApp>;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();
const id = (who: string) => ids.get(who) as string;

const zone = noonZone();
const today = () => dayIn(zone, new Date());
const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

let site1: string;
let site2: string;
let wo: string;

function appWith(exports: ReturnType<typeof createTimeSheetExports>) {
  const { relay: _relay, ...rest } = services(h.appPool);
  return createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: { ...rest, timeSheetExports: exports },
  });
}

async function request(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  app = appA,
) {
  return app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function call(
  who: string,
  method: string,
  path: string,
  body?: unknown,
  app = appA,
) {
  const res = await request(who, method, path, body, app);
  return { status: res.status, body: (await res.json()) as Answer };
}

const exportsPath = (site: string) => `/api/sites/${site}/time-sheet/exports`;

/** The default period holds Dana's two recent stretches only. */
function pressBody(
  over: Partial<{
    pressId: string;
    from: string;
    to: string;
    people: unknown;
  }> = {},
) {
  return {
    pressId: randomUUID(),
    from: shift(today(), -1),
    to: shift(today(), 1),
    people: "everyone",
    ...over,
  };
}

const press = (who: string, site: string, body: object, app = appA) =>
  call(who, "POST", exportsPath(site), body, app);
const record = (who: string, site: string, app = appA) =>
  call(who, "GET", exportsPath(site), undefined, app);

async function download(who: string, site: string, pressId: string) {
  const res = await request(who, "GET", `${exportsPath(site)}/${pressId}`);
  return {
    status: res.status,
    type: res.headers.get("content-type"),
    text: await res.text(),
  };
}

async function immediateCsv(who: string, from: string, to: string) {
  const res = await request(
    who,
    "GET",
    `/api/sites/${site1}/time-sheet?${new URLSearchParams({ from, to })}`,
  );
  assert.equal(res.status, 200);
  return res.text();
}

/** A CSV's data rows. */
const dataRows = (csv: string) =>
  csv.replace(/^﻿/, "").trimEnd().split("\r\n").slice(1);

/** The states the record went through, from its audit entries. */
async function statesOf(pressId: string): Promise<(string | null)[]> {
  const res = await h.pool.query<{ state: string | null }>(
    `SELECT e.after_value ->> 'state' AS state FROM audit_entry e
     JOIN time_sheet_export x ON x.id = e.record_id
     WHERE e.table_name = 'time_sheet_export' AND x.press_id = $1
     ORDER BY e.id`,
    [pressId],
  );
  return res.rows.map((r) => r.state);
}

async function setRoles(who: string, site: string, roles: Role[]) {
  await withActor(h.pool, h.admin, async (tx) => {
    const found = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
      [site, id(who)],
    );
    await updateRecord(tx, "site_member", found.rows[0]?.id ?? "", { roles });
  });
}

/**
 * Adds `count` thirty-second stretches for Dana, a minute apart, ten days back.
 * Every call counts back from one minute read on the first call, so stretch
 * `g` lands on the same time whichever call adds it, even when the clock
 * passes a minute boundary between calls.
 */
let bulkAnchor: Date | undefined;
async function addBulkTime(first: number, count: number) {
  await withActor(h.pool, id("Dana"), async (tx) => {
    if (bulkAnchor === undefined) {
      const found = await tx.client.query<{ at: Date }>(
        "SELECT date_trunc('minute', now()) AS at",
      );
      bulkAnchor = found.rows[0]?.at;
    }
    await tx.client.query(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       SELECT $1, $2, $3, 'manual',
              $6::timestamptz - interval '10 days' - g * interval '1 minute',
              $6::timestamptz - interval '10 days' - g * interval '1 minute' + interval '30 seconds'
       FROM generate_series($4::int, $4::int + $5::int - 1) g`,
      [site1, wo, id("Dana"), first, count, bulkAnchor],
    );
  });
}
const bulkPeriod = () => ({
  from: shift(today(), -16),
  to: shift(today(), -8),
});

const versionOf = (r: { version: string }) => BigInt(r.version);

before(async () => {
  h = await startSyncHarness();
  const staff: [string, string, Role, string[]][] = [
    ["Mo", "Mo Manager", "Manager", ["s1", "s2"]],
    ["Ana", "Ana Admin", "Admin", ["s1", "s2"]],
    ["Ola", "Ola Admin", "Admin", ["s1"]],
    ["Rae", "Rae Manager", "Manager", ["s1"]],
    ["Lee", "Lee Manager", "Manager", ["s1"]],
    ["Kit", "Kit Manager", "Manager", ["s1"]],
    ["Priya", "Priya Nair", "Planner", ["s1"]],
    ["Dana", "Dana Reyes", "Technician", ["s1"]],
  ];
  for (const [who, name] of staff) {
    ids.set(who, await h.person(name));
    tokens.set(who, (await h.signIn(id(who))).token);
  }
  site1 = (await h.createSite("Lakeside Plant", [], undefined, zone)).id;
  site2 = (await h.createSite("Ridge Plant", [], undefined, zone)).id;
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , role, at] of staff)
      for (const site of at)
        await createRecord(tx, "site_member", {
          site_id: site === "s1" ? site1 : site2,
          person_id: id(who),
          roles: [role],
        });
    const line = await createRecord(tx, "location", {
      site_id: site1,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site1,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
  });
  exportsA = exportsService(h);
  appA = appWith(exportsA);
  const created = await call(
    "Priya",
    "POST",
    `/api/sites/${site1}/work-orders`,
    {
      asset_id: asset.id,
      location_id: null,
      title: "Realign conveyor drive",
      work_type: "corrective",
      urgency: "normal",
    },
    h.app,
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  wo = created.body.work_order.id;
  const planned = await call(
    "Priya",
    "PATCH",
    `/api/work-orders/${wo}`,
    { lead_id: id("Dana") },
    h.app,
  );
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  for (const minutes of [30, 10]) {
    const added = await call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/time`,
      {
        kind: "manual",
        started_at: new Date(Date.now() - minutes * 60_000).toISOString(),
        ended_at: new Date(Date.now() - (minutes - 5) * 60_000).toISOString(),
      },
      h.app,
    );
    assert.equal(added.status, 201, JSON.stringify(added.body));
  }
});

after(async () => {
  for (const gate of gates.values()) gate.release.resolve(true);
  await exportsA?.idle();
  await h.close();
});

describe("time sheet export presses (#691)", () => {
  it("refuses a body that doesn't read, and a reader without Manager or Admin", async () => {
    for (const body of [
      pressBody({ pressId: "not-an-id" }),
      pressBody({ people: [] }),
      pressBody({ people: ["someone"] }),
      pressBody({ people: "all" }),
      pressBody({ from: "2026-02-30" }),
      pressBody({ from: shift(today(), 1), to: shift(today(), -1) }),
    ])
      assert.equal((await press("Mo", site1, body)).status, 400);
    assert.equal((await press("Dana", site1, pressBody())).status, 403);
    assert.equal((await record("Dana", site1)).status, 403);
    assert.equal((await record("Mo", randomUUID())).status, 404);
    assert.equal((await record("Mo", site1)).body, null);
  });

  it("lost reply, zero count: the record says Nothing to export, and a resend reruns nothing", async () => {
    const body = pressBody({ from: "2020-01-01", to: "2020-01-31" });
    const first = await press("Mo", site1, body);
    assert.equal(first.status, 202);
    assert.equal(first.body.decision, "accepted");
    assert.equal(first.body.record.pressId, body.pressId);
    assert.equal(first.body.record.state, "counting");
    assert.equal(first.body.record.count, null);
    await exportsA.idle();

    // The reply was lost: the next read carries the result.
    const read = await record("Mo", site1);
    assert.equal(read.status, 200);
    assert.deepEqual(read.body, {
      pressId: body.pressId,
      version: read.body.version,
      state: "empty",
      count: 0,
      startedAt: first.body.record.startedAt,
      finishedAt: read.body.finishedAt,
      from: "2020-01-01",
      to: "2020-01-31",
      people: "everyone",
    });
    assert.ok(
      Date.parse(read.body.finishedAt) >= Date.parse(read.body.startedAt),
    );
    assert.ok(versionOf(read.body) > versionOf(first.body.record));

    const again = await press("Mo", site1, body);
    assert.equal(again.status, 202);
    assert.deepEqual(again.body, { decision: "accepted", record: read.body });
    await exportsA.idle();
    assert.equal(runs(body.pressId), 1);
    assert.equal(
      (await download("Mo", site1, body.pressId)).status,
      404,
      "nothing to download",
    );
  });

  it("replay after replacement: a resend of the zero press neither reruns it nor shows it over the newer record", async () => {
    const zero = pressBody({ from: "2020-02-01", to: "2020-02-29" });
    assert.equal((await press("Mo", site1, zero)).status, 202);
    await exportsA.idle();
    const newer = pressBody();
    assert.equal((await press("Mo", site1, newer)).status, 202);
    await exportsA.idle();
    const latest = (await record("Mo", site1)).body;
    assert.equal(latest.pressId, newer.pressId);
    assert.equal(latest.state, "ready");
    assert.equal(latest.count, 2);

    const replay = await press("Mo", site1, zero);
    assert.equal(replay.status, 202);
    assert.deepEqual(replay.body, { decision: "accepted", record: latest });
    await exportsA.idle();
    assert.equal(runs(zero.pressId), 1);
    assert.deepEqual(await statesOf(zero.pressId), ["counting", "empty"]);
  });

  it("binds a press once: a resend with another period, people or site is refused without a decision", async () => {
    const body = pressBody({ from: "2020-03-01", to: "2020-03-31" });
    assert.equal((await press("Mo", site1, body)).status, 202);
    await exportsA.idle();
    const before = (await record("Mo", site1)).body;
    for (const [site, changed] of [
      [site1, { ...body, to: "2020-03-30" }],
      [site1, { ...body, people: [id("Dana")] }],
      [site2, body],
    ] as const) {
      const answer = await press("Mo", site, changed);
      assert.equal(answer.status, 409);
      assert.deepEqual(answer.body, { error: "press_reused" });
    }
    assert.deepEqual((await record("Mo", site1)).body, before);
    assert.equal((await record("Mo", site2)).body, null);
    assert.equal(runs(body.pressId), 1);

    // The same people in another order and case is the same press.
    const listed = pressBody({ people: [id("Dana"), id("Mo")] });
    assert.equal((await press("Mo", site1, listed)).status, 202);
    await exportsA.idle();
    const resent = await press("Mo", site1, {
      ...listed,
      people: [id("Mo").toUpperCase(), id("Dana"), id("Dana")],
    });
    assert.equal(resent.status, 202);
    assert.equal(resent.body.record.pressId, listed.pressId);
    assert.deepEqual(resent.body.record.people, [id("Dana"), id("Mo")].sort());
    assert.equal(runs(listed.pressId), 1);
  });

  it("downloads only on an explicit request for the current Ready record, with exactly the rows counted, for that account and site only", async () => {
    const body = pressBody();
    const answer = await press("Mo", site1, body);
    assert.equal(answer.status, 202);
    await exportsA.idle();
    const latest = (await record("Mo", site1)).body;
    assert.equal(latest.state, "ready");
    const file = await download("Mo", site1, body.pressId);
    assert.equal(file.status, 200);
    assert.match(file.type ?? "", /^text\/csv/);
    assert.equal(file.text, await immediateCsv("Mo", body.from, body.to));
    assert.equal(dataRows(file.text).length, latest.count);

    // Another account, another site, or an older press opens nothing.
    assert.equal((await download("Ana", site1, body.pressId)).status, 404);
    assert.equal((await download("Mo", site2, body.pressId)).status, 404);
    const older = pressBody({ from: "2020-04-01", to: "2020-04-30" });
    await press("Mo", site1, older);
    await exportsA.idle();
    assert.equal((await download("Mo", site1, body.pressId)).status, 404);
    assert.notEqual((await record("Ana", site1)).body?.pressId, older.pressId);
    assert.equal((await record("Mo", site2)).body, null);
  });

  it("cross-site admission: a press while another site's export runs is refused without naming it, and stays refused after it ends", async () => {
    const running = pressBody();
    const held = hold("count", running.pressId);
    const started = await press("Mo", site2, running);
    assert.equal(started.status, 202);
    assert.equal(started.body.record.state, "counting");
    await held.reached;

    const before = (await record("Mo", site1)).body;
    const refused = pressBody();
    const answer = await press("Mo", site1, refused);
    assert.equal(answer.status, 409);
    assert.deepEqual(answer.body, { decision: "refused", record: before });
    assert.ok(!JSON.stringify(answer.body).includes(site2));

    // A press that never reached Hum is first decided now, while it runs.
    const unreceived = pressBody({ from: "2020-05-01", to: "2020-05-31" });
    assert.equal((await press("Mo", site1, unreceived)).status, 409);

    held.release();
    await exportsA.idle();
    // Ridge Plant has no time: the other export ended with nothing to export.
    assert.equal((await record("Mo", site2)).body.state, "empty");
    for (const body of [refused, unreceived]) {
      const late = await press("Mo", site1, body);
      assert.equal(late.status, 409, "a refused press stays refused");
      assert.equal(late.body.decision, "refused");
    }
    assert.equal(runs(refused.pressId) + runs(unreceived.pressId), 0);

    // The next press from the dialog is a new press, and starts.
    assert.equal((await press("Mo", site1, pressBody())).status, 202);
    await exportsA.idle();
  });

  it("simultaneous presses at one site or two: exactly one starts, and a loser at the winner's site gets its record", async () => {
    for (let round = 0; round < 3; round++) {
      const bodies = [site1, site2, site1, site2, site1, site2].map((site) => ({
        site,
        body: pressBody(),
      }));
      const holds = bodies.map(({ body }) => hold("count", body.pressId));
      const answers = await Promise.all(
        bodies.map(({ site, body }) => press("Ana", site, body)),
      );
      const winners = answers.filter((a) => a.status === 202);
      assert.equal(winners.length, 1, `round ${round}`);
      assert.equal(
        answers.filter((a) => a.status === 409).length,
        bodies.length - 1,
      );
      const won = answers.indexOf(winners[0] as (typeof answers)[number]);
      const winner = bodies[won] as (typeof bodies)[number];
      for (const [i, a] of answers.entries()) {
        if (i === won) continue;
        assert.equal(a.body.decision, "refused");
        if (bodies[i]?.site === winner.site)
          assert.equal(a.body.record?.pressId, winner.body.pressId);
        else assert.notEqual(a.body.record?.pressId, winner.body.pressId);
      }
      const active = await h.pool.query(
        "SELECT 1 FROM time_sheet_export WHERE person_id = $1 AND state IN ('counting', 'preparing')",
        [id("Ana")],
      );
      assert.equal(active.rowCount, 1);
      for (const held of holds) held.release();
      await exportsA.idle();
      for (const { body } of bodies) gates.delete(`count:${body.pressId}`);
    }
  });

  it("another person's export never blocks or shows, and an audit trail export never blocks", async () => {
    const mine = pressBody();
    const kept = hold("count", mine.pressId);
    assert.equal((await press("Ana", site1, mine)).status, 202);
    await kept.reached;
    const other = await press("Mo", site1, pressBody());
    assert.equal(other.status, 202);
    assert.notEqual(other.body.record.pressId, mine.pressId);
    const trail = await request(
      "Ana",
      "POST",
      `/api/sites/${site1}/audit/exports`,
      {},
    );
    assert.equal(trail.status, 200, "the trail's CSV, not export_running");
    kept.release();
    await exportsA.idle();
    assert.equal((await record("Ana", site1)).body.pressId, mine.pressId);
  });

  it("versions only rise through counting, preparing, ready and expired, and a resend never carries an older one", async () => {
    // Over the threshold with a lower one, so Preparing shows.
    const offset = { ms: 0 };
    const small = createTimeSheetExports({
      pool: h.appPool,
      preparingAbove: 1,
      now: () => Date.now() + offset.ms,
      async step(at, pressId) {
        const gate = gates.get(`${at}:${pressId}`);
        if (!gate) return;
        gates.delete(`${at}:${pressId}`);
        gate.reached.resolve();
        await gate.release.promise;
      },
    });
    const app = appWith(small);
    const body = pressBody();
    const counting = hold("count", body.pressId);
    const rendering = hold("render", body.pressId);
    const seen: Answer[] = [];
    const answer = await press("Lee", site1, body, app);
    seen.push(answer.body.record);
    await counting.reached;
    seen.push((await record("Lee", site1, app)).body);
    counting.release();
    await rendering.reached;
    const preparing = (await record("Lee", site1, app)).body;
    assert.equal(preparing.state, "preparing");
    assert.equal(preparing.count, 2);
    assert.equal(preparing.startedAt, seen[0].startedAt);
    assert.ok(Number.isFinite(Date.parse(preparing.startedAt)));
    assert.equal(preparing.finishedAt, null);
    seen.push(preparing);
    rendering.release();
    await small.idle();
    const ready = (await record("Lee", site1, app)).body;
    assert.equal(ready.state, "ready");
    assert.equal(ready.startedAt, preparing.startedAt);
    assert.ok(Date.parse(ready.finishedAt) >= Date.parse(ready.startedAt));
    seen.push(ready);
    const resend = await press("Lee", site1, body, app);
    assert.deepEqual(resend.body.record, ready);

    offset.ms = 8 * 24 * 60 * 60 * 1000;
    const expired = (await record("Lee", site1, app)).body;
    assert.equal(expired.state, "expired");
    assert.equal(expired.count, 2);
    seen.push(expired);
    const states = seen.map((r) => r.state);
    assert.deepEqual(states, [
      "counting",
      "counting",
      "preparing",
      "ready",
      "expired",
    ]);
    for (let i = 1; i < seen.length; i++)
      assert.ok(versionOf(seen[i]) >= versionOf(seen[i - 1]), states[i]);
    assert.ok(versionOf(expired) > versionOf(ready));
    assert.ok(versionOf(ready) > versionOf(preparing));
    assert.ok(versionOf(preparing) > versionOf(seen[0]));

    const res = await app.request(
      `http://hum.test${exportsPath(site1)}/${body.pressId}`,
      { headers: h.bearer(tokens.get("Lee") ?? "") },
    );
    assert.equal(res.status, 410);
    const stored = await h.pool.query(
      "SELECT content FROM time_sheet_export WHERE press_id = $1",
      [body.pressId],
    );
    assert.equal(stored.rows[0]?.content, null, "the file is gone");
  });

  it("an Admin's file holds No rate, and stops downloading once they are no longer an Admin", async () => {
    const body = pressBody();
    assert.equal((await press("Ola", site1, body)).status, 202);
    await exportsA.idle();
    const file = await download("Ola", site1, body.pressId);
    assert.equal(file.status, 200);
    assert.equal(file.text, await immediateCsv("Ola", body.from, body.to));
    assert.notEqual(
      file.text,
      await immediateCsv("Mo", body.from, body.to),
      "the No rate column",
    );
    await setRoles("Ola", site1, ["Manager"]);
    assert.equal((await record("Ola", site1)).body.state, "ready");
    const after = await download("Ola", site1, body.pressId);
    assert.equal(after.status, 403);
    await setRoles("Ola", site1, ["Admin"]);
  });

  it("role loss during Preparing: no result, record or download follows", async () => {
    const slow = createTimeSheetExports({
      pool: h.appPool,
      preparingAbove: 1,
      async step(at, pressId) {
        const gate = gates.get(`${at}:${pressId}`);
        if (!gate) return;
        gates.delete(`${at}:${pressId}`);
        gate.reached.resolve();
        await gate.release.promise;
      },
    });
    const app = appWith(slow);
    const body = pressBody();
    const rendering = hold("render", body.pressId);
    assert.equal((await press("Rae", site1, body, app)).status, 202);
    await rendering.reached;
    assert.equal((await record("Rae", site1, app)).body.state, "preparing");

    await setRoles("Rae", site1, ["Viewer"]);
    assert.equal((await record("Rae", site1, app)).status, 403);
    assert.equal((await press("Rae", site1, body, app)).status, 403);
    rendering.release();
    await slow.idle();
    assert.equal((await record("Rae", site1, app)).status, 403);

    // Even with the role back, the export that ran across the loss failed.
    await setRoles("Rae", site1, ["Manager"]);
    const read = (await record("Rae", site1, app)).body;
    assert.equal(read.pressId, body.pressId);
    assert.equal(read.state, "failed");
    assert.equal((await download("Rae", site1, body.pressId)).status, 404);
  });

  it("terminal failures: a count error or a job that can't start fails the export and frees the slot, and a resend starts nothing", async () => {
    const counted = pressBody();
    const failing = hold("count", counted.pressId);
    assert.equal((await press("Kit", site1, counted)).status, 202);
    await failing.reached;
    failing.release(true);
    await exportsA.idle();
    const failed = (await record("Kit", site1)).body;
    assert.equal(failed.pressId, counted.pressId);
    assert.equal(failed.state, "failed");
    assert.equal(failed.count, null);

    scheduleFails = true;
    const unstarted = pressBody();
    let answer: Answer;
    try {
      answer = await press("Kit", site1, unstarted);
    } finally {
      scheduleFails = false;
    }
    assert.equal(answer.status, 202);
    await exportsA.idle();
    assert.equal((await record("Kit", site1)).body.state, "failed");
    assert.equal(runs(unstarted.pressId), 0);
    const resent = await press("Kit", site1, unstarted);
    assert.equal(resent.status, 202);
    await exportsA.idle();
    assert.equal(runs(unstarted.pressId), 0, "a resend starts no run");
    assert.equal(resent.body.record.state, "failed");

    const next = await press("Kit", site1, pressBody());
    assert.equal(next.status, 202, "the slot is free");
    await exportsA.idle();
  });

  it("an export a restarted server never finished fails once stale, and its late completion changes nothing", async () => {
    const body = pressBody();
    const counting = hold("count", body.pressId);
    assert.equal((await press("Kit", site1, body)).status, 202);
    await counting.reached;

    // Another process, after the stale time: nothing of its own runs.
    const restarted = exportsService(h, () => 16 * 60 * 1000);
    const appB = appWith(restarted);
    assert.equal((await press("Kit", site1, pressBody(), appB)).status, 202);
    await restarted.idle();
    const failed = await h.pool.query<{ state: string }>(
      "SELECT state FROM time_sheet_export WHERE press_id = $1",
      [body.pressId],
    );
    assert.equal(failed.rows[0]?.state, "failed");
    const latest = (await record("Kit", site1)).body;

    counting.release();
    await exportsA.idle();
    assert.deepEqual((await record("Kit", site1)).body, latest);
    assert.deepEqual(await statesOf(body.pressId), ["counting", "failed"]);
  });

  it("the sweep fails stale exports and clears expired files with no one reading", async () => {
    const body = pressBody();
    assert.equal((await press("Kit", site1, body)).status, 202);
    await exportsA.idle();
    const later = exportsService(h, () => 8 * 24 * 60 * 60 * 1000);
    await later.sweep();
    const row = await h.pool.query<{ state: string; content: string | null }>(
      "SELECT state, content FROM time_sheet_export WHERE press_id = $1",
      [body.pressId],
    );
    assert.deepEqual(row.rows[0], { state: "expired", content: null });
  });

  it("5,000 rows go straight to Ready; 5,001 show Preparing with that count and the file holds exactly the rows counted", async () => {
    await addBulkTime(1, 5000);
    const people = [id("Dana")];
    const atLimit = pressBody({ ...bulkPeriod(), people });
    assert.equal((await press("Lee", site1, atLimit)).status, 202);
    await exportsA.idle();
    const five = (await record("Lee", site1)).body;
    assert.equal(five.state, "ready");
    assert.equal(five.count, 5000);
    assert.deepEqual(await statesOf(atLimit.pressId), ["counting", "ready"]);

    await addBulkTime(5001, 1);
    const over = pressBody({ ...bulkPeriod(), people });
    const rendering = hold("render", over.pressId);
    assert.equal((await press("Lee", site1, over)).status, 202);
    await rendering.reached;
    const preparing = (await record("Lee", site1)).body;
    assert.equal(preparing.state, "preparing");
    assert.equal(preparing.count, 5001);

    // Time recorded after the count stays out of this file.
    await addBulkTime(5002, 1);
    rendering.release();
    await exportsA.idle();
    const ready = (await record("Lee", site1)).body;
    assert.equal(ready.state, "ready");
    assert.equal(ready.count, 5001);
    const file = await download("Lee", site1, over.pressId);
    assert.equal(file.status, 200);
    const rows = dataRows(file.text);
    assert.equal(rows.length, 5001);
    const now = dataRows(
      await immediateCsv("Lee", bulkPeriod().from, bulkPeriod().to),
    );
    assert.equal(now.length, 5002);
    const inFile = new Set(rows);
    const left = now.filter((r) => !inFile.has(r));
    assert.equal(left.length, 1, "only the stretch added after the count");
    assert.deepEqual(
      now.filter((r) => inFile.has(r)),
      rows,
    );
  });
});
