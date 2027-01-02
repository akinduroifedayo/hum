import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  approvePreview,
  criticalityOf,
  defaultPrioritySetting,
  parsePersonWithLink,
  parsePhoneSignIn,
  parseReviewRow,
  wasNowOf,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createRequestSuggestions } from "../src/request-suggestions.ts";
import { gatedAi, setAi } from "./late-ai-race.ts";
import {
  count,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Triage (#168, WO rules 3, 6 and 21): a Planner approves a waiting request
// into a new work order, merges it into an open one, or rejects it with a
// reason the requester sees, on the web and from a phone with no signal.

let h: SyncHarness;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
let site = "";
let line = "";
let motor = "";

const HEX = "b".repeat(64);
const answers = JSON.stringify({
  safety: 5,
  production: 5,
  quality: 1,
  repairCost: 1,
});

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Body = any;

async function call(
  who: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Body }> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens[who] as string),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

const decide = (who: string, id: string, body: unknown) =>
  call(who, "POST", `/api/requests/${id}/decision`, body);

/** A request sent from the motor's label by someone with no account; its token. */
async function sent(
  text = "Squealing from the drive end. Housing is hot.",
  token: string = randomUUID(),
  asset: string | null = motor,
) {
  const id = randomUUID();
  await withActor(h.pool, `request:${id}`, (tx) =>
    createRecord(tx, "request", {
      id,
      site_id: site,
      asset_id: asset,
      location_id: line,
      description: text,
      token_hash: createHash("sha256").update(token).digest("hex"),
      device_hash: HEX,
      ip_hash: HEX,
    }),
  );
  return id;
}

function approve(over: Record<string, unknown> = {}) {
  return {
    kind: "approve",
    work_order_id: randomUUID(),
    title: "Replace drive-end bearing",
    work_type: "corrective",
    urgency: "high",
    ...over,
  };
}

async function openOrder(status: "approved" | "cancelled" = "approved") {
  const made = await call("planner", "POST", `/api/sites/${site}/work-orders`, {
    asset_id: motor,
    location_id: null,
    title: "Bearing check",
    work_type: "inspection",
    urgency: "normal",
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.work_order.id as string;
  if (status === "cancelled") {
    const res = await call("planner", "POST", `/api/work-orders/${id}/cancel`, {
      from: "approved",
      reason: "Duplicate",
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  return id;
}

before(async () => {
  h = await startSyncHarness();
  const made = await h.createSite("Dallas Plant 02", []);
  site = made.id;
  for (const [key, name, roles] of [
    ["planner", "Priya Nair", ["Planner"]],
    ["lena", "Lena Okafor", ["Planner"]],
    ["supervisor", "Sam Kim", ["Supervisor"]],
    ["tech", "Dana Reyes", ["Technician"]],
    ["viewer", "Vic Viewer", ["Viewer"]],
  ] as const) {
    ids[key] = await h.person(name);
    tokens[key] = (await h.signIn(ids[key] as string)).token;
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: ids[key],
        roles,
      }),
    );
  }
  tokens.admin = (await h.signIn(h.admin)).token;
  ids.outsider = await h.person("Olu Outsider");
  tokens.outsider = (await h.signIn(ids.outsider)).token;
  ({ line, motor } = await withActor(h.pool, h.admin, async (tx) => {
    const org = (
      await tx.client.query("SELECT organisation_id FROM site WHERE id = $1", [
        site,
      ])
    ).rows[0].organisation_id;
    const type = await createRecord<RecordFields>(tx, "asset_type", {
      organisation_id: org,
      name: "Drive motor",
      defaults: answers,
    });
    const place = await createRecord<RecordFields>(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = await createRecord<RecordFields>(tx, "asset", {
      site_id: site,
      location_id: place.id,
      asset_type_id: type.id,
      name: "Drive Motor M-304",
    });
    return { line: place.id, motor: asset.id };
  }));
});

after(() => h.close());

describe("triage on the web (#168)", () => {
  it("keeps verified request evidence separate from execution uploads and private to site readers", async () => {
    const token = randomBytes(16).toString("base64url");
    const request = await sent(undefined, token);
    const photo = randomUUID();
    const jpeg = new Uint8Array([255, 216, 255, 0, 0, 0, 0, 0, 0, 0]);
    await withActor(h.pool, `request:${request}`, async (tx) => {
      for (const id of [photo, randomUUID()]) {
        await createRecord(tx, "media", {
          id,
          site_id: site,
          request_id: request,
          kind: "photo",
          mime_type: "image/jpeg",
          byte_size: 10,
          part_size: 64 * 1024,
          part_count: 1,
          digest: mediaDigest([sha256(jpeg)]),
        });
      }
    });
    const upload = await h.app.request(
      `http://hum.test/api/public/requests/${token}/photos/${photo}/parts/0`,
      {
        method: "PUT",
        headers: {
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": createHash("sha256").update(jpeg).digest("hex"),
        },
        body: jpeg,
      },
      { incoming: { socket: { remoteAddress: "192.0.2.16" } } },
    );
    assert.equal(upload.status, 200, await upload.text());
    const body = approve();
    const res = await decide("planner", request, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const path = `/api/work-orders/${body.work_order_id}`;
    const read = await call("tech", "GET", path);
    assert.deepEqual(read.body.request_photo_ids, [photo]);
    assert.deepEqual(read.body.media, []);
    assert.equal((await call("outsider", "GET", path)).status, 404);
    const other = await openOrder();
    assert.equal(
      (await call("tech", "GET", `/api/work-orders/${other}`)).body
        .request_photo_ids,
      undefined,
    );
  });

  it("approves into a new Approved work order whose priority Hum works out from criticality and urgency", async () => {
    const id = await sent();
    const body = approve();
    const res = await decide("planner", id, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.request.state, "approved");
    assert.equal(res.body.request.work_order_id, body.work_order_id);
    assert.equal(res.body.request.decided_by, ids.planner);
    assert.equal(res.body.request.decided_by_name, "Priya Nair");
    assert.equal(res.body.work_order.status, "approved");
    assert.match(res.body.work_order.code, /^WO-\d{4}$/);

    const detail = await call(
      "planner",
      "GET",
      `/api/work-orders/${body.work_order_id}`,
    );
    const order = detail.body.work_order;
    const crit = (
      await h.pool.query("SELECT criticality FROM asset WHERE id = $1", [motor])
    ).rows[0].criticality;
    const expected = approvePreview(
      defaultPrioritySetting,
      criticalityOf(crit),
      "high",
      new Date(),
    );
    assert.equal(order.priority, expected.priority);
    assert.equal(res.body.work_order.priority, expected.priority);
    assert.equal(order.urgency, "high");
    assert.equal(order.asset_id, motor);
    assert.equal(order.title, "Replace drive-end bearing");
    assert.equal(
      order.description,
      "Squealing from the drive end. Housing is hot.",
    );

    // The requester sees the request's state and the work order's status (Q9).
    const audit = await h.pool.query(
      `SELECT created_by, actor_role FROM audit_entry
       WHERE table_name = 'request' AND record_id = $1 AND action = 'update'`,
      [id],
    );
    assert.deepEqual(audit.rows, [
      { created_by: ids.planner, actor_role: "Planner" },
    ]);
    const activity = await call(
      "admin",
      "GET",
      `/api/sites/${site}/audit?table=work_order&record=${body.work_order_id}`,
    );
    assert.equal(activity.status, 200, JSON.stringify(activity.body));
    const decided = activity.body.entries.find(
      (e: Body) => e.action === "Request approved into this work order",
    );
    assert.ok(decided, JSON.stringify(activity.body.entries));
    assert.equal(decided.actorName, "Priya Nair");
    assert.equal(decided.table, "work_order");
  });

  it("answers the same approve again once, and refuses a later decision by name with who decided", async () => {
    const id = await sent();
    const body = approve();
    assert.equal((await decide("planner", id, body)).status, 200);
    const again = await decide("planner", id, body);
    assert.equal(again.status, 200);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM work_order WHERE id = $1",
        [body.work_order_id],
      ),
      1,
    );
    const late = await decide("lena", id, {
      kind: "reject",
      reason: "Already fixed",
    });
    assert.equal(late.status, 409);
    assert.equal(late.body.error, "request_decided");
    assert.equal(late.body.current.request.decided_by_name, "Priya Nair");
    assert.equal(late.body.current.work_order.id, body.work_order_id);
  });

  it("merges into an open work order and never into a Cancelled one", async () => {
    const id = await sent();
    const cancelled = await openOrder("cancelled");
    const locked = await decide("planner", id, {
      kind: "merge",
      work_order_id: cancelled,
    });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error, "request_work_order_locked");
    const open = await openOrder();
    const before = await call("planner", "GET", `/api/work-orders/${open}`);
    const merged = await decide("planner", id, {
      kind: "merge",
      work_order_id: open,
    });
    assert.equal(merged.status, 200, JSON.stringify(merged.body));
    assert.equal(merged.body.request.state, "merged");
    assert.equal(merged.body.work_order.id, open);
    const order = await call("planner", "GET", `/api/work-orders/${open}`);
    assert.equal(
      order.body.work_order.priority,
      before.body.work_order.priority,
      "a merge never changes the work order's priority",
    );
    assert.equal(order.body.work_order.version, before.body.work_order.version);
  });

  it("rejects only with a reason, which the requester's list shows", async () => {
    const id = await sent();
    const blank = await decide("planner", id, { kind: "reject", reason: " " });
    assert.equal(blank.status, 400);
    assert.deepEqual(blank.body, {
      error: "invalid",
      field: "reason",
      problem: "blank",
    });
    const res = await decide("planner", id, {
      kind: "reject",
      reason: " Not maintenance work ",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.request.reject_reason, "Not maintenance work");
    const list = await call("planner", "GET", `/api/sites/${site}/requests`);
    const row = list.body.requests.find((r: Body) => r.id === id);
    assert.equal(row.state, "rejected");
    assert.equal(row.decided_by_name, "Priya Nair");
  });

  it("lets only a Planner triage", async () => {
    const id = await sent();
    for (const who of ["supervisor", "tech", "viewer"]) {
      const res = await decide(who, id, {
        kind: "reject",
        reason: "Already fixed",
      });
      assert.equal(res.status, 403, who);
      assert.equal(res.body.error, "role_refused");
    }
    const outside = await decide("outsider", id, {
      kind: "reject",
      reason: "Already fixed",
    });
    assert.equal(outside.status, 404);
    assert.equal((await decide("planner", id, { kind: "reject" })).status, 400);
  });
});

describe("triage from a phone (#168, WO rule 21)", () => {
  it("queues decisions with no signal; the first to reach Hum stands and the later one shows Needs review with who decided", async () => {
    const id = await sent();
    const priya = await h.device(ids.planner as string, "priya-phone");
    const lena = await h.device(ids.lena as string, "lena-phone");
    await priya.engine.syncUntilDrained();
    await lena.engine.syncUntilDrained();
    assert.equal(priya.store.record("request", id)?.data.state, "sent");
    assert.equal(priya.store.record("request", id)?.data.token_hash, undefined);

    const open = await openOrder();
    const madeOffline = approve();
    priya.store.command("request", id, madeOffline);
    lena.store.command("request", id, { kind: "merge", work_order_id: open });
    assert.equal(priya.store.recordSyncState("request", id), "saved_on_device");

    await lena.engine.syncUntilDrained();
    await priya.engine.syncUntilDrained();

    assert.equal(lena.store.notApplied().length, 0);
    const refused = priya.store.notApplied();
    assert.deepEqual(
      refused.map((r) => [r.change.record_id, r.reason, r.detail]),
      [[id, "invalid", "request_decided"]],
    );
    assert.equal(priya.store.recordSyncState("request", id), "needs_review");
    const kept = priya.store.record("request", id)?.data;
    assert.equal(kept?.state, "merged");
    assert.equal(kept?.decided_by_name, "Lena Okafor");
    assert.equal(kept?.work_order_id, open);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM work_order WHERE id = $1",
        [madeOffline.work_order_id],
      ),
      0,
      "the refused approve made no work order",
    );
  });

  it("an approve queued offline makes the work order with its target from when it was decided", async () => {
    const id = await sent();
    const priya = await h.device(ids.planner as string, "priya-offline");
    await priya.engine.syncUntilDrained();
    const body = approve({ urgency: "low" });
    const change = {
      change_id: randomUUID(),
      table: "request",
      record_id: id,
      site_id: site,
      op: "command" as const,
      fields: body,
      base: {},
      made_at: new Date(Date.now() - 3_600_000).toISOString(),
      made_offline: true,
    };
    const {
      receipts: [receipt],
    } = await priya.transport.push({ changes: [change] });
    assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
    const order = (
      await h.pool.query(
        "SELECT status, urgency, target_from FROM work_order WHERE id = $1",
        [body.work_order_id],
      )
    ).rows[0];
    assert.equal(order.status, "approved");
    assert.equal(order.urgency, "low");
    assert.ok(Date.now() - order.target_from.getTime() > 3_000_000);
  });

  it("keeps a restored Planner's pending approval for the Supervisor to review", async () => {
    const id = await sent();
    const planner = await h.person("Restored Planner");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: planner,
        roles: ["Planner"],
      }),
    );
    const phone = await h.signIn(planner);
    const { access } = await h.httpTransport(phone.token).pull({ cursors: {} });
    const fields = approve();
    const pending = {
      change_id: randomUUID(),
      table: "request",
      record_id: id,
      site_id: site,
      op: "command" as const,
      fields,
      base: {},
      made_at: new Date().toISOString(),
      made_offline: true,
      access,
    };

    const personPath = `/api/people/${planner}`;
    assert.equal(
      (await call("admin", "POST", `${personPath}/end-access`)).status,
      200,
    );
    const restored = await call("admin", "POST", `${personPath}/restore`);
    assert.equal(restored.status, 200);
    const { link } = parsePersonWithLink(restored.body);
    const activated = await call("admin", "POST", `/api/links/${link.token}`, {
      password: "restored sample password",
      client: "phone",
      device_id: phone.device_id,
    });
    assert.equal(activated.status, 200);
    const { token } = parsePhoneSignIn(activated.body);
    const {
      receipts: [receipt],
    } = await h.httpTransport(token).push({ changes: [pending] });
    assert.equal(receipt?.outcome, "late");

    const queue = await call(
      "supervisor",
      "GET",
      `/api/sites/${site}/conflicts`,
    );
    assert.equal(queue.status, 200);
    const item = queue.body.review.find(
      ({ row }: { row: { id: string } }) => row.id === receipt.review_id,
    );
    const entry = parseReviewRow(item?.row);
    assert.ok(entry?.detail);
    assert.equal(entry.late_reason, "access_ended");
    assert.deepEqual(wasNowOf(entry), [
      { field: "Request state", was: "Sent", now: "Approved" },
      { field: "Title", was: null, now: fields.title },
    ]);
    assert.equal(item.record.state, "sent");
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM work_order WHERE id = $1",
        [fields.work_order_id],
      ),
      0,
    );

    const {
      receipts: [reviewed],
    } = await h.httpTransport(tokens.supervisor as string).push({
      changes: [
        {
          change_id: randomUUID(),
          table: "sync_conflict",
          record_id: receipt.review_id,
          site_id: site,
          op: "command",
          fields: { kind: "accept", seen: item.record.version },
          base: {},
          made_at: new Date().toISOString(),
        },
      ],
    });
    assert.equal(reviewed?.outcome, "applied", JSON.stringify(reviewed));
  });

  it("refuses a decision from a phone whose roles don't triage", async () => {
    const id = await sent();
    const dana = await h.device(ids.tech as string, "dana-phone");
    await dana.engine.syncUntilDrained();
    dana.store.command("request", id, {
      kind: "reject",
      reason: "Already fixed",
    });
    await dana.engine.syncUntilDrained();
    assert.deepEqual(
      dana.store.notApplied().map((r) => r.reason),
      ["not_allowed"],
    );
  });

  it("shows grounded triage proposals only to Planners and records the human choice", async () => {
    const order = await openOrder();
    const id = await sent(
      "Bearing check on the motor, vibration started today.",
    );
    let enabled = false;
    let sends = 0;
    const service = createRequestSuggestions({
      pool: h.pool,
      gateway: {
        ready: async () => enabled,
        async send(_site, feature, fields) {
          sends++;
          assert.equal(feature, "triage_suggestions");
          assert.deepEqual(Object.keys(fields).sort(), [
            "place",
            "request_text",
          ]);
          assert.equal(
            fields.request_text,
            "Bearing check on the motor, vibration started today.",
          );
          return {
            sent: true,
            status: 200,
            body: {
              value: "high",
              reason: "New vibration at the drive could affect operation.",
            },
          };
        },
      },
    });
    const planner = ids.planner as string;
    assert.deepEqual(await service.read(planner, site, id), {
      suggestion: null,
    });
    assert.equal(sends, 0);
    enabled = true;
    assert.deepEqual(await service.read(ids.tech as string, site, id), {
      error: "role_refused",
    });
    assert.deepEqual(await service.read(ids.outsider as string, site, id), {
      error: "not_found",
    });
    const [first, second] = await Promise.all([
      service.read(planner, site, id),
      service.read(ids.lena as string, site, id),
    ]);
    assert.deepEqual(second, first);
    assert.equal(sends, 1);
    assert.ok("suggestion" in first && first.suggestion);
    const proposal = first.suggestion;
    assert.equal(proposal.urgency?.value, "high");
    assert.equal(proposal.duplicate?.work_order_id, order);
    assert.match(proposal.duplicate?.reason ?? "", /bearing.*check/i);
    const stored = await h.pool.query<{
      duplicate_reason: string;
      duplicate_reason_key: string;
      duplicate_reason_terms: string;
    }>(
      `SELECT duplicate_reason, duplicate_reason_key, duplicate_reason_terms
         FROM request_suggestion WHERE id = $1`,
      [proposal.id],
    );
    const message = stored.rows[0];
    assert.ok(message);
    assert.equal(message.duplicate_reason, proposal.duplicate?.reason);
    assert.equal(
      message.duplicate_reason_key,
      "server.request-suggestions.duplicateReason.asset",
    );
    const translated = await forReader("pseudo", () =>
      service.read(planner, site, id),
    );
    assert.ok("suggestion" in translated && translated.suggestion);
    assert.equal(
      translated.suggestion.duplicate?.reason,
      pseudo("Same asset. Both mention {shared}.").replace(
        "{shared}",
        message.duplicate_reason_terms,
      ),
    );
    assert.deepEqual(translated.suggestion.urgency, proposal.urgency);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM request WHERE id = $1 AND state = 'sent'",
        [id],
      ),
      1,
    );
    const chosen = await decide(
      "planner",
      id,
      approve({ urgency: "normal", suggestion_id: proposal.id }),
    );
    assert.equal(chosen.status, 200);
    const logged = await h.pool.query<{
      after_value: Record<string, unknown>;
      created_by: string;
    }>(
      "SELECT after_value, created_by FROM audit_entry WHERE table_name = 'request' AND record_id = $1 AND action = 'update' ORDER BY id DESC LIMIT 1",
      [id],
    );
    assert.equal(logged.rows[0]?.created_by, planner);
    assert.equal(
      logged.rows[0]?.after_value.decided_suggestion_id,
      proposal.id,
    );
    assert.equal(
      logged.rows[0]?.after_value.suggestion_urgency_decision,
      "edited",
    );
    assert.equal(
      logged.rows[0]?.after_value.suggestion_duplicate_decision,
      "rejected",
    );
    enabled = false;
    assert.deepEqual(await service.read(planner, site, id), {
      suggestion: null,
    });
    assert.equal(sends, 1);
  });

  it("asks the gateway once when a second read finds nothing saved and its job already ended", async () => {
    const id = await sent("Gearbox oil leak under the conveyor drive.");
    let sends = 0;
    // Lena's first look at saved proposals finds nothing, and its answer
    // waits until the Planner's read has saved its proposal and its job has
    // ended: the order that sent two gateway calls under load. The Planner's
    // gateway call waits for that look, so the look always runs before the
    // save, whichever pool connection answers first.
    const lena = new AsyncLocalStorage<{ looks: number }>();
    let lenaLooked: () => void = () => {};
    const looked = new Promise<void>((resolve) => {
      lenaLooked = resolve;
    });
    let firstDone: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      firstDone = resolve;
    });
    const pool = new Proxy(h.pool, {
      get(target, name, receiver) {
        if (name !== "query") return Reflect.get(target, name, receiver);
        return async (...args: Parameters<typeof target.query>) => {
          const result = await (target.query as (...a: unknown[]) => unknown)(
            ...args,
          );
          const sql = typeof args[0] === "string" ? args[0] : "";
          const reader = lena.getStore();
          if (reader && /FROM request_suggestion p/.test(sql))
            if (++reader.looks === 1) {
              lenaLooked();
              await done;
            }
          return result;
        };
      },
    });
    const service = createRequestSuggestions({
      pool,
      gateway: {
        ready: async () => true,
        async send() {
          sends++;
          await looked;
          return {
            sent: true,
            status: 200,
            body: { value: "high", reason: "Oil on the floor near a walkway." },
          };
        },
      },
    });
    const planner = ids.planner as string;
    const first = service.read(planner, site, id);
    const second = lena.run({ looks: 0 }, () =>
      service.read(ids.lena as string, site, id),
    );
    const a = await first;
    firstDone();
    const b = await second;
    assert.ok("suggestion" in a && a.suggestion);
    assert.deepEqual(b, a);
    assert.equal(sends, 1);
  });

  it("lets a Planner merge the suggested related request in the same decision", async () => {
    await openOrder();
    const related = await sent("Bearing check, purple witness marks vibrate.");
    const main = await sent("Bearing check, purple witness marks vibrate.");
    const suggestions = createRequestSuggestions({
      pool: h.pool,
      gateway: {
        ready: async () => true,
        send: async () => ({ sent: true, status: 200, body: null }),
      },
    });
    const result = await suggestions.read(ids.planner as string, site, main);
    assert.ok("suggestion" in result && result.suggestion?.duplicate);
    const suggestion = result.suggestion;
    assert.equal(suggestion.related_request_id, related);
    const decision = {
      kind: "merge",
      work_order_id: suggestion.duplicate?.work_order_id,
      suggestion_id: suggestion.id,
      related_request_id: related,
    };
    const wrongRelated = await decide("planner", main, {
      ...decision,
      related_request_id: randomUUID(),
    });
    assert.equal(wrongRelated.body.error, "related_request_unavailable");
    assert.equal((await decide("planner", main, decision)).status, 200);
    assert.equal((await decide("planner", main, decision)).status, 200);
    const both = await h.pool.query<{ state: string; work_order_id: string }>(
      "SELECT state, work_order_id FROM request WHERE id = ANY($1::uuid[])",
      [[main, related]],
    );
    assert.equal(both.rows.length, 2);
    assert.ok(
      both.rows.every(
        (row) =>
          row.state === "merged" &&
          row.work_order_id === decision.work_order_id,
      ),
    );
  });
});

describe("self-hosted urgency compatibility (#1809)", () => {
  const endpoint = "http://127.0.0.1:4888";
  const config = parseAiConfig(
    {
      install: "self_host",
      local_servers: [
        {
          id: "sample-local",
          label: "Sample local",
          base_url: endpoint,
          request_path: "/run",
          check_path: "/check",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
  );
  const settings = (change: Parameters<typeof setAi>[3]) =>
    setAi(h.appPool, h.admin, site, change);

  before(async () => {
    await settings({ mode: "off", features: { triage_suggestions: true } });
    await withActor(h.appPool, h.admin, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_ai_setting WHERE site_id = $1",
        [site],
      );
      await updateRecord(tx, "site_ai_setting", rows[0]?.id ?? "", {
        slot_mode: "local",
        profile_id: "sample-local",
        profile_label: "Sample local",
      });
    });
  });

  const route = (
    gateway: Parameters<typeof createRequestSuggestions>[0]["gateway"],
  ) => {
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...services(h.appPool),
        requestSuggestions: createRequestSuggestions({
          pool: h.appPool,
          gateway,
        }),
      },
    });
    return async (id: string, who = "planner") => {
      const response = await app.request(
        `http://hum.test/api/sites/${site}/requests/${id}/suggestion`,
        {
          method: "POST",
          headers: {
            ...h.bearer(tokens[who] as string),
            "content-type": "application/json",
          },
        },
      );
      return { status: response.status, body: (await response.json()) as Body };
    };
  };
  const none = { status: 200, body: { suggestion: null } };
  const reply = { value: "high", reason: "The motor is shaking." };

  it("replays the legacy envelope, refuses other roles and leaves decisions to the Planner", async () => {
    const order = await openOrder();
    const text = "Bearing check, motor shaking again.";
    const id = await sent(text);
    const placeOnly = await sent(text, randomUUID(), null);
    const sends: string[] = [];
    const suggest = route(
      createAiGateway({
        pool: h.appPool,
        config,
        fetch: async (url, init) => {
          assert.equal(String(url), `${endpoint}/run`);
          assert.equal(init?.method, "POST");
          assert.deepEqual(init?.headers, {
            "content-type": "application/json",
          });
          sends.push(String(init?.body));
          return Response.json(reply);
        },
      }),
    );
    await settings({ mode: "off" });
    assert.deepEqual(await suggest(id), none);
    await settings({ mode: "local", features: { triage_suggestions: false } });
    assert.deepEqual(await suggest(id), none);
    await settings({ features: { triage_suggestions: true } });
    for (const role of ["tech", "viewer", "supervisor"]) {
      assert.deepEqual(await suggest(id, role), {
        status: 403,
        body: { error: "role_refused" },
      });
    }
    assert.deepEqual(await suggest(id, "outsider"), {
      status: 404,
      body: { error: "not_found" },
    });
    assert.deepEqual(sends, []);
    const matched = await suggest(id);
    assert.equal(matched.status, 200);
    assert.deepEqual(matched.body.suggestion.urgency, reply);
    assert.equal(matched.body.suggestion.duplicate?.work_order_id, order);
    const unmatched = await suggest(placeOnly);
    assert.deepEqual(unmatched.body.suggestion.urgency, reply);
    assert.equal(unmatched.body.suggestion.duplicate, null);
    assert.deepEqual(await suggest(id), matched);
    assert.deepEqual(sends, [
      '{"feature":"triage_suggestions","data":{"request_text":"Bearing check, motor shaking again.","place":["Drive Motor M-304","Line 3"]}}',
      '{"feature":"triage_suggestions","data":{"request_text":"Bearing check, motor shaking again.","place":["Line 3"]}}',
    ]);

    const state = await h.pool.query(
      "SELECT state FROM request WHERE id = $1",
      [id],
    );
    assert.equal(state.rows[0]?.state, "sent");
    await settings({ mode: "off" });
    assert.deepEqual(await suggest(id), none);
    assert.equal(
      (await decide("planner", id, approve({ urgency: "low" }))).status,
      200,
    );
    assert.equal(sends.length, 2);
  });

  it("rejects nested urgency fields and a redirect without taking provider duplicate data", async () => {
    await settings({ mode: "local" });
    const redirects: (string | undefined)[] = [];
    let response: Response;
    const suggest = route(
      createAiGateway({
        pool: h.appPool,
        config,
        fetch: async (_url, init) => {
          redirects.push(init?.redirect);
          return response;
        },
      }),
    );
    for (const invalid of [
      { value: { choice: "high" }, reason: reply.reason },
      { value: "high", reason: { text: reply.reason } },
      { urgency: reply },
    ]) {
      response = Response.json({
        ...invalid,
        duplicate: { work_order_id: randomUUID(), reason: "Fabricated match" },
      });
      assert.deepEqual(
        await suggest(await sent(undefined, randomUUID(), null)),
        none,
      );
    }
    response = Response.json(reply, {
      status: 307,
      headers: { location: "http://127.0.0.1:4888/elsewhere" },
    });
    assert.deepEqual(await suggest(await sent()), none);
    assert.deepEqual(redirects, Array(4).fill("error"));
  });

  it("withholds a valid reply if triage is switched off before it is saved", async () => {
    await settings({ mode: "local", features: { triage_suggestions: true } });
    const ai = gatedAi(h.appPool, config);
    ai.reply = () => reply;
    const suggest = route(ai.gateway);
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      const id = await sent();
      ai.at(moment, async () => {
        await settings({ features: { triage_suggestions: false } });
        await settings({ features: { triage_suggestions: true } });
      });
      assert.deepEqual(await suggest(id), none, moment);
      assert.equal(
        (
          await h.pool.query(
            "SELECT 1 FROM request_suggestion WHERE request_id = $1",
            [id],
          )
        ).rowCount,
        0,
        moment,
      );
    }
    assert.equal(ai.sent.length, 2);
  });
});
