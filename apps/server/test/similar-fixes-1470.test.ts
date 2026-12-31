import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  compareFixes,
  parseSimilarFixes,
  type Role,
  type SimilarFix,
  type WorkType,
} from "@hum/session";
import {
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let site = "";
let elsewhere = "";
let line = "";
let dock = "";
let mine = "";
let twin = "";
let oddOne = "";
let retired = "";
let untyped = "";
let twinElsewhere = "";
const people = new Map<Role, { id: string; token: string }>();
let codes = 0;

const pick = (text: string) => JSON.stringify({ key: "other", text });

/** Rows a test needs in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

interface Job {
  asset?: string | null;
  location?: string;
  at?: string;
  type?: WorkType;
  status?: string;
  day?: number;
  title?: string;
}

/** A work order; a finished one has only its status date, as imported work does. */
async function job({
  asset = mine,
  location = line,
  at = site,
  type = "breakdown",
  status = "closed",
  day = 1,
  title = "Belt slips",
}: Job = {}): Promise<string> {
  const id = randomUUID();
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'normal', 3, $9, $9)`,
    [id, at, `WO-${++codes}`, asset, location, title, type, status, on(day)],
  );
  return id;
}
const on = (day: number, time = "10:00") =>
  `2026-08-${String(day).padStart(2, "0")}T${time}:00.000Z`;

const completed = (id: string, day: number) =>
  direct(
    `INSERT INTO work_order_event (site_id, work_order_id, kind, from_status, to_status, actor_name, created_at)
     VALUES ($1, $2, 'moved', 'in_progress', 'complete', 'Dana Reyes', $3)`,
    [site, id, on(day)],
  );

const ask = (token: string, id: string) =>
  h.app.request(`/api/work-orders/${id}/similar-fixes`, {
    headers: h.bearer(token),
  });

async function fixes(id: string, token?: string): Promise<SimilarFix[]> {
  const res = await ask(token ?? people.get("Technician")?.token ?? "", id);
  assert.equal(res.status, 200);
  return parseSimilarFixes(await res.json());
}
const ids = async (id: string, token?: string) =>
  (await fixes(id, token)).map((fix) => fix.id);

before(async () => {
  h = await startSyncHarness();
  for (const role of [
    "Technician",
    "Planner",
    "Requester",
    "Supervisor",
  ] as const) {
    const id = await h.person(`Sample ${role}`);
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
  const member = (role: Role) => people.get(role)?.id ?? "";
  site = (await h.createSite("Lakeside Plant", [member("Technician")])).id;
  elsewhere = (await h.createSite("Hillside Plant", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const role of ["Planner", "Requester", "Supervisor"] as const)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: member(role),
        roles: [role],
      });
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM asset_type WHERE deleted_at IS NULL ORDER BY name LIMIT 2",
    );
    const [conveyor, pump] = rows.map((row) => row.id);
    const place = async (site_id: string, name: string) =>
      (await createRecord(tx, "location", { site_id, name })).id;
    line = await place(site, "Line 3");
    dock = await place(site, "Dock 1");
    const far = await place(elsewhere, "Line 1");
    const asset = async (name: string, type?: string, site_id = site) =>
      (
        await createRecord(tx, "asset", {
          site_id,
          name,
          location_id: site_id === site ? line : far,
          asset_type_id: type ?? null,
        })
      ).id;
    mine = await asset("Conveyor C-14", conveyor);
    twin = await asset("Conveyor C-09", conveyor);
    retired = await asset("Conveyor C-01", conveyor);
    oddOne = await asset("Pump P-2", pump);
    untyped = await asset("Bench B-1");
    twinElsewhere = await asset("Conveyor C-77", conveyor, elsewhere);
  });
  await direct("UPDATE asset SET state = 'retired' WHERE id = $1", [retired]);
});
after(() => h.close());
beforeEach(() =>
  direct(
    `WITH time AS (DELETE FROM work_order_time), event AS (DELETE FROM work_order_event),
       closeout AS (DELETE FROM work_order_closeout)
     DELETE FROM work_order`,
    [],
  ),
);

describe("similar past fixes (#1470)", () => {
  it("puts this asset first, then the same work type, then the newest, and stops at three", async () => {
    const open = await job({ status: "in_progress", day: 20 });
    const typeNewest = await job({ asset: twin, day: 19 });
    const oldSameType = await job({ day: 2 });
    const otherType = await job({ type: "preventive", day: 18 });
    assert.deepEqual(await ids(open), [oldSameType, otherType, typeNewest]);
    const newSameType = await job({ day: 9 });
    assert.deepEqual(await ids(open), [newSameType, oldSameType, otherType]);
  });

  it("counts complete, closed and retired-asset work and nothing else", async () => {
    const open = await job({ status: "approved", day: 20 });
    for (const status of ["planned", "in_progress", "on_hold", "cancelled"])
      await job({ status });
    await job({ asset: oddOne });
    await job({ asset: untyped });
    await job({ asset: null });
    const removed = await job();
    await direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [
      removed,
    ]);
    const complete = await job({ status: "complete", day: 3 });
    const old = await job({ asset: retired, day: 1 });
    assert.deepEqual(await ids(open), [complete, old]);
  });

  it("keeps to the work order's site", async () => {
    const open = await job({ status: "approved" });
    await job({ at: elsewhere, asset: twinElsewhere, day: 9 });
    await job({ at: elsewhere, asset: mine, day: 8 });
    assert.deepEqual(await ids(open), []);
  });

  it("matches only the same place for work on a location, and only the asset when it has no type", async () => {
    const onPlace = await job({
      asset: null,
      location: dock,
      status: "planned",
    });
    const samePlace = await job({ asset: null, location: dock });
    await job({ asset: null, location: line });
    await job({ location: dock });
    assert.deepEqual(await ids(onPlace), [samePlace]);
    const onBench = await job({ asset: untyped, status: "planned" });
    const sameBench = await job({ asset: untyped });
    assert.deepEqual(await ids(onBench), [sameBench]);
  });

  it("shows finished work only what was finished before it, never itself", async () => {
    const first = await job({ day: 1 });
    const second = await job({ day: 2 });
    const third = await job({ day: 3 });
    assert.deepEqual(await ids(first), []);
    assert.deepEqual(await ids(second), [first]);
    assert.deepEqual(await ids(third), [second, first]);
  });

  it("dates work by when it was completed, not closed", async () => {
    const open = await job({ status: "approved" });
    const closedLate = await job({ day: 15 });
    await completed(closedLate, 4);
    const imported = await job({ day: 7 });
    assert.deepEqual(
      (await fixes(open)).map((fix) => [fix.id, fix.completed_at]),
      [
        [imported, on(7)],
        [closedLate, on(4)],
      ],
    );
  });

  it("gives the problem, cause, remedy, parts, time and where", async () => {
    const open = await job({ status: "approved" });
    const done = await job({ asset: twin, day: 5 });
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, problem, cause, remedy, parts_used)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        done,
        site,
        pick("Drive noisy"),
        pick("Worn bearing"),
        pick("Bearing replaced"),
        JSON.stringify([{ name: "Bearing 6208", quantity: 2 }]),
      ],
    );
    await direct(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', $4, $5)`,
      [
        site,
        done,
        people.get("Technician")?.id,
        on(5, "08:00"),
        on(5, "11:20"),
      ],
    );
    const bare = await job({ asset: twin, day: 4, title: "Imported job" });
    const [full, empty] = await fixes(open);
    assert.deepEqual(full, {
      id: done,
      code: full?.code,
      problem: "Drive noisy",
      cause: "Worn bearing",
      remedy: "Bearing replaced",
      parts: [{ name: "Bearing 6208", quantity: 2 }],
      worked_ms: 200 * 60_000,
      completed_at: on(5),
      other_asset: { code: full?.other_asset?.code, name: "Conveyor C-09" },
    });
    assert.deepEqual(
      [empty?.id, empty?.problem, empty?.cause, empty?.remedy, empty?.parts],
      [bare, "Imported job", null, null, []],
    );
    assert.equal(empty?.worked_ms, 0);
  });

  it("names the parts issued from stock, less returns, when the close-out names none", async () => {
    const open = await job({ status: "approved" });
    const done = await job();
    const part = randomUUID();
    const issue = randomUUID();
    await direct(
      `INSERT INTO part (id, organisation_id, name, stock_unit)
       SELECT $1, organisation_id, 'Shaft seal', 'each' FROM site WHERE id = $2`,
      [part, site],
    );
    const move = (id: string, quantity: number, of: string | null) =>
      direct(
        `INSERT INTO part_movement (id, site_id, part_id, part_bin_id, issue_id, work_order_id,
           quantity, unit_cost, amount, receipt_unit_cost, currency, no_cost, made_at)
         VALUES ($1, $2, $3, $3, $4, $5, $6, 1, $6, $7, 'EUR', false, now())`,
        [id, site, part, of, done, quantity, of && 1],
      );
    await move(issue, 3, null);
    await move(randomUUID(), 1, issue);
    assert.deepEqual((await fixes(open))[0]?.parts, [
      { name: "Shaft seal", quantity: 2 },
    ]);
    await move(randomUUID(), 2, issue);
    assert.deepEqual((await fixes(open))[0]?.parts, []);
  });

  it("gives a guest only work assigned to them, filtered before the limit, with their own time", async () => {
    const planner = people.get("Planner")?.token ?? "";
    const post = (path: string, body: unknown, token = planner) =>
      h.app.request(path, {
        method: "POST",
        headers: { ...h.bearer(token), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const invited = (await (
      await post(`/api/sites/${site}/guests`, {
        name: "Kai Brandt",
        email: "kai.brandt@northside.example",
        ends_on: "2099-12-31",
      })
    ).json()) as { guest: { id: string }; link: { token: string } };
    const { token } = (await (
      await post(`/api/links/${invited.link.token}`, {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      })
    ).json()) as { token: string };
    const kai = invited.guest.id;
    const open = await job({ status: "in_progress" });
    const theirs = await job({ day: 1 });
    for (const day of [2, 3, 4]) await job({ day });
    assert.equal((await ask(token, open)).status, 404);
    await direct(
      "UPDATE work_order SET assignee_ids = $1 WHERE id = ANY($2::uuid[])",
      [JSON.stringify([kai]), [open, theirs]],
    );
    for (const [person, minutes] of [
      [kai, 20],
      [people.get("Technician")?.id, 35],
    ])
      await direct(
        `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
         VALUES ($1, $2, $3, 'manual', $4, $5)`,
        [site, theirs, person, on(1, "08:00"), on(1, `08:${minutes}`)],
      );
    assert.deepEqual(
      (await fixes(open, token)).map((fix) => [fix.id, fix.worked_ms]),
      [[theirs, 20 * 60_000]],
    );
    // A matching problem lifts nothing they may not see (#1694).
    const hidden = await job({ day: 5 });
    for (const id of [open, hidden]) await recorded(id, "leaking");
    assert.deepEqual(await ids(open, token), [theirs]);
    assert.equal((await ids(open))[0], hidden);
  });

  it("refuses whoever may not read the work order", async () => {
    const open = await job();
    const away = await job({ at: elsewhere, asset: twinElsewhere });
    const technician = people.get("Technician")?.token ?? "";
    assert.equal(
      (await ask(people.get("Requester")?.token ?? "", open)).status,
      404,
    );
    assert.equal((await ask(technician, away)).status, 404);
    assert.equal((await ask(technician, randomUUID())).status, 404);
    assert.equal((await ask("", open)).status, 401);
  });

  it("changes nothing", async () => {
    const open = await job({ status: "approved" });
    await job();
    const state = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT count(*) FROM audit_entry) AS audit,
             (SELECT json_agg(w ORDER BY w.id) FROM work_order w) AS orders,
             (SELECT count(*) FROM work_order_event) AS events`,
        )
      ).rows;
    const was = await state();
    assert.equal((await fixes(open)).length, 1);
    assert.deepEqual(await state(), was);
  });
});

/** What a person recorded as the problem: a listed reason, or Other in their words. */
const recorded = (id: string, key: string, text = "Sample reason") =>
  direct(
    `INSERT INTO work_order_closeout (id, site_id, problem)
     SELECT id, site_id, $2 FROM work_order WHERE id = $1
     ON CONFLICT (id) DO UPDATE SET problem = excluded.problem`,
    [id, JSON.stringify({ key, text })],
  );

describe("the same recorded problem (#1694)", () => {
  /** An open job, an old one with the same problem, and three newer without. */
  async function seal() {
    const open = await job({ status: "in_progress", day: 20 });
    const older = await job({ type: "corrective", day: 1 });
    await recorded(older, "leaking");
    const newer = [await job({ day: 9 }), await job({ day: 8 })];
    newer.push(await job({ day: 7 }));
    await recorded(newer[0] ?? "", "noise");
    return { open, older, newer };
  }

  it("comes before work type and recency, and before the list stops at three", async () => {
    const { open, older, newer } = await seal();
    assert.deepEqual(await ids(open), newer);
    await recorded(open, "leaking");
    assert.deepEqual(await ids(open), [older, ...newer.slice(0, 2)]);
  });

  it("follows the problem as a person records, changes and clears it, and a repeated save", async () => {
    const { older, newer } = await seal();
    const as = (role: Role) => ({
      ...h.bearer(people.get(role)?.token ?? ""),
      "content-type": "application/json",
    });
    const made = await h.app.request(`/api/sites/${site}/work-orders`, {
      method: "POST",
      headers: as("Planner"),
      body: JSON.stringify({
        title: "Seal leak",
        asset_id: mine,
        location_id: null,
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        work_type: "breakdown",
        urgency: "normal",
      }),
    });
    assert.equal(made.status, 201, await made.clone().text());
    const { work_order } = (await made.json()) as {
      work_order: { id: string };
    };
    const open = work_order.id;
    const save = async (problem: { key: string; text: string } | null) => {
      const res = await h.app.request(`/api/work-orders/${open}/close-out`, {
        method: "PATCH",
        headers: as("Supervisor"),
        body: JSON.stringify({ problem }),
      });
      assert.equal(res.status, 200, await res.text());
    };
    const first = [older, ...newer.slice(0, 2)];
    for (const [problem, expected] of [
      [{ key: "leaking", text: "" }, first],
      [{ key: "leaking", text: "" }, first],
      [{ key: "noise", text: "" }, newer],
      [{ key: "leaking", text: "" }, first],
      [null, newer],
      [null, newer],
    ] as const) {
      await save(problem);
      assert.deepEqual(await ids(open), expected, JSON.stringify(problem));
    }
  });

  it("goes by the reason, never its words, a title or Other", async () => {
    const open = await job({ status: "in_progress", title: "Seal leak" });
    const older = await job({ day: 1, title: "Seal leak" });
    const newer = await job({ day: 9 });
    await recorded(open, "other", "Seal leak");
    await recorded(older, "other", "Seal leak");
    assert.deepEqual(await ids(open), [newer, older]);
    // Two lists may each have a reason of the same name.
    await recorded(open, "e-1a2b3c4d", "Seal leak");
    await recorded(older, "e-5e6f7a8b", "Seal leak");
    assert.deepEqual(await ids(open), [newer, older]);
    // A renamed reason is the same one.
    await recorded(older, "e-1a2b3c4d", "Seal weeping");
    assert.deepEqual(await ids(open), [older, newer]);
  });

  it("lifts nothing on another asset of the type, or on a location", async () => {
    const open = await job({ status: "in_progress" });
    await recorded(open, "leaking");
    const ownOld = await job({ day: 1 });
    const twinSame = await job({ asset: twin, day: 2 });
    await recorded(twinSame, "leaking");
    const twinNew = await job({ asset: twin, day: 9 });
    assert.deepEqual(await ids(open), [ownOld, twinNew, twinSame]);
    const onDock = await job({
      asset: null,
      location: dock,
      status: "in_progress",
    });
    await recorded(onDock, "leaking");
    const dockSame = await job({ asset: null, location: dock, day: 1 });
    await recorded(dockSame, "leaking");
    const dockNew = await job({ asset: null, location: dock, day: 9 });
    assert.deepEqual(await ids(onDock), [dockNew, dockSame]);
  });

  it("lifts nothing that isn't finished, is out of reach or came later", async () => {
    const open = await job({ status: "in_progress" });
    await recorded(open, "leaking");
    const listed = await job({ day: 1 });
    const removed = await job({ day: 2 });
    await direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [
      removed,
    ]);
    for (const id of [
      removed,
      await job({ status: "in_progress" }),
      await job({ status: "cancelled" }),
      await job({ at: elsewhere }),
    ])
      await recorded(id, "leaking");
    assert.deepEqual(await ids(open), [listed]);
    const done = await job({ day: 5 });
    await recorded(done, "leaking");
    const later = await job({ day: 6 });
    await recorded(later, "leaking");
    assert.deepEqual(await ids(done), [listed]);
  });

  it("puts all the finished work in the order phones use", async () => {
    const open = await job({ status: "in_progress", day: 20 });
    for (const key of ["leaking", "other", null]) {
      await direct("DELETE FROM work_order_closeout WHERE id = $1", [open]);
      if (key) await recorded(open, key);
      const jobs = [];
      for (const asset of [mine, twin])
        for (const problem of ["leaking", "other", "noise", null])
          for (const type of ["breakdown", "preventive"] as const)
            for (const day of [3, 3, 5]) {
              const id = await job({ asset, type, day });
              if (problem) await recorded(id, problem);
              jobs.push({
                id,
                own: asset === mine,
                same_problem:
                  asset === mine && key === "leaking" && problem === key,
                same_type: type === "breakdown",
                at: Date.parse(on(day)),
              });
            }
      const expected = jobs.sort(compareFixes).map(({ id }) => id);
      for (let n = 0; n < expected.length; n += 3) {
        const found = await ids(open);
        assert.deepEqual(found, expected.slice(n, n + 3), `${key} at ${n}`);
        await direct(
          "UPDATE work_order SET deleted_at = now() WHERE id = ANY($1::uuid[])",
          [found],
        );
      }
    }
  });
});
