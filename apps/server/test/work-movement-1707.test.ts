import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  isBacklogOrder,
  moveFrom,
  type Role,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
} from "@hum/session";
import {
  type WorkMovement,
  workMovementKinds,
} from "@hum/session/work-movement";
import type { Pool } from "pg";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import { undoImportedWorkOrders } from "../src/import-work-order-undo.ts";
import {
  createWorkMovementService,
  MAX_WORK_BUCKETS,
  type WorkBucket,
  type WorkMovementAnswer,
  type WorkMovementJobs,
  type WorkMovementMoves,
  type WorkSeries,
} from "../src/work-movement.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Work done through the real routes and a real phone store, then put on the
// day it stands for. The site is in Chicago, six hours behind UTC in December.
const NOW = "2026-12-15T15:00:00.000Z";
const HISTORY = "2026-10-01T15:00:00Z";
const BEFORE = "2026-12-08T15:00:00Z";
const THURSDAY = "2026-12-10T15:00:00Z";
const FRIDAY = "2026-12-11T20:00:00.000Z";
const MONDAY = "2026-12-14T15:00:00Z";
const DAYS = "from=2026-12-10&to=2026-12-14";
const FRIDAY_ONLY = "from=2026-12-11&to=2026-12-11";
const MONDAY_ONLY = "from=2026-12-14&to=2026-12-14";
const WEEK = "2026-12-14";
const REASON = { reason: "Belt still slips" };

let h: SyncHarness;
let planner: string;
let technician: string;
let outsider: string;
let requester: string;
let site: string;
let line: string;
let press: string;
let filler: string;
let tokens: Map<string, string>;
let members: Map<string, string>;
let files = 0;
let clock = Date.parse(NOW);

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  planner = await h.person("Priya Planner");
  technician = await h.person("Dana Technician");
  outsider = await h.person("Olive Outsider");
  requester = await h.person("Remy Requester");
  tokens = new Map();
  for (const person of [planner, technician, outsider, requester, h.admin])
    tokens.set(person, (await h.signIn(person)).token);
});
after(() => h?.close());

/** Runs `step`, then puts every event and change it made at `at`. */
async function on<T>(at: string, step: () => Promise<T>): Promise<T> {
  const last = async (table: string, column: string) =>
    (
      await h.pool.query<{ last: string }>(
        `SELECT coalesce(max(${column}), 0)::text AS last FROM ${table}`,
      )
    ).rows[0]?.last;
  const events = await last("work_order_event", "sync_seq");
  const entries = await last("audit_entry", "id");
  const result = await step();
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `UPDATE work_order_event SET created_at = $2, made_at = least(made_at, $2)
       WHERE sync_seq > $1`,
      [events, at],
    );
    await client.query("UPDATE audit_entry SET created_at = $2 WHERE id > $1", [
      entries,
      at,
    ]);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  return result;
}

beforeEach(async () => {
  clock = Date.parse(NOW);
  await on(HISTORY, async () => {
    site = (await h.createSite("Example Bottling 1", [], [], "America/Chicago"))
      .id;
    await noCloseOutRequired(h.pool, site);
    members = new Map();
    await withActor(h.pool, h.admin, async (tx) => {
      const roles: [string, Role[]][] = [
        [planner, ["Planner", "Supervisor"]],
        [technician, ["Technician"]],
        [requester, ["Requester"]],
      ];
      for (const [person_id, held] of roles) {
        const member = await createRecord(tx, "site_member", {
          site_id: site,
          person_id,
          roles: held,
        });
        members.set(person_id, member.id);
      }
      const place = async (name: string, parent_id?: string) =>
        (
          await createRecord(tx, "location", {
            site_id: site,
            name,
            ...(parent_id && { parent_id }),
          })
        ).id as string;
      line = await place("Line 3");
      const asset = async (name: string, location_id: string) =>
        (await createRecord(tx, "asset", { site_id: site, name, location_id }))
          .id as string;
      press = await asset("Press PR-1", await place("Press bay", line));
      filler = await asset("Filler F-1", await place("Filling hall"));
    });
  });
});

/** Changes rows as no route lets anyone, past the database's own rules. */
async function rewrite(sql: string, values: unknown[] = []) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const make = (title: string, over: Record<string, unknown> = {}) =>
  withActor(h.appPool, planner, async (tx) => {
    const { id } = await createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: press,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      ...over,
    });
    return id as string;
  });

async function call(
  person: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(
    `http://hum.test/api${path}`,
    {
      method,
      headers: {
        accept: "application/json, text/event-stream",
        ...callHeaders(h.bearer(tokens.get(person) ?? person)),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const text = await res.text();
  const json = /^[{[]/.test(text) ? text : text.match(/^data: (.+)$/m)?.[1];
  return { status: res.status, body: JSON.parse(json ?? "null") as unknown };
}

/** One read by its MCP tool, as the key's agent. */
async function tool<T>(key: string, name: string, input: object) {
  const { body } = await call(key, "POST", "/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: input },
  });
  const { result } = body as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  return {
    refused: result.isError === true,
    body: JSON.parse(result.content[0]?.text ?? "null") as T,
  };
}

async function ok<T>(...asked: Parameters<typeof call>): Promise<T> {
  const { status, body } = await call(...asked);
  assert.ok(status < 300, `${asked[2]}: ${status} ${JSON.stringify(body)}`);
  return body as T;
}

const move = (
  id: string,
  kind: WorkOrderMoveKind,
  from: WorkOrderStatus,
  why: object = {},
) => ok(planner, "POST", `/work-orders/${id}/${kind}`, { from, ...why });

const complete = (id: string) => move(id, "complete", "in_progress");
const close = (id: string) => move(id, "close", "complete");
const cancel = (id: string, from: WorkOrderStatus) =>
  move(id, "cancel", from, REASON);

async function start(id: string) {
  await move(id, "plan", "approved");
  await readyToSchedule(h.pool, planner, id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled");
}
async function finish(id: string) {
  await start(id);
  await complete(id);
}

const read = (query: string, person = planner) =>
  ok<WorkMovementAnswer>(
    person,
    "GET",
    `/sites/${site}/work-movement?${query}`,
  );
const jobsOf = (query: string, person = planner) =>
  ok<WorkMovementJobs>(
    person,
    "GET",
    `/sites/${site}/work-movement/jobs?${query}`,
  );

const addAgent = () =>
  ok<{ agent: { id: string }; key: { key: string } }>(
    h.admin,
    "POST",
    "/agents",
    {
      kind: "agent",
      name: `Reader ${randomUUID()}`,
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Viewer"] }],
      company_role: null,
    },
  );

const pageAt = (query: string, cursor: string | null) =>
  `/sites/${site}/work-movement/jobs?${query}${cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`}`;

/** Every page of the list, following each one's cursor. */
async function pagesOf(
  query: string,
  person = planner,
  from: string | null = null,
) {
  const pages: WorkMovementJobs[] = [];
  let cursor = from;
  do {
    const page: WorkMovementJobs = await ok(
      person,
      "GET",
      pageAt(query, cursor),
    );
    pages.push(page);
    cursor = page.next_cursor ?? null;
  } while (cursor !== null && pages.length < 50);
  return pages;
}

const cursorOf = ({ next_cursor }: WorkMovementJobs): string => {
  assert.ok(next_cursor);
  return next_cursor;
};
const idsOf = (pages: WorkMovementJobs[]) =>
  pages.flatMap(({ jobs }) => jobs.map(({ id }) => id));

async function refusal(person: string, path: string) {
  const { status, body } = await call(person, "GET", path);
  const { error, message } = body as { error: string; message?: string };
  return { status, error, message };
}
const CHANGED = {
  status: 409,
  error: "records_changed",
  message:
    "This list changed while it was being read. Start again from the first page.",
};
const INVALID = {
  status: 400,
  error: "cursor_invalid",
  message:
    "This cursor isn’t for this list. Send next_cursor as Hum gave it, with the same address and filters.",
};

/** Work orders brought in from a file, through the import's own writer. */
const bring = (...orders: Partial<ValidWorkOrder["order"]>[]) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const id = randomUUID();
    const role = { role: "Admin", company: true };
    await setAuditContext(tx, {
      role,
      source: {
        kind: "import",
        id,
        name: "orders.csv",
        by: { personId: tx.actor, role },
      },
    });
    await createRecord(tx, "import_batch", {
      id,
      site_id: site,
      number: ++files,
      kind: "asset",
      file_name: "orders.csv",
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    const batch = { id, site_id: site };
    const rows = orders.map(
      (order, at): ValidWorkOrder => ({
        result: "valid",
        source_id: null,
        rows: [at + 2],
        origins: [{ source: "orders.csv", row: at + 2 }],
        people: [],
        order: {
          imported: true,
          site_id: site,
          asset_id: press,
          location_id: line,
          title: "Fan rattles",
          description: null,
          estimated_hours: null,
          work_type: "breakdown",
          urgency: "normal",
          priority: 3,
          status: "closed",
          assignee_ids: [],
          history: [],
          ...order,
        },
      }),
    );
    await writeImportedWorkOrders(tx, batch, rows);
    return batch;
  });
type Sum = [
  opening: number,
  added: number,
  returned: number,
  finished: number,
  cancelled: number,
  closing: number,
];

/** The period's figures, once they add up and its list of work orders gives the same ones. */
async function reconciled(query: string): Promise<Sum> {
  const { current } = await read(query);
  assert.ok(current?.state === "known", JSON.stringify(current));
  const { opening, closing, returned, finished, cancelled } = current;
  assert.equal(
    opening + current.new + returned - finished - cancelled,
    closing,
    "opening + new + returned - finished - cancelled = closing",
  );
  const { jobs } = await jobsOf(query);
  const made = jobs.flatMap(({ moves }) => moves.map(({ kind }) => kind));
  const count = (kind: string) => made.filter((each) => each === kind).length;
  assert.deepEqual(
    [
      jobs.filter((job) => job.unfinished_at_start).length,
      count("new"),
      count("returned"),
      count("finished"),
      count("cancelled"),
      jobs.filter((job) => job.unfinished_at_end).length,
    ],
    [opening, current.new, returned, finished, cancelled, closing],
  );
  assert.equal(
    jobs.filter(({ moves }) => moves.length > 0).length,
    current.jobs.moved,
  );
  return [opening, current.new, returned, finished, cancelled, closing];
}

const known = (movement: WorkMovement | null) => {
  assert.ok(movement?.state === "known", JSON.stringify(movement));
  return movement;
};

describe("work for selected dates (#1707)", () => {
  it("one unfinished, two added, two finished and one reopened leaves two, then one once one is cancelled", async () => {
    const old = await on(BEFORE, () => make("Replace belt"));
    const [first, second] = await on(THURSDAY, async () => [
      await make("Fit guard"),
      await make("Grease chain"),
    ]);
    await on(FRIDAY, async () => {
      for (const id of [first, second]) {
        await finish(id);
        await close(id);
      }
    });
    await on(MONDAY, () => move(first, "reopen", "closed", REASON));
    assert.deepEqual(await reconciled(DAYS), [1, 2, 1, 2, 0, 2]);
    await on(MONDAY, () => cancel(old, "approved"));
    assert.deepEqual(await reconciled(DAYS), [1, 2, 1, 2, 1, 1]);
    // Each day's closing is the next one's opening.
    assert.deepEqual(
      await reconciled("from=2026-12-10&to=2026-12-10"),
      [1, 2, 0, 0, 0, 3],
    );
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [3, 0, 0, 2, 0, 1]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [1, 0, 1, 0, 1, 1]);
    const { now, previous } = await read(DAYS);
    assert.equal(now.unfinished, 1);
    assert.equal(known(previous).closing, 1);
  });

  it("a finish made offline on Friday stays on Friday, however late it syncs and is signed off", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    const phone = await h.device(technician, `offline-${randomUUID()}`);
    await phone.engine.syncUntilDrained();
    phone.store.command("work_order", id, {
      ...moveFrom("in_progress", "complete"),
    });
    const change = {
      ...phone.store.outbox()[0]?.change,
      made_at: FRIDAY,
      made_offline: true,
    };
    const push = () =>
      ok<{ receipts: { outcome: string }[] }>(
        technician,
        "POST",
        "/sync/push",
        { changes: [change] },
      );
    await on(MONDAY, async () => {
      assert.equal((await push()).receipts[0]?.outcome, "applied");
      // The phone never heard back, so it sends the same change again.
      assert.equal((await push()).receipts[0]?.outcome, "applied");
    });
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [1, 0, 0, 1, 0, 0]);
    assert.equal((await read(FRIDAY_ONLY)).now.awaiting_sign_off, 1);
    await on(MONDAY, () => close(id));
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [1, 0, 0, 1, 0, 0]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [0, 0, 0, 0, 0, 0]);
    assert.equal((await read(MONDAY_ONLY)).now.awaiting_sign_off, 0);
    assert.deepEqual(
      (await jobsOf(FRIDAY_ONLY)).jobs.map(({ moves }) => moves),
      [[{ kind: "finished", at: FRIDAY }]],
    );
  });

  it("a reopened work order that is finished again counts a second finish", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await finish(made);
      await close(made);
      return made;
    });
    await on(FRIDAY, () => move(id, "reopen", "closed", REASON));
    await on(MONDAY, () => complete(id));
    assert.deepEqual(await reconciled(DAYS), [0, 0, 1, 1, 0, 0]);
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [0, 0, 1, 0, 0, 1]);
    assert.deepEqual(
      await reconciled("from=2026-12-01&to=2026-12-14"),
      [0, 1, 1, 2, 0, 0],
    );
  });

  it("finished, moved back from Complete and finished again is one work order, two finishes and one return", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    await on(THURSDAY, () => complete(id));
    await on(FRIDAY, () => move(id, "back", "complete", REASON));
    await on(MONDAY, () => complete(id));
    assert.deepEqual(await reconciled(DAYS), [1, 0, 1, 2, 0, 0]);
    assert.deepEqual(known((await read(DAYS)).current).jobs, {
      moved: 1,
      finished: 1,
      unplaced: 0,
    });
    assert.equal((await read(DAYS)).now.unfinished, 0);
  });

  it("Scheduled back to Planned returns nothing, and neither does a hold", async () => {
    const [back, held] = await on(BEFORE, async () => {
      const ids = [await make("Fit guard"), await make("Grease chain")];
      for (const id of ids) {
        await move(id, "plan", "approved");
        await readyToSchedule(h.pool, planner, id);
        await move(id, "schedule", "planned");
      }
      return ids as [string, string];
    });
    await on(FRIDAY, async () => {
      await move(back, "back", "scheduled", REASON);
      await move(held, "start", "scheduled");
      await ok(planner, "POST", `/work-orders/${held}/hold`, {
        from: "in_progress",
        reason_key: "parts",
      });
    });
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 0, 0, 2]);
    const { now } = await read(DAYS);
    assert.deepEqual([now.unfinished, now.on_hold, now.backlog], [2, 1, 1]);
    await on(MONDAY, () => cancel(held, "on_hold"));
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 0, 1, 1]);
  });

  it("finished work can't be cancelled, so a refused try changes no figure", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    await on(FRIDAY, () => complete(id));
    const refused = await call(planner, "POST", `/work-orders/${id}/cancel`, {
      from: "complete",
      ...REASON,
    });
    assert.ok(refused.status >= 400);
    assert.deepEqual(await reconciled(DAYS), [1, 0, 0, 1, 0, 0]);
  });

  it("a request counts once it becomes a work order", async () => {
    const [waiting, taken] = await on(BEFORE, () =>
      withActor(h.appPool, planner, async (tx) => {
        const ask = (description: string) =>
          createRecord(tx, "request", {
            id: randomUUID(),
            site_id: site,
            asset_id: press,
            location_id: line,
            description,
            token_hash: randomUUID().replaceAll("-", "").repeat(2),
            device_hash: "b".repeat(64),
            ip_hash: "b".repeat(64),
          });
        return [(await ask("Oil on floor")).id, (await ask("Loud hum")).id];
      }),
    );
    assert.ok(waiting);
    assert.deepEqual(await reconciled(DAYS), [0, 0, 0, 0, 0, 0]);
    await on(FRIDAY, () =>
      ok(planner, "POST", `/requests/${taken}/decision`, {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Find the hum",
        work_type: "corrective",
        urgency: "normal",
      }),
    );
    assert.deepEqual(await reconciled(DAYS), [0, 1, 0, 0, 0, 1]);
  });

  it("a site day ends at the site's midnight, on the days the clocks change too", async () => {
    // Clocks went back on 1 November 2026: that day has 25 hours.
    await on("2026-11-01T04:59:59Z", () => make("Late on 31 October"));
    await on("2026-11-01T05:00:00Z", () => make("First on 1 November"));
    await on("2026-11-02T05:59:59Z", () => make("Last on 1 November"));
    await on("2026-11-02T06:00:00Z", () => make("First on 2 November"));
    assert.deepEqual(
      await reconciled("from=2026-11-01&to=2026-11-01"),
      [1, 2, 0, 0, 0, 3],
    );
    assert.deepEqual(
      await reconciled("from=2026-11-02&to=2026-11-02"),
      [3, 1, 0, 0, 0, 4],
    );
  });

  it("says the opening isn't known when the dates start before the site's records, and still says what is unfinished now", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const { current, now } = await read("from=2026-09-01&to=2026-12-15");
    assert.ok(current?.state === "incomplete");
    assert.deepEqual(
      [current.why, current.opening, current.closing, current.new],
      ["before_history", null, 1, 1],
    );
    assert.equal(current.recorded_from, new Date(HISTORY).toISOString());
    assert.deepEqual([now.as_of, now.unfinished], [NOW, 1]);
    const early = await read("from=2026-09-01&to=2026-09-10");
    assert.deepEqual(
      [early.current?.opening, early.current?.closing],
      [null, null],
    );
  });

  it("imported work moves on the days its file says, and leaves with the import's Undo", async () => {
    const batch = await on(MONDAY, () =>
      bring(
        { created_on: "2026-12-10", completed_on: "2026-12-11" },
        { created_on: "2026-12-08", closed_on: "2026-12-11" },
        { status: "approved", created_on: "2026-12-10" },
      ),
    );
    assert.deepEqual(await reconciled(DAYS), [1, 2, 0, 2, 0, 1]);
    assert.deepEqual(await reconciled(MONDAY_ONLY), [1, 0, 0, 0, 0, 1]);
    const undated = await on(MONDAY, () => bring({}));
    const { current } = await read(DAYS);
    assert.ok(current?.state === "incomplete");
    assert.deepEqual(
      [current.why, current.opening, current.closing, current.jobs.unplaced],
      ["unknown_dates", null, 1, 1],
    );
    for (const each of [undated, batch])
      await on(MONDAY, () =>
        withActor(h.appPool, h.admin, (tx) => undoImportedWorkOrders(tx, each)),
      );
    assert.deepEqual(await reconciled(DAYS), [0, 0, 0, 0, 0, 0]);
  });

  it("imported work whose own dates contradict each other has no known day, before, across or after them", async () => {
    // Brought in on Monday 14 December, so only Tuesday is safely after it.
    const TUESDAY = "from=2026-12-15&to=2026-12-15";
    const EARLIER = "from=2026-12-01&to=2026-12-05";
    const ACROSS = "from=2026-12-08&to=2026-12-09";
    const LATER = "from=2026-12-11&to=2026-12-12";
    type Days = Partial<ValidWorkOrder["order"]>;
    const cases: [what: string, order: Days, unknown: string[]][] = [
      [
        "completed before it was created",
        { created_on: "2026-12-09", completed_on: "2026-12-08" },
        [EARLIER, ACROSS, LATER, DAYS],
      ],
      [
        "closed before it was created",
        { created_on: "2026-12-09", closed_on: "2026-12-08" },
        [EARLIER, ACROSS, LATER, DAYS],
      ],
      [
        "closed before it was completed, so only its finish is in doubt",
        {
          created_on: "2026-12-08",
          completed_on: "2026-12-10",
          closed_on: "2026-12-09",
        },
        [ACROSS, LATER, DAYS],
      ],
      [
        "completed after the import",
        { created_on: "2026-12-08", completed_on: "2026-12-20" },
        [ACROSS, LATER, DAYS],
      ],
      [
        "created after the import",
        { status: "approved", created_on: "2026-12-20" },
        [EARLIER, ACROSS, LATER, DAYS],
      ],
    ];
    for (const [what, order, unknown] of cases) {
      const batch = await on(MONDAY, () => bring(order));
      for (const query of [EARLIER, ACROSS, LATER, DAYS, TUESDAY]) {
        const label = `${what}: ${query}`;
        const { current } = await read(`${query}&compare=none`);
        const list = await jobsOf(query);
        assert.deepEqual(list.current, current, label);
        assert.ok(current, label);
        if (!unknown.includes(query)) {
          assert.equal(current.state, "known", label);
          assert.equal(current.jobs.unplaced, 0, label);
          continue;
        }
        assert.ok(current.state === "incomplete", label);
        assert.deepEqual(
          [current.why, current.finished, current.jobs.unplaced],
          ["unknown_dates", 0, 1],
          label,
        );
        const [row] = list.jobs;
        assert.ok(row, label);
        assert.ok(
          row.unfinished_at_start === null || row.unfinished_at_end === null,
          label,
        );
        assert.ok(!row.moves.some(({ kind }) => kind === "finished"), label);
      }
      await on(MONDAY, () =>
        withActor(h.appPool, h.admin, (tx) =>
          undoImportedWorkOrders(tx, batch),
        ),
      );
    }
    // Same day, closed later than completed, and the import's own day all fit.
    await on(MONDAY, () =>
      bring(
        { created_on: "2026-12-11", completed_on: "2026-12-11" },
        {
          created_on: "2026-12-10",
          completed_on: "2026-12-11",
          closed_on: "2026-12-13",
        },
        { created_on: "2026-12-14", closed_on: "2026-12-14" },
      ),
    );
    assert.deepEqual(await reconciled(DAYS), [0, 3, 0, 3, 0, 0]);
    assert.deepEqual(await reconciled(FRIDAY_ONLY), [1, 1, 0, 2, 0, 0]);
  });

  it("the filters keep only their own work orders, and the figures still add up", async () => {
    const mine = await on(BEFORE, () =>
      make("Replace belt", { lead_id: technician, priority: 1 }),
    );
    await on(THURSDAY, () => make("Fit nozzle", { asset_id: filler }));
    await on(FRIDAY, () => finish(mine));
    assert.deepEqual(await reconciled(DAYS), [1, 1, 0, 1, 0, 1]);
    for (const filter of [
      `asset=${press}`,
      `location=${line}`,
      "priority=1",
      `assignee=${technician}`,
    ]) {
      assert.deepEqual(
        await reconciled(`${DAYS}&${filter}`),
        [1, 0, 0, 1, 0, 0],
        filter,
      );
      const { scope, now } = await read(`${DAYS}&${filter}`);
      assert.deepEqual([scope, now.unfinished], ["subset", 0]);
    }
    assert.deepEqual(
      await reconciled(`${DAYS}&asset=${filler}`),
      [0, 1, 0, 0, 0, 1],
    );
    assert.deepEqual(
      await reconciled(`${DAYS}&asset=${randomUUID()}`),
      [0, 0, 0, 0, 0, 0],
    );
  });

  it("answers for a day, a week, a month and the last so many days, and refuses dates it can't read", async () => {
    await on(FRIDAY, () => make("Fit guard"));
    for (const [query, sum] of [
      ["", [0, 1, 0, 0, 0, 1]],
      ["days=1", [1, 0, 0, 0, 0, 1]],
      ["days=7", [0, 1, 0, 0, 0, 1]],
      ["unit=week", [1, 0, 0, 0, 0, 1]],
      ["unit=month", [0, 1, 0, 0, 0, 1]],
    ] as const)
      assert.deepEqual(await reconciled(query), sum, query);
    assert.equal((await read("days=7&compare=none")).previous, null);
    const ahead = await read("from=2027-01-01&to=2027-01-31");
    assert.deepEqual(
      [ahead.dates.state, ahead.current, ahead.now.unfinished],
      ["not_started", null, 1],
    );
    for (const [query, field] of [
      ["days=0", "days"],
      ["unit=decade", "unit"],
      ["from=2026-12-10", "from"],
      ["from=2026-12-14&to=2026-12-10", "from"],
      ["days=7&unit=week", "period"],
      ["compare=last_year", "compare"],
      ["asset=PR-1", "asset"],
      ["priority=9", "priority"],
    ])
      assert.deepEqual(
        await call(planner, "GET", `/sites/${site}/work-movement?${query}`),
        {
          status: 400,
          body: { error: "bad_request", field, problem: "not_allowed" },
        },
        query,
      );
  });

  it("only people who read the site's records get an answer, and it stops when their access does", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const paths = ["", "/jobs"].map(
      (rest) => `/sites/${site}/work-movement${rest}?${DAYS}`,
    );
    for (const path of paths) {
      for (const person of [outsider, requester])
        assert.deepEqual(await call(person, "GET", path), {
          status: 404,
          body: { error: "not_found" },
        });
      assert.equal((await call(technician, "GET", path)).status, 200);
      assert.equal((await call("not-a-token", "GET", path)).status, 401);
    }
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", members.get(technician) ?? "", {
        roles: ["Requester"],
      }),
    );
    for (const path of paths)
      assert.equal((await call(technician, "GET", path)).status, 404);
  });

  it("keeps the locked week's plan as it was, whatever is chosen, and agrees with Schedule compliance", async () => {
    const [planned, other] = await on(BEFORE, async () => {
      const ids = [
        await make("Fit guard"),
        await make("Grease chain", { asset_id: filler }),
      ] as const;
      for (const id of ids) {
        await move(id, "plan", "approved");
        await readyToSchedule(h.pool, planner, id);
        await withActor(h.pool, planner, (tx) =>
          updateRecord(tx, "work_order", id, { scheduled_day: "2026-12-15" }),
        );
        await move(id, "schedule", "planned");
      }
      return ids;
    });
    assert.equal((await read(DAYS)).now.locked_plan, null);
    const week = `/sites/${site}/weeks/${WEEK}`;
    await on(MONDAY, () => ok(planner, "POST", `${week}/lock`, {}));
    const baseline = async () =>
      await ok<{
        baseline: unknown;
        report: { baselineCount: number; completedCount: number };
      }>(planner, "GET", week);
    const locked = await baseline();
    await on(MONDAY, async () => {
      await move(planned, "start", "scheduled");
      await complete(planned);
      await cancel(other, "scheduled");
    });
    for (const query of [DAYS, FRIDAY_ONLY])
      assert.deepEqual((await read(query)).now.locked_plan, {
        week_start: WEEK,
        planned: 2,
        finished: 1,
      });
    assert.deepEqual((await read(`${DAYS}&asset=${filler}`)).now.locked_plan, {
      week_start: WEEK,
      planned: 1,
      finished: 0,
    });
    const later = await baseline();
    assert.deepEqual(later.baseline, locked.baseline);
    assert.deepEqual(
      [later.report.baselineCount, later.report.completedCount],
      [2, 1],
    );
    assert.deepEqual(await reconciled(DAYS), [2, 0, 0, 1, 1, 0]);
  });

  it("current and overdue work are apart from the dates, and Backlog's own answer agrees", async () => {
    await on(BEFORE, async () => {
      await make("Fit guard", { finish_by: "2026-12-14T00:00:00Z" });
      await start(await make("Grease chain"));
    });
    const old = await read("from=2026-11-01&to=2026-11-10");
    assert.deepEqual(known(old.current).closing, 0);
    assert.deepEqual(old.now, {
      as_of: NOW,
      unfinished: 2,
      overdue: 1,
      on_hold: 0,
      awaiting_sign_off: 0,
      backlog: 1,
      locked_plan: null,
    });
    const backlog = await ok<{ orders: unknown[] }>(
      planner,
      "GET",
      `/sites/${site}/backlog`,
    );
    assert.equal(backlog.orders.length, old.now.backlog);
  });

  it("an agent's key reads the same figures, with statuses under their API names", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    const { key } = await addAgent();
    const [asked, person] = [
      await read(DAYS, key.key),
      await read(DAYS, planner),
    ];
    assert.deepEqual([asked.current, asked.now], [person.current, person.now]);
    const statuses = async (who: string) =>
      (await jobsOf(DAYS, who)).jobs.map(({ status }) => status as string);
    assert.deepEqual(await statuses(key.key), ["to_plan"]);
    assert.deepEqual(await statuses(planner), ["approved"]);
  });
});

describe("pages of the work behind the figures (#1707)", () => {
  /** Seven work orders that share two priorities, one of them finished in the period. */
  async function seven() {
    const ids: string[] = [];
    await on(THURSDAY, async () => {
      for (let n = 0; n < 7; n++)
        ids.push(await make(`Job ${n}`, { priority: n % 2 ? 2 : 3 }));
    });
    await on(FRIDAY, () => finish(ids[0] ?? ""));
    return ids;
  }

  it("join up to the whole list in order, each with the same totals as the summary", async () => {
    await seven();
    const whole = await jobsOf(DAYS);
    const { current } = await read(DAYS);
    assert.equal(whole.next_cursor, null);
    const order = whole.jobs.map(({ priority, code, id }) => [
      priority,
      code,
      id,
    ]);
    assert.deepEqual(
      order,
      [...order].sort((a, b) =>
        JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
      ),
    );
    for (const [limit, sizes] of [
      [1, [1, 1, 1, 1, 1, 1, 1]],
      [3, [3, 3, 1]],
      // A last page that is exactly full is still the last.
      [7, [7]],
      [100, [7]],
    ] as const) {
      const pages = await pagesOf(`${DAYS}&limit=${limit}`);
      assert.deepEqual(
        pages.map(({ jobs }) => jobs.length),
        sizes,
      );
      assert.deepEqual(
        pages.flatMap(({ jobs }) => jobs),
        whole.jobs,
      );
      for (const page of pages)
        assert.deepEqual(
          [page.total, page.current, page.as_of, page.dates],
          [7, current, whole.as_of, whole.dates],
        );
    }
    const two = await pagesOf(`${DAYS}&priority=2&limit=1`);
    const summary = await read(`${DAYS}&priority=2`);
    assert.equal(two.length, 3);
    for (const page of two)
      assert.deepEqual([page.total, page.current], [3, summary.current]);
  });

  it("two pages that each fill up leave no empty third", async () => {
    await seven();
    const pages = await pagesOf(`${DAYS}&priority=3&limit=2`);
    assert.deepEqual(
      pages.map(({ jobs }) => jobs.length),
      [2, 2],
    );
  });

  it("no matching work is one empty page, and so are dates still to come", async () => {
    await seven();
    const none = await jobsOf(`${DAYS}&asset=${filler}&limit=2`);
    assert.deepEqual([none.jobs, none.total, none.next_cursor], [[], 0, null]);
    assert.deepEqual(
      none.current,
      (await read(`${DAYS}&asset=${filler}`)).current,
    );
    const ahead = await jobsOf("from=2027-01-01&to=2027-01-31&limit=2");
    assert.deepEqual(
      [ahead.jobs, ahead.total, ahead.current, ahead.next_cursor],
      [[], 0, null, null],
    );
  });

  it("work orders with no code come last in their priority, by id", async () => {
    const ids = await seven();
    const bare = [1, 3, 5].map((n) => ids[n] ?? "");
    // Every work order has a code today, so this database drops that rule.
    const rule = (what: "DROP" | "SET") =>
      h.pool.query(`ALTER TABLE work_order ALTER COLUMN code ${what} NOT NULL`);
    await rule("DROP");
    try {
      await rewrite(
        "UPDATE work_order SET code = NULL WHERE id = ANY ($1::uuid[])",
        [bare],
      );
      const whole = await jobsOf(DAYS);
      assert.deepEqual(
        idsOf([whole]).slice(0, 3),
        [...bare].sort(),
        "priority 2 comes first, by id",
      );
      for (const limit of [1, 2, 3])
        assert.deepEqual(
          idsOf(await pagesOf(`${DAYS}&limit=${limit}`)),
          idsOf([whole]),
        );
    } finally {
      await rewrite(
        "UPDATE work_order SET code = 'X-' || id WHERE code IS NULL",
      );
      await rule("SET");
    }
  });

  it("holds 100 when no size is asked, 500 at most, and refuses other sizes", async () => {
    await on(THURSDAY, async () => {
      for (let n = 0; n < 101; n++) await make(`Job ${n}`);
    });
    const [first, second, ...rest] = await pagesOf(DAYS);
    assert.deepEqual(
      [first?.jobs.length, second?.jobs.length, rest.length],
      [100, 1, 0],
    );
    assert.equal((await jobsOf(`${DAYS}&limit=500`)).jobs.length, 101);
    for (const limit of ["0", "-1", "501", "2.5", "many", ""])
      assert.deepEqual(
        await refusal(planner, pageAt(`${DAYS}&limit=${limit}`, null)),
        {
          status: 400,
          error: "page_limit_invalid",
          message: "limit is a whole number from 1 to 500.",
        },
        limit,
      );
  });

  it("refuses a cursor that is broken, changed, or from another site, other dates or other filters", async () => {
    await seven();
    const cursor = cursorOf(await jobsOf(`${DAYS}&limit=2`));
    assert.doesNotMatch(
      Buffer.from(cursor, "base64url").toString("latin1") + cursor,
      /Job|WO-|Press/,
    );
    const parts = cursor.split(".");
    const broken = [
      "",
      "x",
      "null",
      "../../etc/passwd",
      "'; DROP TABLE work_order; --",
      "9".repeat(5000),
      `${cursor}.1`,
      parts.slice(1).join("."),
      ...parts.flatMap((_, n) =>
        ["0", "-1", "9999999999999999", "NaN", "\u0000"].map((bad) =>
          parts.with(n, bad).join("."),
        ),
      ),
      // Another place in the same list, and a moment still to come.
      parts.with(1, "3").join("."),
      parts.with(0, String(clock + 1000)).join("."),
    ];
    for (const bad of broken)
      assert.deepEqual(
        await refusal(planner, pageAt(`${DAYS}&limit=2`, bad)),
        INVALID,
        bad.slice(0, 80),
      );
    for (const query of [
      "from=2026-12-09&to=2026-12-14",
      "days=7",
      "",
      `${DAYS}&priority=2`,
      `${DAYS}&asset=${press}`,
    ])
      assert.deepEqual(
        await refusal(planner, pageAt(`${query}&limit=2`, cursor)),
        INVALID,
        query,
      );
    const here = site;
    const other = await h.createSite(
      "Example Bottling 2",
      [planner],
      ["Planner"],
      "America/Chicago",
    );
    site = other.id;
    assert.deepEqual(
      await refusal(planner, pageAt(`${DAYS}&limit=2`, cursor)),
      INVALID,
    );
    site = here;
    // The size isn't part of the list, so a reader may change it.
    const rest = await ok<WorkMovementJobs>(
      planner,
      "GET",
      pageAt(`${DAYS}&limit=500`, cursor),
    );
    assert.deepEqual([rest.jobs.length, rest.next_cursor], [5, null]);
  });

  it("checks who is asking on every page", async () => {
    await seven();
    const cursor = cursorOf(await jobsOf(`${DAYS}&limit=2`, technician));
    const next = pageAt(`${DAYS}&limit=2`, cursor);
    const role = (roles: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", members.get(technician) ?? "", {
          roles,
        }),
      );
    assert.equal((await call("not-a-token", "GET", next)).status, 401);
    for (const person of [outsider, requester])
      for (const path of [next, pageAt(`${DAYS}&limit=2`, "x")])
        assert.deepEqual(await call(person, "GET", path), {
          status: 404,
          body: { error: "not_found" },
        });
    // Another role that reads the site's records reads on.
    await role(["Viewer"]);
    assert.equal((await call(technician, "GET", next)).status, 200);
    await role(["Requester"]);
    assert.equal((await call(technician, "GET", next)).status, 404);
    await role(["Technician"]);
    assert.equal((await call(technician, "GET", next)).status, 200);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", members.get(technician) ?? ""),
    );
    assert.deepEqual(await call(technician, "GET", next), {
      status: 404,
      body: { error: "not_found" },
    });
  });

  it("says to start again when the list changed between two pages", async () => {
    const ids = await seven();
    const query = `${DAYS}&limit=2`;
    const changes: [string, () => Promise<unknown>][] = [
      ["finished", () => finish(ids[1] ?? "")],
      ["cancelled", () => cancel(ids[2] ?? "", "approved")],
      ["added", () => make("Late job")],
      [
        "moved by priority",
        () =>
          ok(planner, "POST", `/work-orders/${ids[3]}/priority`, {
            from: 2,
            to: 1,
            ...REASON,
          }),
      ],
      [
        "renamed",
        () =>
          ok(planner, "PATCH", `/work-orders/${ids[4]}`, { title: "Fit seal" }),
      ],
    ];
    for (const [what, change] of changes) {
      const cursor = cursorOf(await jobsOf(query));
      await on(MONDAY, change);
      assert.deepEqual(
        await refusal(planner, pageAt(query, cursor)),
        CHANGED,
        what,
      );
      const again = await pagesOf(query);
      assert.equal(new Set(idsOf(again)).size, again[0]?.total, what);
    }
    // Work the filters leave out changes nothing here.
    const pressOnly = `${query}&asset=${press}`;
    const cursor = cursorOf(await jobsOf(pressOnly));
    await on(MONDAY, () => make("Fit nozzle", { asset_id: filler }));
    assert.equal(
      (await call(planner, "GET", pageAt(pressOnly, cursor))).status,
      200,
    );
  });

  it("keeps the first page's dates when the clock passes the site's midnight", async () => {
    await seven();
    for (const query of ["days=7&limit=3", "unit=week&limit=3", "limit=3"]) {
      clock = Date.parse(NOW);
      const whole = await jobsOf(query.replace("limit=3", "limit=100"));
      const first = await jobsOf(query);
      // 1 a.m. on 16 December in Chicago.
      clock = Date.parse("2026-12-16T07:00:00Z");
      const later = await pagesOf(query, planner, cursorOf(first));
      assert.deepEqual(
        [first, ...later].flatMap(({ jobs }) => jobs),
        whole.jobs,
      );
      for (const page of later)
        assert.deepEqual(
          [page.as_of, page.dates, page.total, page.current],
          [NOW, first.dates, whole.total, whole.current],
        );
      assert.notDeepEqual((await jobsOf(query)).dates, first.dates);
    }
  });

  it("an agent pages the same way over the API and MCP, until its site is taken away", async () => {
    await seven();
    const { agent, key } = await addAgent();
    const whole = (await pagesOf(DAYS, key.key))[0];
    assert.ok(whole);
    const api = await pagesOf(`${DAYS}&limit=3`, key.key);
    const input = {
      site_id: site,
      from: "2026-12-10",
      to: "2026-12-14",
      limit: 3,
    };
    const mcp: WorkMovementJobs[] = [];
    let cursor: string | null = null;
    do {
      const page: { refused: boolean; body: WorkMovementJobs } = await tool(
        key.key,
        "list_work_movement_jobs",
        { ...input, ...(cursor !== null && { cursor }) },
      );
      assert.equal(page.refused, false, JSON.stringify(page.body));
      mcp.push(page.body);
      cursor = page.body.next_cursor ?? null;
    } while (cursor !== null);
    assert.deepEqual(mcp, api);
    assert.deepEqual(
      mcp.map(({ jobs }) => jobs.length),
      [3, 3, 1],
    );
    assert.deepEqual(
      mcp.flatMap(({ jobs }) => jobs),
      whole.jobs,
    );
    const summary = await read(DAYS);
    for (const page of mcp)
      assert.deepEqual([page.total, page.current], [7, summary.current]);

    const held = cursorOf(mcp[0] as WorkMovementJobs);
    const next = () =>
      tool<{ error: string; message: string }>(
        key.key,
        "list_work_movement_jobs",
        { ...input, cursor: held },
      );
    const wrong = await tool<{ error: string }>(
      key.key,
      "list_work_movement_jobs",
      { ...input, to: "2026-12-13", cursor: held },
    );
    assert.deepEqual([wrong.refused, wrong.body.error], [true, INVALID.error]);
    await on(MONDAY, () => make("Late job"));
    const changed = await next();
    assert.deepEqual(
      [changed.refused, changed.body.error, changed.body.message],
      [true, CHANGED.error, CHANGED.message],
    );
    const fresh = await jobsOf(`${DAYS}&limit=3`, key.key);
    const path = pageAt(`${DAYS}&limit=3`, cursorOf(fresh));
    assert.equal((await call(key.key, "GET", path)).status, 200);
    await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, agent.id],
      );
      assert.ok(rows[0]);
      await removeRecord(tx, "site_member", rows[0].id);
    });
    assert.deepEqual((await refusal(key.key, path)).status, 404);
    const gone = await tool<WorkMovementJobs>(
      key.key,
      "list_work_movement_jobs",
      { ...input, cursor: cursorOf(fresh) },
    );
    assert.deepEqual([gone.refused, gone.body.jobs], [true, undefined]);
  });

  it("says to start again when a program a title quotes is renamed, on a page already read or still to come", async () => {
    await seven();
    const [first, last, unrelated, reader] = [
      await addAgent(),
      await addAgent(),
      await addAgent(),
      await addAgent(),
    ];
    const [early, late] = await on(THURSDAY, async () => [
      await quoting(first.agent.id, "Bearing is loud", 1),
      await quoting(last.agent.id, "Belt has worn", 4),
    ]);
    assert.ok(early && late);
    const key = reader.key.key;
    const query = `${DAYS}&limit=3`;
    const input = {
      site_id: site,
      from: "2026-12-10",
      to: "2026-12-14",
      limit: 3,
    };
    const whole = await jobsOf(DAYS);
    assert.deepEqual(
      [whole.jobs[0]?.id, whole.jobs.at(-1)?.id],
      [early.id, late.id],
    );
    assert.ok(whole.jobs[0]?.title_by && whole.jobs.at(-1)?.title_by);
    const mcp = (cursor?: string) =>
      tool<WorkMovementJobs & { error?: string; message?: string }>(
        key,
        "list_work_movement_jobs",
        { ...input, ...(cursor && { cursor }) },
      );
    for (const [where, { agent }] of [
      ["a page already read", first],
      ["a page still to come", last],
    ] as const) {
      const person = cursorOf(await jobsOf(query));
      const program = cursorOf(await jobsOf(query, key));
      const overMcp = cursorOf((await mcp()).body);
      await rename(unrelated.agent.id, `Unrelated ${randomUUID()}`);
      assert.equal(
        (await call(planner, "GET", pageAt(query, person))).status,
        200,
        where,
      );
      assert.equal((await mcp(overMcp)).refused, false, where);
      await rename(agent.id, `Renamed ${randomUUID()}`);
      assert.deepEqual(
        await refusal(planner, pageAt(query, person)),
        CHANGED,
        where,
      );
      assert.deepEqual(
        await refusal(key, pageAt(query, program)),
        CHANGED,
        where,
      );
      const refused = await mcp(overMcp);
      assert.deepEqual(
        [refused.refused, refused.body.error, refused.body.message],
        [true, CHANGED.error, CHANGED.message],
        where,
      );
    }
    // Reading again gives the names there are now, the same on every page.
    assert.deepEqual(
      (await pagesOf(query)).flatMap(({ jobs }) => jobs),
      (await jobsOf(DAYS)).jobs,
    );
  });

  it("says to start again when any field of any job, a figure or the dates change", async () => {
    await seven();
    const { agent } = await addAgent();
    const quoted = await on(THURSDAY, () =>
      quoting(agent.id, "Belt has worn", 4),
    );
    await on(FRIDAY, () => finish(quoted.id));
    const query = `${DAYS}&limit=2`;
    const order = (set: string) => () =>
      rewrite(`UPDATE work_order SET ${set} WHERE id = $1`, [quoted.id]);
    const event = (set: string, to: string) => () =>
      rewrite(
        `UPDATE work_order_event SET ${set} WHERE work_order_id = $1 AND to_status = $2`,
        [quoted.id, to],
      );
    const asset = (set: string) => () =>
      rewrite(`UPDATE asset SET ${set} WHERE id = $1`, [press]);
    // The last job in the list, so each change is on a page still to come.
    const changes: [field: string, change: () => Promise<unknown>][] = [
      ["jobs.code", order("code = 'WO-9001'")],
      ["jobs.asset.code", asset("code = 'PR-0901'")],
      ["jobs.asset.name", asset("name = 'Press PR-1A'")],
      [
        "jobs.title_by.kind",
        () =>
          rewrite("UPDATE agent SET kind = 'integration' WHERE id = $1", [
            agent.id,
          ]),
      ],
      ["jobs.title_by.agent_name", () => rename(agent.id, "Line Watch 2")],
      [
        "jobs.title_by",
        () =>
          rewrite("UPDATE request SET description = 'Other' WHERE id = $1", [
            quoted.request,
          ]),
      ],
      ["jobs.title", order("title = 'Fit seal'")],
      ["jobs.moves.at", event("made_at = '2026-12-11T09:00Z'", "complete")],
      ["jobs.status", order("status = 'closed'")],
      [
        "jobs.unfinished_at_start",
        event(
          "made_at = '2026-12-09T09:00Z', created_at = '2026-12-09T09:00Z'",
          "approved",
        ),
      ],
      [
        "jobs.moves.kind",
        async () => {
          await event("to_status = 'cancelled'", "complete")();
          await order("status = 'cancelled'")();
        },
      ],
      [
        "jobs.unfinished_at_end",
        async () => {
          await rewrite(
            "DELETE FROM work_order_event WHERE work_order_id = $1 AND to_status = 'cancelled'",
            [quoted.id],
          );
          await order("status = 'in_progress'")();
        },
      ],
      ["jobs.asset.id", order(`asset_id = '${filler}'`)],
      ["jobs.asset", order("asset_id = NULL")],
      ["jobs.priority", order("priority = 1")],
      ["jobs.id", order("undone_at = now()")],
      [
        "dates",
        () =>
          rewrite(
            "UPDATE site SET time_zone = 'America/Denver' WHERE id = $1",
            [site],
          ),
      ],
      [
        "current",
        () =>
          rewrite(
            "UPDATE audit_entry SET created_at = '2026-12-12T00:00Z' WHERE site_id = $1",
            [site],
          ),
      ],
    ];
    const fields = new Set<string>();
    const note = (value: unknown, path: string) => {
      if (Array.isArray(value)) for (const each of value) note(each, path);
      else if (
        value !== null &&
        typeof value === "object" &&
        (path === "" || path.startsWith("jobs"))
      )
        for (const [name, inner] of Object.entries(value))
          note(inner, path ? `${path}.${name}` : name);
      if (path) fields.add(path);
    };
    for (const [field, change] of changes) {
      const was = await jobsOf(DAYS);
      note(was, "");
      const cursor = cursorOf(await jobsOf(query));
      await change();
      const now = await jobsOf(DAYS);
      assert.notDeepEqual(now, was, `${field} didn't change`);
      assert.deepEqual(
        await refusal(planner, pageAt(query, cursor)),
        CHANGED,
        field,
      );
    }
    // A field added to the answer later needs its change here.
    const same = ["site_id", "as_of", "scope", "definition", "next_cursor"];
    const covered = [...changes.map(([field]) => field), ...same];
    assert.deepEqual(
      [...fields].sort(),
      [...covered, "jobs", "jobs.moves", "total"].sort(),
    );
  });

  it("reads the whole list once a page, however many jobs, and no program's name for a page refused first", async () => {
    await seven();
    const asked: string[] = [];
    const service = createWorkMovementService({
      now: () => clock,
      pool: {
        connect: async () => {
          const client = await h.appPool.connect();
          return {
            query: (sql: string, values?: unknown[]) => {
              asked.push(sql);
              return client.query(sql, values);
            },
            release: () => client.release(),
          };
        },
      } as unknown as Pool,
    });
    const query = { from: "2026-12-10", to: "2026-12-14", limit: "2" };
    const count = async (more: object, person = planner) => {
      asked.length = 0;
      const answer = await service.jobs(person, site, { ...query, ...more });
      return {
        answer,
        reads: asked.filter((sql) => !/^(BEGIN|ROLLBACK)/.test(sql)).length,
        of: (table: string) =>
          asked.filter((sql) => new RegExp(`(FROM|JOIN) ${table}\\b`).test(sql))
            .length,
      };
    };
    const first = await count({});
    assert.ok("next_cursor" in first.answer && first.answer.next_cursor);
    const cursor = first.answer.next_cursor;
    const next = await count({ cursor });
    assert.equal(next.reads, first.reads);
    for (const page of [first, next])
      assert.deepEqual([page.of("work_order"), page.of("request")], [1, 1]);
    for (const [more, person] of [
      [{ cursor: "x" }, planner],
      [{ cursor, priority: "2" }, planner],
      [{ limit: "501" }, planner],
      [{ cursor }, outsider],
    ] as const) {
      const refused = await count(more, person);
      assert.ok("error" in refused.answer);
      assert.deepEqual(
        [refused.of("work_order"), refused.of("request")],
        [0, 0],
      );
    }
    await on(THURSDAY, async () => {
      for (let n = 0; n < 20; n++) await make(`More ${n}`);
    });
    assert.equal((await count({ limit: "25" })).reads, first.reads);
  });
});

/** A work order approved from a program's request, whose words are its title. */
async function quoting(agent: string, words: string, priority: number) {
  const id = randomUUID();
  const asked = await withActor(h.appPool, planner, (tx) =>
    createRecord(tx, "request", {
      id: randomUUID(),
      site_id: site,
      asset_id: press,
      location_id: line,
      description: words,
      token_hash: randomUUID().replaceAll("-", "").repeat(2),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  await ok(planner, "POST", `/requests/${asked.id}/decision`, {
    kind: "approve",
    work_order_id: id,
    title: words,
    work_type: "corrective",
    urgency: "normal",
  });
  await rewrite("UPDATE request SET created_by = $2 WHERE id = $1", [
    asked.id,
    agent,
  ]);
  await rewrite("UPDATE work_order SET priority = $2 WHERE id = $1", [
    id,
    priority,
  ]);
  return { id, request: asked.id as string };
}
const rename = (person: string, name: string) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", person, { name }),
  );

/** The service with every query it sends noted. */
function counting() {
  const asked: string[] = [];
  const pool = {
    connect: async () => {
      const client = await h.appPool.connect();
      return {
        query: (sql: string, values?: unknown[]) => {
          asked.push(sql);
          return client.query(sql, values);
        },
        release: () => client.release(),
      };
    },
  } as unknown as Pool;
  return {
    asked,
    service: createWorkMovementService({ pool, now: () => clock }),
  };
}

describe("the dates day by day (#1707)", () => {
  const WEDNESDAY = "2026-12-09T15:00:00Z";
  const seriesOf = async (query: string, person = planner) => {
    const { series } = await read(query, person);
    assert.ok(series);
    return series;
  };
  const daysOf = (series: WorkSeries, size = 0) => {
    const buckets = series.sizes[size]?.buckets;
    assert.ok(buckets);
    return buckets;
  };
  const counts = (b: WorkBucket) => workMovementKinds.map((kind) => b[kind]);

  /** Every bucket beside a separate summary for its dates. */
  async function matchesSummaries(
    { opening, sizes }: Omit<WorkSeries, "quiet">,
    filter = "",
    person = planner,
  ) {
    for (const { size, buckets } of sizes) {
      let before = opening;
      for (const b of buckets) {
        const label = `${size} ${b.from} ${filter}`;
        const { current } = await read(
          `from=${b.from}&to=${b.to}&compare=none${filter}`,
          person,
        );
        assert.ok(current, label);
        assert.deepEqual(
          [before, ...counts(b).map((n) => n ?? 0), b.closing],
          [
            current.opening,
            ...workMovementKinds.map((kind) => current[kind]),
            current.closing,
          ],
          label,
        );
        before = b.closing;
      }
    }
  }

  /** Work that starts, finishes, returns and is cancelled from 8 to 14 December. */
  async function week() {
    const [old, twice, dropped] = await on(BEFORE, async () => [
      await make("Replace belt", { priority: 1, lead_id: technician }),
      await make("Fit guard"),
      await make("Grease chain", { asset_id: filler }),
    ]);
    assert.ok(old && twice && dropped);
    await on(THURSDAY, () => finish(twice));
    await on("2026-12-10T19:00:00Z", () =>
      move(twice, "back", "complete", REASON),
    );
    await on(FRIDAY, async () => {
      await complete(twice);
      await cancel(dropped, "approved");
      await make("Oil bearing");
    });
    await on("2026-12-13T18:00:00Z", () => close(twice));
    await on(MONDAY, () => finish(old));
    return { old, twice, dropped };
  }

  it("is left out unless asked for, and changes nothing else in the answer", async () => {
    await week();
    const plain = await read(DAYS);
    assert.ok(!("series" in plain));
    const { series, ...rest } = await read(`${DAYS}&series=day&quiet_days=7`);
    assert.deepEqual(rest, plain);
    assert.ok(series);
  });

  it("adds up in every bucket at every size, as separate summaries for its dates do", async () => {
    await week();
    const query = "from=2026-12-02&to=2026-12-15";
    const { current } = await read(query);
    const figures = known(current);
    assert.deepEqual(
      [figures.opening, figures.closing, figures.finished, figures.returned],
      [0, 1, 3, 1],
    );
    for (const sizes of ["day,week", "month"]) {
      const series = await seriesOf(`${query}&series=${sizes}`);
      assert.equal(series.quiet, null);
      assert.deepEqual(
        series.sizes.map(({ size }) => size),
        sizes.split(","),
      );
      await matchesSummaries(series);
      for (const { buckets } of series.sizes) {
        assert.equal(series.opening, figures.opening);
        assert.equal(buckets.at(-1)?.closing, figures.closing);
        for (const kind of workMovementKinds)
          assert.equal(
            buckets.reduce((sum, b) => sum + (b[kind] ?? 0), 0),
            figures[kind],
            kind,
          );
      }
    }
    const weeks = daysOf(await seriesOf(`${query}&series=week`));
    assert.deepEqual(
      weeks.map(({ from, to, running }) => [from, to, running]),
      [
        ["2026-12-02", "2026-12-06", false],
        ["2026-12-07", "2026-12-13", false],
        ["2026-12-14", "2026-12-15", true],
      ],
    );
    const [, { version, ...middle }] = weeks as [WorkBucket, WorkBucket];
    assert.match(version, /^[\w-]{22}$/);
    assert.deepEqual(middle, {
      from: "2026-12-07",
      to: "2026-12-13",
      counted_at: "2026-12-14T06:00:00.000Z",
      running: false,
      records: "whole",
      new: 4,
      returned: 1,
      finished: 2,
      cancelled: 1,
      closing: 2,
      may_be_short: [],
    });
    assert.equal(weeks[2]?.counted_at, NOW);
  });

  it("ends each day at the site's midnight, on days of 23 and 25 hours too", async () => {
    await on("2026-11-01T04:59:59Z", () => make("Late on 31 October"));
    await on("2026-11-01T05:00:00Z", () => make("First on 1 November"));
    await on("2026-11-02T05:59:59Z", () => make("Last on 1 November"));
    const autumn = await seriesOf("from=2026-10-31&to=2026-11-02&series=day");
    assert.deepEqual(
      daysOf(autumn).map((b) => [b.new, b.counted_at]),
      [
        [1, "2026-11-01T05:00:00.000Z"],
        [2, "2026-11-02T06:00:00.000Z"],
        [0, "2026-11-03T06:00:00.000Z"],
      ],
    );
    clock = Date.parse("2027-03-20T15:00:00Z");
    await on("2027-03-15T04:59:59Z", () => make("Last on 14 March"));
    await on("2027-03-15T05:00:00Z", () => make("First on 15 March"));
    const spring = await seriesOf("from=2027-03-13&to=2027-03-15&series=day");
    assert.deepEqual(
      daysOf(spring).map((b) => [b.new, b.counted_at]),
      [
        [0, "2027-03-14T06:00:00.000Z"],
        [1, "2027-03-15T05:00:00.000Z"],
        [1, "2027-03-16T05:00:00.000Z"],
      ],
    );
    await matchesSummaries(autumn);
    await matchesSummaries(spring);
  });

  it("counts today so far, and has no day still to come", async () => {
    await week();
    await on(NOW, () => make("Found this morning"));
    for (const query of [
      "unit=week",
      "from=2026-12-14&to=2026-12-31",
      "days=2",
    ]) {
      const series = await seriesOf(`${query}&series=day&quiet_days=7`);
      assert.deepEqual(
        daysOf(series).map(({ from, running, counted_at }) => [
          from,
          running,
          counted_at,
        ]),
        [
          ["2026-12-14", false, "2026-12-15T06:00:00.000Z"],
          ["2026-12-15", true, NOW],
        ],
        query,
      );
      assert.deepEqual(series.quiet?.after, [], query);
      assert.equal(daysOf(series).at(-1)?.closing, 2, query);
    }
    const today = await seriesOf("days=1&series=day,month");
    assert.deepEqual(daysOf(today), daysOf(today, 1));
    const ahead = await read("from=2027-01-01&to=2027-01-31&series=day");
    assert.equal(ahead.series, null);
  });

  it("has up to seven quiet days either side, that change no figure", async () => {
    await week();
    await on("2026-12-05T18:00:00Z", async () =>
      cancel(await make("Dropped before the dates"), "approved"),
    );
    const undated = () => on(MONDAY, () => bring({ created_on: "2026-12-01" }));
    for (const step of [async () => {}, undated]) {
      await step();
      for (const query of [
        "from=2026-12-09&to=2026-12-10",
        "from=2026-12-01&to=2026-12-03",
        "from=2026-12-14&to=2026-12-14",
      ])
        for (const compare of ["", "&compare=none"]) {
          const asked = `${query}${compare}`;
          const { series, ...rest } = await read(
            `${asked}&series=day&quiet_days=7`,
          );
          assert.deepEqual(rest, await read(asked), asked);
          assert.ok(series?.quiet);
          const { quiet, ...own } = series;
          const { quiet: none, ...alone } = await seriesOf(
            `${asked}&series=day`,
          );
          assert.equal(none, null);
          assert.deepEqual(own, alone, asked);
          assert.equal(quiet.before.length, 7);
          assert.equal(quiet.before.at(-1)?.closing, own.opening, asked);
          await matchesSummaries({
            ...own,
            opening: quiet.opening,
            sizes: [{ size: "day", buckets: quiet.before }],
          });
          await matchesSummaries({
            ...own,
            opening: daysOf(series).at(-1)?.closing ?? null,
            sizes: [{ size: "day", buckets: quiet.after }],
          });
        }
    }
    const { quiet } = await seriesOf(
      "from=2026-12-09&to=2026-12-10&series=week&quiet_days=7",
    );
    assert.deepEqual(
      [quiet?.before[0]?.from, quiet?.before.at(-1)?.from],
      ["2026-12-02", "2026-12-08"],
    );
    // Five days are left until today, which is still running.
    assert.deepEqual(
      quiet?.after.map(({ from, running }) => [from, running]),
      [
        ["2026-12-11", false],
        ["2026-12-12", false],
        ["2026-12-13", false],
        ["2026-12-14", false],
        ["2026-12-15", true],
      ],
    );
    const two = await seriesOf(
      "from=2026-12-09&to=2026-12-10&series=day&quiet_days=2",
    );
    assert.deepEqual(
      [two.quiet?.before.length, two.quiet?.after.length],
      [2, 2],
    );
  });

  it("shows no record before the first one, never zero, in quiet days too", async () => {
    await on(THURSDAY, () => make("Fit guard"));
    await rewrite("DELETE FROM audit_entry WHERE site_id = $1", [site]);
    await on(WEDNESDAY, () =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "asset", press, { name: "Press PR-2" }),
      ),
    );
    const { series, current } = await read(
      "from=2026-12-08&to=2026-12-12&series=day,week&quiet_days=2",
    );
    assert.ok(series && current?.state === "incomplete");
    assert.equal(current.why, "before_history");
    const nothing = [null, null, null, null];
    assert.deepEqual(
      daysOf(series).map((b) => [b.records, counts(b), b.closing]),
      [
        ["none", nothing, null],
        ["part", nothing, 0],
        ["whole", [1, 0, 0, 0], 1],
        ["whole", [0, 0, 0, 0], 1],
        ["whole", [0, 0, 0, 0], 1],
      ],
    );
    assert.deepEqual(
      daysOf(series, 1).map((b) => [b.records, counts(b), b.closing]),
      [["part", [1, null, null, null], 1]],
    );
    assert.deepEqual(daysOf(series, 1)[0]?.may_be_short, [
      ...workMovementKinds,
    ]);
    assert.deepEqual(
      series.quiet?.before.map((b) => [b.records, counts(b), b.closing]),
      [
        ["none", nothing, null],
        ["none", nothing, null],
      ],
    );
    assert.equal(series.quiet?.opening, null);
    await matchesSummaries(series);
  });

  it("leaves gaps only where an imported day isn't known", async () => {
    await on(BEFORE, () => make("Fit guard"));
    // Created on 9 December, closed on a day that can't be true.
    await on(MONDAY, () =>
      bring({
        created_on: "2026-12-09",
        completed_on: "2026-12-11",
        closed_on: "2026-12-10",
      }),
    );
    const series = await seriesOf(
      "from=2026-12-07&to=2026-12-15&series=day,week",
    );
    assert.deepEqual(
      daysOf(series).map((b) => [b.new, b.finished, b.closing]),
      [
        [0, 0, 0],
        [1, 0, 1],
        [1, null, null],
        [0, null, null],
        [0, null, null],
        [0, null, null],
        [0, null, null],
        [0, null, 1],
        [0, 0, 1],
      ],
    );
    assert.deepEqual(
      daysOf(series).map((b) => b.may_be_short.join()),
      ["", "", ...Array(6).fill("finished"), ""],
    );
    // It finished in this month or didn't: known by month, though not by day.
    const [month] = daysOf(
      await seriesOf("from=2026-12-01&to=2026-12-15&series=month"),
    );
    assert.deepEqual(
      [month?.finished, month?.closing, month?.may_be_short],
      [1, 1, []],
    );
    await matchesSummaries(series);
    // With no day at all it could have come any time before the import.
    await on(MONDAY, () => bring({ status: "approved" }));
    const open = await seriesOf("from=2026-12-12&to=2026-12-15&series=day");
    assert.deepEqual(
      [open.opening, ...daysOf(open).map(({ closing }) => closing)],
      [null, null, null, 2, 2],
    );
    assert.deepEqual(
      daysOf(open).map((b) => b.new),
      [null, null, null, 0],
    );
  });

  it("follows the same filters and access, for people and agents", async () => {
    await week();
    const query = "from=2026-12-08&to=2026-12-14";
    for (const filter of [
      `&asset=${press}`,
      `&location=${line}`,
      "&priority=1",
      `&assignee=${technician}`,
    ])
      await matchesSummaries(
        await seriesOf(`${query}&series=day,week${filter}`),
        filter,
      );
    const path = `/sites/${site}/work-movement?${query}&series=day`;
    for (const person of [outsider, requester])
      assert.equal((await call(person, "GET", path)).status, 404);
    assert.equal((await call(technician, "GET", path)).status, 200);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", members.get(technician) ?? "", {
        roles: ["Requester"],
      }),
    );
    assert.equal((await call(technician, "GET", path)).status, 404);
  });

  it("gives an agent the whole series in one answer, whatever its page size", async () => {
    await week();
    const { key } = await addAgent();
    const query = "from=2026-06-01&to=2026-12-10";
    const asked = `${query}&series=day,week&quiet_days=7`;
    const person = await seriesOf(asked);
    assert.ok(daysOf(person).length > 100);
    for (const limit of ["", "&limit=1", "&limit=3"]) {
      const answer = await ok<WorkMovementAnswer>(
        key.key,
        "GET",
        `/sites/${site}/work-movement?${asked}${limit}`,
      );
      assert.deepEqual(answer.series, person, limit);
      assert.ok(!("next_cursor" in answer), limit);
      const overMcp = await tool<typeof answer>(key.key, "get_work_movement", {
        site_id: site,
        from: "2026-06-01",
        to: "2026-12-10",
        series: "day,week",
        quiet_days: "7",
        ...(limit && { limit: Number(limit.slice(-1)) }),
      });
      assert.equal(overMcp.refused, false, JSON.stringify(overMcp.body));
      assert.deepEqual(overMcp.body.series, person, limit);
      assert.ok(!("next_cursor" in overMcp.body), limit);
    }
  });

  it("refuses sizes and quiet days it can't read, and more buckets than an answer holds", async () => {
    const path = (query: string) => `/sites/${site}/work-movement?${query}`;
    for (const [query, field] of [
      ["series=", "series"],
      ["series=hour", "series"],
      ["series=day,day", "series"],
      ["series=day,week,month", "series"],
      ["series=day,", "series"],
      ["quiet_days=7", "quiet_days"],
      ...["0", "8", "-1", "1.5", "07", "", "seven"].map((n) => [
        `series=day&quiet_days=${n}`,
        "quiet_days",
      ]),
    ])
      assert.deepEqual(
        await call(planner, "GET", path(`${DAYS}&${query}`)),
        {
          status: 400,
          body: { error: "bad_request", field, problem: "not_allowed" },
        },
        query,
      );
    const TEN_YEARS = "from=2016-12-16&to=2026-12-15";
    for (const query of [
      `${TEN_YEARS}&series=day`,
      `${TEN_YEARS}&series=week`,
      `${TEN_YEARS}&series=month,week`,
      `days=${MAX_WORK_BUCKETS + 1}&series=day`,
    ])
      assert.deepEqual(await refusal(planner, path(query)), {
        status: 400,
        error: "too_many_buckets",
        message:
          "These dates have more than 500 days, weeks or months in these sizes. Ask for a larger size, one size or shorter dates.",
      });
    const years = await seriesOf(`${TEN_YEARS}&series=month`);
    assert.equal(daysOf(years).length, 121);
    const most = await seriesOf(`days=${MAX_WORK_BUCKETS}&series=day`);
    assert.equal(daysOf(most).length, MAX_WORK_BUCKETS);
    assert.equal(
      daysOf(await seriesOf("days=366&series=day,week")).length,
      366,
    );
  });

  it("asks the database the same number of questions for any number of days", async () => {
    await week();
    const { asked, service } = counting();
    const count = async (query: { [name: string]: string | undefined }) => {
      asked.length = 0;
      const answer = await service.summary(planner, site, query);
      assert.ok(!("error" in answer));
      return asked.length;
    };
    const plain = await count({ days: "30" });
    for (const days of ["1", "30", "366"])
      for (const more of [
        { series: "day" },
        { series: "day,week", quiet_days: "7" },
      ])
        assert.equal(await count({ days, ...more }), plain, days);
    await on(THURSDAY, async () => {
      for (let n = 0; n < 20; n++) await make(`More ${n}`);
    });
    assert.equal(await count({ days: "366", series: "day" }), plain);
  });
});

describe("the moves behind the dates or one bucket (#1707)", () => {
  type Refusal = { error?: string; message?: string };
  const movesPath = (query: string, cursor: string | null = null) =>
    pageAt(query, cursor).replace("/jobs?", "/moves?");
  const movesOf = (query: string, person = planner) =>
    ok<WorkMovementMoves>(person, "GET", movesPath(query));
  const next = ({ next_cursor }: WorkMovementMoves): string => {
    assert.ok(next_cursor);
    return next_cursor;
  };
  async function allPages(query: string, person = planner) {
    const pages: WorkMovementMoves[] = [];
    let cursor: string | null = null;
    do {
      const page: WorkMovementMoves = await ok(
        person,
        "GET",
        movesPath(query, cursor),
      );
      pages.push(page);
      cursor = page.next_cursor ?? null;
    } while (cursor !== null && pages.length < 60);
    return pages;
  }
  const chart = async (query: string, person = planner) => {
    const { series, as_of } = await read(query, person);
    assert.ok(series);
    return { series, as_of };
  };
  /** How a reader opens one bucket of a chart it holds. */
  const opened = (
    { as_of }: { as_of: string },
    { from, to, version }: Pick<WorkBucket, "from" | "to" | "version">,
    more = "",
  ) => `from=${from}&to=${to}&as_of=${as_of}&version=${version}${more}`;
  const FIGURES = {
    status: 409,
    error: "figures_changed",
    message:
      "These figures changed since they were read. Read them again, then open this list.",
  };
  const kindsIn = (moves: { kind: string }[]) => moves.map(({ kind }) => kind);

  /** Eleven moves by four work orders from 8 to 14 December, some at one instant. */
  async function busy() {
    const [old, twice, dropped, loose] = await on(BEFORE, async () => [
      await make("Replace belt", { priority: 1, lead_id: technician }),
      await make("Fit guard"),
      await make("Grease chain", { asset_id: filler }),
      await make("Paint floor", { asset_id: null, location_id: line }),
    ]);
    assert.ok(old && twice && dropped && loose);
    await on(THURSDAY, () => finish(twice));
    await on(FRIDAY, async () => {
      // Back and finished again in one instant.
      await move(twice, "back", "complete", REASON);
      await complete(twice);
      await cancel(dropped, "approved");
    });
    await on("2026-12-13T18:00:00Z", () => close(twice));
    await on(MONDAY, async () => {
      await finish(old);
      await cancel(loose, "approved");
    });
    return { old, twice, dropped, loose };
  }
  const SPAN = "from=2026-12-08&to=2026-12-15";

  it("lists each move once, newest first, ties settled by work order then by its latest move", async () => {
    const { twice, loose, old } = await busy();
    const { moves, total, totals, next_cursor } = await movesOf(SPAN);
    assert.deepEqual([moves.length, total, next_cursor], [10, 10, null]);
    const order = moves.map(({ at, id, index }) => ({ at, id, index }));
    assert.deepEqual(
      order,
      [...order].sort(
        (a, b) =>
          (b.at ?? "").localeCompare(a.at ?? "") ||
          a.id.localeCompare(b.id) ||
          b.index - a.index,
      ),
    );
    const mine = moves.filter(({ id }) => id === twice);
    assert.deepEqual(
      mine.map(({ kind, at, index }) => [kind, at, index]),
      [
        ["finished", FRIDAY, 3],
        ["returned", FRIDAY, 2],
        ["finished", new Date(THURSDAY).toISOString(), 1],
        ["new", new Date(BEFORE).toISOString(), 0],
      ],
    );
    for (const row of moves) {
      assert.deepEqual(
        { kind: row.kind, at: row.at },
        row.moves[row.index],
        "each row is one of its work order's moves",
      );
      assert.equal(row.unfinished_at_start, false);
    }
    const { jobs } = await jobsOf(SPAN);
    for (const job of jobs)
      assert.deepEqual(moves.find(({ id }) => id === job.id)?.moves, job.moves);
    assert.deepEqual(totals, {
      unfinished_before: 0,
      unfinished_after: 0,
      records: "whole",
      all: { moves: 10, jobs: 4, may_be_short: false },
      new: { moves: 4, jobs: 4, may_be_short: false },
      returned: { moves: 1, jobs: 1, may_be_short: false },
      finished: { moves: 3, jobs: 2, may_be_short: false },
      cancelled: { moves: 2, jobs: 2, may_be_short: false },
    });
    const place = moves.find(({ id }) => id === loose);
    assert.deepEqual(
      [place?.asset, place?.location],
      [null, { id: line, code: place?.location?.code ?? null, name: "Line 3" }],
    );
    const machine = moves.find(({ id }) => id === old);
    assert.deepEqual(
      [machine?.asset?.name, machine?.location, machine?.status],
      ["Press PR-1", null, "complete"],
    );
  });

  it("says enough to tell Backlog from Scheduled, by Hum's own rule", async () => {
    await on(THURSDAY, async () => {
      await make("To plan");
      const planned = await make("Scheduled");
      await move(planned, "plan", "approved");
      await readyToSchedule(h.pool, planner, planned);
      await move(planned, "schedule", "planned");
      const bare = await make("Lost its day");
      await rewrite(
        "UPDATE work_order SET status = 'scheduled' WHERE id = $1",
        [bare],
      );
    });
    const { moves } = await movesOf(DAYS);
    assert.deepEqual(
      Object.fromEntries(moves.map((row) => [row.title, isBacklogOrder(row)])),
      { "To plan": true, Scheduled: false, "Lost its day": true },
    );
  });

  it("joins up to the whole list, with the same totals on every page", async () => {
    await busy();
    const whole = await movesOf(SPAN);
    for (const [limit, sizes] of [
      [1, Array(10).fill(1)],
      [3, [3, 3, 3, 1]],
      // A last page that is exactly full is still the last.
      [5, [5, 5]],
      [10, [10]],
    ] as const) {
      const pages = await allPages(`${SPAN}&limit=${limit}`);
      assert.deepEqual(
        pages.map(({ moves }) => moves.length),
        sizes,
      );
      assert.deepEqual(
        pages.flatMap(({ moves }) => moves),
        whole.moves,
      );
      for (const page of pages)
        assert.deepEqual(
          [page.total, page.totals, page.version, page.as_of],
          [whole.total, whole.totals, whole.version, whole.as_of],
        );
    }
    const none = await movesOf(`${SPAN}&asset=${randomUUID()}`);
    assert.deepEqual([none.moves, none.total, none.next_cursor], [[], 0, null]);
    assert.equal(none.totals?.all.moves, 0);
    const ahead = await movesOf("from=2027-01-01&to=2027-01-31");
    assert.deepEqual(
      [ahead.moves, ahead.total, ahead.totals, ahead.version],
      [[], 0, null, null],
    );
  });

  it("keeps the kinds asked for, and every kind's totals whole", async () => {
    await busy();
    const whole = await movesOf(SPAN);
    for (const kind of [
      "new",
      "returned",
      "finished",
      "cancelled",
      "finished,new",
      "new,returned,finished,cancelled",
    ]) {
      const kinds = kind.split(",");
      const listed = whole.moves.filter((row) => kinds.includes(row.kind));
      const pages = await allPages(`${SPAN}&kind=${kind}&limit=2`);
      assert.deepEqual(
        pages.flatMap(({ moves }) => moves),
        listed,
        kind,
      );
      for (const page of pages)
        assert.deepEqual(
          [page.total, page.totals, page.version],
          [listed.length, whole.totals, whole.version],
          kind,
        );
    }
    // The order of the names makes no difference to the list or its cursor.
    const cursor = next(await movesOf(`${SPAN}&kind=new,finished&limit=2`));
    await ok(
      planner,
      "GET",
      movesPath(`${SPAN}&kind=finished,new&limit=2`, cursor),
    );
  });

  it("opens any bucket of a chart, at any size, on exactly what the chart counts", async () => {
    await on("2026-11-01T04:59:59Z", () => make("Late on 31 October"));
    await on("2026-11-02T05:59:59Z", () => make("Last on 1 November"));
    await busy();
    await on("2026-12-14T17:00:00Z", () => bring({ created_on: "2026-12-10" }));
    await on(NOW, () => make("Found this morning"));
    const whole = "from=2026-10-30&to=2026-12-15";
    for (const query of [
      `${whole}&series=day,week&quiet_days=7`,
      `${whole}&series=month`,
      "from=2026-12-10&to=2026-12-11&series=day&quiet_days=7",
    ]) {
      const held = await chart(query);
      const { series } = held;
      const runs: [number | null, WorkBucket[]][] = [
        ...series.sizes.map(({ buckets }): [number | null, WorkBucket[]] => [
          series.opening,
          buckets,
        ]),
        ...(series.quiet
          ? ([
              [series.quiet.opening, series.quiet.before],
              [
                series.sizes[0]?.buckets.at(-1)?.closing ?? null,
                series.quiet.after,
              ],
            ] as [number | null, WorkBucket[]][])
          : []),
      ];
      for (const [opening, buckets] of runs) {
        let before = opening;
        for (const bucket of buckets) {
          const { totals, moves, version } = await movesOf(
            opened(held, bucket, "&limit=500"),
          );
          assert.ok(totals);
          assert.equal(version, bucket.version);
          assert.deepEqual(
            [totals.unfinished_before, totals.unfinished_after],
            [before, bucket.closing],
            bucket.from,
          );
          for (const kind of workMovementKinds) {
            assert.equal(totals[kind].moves, bucket[kind], kind);
            assert.equal(
              totals[kind].may_be_short,
              bucket.may_be_short.includes(kind),
            );
            assert.equal(
              moves.filter((row) => row.kind === kind).length,
              bucket[kind] ?? 0,
            );
          }
          for (const { at } of moves)
            assert.ok(at === null || at <= bucket.counted_at, bucket.from);
          before = bucket.closing;
        }
      }
      const all = await movesOf(
        opened(held, {
          from: query.slice(5, 15),
          to: query.slice(19, 29),
          version: series.version,
        }),
      );
      assert.equal(all.version, series.version);
    }
  });

  it("puts late and imported moves on the day they happened", async () => {
    const id = await on(BEFORE, async () => {
      const made = await make("Replace belt");
      await start(made);
      return made;
    });
    await on(MONDAY, () => complete(id));
    // The phone had finished it on Friday.
    await rewrite(
      "UPDATE work_order_event SET made_at = $2 WHERE work_order_id = $1 AND to_status = 'complete'",
      [id, FRIDAY],
    );
    await on(MONDAY, () =>
      bring({ created_on: "2026-12-09", completed_on: "2026-12-11" }),
    );
    const friday = await movesOf(FRIDAY_ONLY);
    assert.deepEqual(
      friday.moves.map(({ kind, at }) => [kind, at]),
      [
        ["finished", FRIDAY],
        ["finished", "2026-12-11T06:00:00.000Z"],
      ],
    );
    assert.deepEqual((await movesOf(MONDAY_ONLY)).moves, []);
    // Finished before these dates, then returned.
    await on(MONDAY, () => move(id, "back", "complete", REASON));
    const [row] = (await movesOf(MONDAY_ONLY)).moves;
    assert.deepEqual(
      [row?.unfinished_at_start, kindsIn(row?.moves ?? [])],
      [false, ["returned"]],
    );
  });

  it("gives no day to a move that has none, and says when some may be left out", async () => {
    await on(BEFORE, () => make("Fit guard"));
    // Finished some time from 9 December until it was brought in.
    await on(MONDAY, () =>
      bring({
        created_on: "2026-12-09",
        completed_on: "2026-12-11",
        closed_on: "2026-12-10",
      }),
    );
    const month = await movesOf("from=2026-12-01&to=2026-12-15");
    assert.deepEqual(
      month.moves.map(({ kind, at }) => [kind, at]).at(-1),
      ["finished", null],
      "known to be in the dates, on no day, so last",
    );
    assert.deepEqual(month.totals?.finished, {
      moves: 1,
      jobs: 1,
      may_be_short: false,
    });
    const day = await movesOf(FRIDAY_ONLY);
    assert.deepEqual(day.moves, []);
    assert.deepEqual(
      [day.totals?.finished, day.totals?.all, day.totals?.new],
      [
        { moves: null, jobs: null, may_be_short: true },
        { moves: null, jobs: null, may_be_short: true },
        { moves: 0, jobs: 0, may_be_short: false },
      ],
    );
    assert.deepEqual(
      [day.totals?.unfinished_before, day.totals?.unfinished_after],
      [null, null],
    );
    const early = await movesOf("from=2026-08-01&to=2026-08-31");
    assert.deepEqual(
      [early.totals?.records, early.totals?.all.moves],
      ["none", null],
    );
  });

  it("tells a chart that is out of date from one that isn't", async () => {
    const { old, twice } = await busy();
    const query = `${SPAN}&series=day,week`;
    const held = await chart(query);
    const [days, weeks] = held.series.sizes;
    const day = (date: string) => {
      const found = days?.buckets.find(({ from }) => from === date);
      assert.ok(found);
      return found;
    };
    const friday = opened(held, day("2026-12-11"), "&limit=2");
    const today = opened(held, day("2026-12-15"));
    const week = opened(held, weeks?.buckets[0] as WorkBucket);
    const status = async (path: string) =>
      (await call(planner, "GET", movesPath(path))).status;
    const cursor = next(await movesOf(friday));
    // A rename, a hold or a sign-off isn't a figure, so the chart still stands.
    await rewrite("UPDATE work_order SET title = 'Fit cover' WHERE id = $1", [
      twice,
    ]);
    await on(MONDAY, () => close(old));
    for (const path of [friday, today, week])
      assert.equal(await status(path), 200);
    assert.deepEqual(
      await refusal(planner, movesPath(friday, cursor)),
      CHANGED,
      "though the list read before the rename has to start again",
    );
    // Later the same day, and after midnight, today is still the chart's today.
    clock = Date.parse("2026-12-16T07:00:00Z");
    assert.deepEqual((await movesOf(today)).dates, {
      state: "dated",
      time_zone: "America/Chicago",
      as_of: NOW,
      current: {
        from: "2026-12-15",
        to: "2026-12-15",
        start: "2026-12-15T06:00:00.000Z",
        end: NOW,
        ended: false,
      },
      previous: null,
    });
    // A move made since shows in the bucket it falls in, and in no other.
    await on("2026-12-15T16:00:00Z", () => make("Found since"));
    assert.deepEqual(await refusal(planner, movesPath(today)), FIGURES);
    assert.equal(await status(friday), 200);
    // One that syncs late changes the day it was made and all after it.
    const late = await on("2026-12-15T17:00:00Z", () => make("Made on Friday"));
    await rewrite(
      "UPDATE work_order_event SET made_at = $2 WHERE work_order_id = $1",
      [late, FRIDAY],
    );
    for (const path of [friday, week])
      assert.deepEqual(await refusal(planner, movesPath(path)), FIGURES);
    assert.equal(await status(opened(held, day("2026-12-10"))), 200);
    const again = await chart(query);
    assert.equal(
      await status(
        opened(again, again.series.sizes[0]?.buckets[3] as WorkBucket),
      ),
      200,
    );
  });

  it("refuses an as_of it can't trust, a version it can't read, and kinds it doesn't know", async () => {
    await busy();
    const held = await chart(`${SPAN}&series=day`);
    const { version } = held.series;
    const later = new Date(clock + 1).toISOString();
    for (const [query, field] of [
      [`as_of=${later}&version=${version}`, "as_of"],
      ...[
        "",
        "now",
        "2026-12-15",
        "2026-12-15T15:00:00Z",
        "2026-02-30T15:00:00.000Z",
        "1969-01-01T00:00:00.000Z",
        "+275760-09-13T00:00:00.000Z",
        "1765810800000",
        "'; DROP TABLE site; --",
      ].map((bad) => [
        `as_of=${encodeURIComponent(bad)}&version=${version}`,
        "as_of",
      ]),
      [`version=${version}`, "as_of"],
      [`as_of=${NOW}`, "version"],
      [`as_of=${NOW}&version=x`, "version"],
      ["kind=", "kind"],
      ["kind=moved", "kind"],
      ["kind=new,new", "kind"],
      ["from=2026-12-10", "period"],
      ["asset=PR-1", "asset"],
    ] as const) {
      const dates = field === "period" ? "days=7" : SPAN;
      assert.deepEqual(
        await call(planner, "GET", movesPath(`${dates}&${query}`)),
        {
          status: 400,
          body: { error: "bad_request", field, problem: "not_allowed" },
        },
        query,
      );
    }
    // A version from other dates or filters is never shown beside these.
    for (const other of [MONDAY_ONLY, `${SPAN}&priority=1`])
      assert.deepEqual(
        await refusal(
          planner,
          movesPath(`${other}&as_of=${NOW}&version=${version}`),
        ),
        FIGURES,
      );
    for (const limit of ["0", "501", "many"])
      assert.equal(
        (await refusal(planner, movesPath(`${SPAN}&limit=${limit}`))).error,
        "page_limit_invalid",
      );
  });

  it("refuses a cursor for anything but its own list", async () => {
    await busy();
    const held = await chart(`${SPAN}&series=day`);
    const query = `${SPAN}&limit=2`;
    const cursor = next(await movesOf(query));
    assert.match(cursor, /^\d+\.2\.[\w-]{22}\.[\w-]{22}$/);
    const parts = cursor.split(".");
    for (const [asked, sent] of [
      [query, "x"],
      [query, parts.with(1, "3").join(".")],
      [query, parts.with(0, String(clock + 1000)).join(".")],
      [query, parts.with(0, String(clock - 1000)).join(".")],
      [`${query}&kind=new`, cursor],
      [`${query}&priority=1`, cursor],
      ["from=2026-12-09&to=2026-12-15&limit=2", cursor],
      [`${query}&as_of=${held.as_of}&version=${held.series.version}`, cursor],
      [query, cursorOf(await jobsOf(query))],
    ] as const)
      assert.deepEqual(
        await refusal(planner, movesPath(asked, sent)),
        INVALID,
        `${asked} ${sent}`,
      );
    assert.deepEqual(await refusal(planner, pageAt(query, cursor)), INVALID);
  });

  it("says to start again when anything in the list changed, and stops when access does", async () => {
    const { old, twice } = await busy();
    const { agent } = await addAgent();
    const quoted = await on(THURSDAY, () =>
      quoting(agent.id, "Belt has worn", 4),
    );
    const query = `${SPAN}&limit=2`;
    for (const [what, change] of [
      ["a new move", () => on(MONDAY, () => make("Late job"))],
      [
        "a rename",
        () =>
          rewrite("UPDATE work_order SET title = 'Seal' WHERE id = $1", [
            twice,
          ]),
      ],
      [
        "an asset's name",
        () => rewrite("UPDATE asset SET name = 'PR-1A' WHERE id = $1", [press]),
      ],
      [
        "a location's name",
        () =>
          rewrite("UPDATE location SET name = 'Line 4' WHERE id = $1", [line]),
      ],
      ["an agent's name", () => rename(agent.id, "Line Watch 2")],
      ["a status", () => on(MONDAY, () => close(old))],
      [
        "a day to do it",
        () =>
          rewrite(
            "UPDATE work_order SET scheduled_day = '2026-12-20' WHERE id = $1",
            [quoted.id],
          ),
      ],
      [
        "a code",
        () =>
          rewrite("UPDATE work_order SET code = 'WO-9001' WHERE id = $1", [
            quoted.id,
          ]),
      ],
    ] as const) {
      const cursor = next(await movesOf(query));
      await change();
      assert.deepEqual(
        await refusal(planner, movesPath(query, cursor)),
        CHANGED,
        what,
      );
    }
    const other = await addAgent();
    const cursor = next(await movesOf(query, technician));
    await rename(other.agent.id, `Unrelated ${randomUUID()}`);
    const path = movesPath(query, cursor);
    assert.equal((await call(technician, "GET", path)).status, 200);
    const gone = { status: 404, body: { error: "not_found" } };
    assert.equal((await call("not-a-token", "GET", path)).status, 401);
    for (const person of [outsider, requester])
      assert.deepEqual(await call(person, "GET", path), gone);
    const held = await chart(`${SPAN}&series=day`);
    const old_chart = movesPath(
      `${SPAN}&as_of=${held.as_of}&version=${held.series.version}`,
    );
    assert.equal((await call(technician, "GET", old_chart)).status, 200);
    const member = members.get(technician) ?? "";
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member, { roles: ["Viewer"] }),
    );
    assert.equal((await call(technician, "GET", path)).status, 200);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
    );
    // Not even at a moment when the reader could still see it.
    for (const each of [path, old_chart])
      assert.deepEqual(await call(technician, "GET", each), gone);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", member),
    );
    for (const each of [path, old_chart])
      assert.deepEqual(await call(technician, "GET", each), gone);
  });

  it("follows every filter as the summary does", async () => {
    await busy();
    for (const filter of [
      `&asset=${press}`,
      `&location=${line}`,
      "&priority=1",
      `&assignee=${technician}`,
    ]) {
      const { totals, moves } = await movesOf(`${SPAN}${filter}`);
      const { current } = await read(`${SPAN}${filter}`);
      const figures = known(current);
      assert.ok(moves.length > 0 && moves.length < 10, filter);
      assert.deepEqual(
        [
          totals?.unfinished_before,
          ...workMovementKinds.map((kind) => totals?.[kind].moves),
          totals?.unfinished_after,
          totals?.all.jobs,
          totals?.finished.jobs,
        ],
        [
          figures.opening,
          ...workMovementKinds.map((kind) => figures[kind]),
          figures.closing,
          figures.jobs.moved,
          figures.jobs.finished,
        ],
        filter,
      );
    }
  });

  it("an agent opens a bucket and pages it, over the API and MCP", async () => {
    await busy();
    await on(MONDAY, () => make("Fit seal"));
    const { key } = await addAgent();
    const asked = { site_id: site, from: "2026-12-08", to: "2026-12-14" };
    const summary = await tool<WorkMovementAnswer>(
      key.key,
      "get_work_movement",
      { ...asked, series: "week" },
    );
    const held = summary.body.series;
    assert.ok(held);
    const input = {
      ...asked,
      as_of: summary.body.as_of,
      version: held.version,
      kind: "new,cancelled",
      limit: 3,
    };
    const query = `from=${asked.from}&to=${asked.to}&as_of=${input.as_of}&version=${input.version}&kind=${input.kind}&limit=3`;
    const api = await allPages(query, key.key);
    const mcp: WorkMovementMoves[] = [];
    let cursor: string | null = null;
    do {
      const page: { refused: boolean; body: WorkMovementMoves } = await tool(
        key.key,
        "list_work_movement_moves",
        { ...input, ...(cursor !== null && { cursor }) },
      );
      assert.equal(page.refused, false, JSON.stringify(page.body));
      mcp.push(page.body);
      cursor = page.body.next_cursor ?? null;
    } while (cursor !== null);
    assert.deepEqual(mcp, api);
    assert.deepEqual(
      mcp.map(({ moves }) => moves.length),
      [3, 3, 1],
    );
    const people = await allPages(query);
    assert.deepEqual(
      mcp.flatMap(({ moves }) =>
        moves.map((row) => ({
          ...row,
          status:
            (row.status as string) === "to_plan" ? "approved" : row.status,
        })),
      ),
      people.flatMap(({ moves }) => moves),
    );
    assert.ok(
      mcp.some(({ moves }) =>
        moves.some(({ status }) => (status as string) === "to_plan"),
      ),
    );
    await on(MONDAY, () => make("Late job"));
    const refused = async (more: object) => {
      const { refused: no, body } = await tool<Refusal>(
        key.key,
        "list_work_movement_moves",
        { ...input, ...more },
      );
      return [no, body.error];
    };
    assert.deepEqual(await refused({}), [true, "figures_changed"]);
    assert.deepEqual(
      await refused({ cursor: next(mcp[0] as WorkMovementMoves) }),
      [true, "records_changed"],
    );
    assert.deepEqual(await refused({ kind: "moved" }), [true, "bad_request"]);
  });

  it("asks the database the same number of questions for any page, list or dates", async () => {
    await busy();
    const { asked, service } = counting();
    const count = async (query: { [name: string]: string | undefined }) => {
      asked.length = 0;
      const answer = await service.moves(planner, site, query);
      const reads = asked.filter((sql) => !/^(BEGIN|ROLLBACK)/.test(sql));
      return { answer, reads: reads.length, sql: reads.join("\n") };
    };
    const span = { from: "2026-12-08", to: "2026-12-15" };
    const first = await count({ ...span, limit: "2" });
    assert.ok("next_cursor" in first.answer && first.answer.next_cursor);
    const cursor = first.answer.next_cursor;
    for (const query of [
      { ...span, limit: "2", cursor },
      { ...span, limit: "500" },
      { from: "2026-12-11", to: "2026-12-11" },
      { days: "366", limit: "1" },
    ])
      assert.equal((await count(query)).reads, first.reads);
    assert.equal(first.sql.match(/FROM scoped/g)?.length, 1);
    // A chart out of date is refused before any program's name is looked up.
    const stale = await count({ ...span, as_of: NOW, version: "x".repeat(22) });
    assert.ok("error" in stale.answer);
    assert.doesNotMatch(stale.sql, /FROM request/);
    await on(THURSDAY, async () => {
      for (let n = 0; n < 20; n++) await make(`More ${n}`);
    });
    assert.equal((await count({ ...span, limit: "25" })).reads, first.reads);
  });
});
