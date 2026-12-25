import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { labelToken, type Role } from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// What a Requester's phone pulls besides their own requests (#287, product
// lead's calls 3 and 4). Sample: Rosa Diaz sends from labels at Lakeside
// Plant; Priya Nair plans; Vic Moreno reads the site as a Viewer.

let h: SyncHarness;
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let site = "";
let other = "";
let building = "";
let line = "";
let conveyor = "";
let packer = "";
let elsewhere = "";
let addresses = 0;

// biome-ignore lint/suspicious/noExplicitAny: answers of several routes
type Answer = any;

async function call(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; body: Answer }> {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: {
        ...(token ? h.bearer(token) : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: `192.0.2.${++addresses}` } } },
  );
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: type.includes("json") ? await res.json() : {},
  };
}

const pull = (role: Role, cursors: Record<string, string> = {}) =>
  call("POST", "/api/sync/pull", tokens.get(role), { cursors });

const rowsOf = (body: Answer, table: string): Answer[] =>
  (body.pages as Answer[])
    .filter((p) => p.site_id === site)
    .flatMap((p) => p.rows)
    .filter((r: Answer) => r.table === table)
    .map((r: Answer) => r.row);

const cursorOf = (body: Answer): string =>
  (body.pages as Answer[]).find((p) => p.site_id === site)?.cursor;

/**
 * A Requester's cursor that is past every label written so far. A pull sends
 * a row again while a write as old as it is still open anywhere on the
 * Postgres server, which another test file's can be.
 */
async function settledCursor(): Promise<string> {
  let cursor = cursorOf((await pull("Requester")).body);
  for (const end = Date.now() + 120_000; Date.now() < end; ) {
    const { body } = await pull("Requester", { [site]: cursor });
    if (rowsOf(body, "request_label").length === 0) return cursor;
    cursor = cursorOf(body);
    await setTimeout(100);
  }
  assert.fail("pulls kept sending labels that hadn't changed");
}

/** Rosa sends a request from a label, signed in. */
async function sent(kind: "asset" | "location", id: string): Promise<string> {
  const request = randomUUID();
  const res = await call(
    "POST",
    "/api/public/requests",
    tokens.get("Requester"),
    {
      id: request,
      label: labelToken({ kind, id }),
      description: "Belt slipping on the infeed",
      photos: [],
    },
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return request;
}

before(async () => {
  h = await startSyncHarness();
  for (const [role, name] of [
    ["Requester", "Rosa Diaz"],
    ["Planner", "Priya Nair"],
    ["Viewer", "Vic Moreno"],
  ] as const) {
    people.set(role, await h.person(name));
    tokens.set(role, (await h.signIn(people.get(role) as string)).token);
  }
  site = (await h.createSite("Lakeside Plant", [])).id;
  other = (await h.createSite("Harbour Depot", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      });
    building = (
      await createRecord(tx, "location", { site_id: site, name: "Building A" })
    ).id;
    line = (
      await createRecord(tx, "location", {
        site_id: site,
        name: "Line 3",
        parent_id: building,
      })
    ).id;
    conveyor = (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Infeed Conveyor",
        location_id: line,
      })
    ).id;
    packer = (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Case Packer CP-04",
        location_id: line,
        parent_id: conveyor,
      })
    ).id;
    elsewhere = (
      await createRecord(tx, "location", { site_id: other, name: "Dock 1" })
    ).id;
  });
});

after(() => h.close());

const LABEL_KEYS = [
  "code",
  "deleted_at",
  "field_versions",
  "id",
  "kind",
  "location_id",
  "name",
  "name_message_key",
  "parent_id",
  "requests_paused",
  "site_id",
  "version",
];

describe("a Requester's phone keeps the site's labels (#287, call 3)", () => {
  it("pulls every label at their site as the public form names it, and nothing a member reads", async () => {
    const res = await pull("Requester");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const tables = new Set(
      (res.body.pages as Answer[]).flatMap((p) =>
        p.rows.map((r: Answer) => r.table),
      ),
    );
    for (const table of ["asset", "location", "work_order", "site_member"])
      assert.ok(!tables.has(table), `${table} stays off a Requester's phone`);
    const labels = rowsOf(res.body, "request_label");
    const byId = new Map(labels.map((l) => [l.id, l]));
    assert.ok(!byId.has(elsewhere), "another site's labels stay off");
    for (const id of [building, line, conveyor, packer])
      assert.ok(byId.has(id), `label ${id} pulled`);
    for (const label of labels)
      assert.deepEqual(Object.keys(label).sort(), LABEL_KEYS);
    const p = byId.get(packer);
    assert.equal(p.kind, "asset");
    assert.equal(p.name, "Case Packer CP-04");
    assert.equal(p.location_id, line);
    assert.equal(p.parent_id, conveyor);
    assert.match(p.code, /\S/);
    const l = byId.get(line);
    assert.equal(l.kind, "location");
    assert.equal(l.parent_id, building);
    assert.equal(l.location_id, null);
  });

  it("brings a renamed or paused label on the next pull", async () => {
    const cursor = await settledCursor();
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "location", line, {
        name: "Line 3 (packing)",
        requests_paused: true,
      });
    });
    const next = await pull("Requester", { [site]: cursor });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    const labels = rowsOf(next.body, "request_label");
    assert.deepEqual(
      labels.map((l) => [l.id, l.name, l.requests_paused]),
      [[line, "Line 3 (packing)", true]],
    );
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "location", line, { requests_paused: false });
    });
  });

  it("leaves a member's pull as it was", async () => {
    const res = await pull("Viewer");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(rowsOf(res.body, "request_label"), []);
    assert.deepEqual(rowsOf(res.body, "request_work_order"), []);
    assert.ok(rowsOf(res.body, "asset").length >= 2);
  });
});

describe("a Requester's phone keeps their work orders' status (#287, call 4)", () => {
  it("downloads again once a request becomes a work order, then follows its status and nothing else", async () => {
    const request = await sent("asset", packer);
    const before = await pull("Requester");
    assert.deepEqual(rowsOf(before.body, "request_work_order"), []);
    const workOrder = randomUUID();
    const approved = await call(
      "POST",
      `/api/requests/${request}/decision`,
      tokens.get("Planner"),
      {
        kind: "approve",
        work_order_id: workOrder,
        title: "Replace infeed belt",
        work_type: "corrective",
        urgency: "high",
      },
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));

    const refused = await pull("Requester", { [site]: cursorOf(before.body) });
    assert.equal(refused.status, 400);
    assert.deepEqual(refused.body, { error: "cursor_refused", sites: [site] });

    const fresh = await pull("Requester");
    assert.equal(
      typeof rowsOf(fresh.body, "request").find(({ id }) => id === request)
        ?.requester_update_id,
      "string",
    );
    assert.deepEqual(rowsOf(fresh.body, "request_work_order"), [
      {
        id: workOrder,
        site_id: site,
        status: "approved",
        deleted_at: null,
        version: rowsOf(fresh.body, "request_work_order")[0]?.version,
        field_versions: {},
      },
    ]);

    const planned = await call(
      "POST",
      `/api/work-orders/${workOrder}/plan`,
      tokens.get("Planner"),
      { from: "approved" },
    );
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    const next = await pull("Requester", { [site]: cursorOf(fresh.body) });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.deepEqual(
      rowsOf(next.body, "request_work_order").map((w) => [w.id, w.status]),
      [[workOrder, "planned"]],
    );
  });

  it("never sends a work order their requests didn't become", async () => {
    const order = await call(
      "POST",
      `/api/sites/${site}/work-orders`,
      tokens.get("Planner"),
      {
        asset_id: conveyor,
        location_id: null,
        title: "Bearing check",
        work_type: "inspection",
        urgency: "normal",
      },
    );
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const res = await pull("Requester");
    const ids = rowsOf(res.body, "request_work_order").map((w) => w.id);
    assert.ok(!ids.includes(order.body.work_order.id));
  });
});

describe("a Requester only pulls update marks for visible messages", () => {
  it("adds a mark on the next pull and removes it when the message is withdrawn", async () => {
    const request = await sent("location", building);
    const before = await pull("Requester");
    const message = {
      table: "request",
      record: request,
      body: "We will inspect this today",
    };
    const planner = tokens.get("Planner");
    const internalId = randomUUID();
    const messageId = randomUUID();
    assert.equal(
      (
        await call("POST", "/api/comments", planner, {
          ...message,
          id: internalId,
          to_requester: false,
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await call("POST", "/api/comments", planner, {
          ...message,
          id: messageId,
          to_requester: true,
        })
      ).status,
      201,
    );
    const next = await pull("Requester", { [site]: cursorOf(before.body) });
    const messages = rowsOf(next.body, "comment_version");
    assert.equal(
      messages.some(({ comment_id }) => comment_id === internalId),
      false,
    );
    assert.equal(
      typeof messages.find(({ comment_id }) => comment_id === messageId)
        ?.requester_update_id,
      "string",
    );

    assert.equal(
      (
        await call("POST", `/api/comments/${messageId}/versions`, planner, {
          id: randomUUID(),
          kind: "withdraw",
        })
      ).status,
      201,
    );
    const withdrawn = await pull("Requester", { [site]: cursorOf(next.body) });
    assert.equal(
      rowsOf(withdrawn.body, "comment_version").find(
        ({ comment_id }) => comment_id === messageId,
      )?.requester_update_id,
      null,
    );
  });
});

describe("a Requester’s site sign-in policy (#1151)", () => {
  it("refreshes the restricted site policy on a phone with a current pre-policy cursor (#1151)", async () => {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { request_sign_in_required: true }),
    );
    const first = await pull("Requester");
    assert.equal(first.status, 200);
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id::text FROM sync_epoch",
    );
    const installation = rows[0]?.id;
    const requester = people.get("Requester");
    assert.ok(installation && requester);
    const oldViewHash = createHash("sha256")
      .update(`${installation}:requester-v4:${requester}:`)
      .digest("hex");
    const oldView = oldViewHash
      .slice(0, 32)
      .replace(
        /^(........)(....)(....)(....)(............)$/,
        "$1-$2-$3-$4-$5",
      );
    const oldCursor = cursorOf(first.body).replace(/^[^:]+/, oldView);
    const stale = await pull("Requester", { [site]: oldCursor });
    assert.equal(stale.status, 400);
    assert.deepEqual(stale.body, { error: "cursor_refused", sites: [site] });

    const fresh = await pull("Requester");
    assert.equal(fresh.status, 200);
    const [projected] = rowsOf(fresh.body, "site");
    assert.equal(projected.id, site);
    assert.equal(projected.version, rowsOf(first.body, "site")[0]?.version);
    assert.equal(projected.request_sign_in_required, true);
    assert.deepEqual(Object.keys(projected).sort(), [
      "code",
      "currency",
      "deleted_at",
      "field_versions",
      "id",
      "max_file_bytes",
      "name",
      "request_photo_limit",
      "request_sign_in_required",
      "time_zone",
      "version",
    ]);
    assert.ok(!fresh.body.sites.includes(other));

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site, { request_sign_in_required: false }),
    );
    const next = await pull("Requester", { [site]: cursorOf(fresh.body) });
    assert.equal(next.status, 200);
    assert.equal(rowsOf(next.body, "site")[0]?.request_sign_in_required, false);
  });
});
