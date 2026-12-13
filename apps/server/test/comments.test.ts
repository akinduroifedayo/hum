import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type CommentMention,
  labelToken,
  type RequestStatus,
  type Role,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { PASSWORD, startSyncHarness } from "./sync-harness.ts";

async function setup(t: TestContext) {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("Packaging plant", []);
  const role = async (name: string, role: Role) => {
    const person = await h.person(name);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      }),
    );
    return person;
  };
  const { location, order } = await withActor(h.pool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line two",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: location.id,
      title: "Check a seal",
      work_type: "breakdown",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
    return { location, order };
  });
  const tokens = new Map<string, string>();
  const call = async (person: string, url: string, body?: object) => {
    const token = tokens.get(person) ?? (await h.signIn(person)).token;
    tokens.set(person, token);
    return h.app.request(
      url,
      body
        ? {
            method: "POST",
            headers: { ...h.bearer(token), "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : { headers: h.bearer(token) },
    );
  };
  return { h, site, order, location, role, call };
}

type Thread = {
  versions: { body: string | null; mentions: CommentMention[] }[];
  comments: unknown[];
  requester?: { reach: string; email_updates?: string };
  carried: { request_id: string; place: string; sent_at: string }[];
};
const thread = (response: Response) => response.json() as Promise<Thread>;

test("REST comments enforce readers, private requester messages, history and idempotency", async (t) => {
  const { h, site, order, location, role, call } = await setup(t);
  const [tech, reader, planner, requester] = await Promise.all([
    role("Ari Tech", "Technician"),
    role("Blair Viewer", "Viewer"),
    role("Casey Planner", "Planner"),
    role("Drew Requester", "Requester"),
  ]);
  const token = "a".repeat(22);
  const request = await withActor(h.pool, requester, (tx) =>
    createRecord(tx, "request", {
      site_id: site.id,
      location_id: location.id,
      description: "Seal is leaking",
      state: "sent",
      id: randomUUID(),
      device_hash: "1".repeat(64),
      ip_hash: "2".repeat(64),
      token_hash: createHash("sha256").update(token).digest("hex"),
    }),
  );
  const id = randomUUID();
  const body = {
    id,
    table: "work_order",
    record: order.id,
    body: "@Blair Viewer ask @Drew Requester",
    mentions: [
      { kind: "person", id: reader, label: "Blair Viewer", at: 0 },
      { kind: "person", id: requester, label: "Drew Requester", at: 18 },
    ],
  };
  assert.equal((await call(reader, "/api/comments", body)).status, 403);
  const post = await call(tech, "/api/comments", body);
  assert.equal(post.status, 201);
  assert.deepEqual((await thread(post)).versions[0]?.mentions, [
    body.mentions[0],
  ]);
  assert.equal((await call(tech, "/api/comments", body)).status, 201);
  assert.equal(
    (
      await call(tech, "/api/comments", {
        ...body,
        body: "Different",
        mentions: [],
      })
    ).status,
    400,
  );
  const url = `/api/comments?table=work_order&record=${order.id}`;
  assert.equal((await call(requester, url)).status, 404);
  assert.equal(
    (
      await call(tech, `/api/comments/${id}/versions`, {
        id: randomUUID(),
        kind: "edit",
        body: "Closer inspection needed",
      })
    ).status,
    201,
  );
  assert.equal((await thread(await call(reader, url))).versions.length, 1);
  assert.equal((await thread(await call(h.admin, url))).versions.length, 2);
  assert.equal(
    (
      await call(tech, `/api/comments/${id}/versions`, {
        id: randomUUID(),
        kind: "withdraw",
      })
    ).status,
    201,
  );
  const withdrawn = await thread(await call(reader, url));
  assert.equal(withdrawn.versions.length, 1);
  assert.equal(withdrawn.versions[0]?.body, null);

  const messageId = randomUUID();
  const anonymous = randomUUID();
  const sent = await h.app.request("/api/public/requests", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: anonymous,
      label: labelToken({ kind: "location", id: location.id }),
      description: "Water pooling under the conveyor",
      photos: [],
    }),
  });
  assert.equal(sent.status, 201, await sent.clone().text());
  const anonymousThread = `/api/comments?table=request&record=${anonymous}`;
  assert.deepEqual(
    (await thread(await call(planner, anonymousThread))).requester,
    // A site with no mail service: no email state at all (#288).
    { reach: "status_page" },
  );
  assert.deepEqual(
    (await thread(await call(tech, anonymousThread))).requester,
    {
      reach: "status_page",
    },
  );
  assert.deepEqual(
    (
      await thread(
        await call(planner, `/api/comments?table=request&record=${request.id}`),
      )
    ).requester,
    { reach: "status_page" },
  );
  const message = {
    table: "request",
    record: request.id,
    body: "We will check it",
    to_requester: true,
  };
  assert.equal(
    (await call(tech, "/api/comments", { ...message, id: randomUUID() }))
      .status,
    403,
  );
  assert.equal(
    (
      await call(planner, "/api/comments", {
        ...message,
        id: randomUUID(),
        to_requester: false,
      })
    ).status,
    201,
  );
  assert.equal(
    (await call(planner, "/api/comments", { ...message, id: messageId }))
      .status,
    201,
  );
  const publicPage = await h.app.request(`/api/public/requests/${token}`);
  assert.equal(publicPage.status, 200);
  assert.deepEqual(
    ((await publicPage.json()) as RequestStatus).messages?.map((m) => m.body),
    [message.body],
  );
  const own = await call(
    requester,
    `/api/comments?table=request&record=${request.id}`,
  );
  assert.equal((await thread(own)).comments.length, 1);

  const carriedOrder = randomUUID();
  const approved = await call(planner, `/api/requests/${request.id}/decision`, {
    kind: "approve",
    work_order_id: carriedOrder,
    title: "Check the leaking seal",
    work_type: "corrective",
    urgency: "normal",
  });
  assert.equal(approved.status, 200, await approved.clone().text());
  const carried = await call(
    tech,
    `/api/comments?table=work_order&record=${carriedOrder}`,
  );
  const carriedThread = await thread(carried);
  assert.equal(carriedThread.comments.length, 2);
  // Each carry-over label links to its request, named with when it was sent (#764).
  const created = (
    await h.pool.query<{ created_at: Date }>(
      "SELECT created_at FROM request WHERE id = $1",
      [request.id],
    )
  ).rows[0]?.created_at;
  assert.deepEqual(
    carriedThread.carried.map((c) => [c.request_id, c.sent_at]),
    [[request.id, created?.toISOString()]],
  );

  const invite = await call(planner, `/api/sites/${site.id}/guests`, {
    name: "Emery Contractor",
    email: "emery@example.test",
    ends_on: "2099-12-31",
  });
  assert.equal(invite.status, 201);
  const guest = (await invite.json()) as {
    guest: { id: string };
    link: { token: string };
  };
  const guestDevice = randomUUID();
  const joined = await h.app.request(`/api/links/${guest.link.token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      device_id: guestDevice,
      client: "phone",
      password: PASSWORD,
    }),
  });
  assert.equal(joined.status, 200, await joined.clone().text());
  const guestToken = ((await joined.json()) as { token: string }).token;
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "work_order", carriedOrder, {
      assignee_ids: JSON.stringify([guest.guest.id]),
    }),
  );
  const guestGet = (record: string) =>
    h.app.request(`/api/comments?table=work_order&record=${record}`, {
      headers: h.bearer(guestToken),
    });
  assert.equal((await guestGet(order.id)).status, 404);
  assert.equal((await thread(await guestGet(carriedOrder))).comments.length, 0);
  const guestPost = await h.app.request("/api/comments", {
    method: "POST",
    headers: { ...h.bearer(guestToken), "content-type": "application/json" },
    body: JSON.stringify({
      id: randomUUID(),
      table: "work_order",
      record: carriedOrder,
      body: "I can check the seal",
    }),
  });
  assert.equal(guestPost.status, 201);
  const guestPull = await h.httpTransport(guestToken).pull({ cursors: {} });
  assert.equal(
    guestPull.pages
      .flatMap((page) => page.rows)
      .filter((row) => row.table === "comment").length,
    1,
  );

  assert.equal(
    (
      await call(planner, `/api/comments/${messageId}/versions`, {
        id: randomUUID(),
        kind: "withdraw",
      })
    ).status,
    201,
  );
  const afterWithdrawal = await h.app.request(`/api/public/requests/${token}`);
  assert.deepEqual(
    ((await afterWithdrawal.json()) as RequestStatus).messages,
    [],
  );

  const audit = async (person: string, record?: string) => {
    const result = await call(
      person,
      `/api/sites/${site.id}/audit${record ? `?table=work_order&record=${record}` : "?kind=Comments"}`,
    );
    assert.equal(result.status, 200);
    return (await result.json()) as {
      entries: { kind: string; action: string }[];
    };
  };
  assert.ok(
    (await audit(h.admin)).entries.some(
      (e) => e.kind === "Comments" && e.action === "Comment withdrawn",
    ),
  );
  assert.ok(
    (await audit(h.admin, order.id)).entries.every(
      (e) => e.kind !== "Comments",
    ),
  );

  assert.equal(
    (
      await call(planner, `/api/work-orders/${order.id}/cancel`, {
        from: "approved",
        reason: "Duplicate",
      })
    ).status,
    200,
  );
  const photoId = randomUUID();
  const bytes = Buffer.from("Example photo bytes");
  const hash = createHash("sha256").update(bytes).digest();
  const digest = createHash("sha256").update(hash).digest("hex");
  const made = {
    id: randomUUID(),
    table: "work_order",
    record: order.id,
    body: "Seal photo",
    photos: [
      {
        id: photoId,
        mime_type: "image/jpeg",
        byte_size: bytes.length,
        part_size: 65536,
        part_count: 1,
        digest,
      },
    ],
  };
  assert.equal((await call(tech, "/api/comments", made)).status, 201);
  const { token: techToken } = await h.signIn(tech);
  const uploaded = await h.app.request(`/api/media/${photoId}/parts/0`, {
    method: "PUT",
    headers: {
      ...h.bearer(techToken),
      "content-type": "application/octet-stream",
      "x-hum-part-sha256": hash.toString("hex"),
    },
    body: new Uint8Array(bytes),
  });
  assert.equal(uploaded.status, 200, await uploaded.clone().text());
  const work = await call(tech, `/api/work-orders/${order.id}`);
  assert.deepEqual(((await work.json()) as { media: unknown[] }).media, []);

  const push = async (
    change: Pick<Change, "table" | "record_id" | "fields" | "access">,
  ) => {
    const result = await call(tech, "/api/sync/push", {
      changes: [
        {
          op: "create",
          change_id: randomUUID(),
          site_id: site.id,
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
          ...change,
        },
      ],
    });
    assert.equal(result.status, 200);
    return ((await result.json()) as { receipts: Receipt[] }).receipts[0];
  };
  const offline = randomUUID();
  const offlineFields = {
    work_order_id: order.id,
    body: "Saved offline after Cancel",
  };
  assert.equal(
    (
      await push({
        table: "comment",
        record_id: offline,
        fields: offlineFields,
      })
    )?.outcome,
    "applied",
  );
  const aging = await h.pool.connect();
  try {
    await aging.query("SET session_replication_role = replica");
    await aging.query(
      "UPDATE comment SET created_at = now() - interval '20 minutes' WHERE id = $1",
      [offline],
    );
  } finally {
    await aging.query("RESET session_replication_role");
    aging.release();
  }
  const expired = { comment_id: offline, kind: "edit", body: "Too late" };
  assert.equal(
    (
      await call(tech, `/api/comments/${offline}/versions`, {
        id: randomUUID(),
        kind: "edit",
        body: expired.body,
      })
    ).status,
    409,
  );
  const refused = await push({
    table: "comment_version",
    record_id: randomUUID(),
    fields: expired,
  });
  assert.equal(refused?.outcome, "refused");
  assert.equal(
    refused?.outcome === "refused" ? refused.detail : null,
    "comment_edit_window",
  );
  assert.equal(
    (
      await push({
        table: "comment_version",
        record_id: randomUUID(),
        fields: { comment_id: offline, kind: "withdraw" },
      })
    )?.outcome,
    "applied",
  );

  // A restored staff session can bring back an entry from the earlier access generation.
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", tech, { access_generation: 1 }),
  );
  const late = await push({
    table: "comment",
    record_id: randomUUID(),
    fields: offlineFields,
    access: 0,
  });
  assert.equal(late?.outcome, "late");
  assert.equal(
    (
      await h.pool.query(
        "SELECT late_reason FROM sync_conflict WHERE table_name = 'comment'",
      )
    ).rows[0]?.late_reason,
    "access_ended",
  );
});

test("500 offline comment actions across three phones survive lost responses and restarts", async (t) => {
  const { h, site, order, role } = await setup(t);
  const tech = await role("Finch Tech", "Technician");
  const devices = await Promise.all(
    [101, 202, 303].map(async (seed) => {
      let faults: FaultInjectingTransport | undefined;
      const phone = await h.device(tech, `phone-${seed}`, (http) => {
        faults = new FaultInjectingTransport(http, {}, seed);
        return faults;
      });
      assert.ok(faults);
      assert.equal(await phone.engine.pull(), true);
      faults.setProfile({ offline: true });
      return { phone, faults };
    }),
  );
  for (let i = 0; i < 200; i++) {
    const device = devices[i % 3];
    assert.ok(device);
    const { phone } = device;
    const p = phone.store.create("comment", site.id, {
      work_order_id: order.id,
      body: "@Finch Tech please check",
      mentions: [{ kind: "person", id: tech, label: "Finch Tech", at: 0 }],
    });
    phone.store.create("comment_version", site.id, {
      comment_id: p.record_id,
      kind: "edit",
      body: "Checked the seal",
    });
    if (i < 100)
      phone.store.create("comment_version", site.id, {
        comment_id: p.record_id,
        kind: "withdraw",
      });
  }
  for (const { phone, faults } of devices) {
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    faults.setProfile({ offline: false, serverErrorRate: 1 });
    assert.equal(await phone.engine.push(), false);
    faults.setProfile({ serverErrorRate: 0, dropReplyRate: 1 });
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    faults.setProfile({ dropReplyRate: 0 });
    assert.equal(await phone.engine.push(), true);
    assert.equal(await phone.engine.pull(), true);
  }
  const {
    rows: [counts],
  } = await h.pool.query(`SELECT
    (SELECT count(*)::int FROM comment) AS comments,
    (SELECT count(*)::int FROM comment_version) AS versions,
    (SELECT count(*)::int FROM comment_version WHERE jsonb_array_length(mentions) = 1) AS mentions,
    (SELECT count(*)::int FROM sync_change WHERE outcome <> 'applied') AS unfiled,
    (SELECT count(*)::int FROM sync_conflict) AS conflicts`);
  assert.deepEqual(counts, {
    comments: 200,
    versions: 500,
    mentions: 200,
    unfiled: 0,
    conflicts: 0,
  });
  const fresh = await h.device(tech, "fresh");
  assert.equal(await fresh.engine.pull(), true);
  assert.equal(fresh.store.records("comment_version").length, 200);
  const admin = await h.device(h.admin, "audit");
  assert.equal(await admin.engine.pull(), true);
  assert.equal(admin.store.records("comment_version").length, 500);
});
