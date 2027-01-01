import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import type {
  FixRef,
  Role,
  TemporaryFixCommand,
  TemporaryFixDecision,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { applyTemporaryFix } from "../src/temporary-fixes.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// A sample plant for the temporary fix tests (#1726). Dana clamps a leaking
// pipe, Luis does the lasting repair, and Priya supervises.

// biome-ignore lint/suspicious/noExplicitAny: the helper exercises several HTTP response shapes
type Answer = Record<string, any>;
type Said<K extends TemporaryFixCommand["kind"]> = Extract<
  TemporaryFixCommand,
  { kind: K }
>;
export type Sent = TemporaryFixDecision;

export const at = () => new Date().toISOString();
export const mark = (fix: FixRef, over: Partial<Said<"mark">> = {}) =>
  ({ id: randomUUID(), at: at(), fix, kind: "mark", ...over }) as const;
export const link = (
  fix: FixRef,
  repair_id: string,
  over: Partial<Said<"link">> = {},
) =>
  ({
    id: randomUUID(),
    at: at(),
    fix,
    kind: "link",
    repair_id,
    ...over,
  }) as const;
export const answer = (
  fix: FixRef,
  repair_id: string,
  over: Partial<Said<"answer">> = {},
): Said<"answer"> => ({
  id: randomUUID(),
  at: at(),
  fix,
  kind: "answer",
  repair_id,
  repair_round: 0,
  answer: "yes",
  replaces: [],
  ...over,
});
export const resolve = (fix: FixRef, over: Partial<Said<"resolve">> = {}) =>
  ({
    id: randomUUID(),
    at: at(),
    fix,
    kind: "resolve",
    reason: "Pipe replaced in the shutdown",
    ...over,
  }) as const;

/** The change a phone sends for a command: its id is the record's. */
export function changeOf(
  command: TemporaryFixCommand,
  site_id: string,
  over: Partial<Change> = {},
): Change {
  const { id, at, fix, ...said } = command;
  return {
    change_id: randomUUID(),
    table: "temporary_fix_record",
    record_id: id,
    site_id,
    op: "create",
    fields: { ...fix, ...said, decided_at: at } as Change["fields"],
    base: {},
    made_at: at,
    made_offline: true,
    ...over,
  };
}

export const kept = (sent: Sent) => {
  assert.ok("record" in sent, JSON.stringify(sent));
  return sent.record;
};

export async function startPlant(
  options: Parameters<typeof startSyncHarness>[0] = {},
) {
  const h = await startSyncHarness(options);
  const site = (await h.createSite("Sample Works", [])).id;
  const otherSite = (await h.createSite("Sample Mill", [])).id;
  await noCloseOutRequired(h.appPool, site);
  await noCloseOutRequired(h.appPool, otherSite);
  const people = new Map<string, { id: string; token: string }>([
    ["Ada", { id: h.admin, token: (await h.signIn(h.admin)).token }],
  ]);
  const places = new Map<string, string>();
  for (const where of [site, otherSite])
    places.set(
      where,
      await withActor(
        h.appPool,
        h.admin,
        async (tx) =>
          (await createRecord(tx, "location", { site_id: where, name: "Bay" }))
            .id,
      ),
    );

  const person = (who: string) => {
    const found = people.get(who);
    assert.ok(found, `no ${who}`);
    return found.id;
  };
  async function member(name: string, roles: Role[], where = site) {
    const id = await h.person(name);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: where,
        person_id: id,
        roles,
      }),
    );
    people.set(name, { id, token: (await h.signIn(id)).token });
    return name;
  }
  await member("Dana", ["Technician"]);
  await member("Luis", ["Technician"]);
  await member("Priya", ["Supervisor"]);
  await member("Paul", ["Planner"]);
  await member("Vera", ["Viewer"]);

  async function raw(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(people.get(who)?.token ?? ""),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Answer };
  }
  async function api(...args: Parameters<typeof raw>): Promise<Answer> {
    const res = await raw(...args);
    assert.ok(
      res.status < 300,
      `${args[1]} ${args[2]}: ${res.status} ${JSON.stringify(res.body)}`,
    );
    return res.body;
  }

  const move = (
    who: string,
    order: string,
    kind: string,
    from: string,
    reason?: string,
  ) =>
    api(who, "POST", `/api/work-orders/${order}/${kind}`, {
      from,
      ...(reason && { reason }),
    });
  const complete = (order: string, who = "Priya") =>
    move(who, order, "complete", "in_progress");
  const close = (order: string) => move("Priya", order, "close", "complete");
  const reopen = (order: string) =>
    move("Priya", order, "reopen", "closed", "It leaks again");
  const back = (order: string) =>
    move("Priya", order, "back", "complete", "It leaks again");
  const cancel = (order: string, from = "in_progress") =>
    move("Priya", order, "cancel", from, "Raised twice");

  /** A work order under way, led by `lead`. */
  async function job(lead = "Dana", title = "Clamp leaking pipe", more = {}) {
    const made = await api("Paul", "POST", `/api/sites/${site}/work-orders`, {
      asset_id: null,
      location_id: places.get(site),
      title,
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      ...more,
    });
    const id = made.work_order.id as string;
    await api("Paul", "PATCH", `/api/work-orders/${id}`, {
      lead_id: person(lead),
      assignee_ids: [],
    });
    await move("Paul", id, "plan", "approved");
    await readyToSchedule(h.appPool, person("Paul"), id);
    await move("Paul", id, "schedule", "planned");
    await move("Priya", id, "start", "scheduled");
    return id;
  }

  const send = (who: string, command: TemporaryFixCommand, where = site) =>
    withActor(h.appPool, person(who), (tx) =>
      applyTemporaryFix(tx, where, command),
    );

  /** A fix marked by Dana, and a repair Luis leads, linked to it. */
  async function linked() {
    const order = await job();
    const repair = await job("Luis", "Replace pipe");
    const fix = { work_order_id: order, round: 0 };
    kept(await send("Dana", mark(fix)));
    kept(await send("Paul", link(fix, repair)));
    return { fix, order, repair };
  }

  /** The rows and receipts that name a work order, with the audit's entries. */
  async function stored(order: string) {
    const all = async (sql: string) => (await h.pool.query(sql, [order])).rows;
    return {
      records: await all(
        "SELECT * FROM temporary_fix_record WHERE work_order_id = $1 ORDER BY sync_seq",
      ),
      receipts: await all(
        `SELECT change_id, person_id, record_id FROM sync_change
         WHERE payload ->> 'op' = 'temporary_fix'
           AND payload #>> '{command,fix,work_order_id}' = $1 ORDER BY sync_seq`,
      ),
      audited: await all(
        `SELECT created_by, action, after_value FROM audit_entry
         WHERE table_name = 'temporary_fix_record' AND after_value ->> 'work_order_id' = $1`,
      ),
    };
  }

  /** How many of this database's sessions wait for a lock. */
  async function waiting() {
    const { rows } = await h.pool.query<{ n: number }>(
      `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l
       JOIN pg_stat_activity a ON a.pid = l.pid
       WHERE NOT l.granted AND a.datname = current_database()`,
    );
    return rows[0]?.n ?? 0;
  }

  /** Until this many sessions wait for a lock. */
  async function waits(count: number) {
    const until = Date.now() + 10_000;
    while ((await waiting()) < count) {
      assert.ok(Date.now() < until, `${count} never waited`);
      await new Promise((done) => setTimeout(done, 5));
    }
  }

  /**
   * Runs `acts` on connections of their own at the same time, and decides who
   * goes first: each is waiting for the row before the next one starts.
   */
  async function inTurn<T extends unknown[]>(
    table: "person" | "work_order" | "sync_conflict",
    id: string,
    ...acts: { [K in keyof T]: () => Promise<T[K]> }
  ): Promise<T> {
    const gate = await h.pool.connect();
    const going: Promise<unknown>[] = [];
    try {
      await gate.query("BEGIN");
      await gate.query(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
      for (const act of acts) {
        const one = act();
        one.catch(() => {});
        going.push(one);
        await waits(going.length);
      }
    } finally {
      await gate.query("COMMIT");
      gate.release();
    }
    return (await Promise.all(going)) as T;
  }

  /** Changes rows no writer could, as their owner, with the triggers off. */
  async function directly(table: string, sql: string, params: unknown[]) {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      const { rowCount } = await client.query(sql, params);
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      await client.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
      await client.query("COMMIT");
      assert.ok(rowCount, "it changed something");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  const setRoles = (who: string, roles: Role[], from: Role[]) =>
    api("Ada", "PATCH", `/api/people/${person(who)}/roles`, {
      scope: "site",
      site_id: site,
      roles,
      from,
    });

  return {
    h,
    site,
    otherSite,
    people,
    person,
    member,
    raw,
    api,
    move,
    complete,
    close,
    reopen,
    back,
    cancel,
    job,
    send,
    linked,
    stored,
    waits,
    inTurn,
    directly,
    setRoles,
  };
}
export type Plant = Awaited<ReturnType<typeof startPlant>>;
export type Harness = SyncHarness;
