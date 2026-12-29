import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { purchaseFixture, purchaseWrites } from "@hum/session";
import { type Change, SYNC_REGISTRY } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { createFirstWeekService } from "../src/first-week.ts";
import type { NotificationPage } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPurchasingService } from "../src/purchasing.ts";
import type { purchaseView } from "../src/purchasing-data.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";

import { purchasePhoneData } from "./purchase-phone-data.ts";

type PurchaseResponse = {
  request: Awaited<ReturnType<typeof purchaseView>> & { bin_name?: string };
};

test("purchase approvals, history, live access and fixture dispatch follow the site", async () => {
  let skew = 0;
  const {
    h,
    configure,
    policy,
    buyer,
    editor,
    admin,
    backup,
    reviewer,
    lead,
    outsider,
    site,
    other,
    fixture,
    rules,
  } = await purchasePhoneData(() => Date.now() + skew);
  try {
    const tokens = new Map<string, string>();
    async function request<T>(
      person: string,
      path: string,
      status: number,
      method = "GET",
      body?: unknown,
    ): Promise<T> {
      let token = tokens.get(person);
      if (!token) {
        token = (await h.signIn(person)).token;
        tokens.set(person, token);
      }
      const response = await h.app.request(`http://hum.test/api${path}`, {
        method,
        headers: {
          ...h.bearer(token),
          "content-type": "application/json",
          origin: "https://hum.example.test",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      assert.equal(
        response.status,
        status,
        `${method} ${path}: ${JSON.stringify(result)}`,
      );
      return result as T;
    }

    const root = `/sites/${site.id}/purchase-requests`;
    const input = {
      part_bin_id: fixture.placement.id,
      part_vendor_id: fixture.first.id,
      units: 8,
      jobs: [{ work_order_id: fixture.job.id, units: 2 }],
    };
    const previewInput = {
      part_bin_id: input.part_bin_id,
      part_vendor_id: input.part_vendor_id,
    };
    const stock = async () =>
      (
        await h.pool.query(
          "SELECT on_hand, reserved, on_order FROM part_bin WHERE id = $1",
          [fixture.placement.id],
        )
      ).rows[0];

    assert.deepEqual(
      await request(buyer, `${root}/preview`, 200, "POST", previewInput).then(
        (body) => (body as { projection: unknown }).projection,
      ),
      { projected_available: 19, excess_over_maximum: 4 },
    );
    const submitted = (
      await request<PurchaseResponse>(buyer, root, 201, "POST", input)
    ).request;
    assert.equal(submitted.status, "pending");
    assert.equal(submitted.terms?.expected_date, "2028-03-01");
    assert.equal(submitted.terms?.total_cost, "60.00");
    const names = (
      await h.pool.query<{ code: string; title: string; bin: string }>(
        `SELECT w.code, w.title, r.name || ' · ' || b.name AS bin
         FROM work_order w, part_bin pb
         JOIN storeroom_bin b ON b.id = pb.bin_id
         JOIN storeroom r ON r.id = pb.storeroom_id
         WHERE w.id = $1 AND pb.id = $2`,
        [fixture.job.id, fixture.placement.id],
      )
    ).rows[0];
    assert.ok(names);
    const { bin, ...jobName } = names;
    assert.deepEqual(
      submitted.jobs,
      input.jobs.map((job) => ({ ...job, ...jobName })),
    );
    assert.equal(submitted.bin_name, bin);
    assert.deepEqual(await stock(), {
      on_hand: "10.000",
      reserved: "7.000",
      on_order: "4.000",
    });
    const path = `${root}/${submitted.id}`;
    await request(outsider, path, 404);
    await request(
      buyer,
      `/sites/${other.id}/purchase-requests/${submitted.id}`,
      404,
    );
    await request(buyer, `${path}/order`, 409, "POST", {
      version: submitted.version,
    });
    await request(buyer, `${path}/decision`, 403, "POST", {
      version: submitted.version,
      decision: "approve",
    });

    await request(buyer, `${path}/decision`, 403, "POST", {
      version: submitted.version,
      decision: "reject",
      reason: "Conflicted requester",
    });
    assert.ok(h.purchasing);
    const dispatch = () =>
      dispatchEvents(h.appPool, {
        purchaseNoticeAccess: h.purchasing?.canReadNotice,
        purchaseOrderRead: h.purchasing?.canReadOrder,
      });
    assert.deepEqual(await dispatch(), []);
    assert.deepEqual(await dispatch(), []);
    const reviewerFeed = await request<NotificationPage>(
      reviewer,
      "/notifications",
      200,
    );
    assert.equal(
      reviewerFeed.notifications.filter(
        (n) => n.kind === "purchase_request_needs_approval",
      ).length,
      1,
    );
    assert.equal(
      (await request<NotificationPage>(lead, "/notifications", 200))
        .notifications.length,
      0,
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Technician"],
      }),
    );
    assert.equal(
      (await request<NotificationPage>(reviewer, "/notifications", 200))
        .notifications.length,
      0,
    );
    await request(reviewer, path, 404);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", fixture.member.id, {
        roles: ["Manager"],
      }),
    );

    const setLimits = async (request: bigint, order: bigint) => {
      assert.equal(
        await configure(h.pool, admin, site.id, {
          ...rules,
          limits: new Map([
            [reviewer, { request, order }],
            [editor, { request, order }],
            [buyer, { request, order }],
            [backup, { request: 100_000n, order: 100_000n }],
          ]),
        }),
        true,
      );
    };
    await setLimits(50_000n, 50_000n);
    const approved = (
      await request<PurchaseResponse>(
        reviewer,
        `${path}/decision`,
        200,
        "POST",
        {
          version: submitted.version,
          decision: "approve",
        },
      )
    ).request;
    await request(reviewer, `${path}/decision`, 409, "POST", {
      version: submitted.version,
      decision: "reject",
    });
    const orderPath = `${path}/order`;
    await request(reviewer, orderPath, 403, "POST", {
      version: approved.version,
    });
    const draft = (
      await request<PurchaseResponse>(buyer, orderPath, 201, "POST", {
        version: approved.version,
      })
    ).request.order;
    assert.ok(draft);
    assert.equal(draft.status, "approved");
    await request(buyer, orderPath, 409, "POST", {
      version: approved.version,
    });
    const notices = async (person: string, id = submitted.id) =>
      (
        await request<NotificationPage>(person, "/notifications", 200)
      ).notifications.filter(
        (n) =>
          n.kind === "purchase_request_needs_approval" && n.record_id === id,
      ).length;
    assert.deepEqual(await dispatch(), []);
    assert.equal(await notices(reviewer), 1);
    await request(reviewer, `${orderPath}/dispatch-fixture`, 403, "POST", {
      version: draft.version,
      confirmed: true,
    });
    const approveOrder = async (version: number) => {
      const result = await request<PurchaseResponse>(
        reviewer,
        `${orderPath}/decision`,
        200,
        "POST",
        { version, decision: "approve" },
      );
      assert.ok(result.request.order);
      return result.request.order;
    };
    const edit = async (version: number, fields: object, author = buyer) => {
      const result = await request<PurchaseResponse>(
        author,
        orderPath,
        200,
        "PATCH",
        { version, ...fields },
      );
      assert.ok(result.request.order);
      return result.request.order;
    };

    let order = draft;
    order = await edit(
      order.version,
      { part_vendor_id: fixture.second.id },
      editor,
    );
    // An intervening edit by another buyer cannot clear the first editor's conflict.
    order = await edit(order.version, { expected_date: "2028-03-04" });
    await request(editor, `${orderPath}/decision`, 403, "POST", {
      version: order.version,
      decision: "approve",
    });
    await request(editor, `${orderPath}/decision`, 403, "POST", {
      version: order.version,
      decision: "reject",
      reason: "Conflicted earlier editor",
    });
    await request(buyer, `${orderPath}/dispatch-fixture`, 409, "POST", {
      version: order.version,
      confirmed: true,
    });
    assert.deepEqual(await dispatch(), []);
    assert.deepEqual(await dispatch(), []);
    assert.equal(await notices(reviewer), 2);
    assert.equal(await notices(backup), 0);
    assert.equal(order.status, "pending");
    assert.equal(order.terms?.total_cost, "60.00");
    order = await approveOrder(order.version);
    order = await edit(order.version, { expected_date: "2028-03-05" });
    assert.equal(order.status, "approved");
    assert.equal(order.terms?.expected_date, "2028-03-05");

    // The same dual-role editor is eligible again after an independent
    // approval, provided someone else made the new change.
    order = await edit(order.version, { part_vendor_id: fixture.first.id });
    const nextCycle = (
      await request<PurchaseResponse>(
        editor,
        `${orderPath}/decision`,
        200,
        "POST",
        {
          version: order.version,
          decision: "approve",
        },
      )
    ).request.order;
    assert.ok(nextCycle);
    order = nextCycle;
    assert.equal(order.status, "approved");
    assert.deepEqual(await dispatch(), []);
    assert.equal(await notices(reviewer), 2);

    const limited = (
      await request<PurchaseResponse>(buyer, root, 201, "POST", input)
    ).request;
    const limitedPath = `${root}/${limited.id}`;
    const accepted = (
      await request<PurchaseResponse>(
        reviewer,
        `${limitedPath}/decision`,
        200,
        "POST",
        { version: limited.version, decision: "approve" },
      )
    ).request;
    await setLimits(50_000n, 5_999n);
    const pending = (
      await request<PurchaseResponse>(
        buyer,
        `${limitedPath}/order`,
        201,
        "POST",
        { version: accepted.version },
      )
    ).request.order;
    assert.equal(pending?.status, "pending");
    assert.deepEqual(await dispatch(), []);
    assert.equal(await notices(backup, limited.id), 1);
    assert.equal(await notices(reviewer, limited.id), 0);
    await request(backup, `${limitedPath}/order/decision`, 200, "POST", {
      version: pending?.version,
      decision: "reject",
      reason: "Other arrangement",
    });
    await setLimits(50_000n, 50_000n);
    const large = (
      await request<PurchaseResponse>(buyer, root, 201, "POST", {
        ...input,
        units: 120,
      })
    ).request;
    await request(reviewer, `${root}/${large.id}/decision`, 403, "POST", {
      version: large.version,
      decision: "approve",
    });
    await request(reviewer, `${root}/${large.id}/decision`, 200, "POST", {
      version: large.version,
      decision: "reject",
      reason: "Example demand withdrawn",
    });

    order = await edit(order.version, { units: 120 });
    assert.equal(order.status, "pending");
    await request(reviewer, `${orderPath}/decision`, 403, "POST", {
      version: order.version,
      decision: "approve",
    });
    await setLimits(60_000n, 60_000n);
    order = await approveOrder(order.version);
    order = await edit(order.version, { units: 12 });
    assert.equal(order.status, "approved");
    assert.equal(order.terms?.total_cost, "60.00");
    assert.deepEqual(await stock(), {
      on_hand: "10.000",
      reserved: "7.000",
      on_order: "4.000",
    });

    const closedService = createPurchasingService({ pool: h.appPool, policy });
    assert.deepEqual(
      await closedService.dispatchFixture(
        buyer,
        site.id,
        submitted.id,
        order.version,
        true,
      ),
      { error: "role_refused" },
    );
    const dispatchBody = { version: order.version, confirmed: true };
    const sendFixture = () =>
      h.app.request(`http://hum.test/api${orderPath}/dispatch-fixture`, {
        method: "POST",
        headers: {
          ...h.bearer(tokens.get(buyer) ?? ""),
          "content-type": "application/json",
          origin: "https://hum.example.test",
        },
        body: JSON.stringify(dispatchBody),
      });
    const responses = await Promise.all([sendFixture(), sendFixture()]);
    assert.deepEqual(responses.map((res) => res.status).sort(), [200, 409]);
    assert.deepEqual(await stock(), {
      on_hand: "10.000",
      reserved: "7.000",
      on_order: "16.000",
    });
    const pipeline = await request<{ pending: number; onOrder: number }>(
      buyer,
      `${root}/preview`,
      200,
      "POST",
      previewInput,
    );
    assert.equal(pipeline.pending, 0);
    assert.equal(pipeline.onOrder, 16);

    await dispatch();
    const leadFeed = await request<NotificationPage>(
      lead,
      "/notifications",
      200,
    );
    assert.ok(
      leadFeed.notifications.some(
        (n) =>
          n.kind === "purchase_plan_changed" && n.record_id === fixture.job.id,
      ),
    );
    const final = (await request<PurchaseResponse>(buyer, path, 200)).request;
    assert.equal(final.order?.status, "dispatched");

    const orderId = final.order.id;
    const commentId = randomUUID();
    const post = (commentSite: string) =>
      withActor(h.pool, buyer, async (tx) => {
        await tx.client.query(
          `INSERT INTO comment (id, site_id, purchase_order_id, made_at)
           VALUES ($1, $2, $3, clock_timestamp())`,
          [commentId, commentSite, orderId],
        );
        await tx.client.query(
          `INSERT INTO comment_version (id, site_id, comment_id, kind, body, made_at)
           VALUES ($1, $2, $1, 'post', 'Check the delivery docket.', clock_timestamp())`,
          [commentId, commentSite],
        );
      });
    await assert.rejects(post(other.id), { message: "comment_record_missing" });
    // The first comment on an order starts the site over on phones, but it is
    // still the same Hum to its first week list (#1493).
    const { read } = createFirstWeekService({ pool: h.appPool });
    const install = (await read(h.admin))?.install;
    assert.ok(install);
    await post(site.id);
    assert.equal((await read(h.admin))?.install, install);

    const readOrderPath = `/sites/${site.id}/purchase-orders/${orderId}`;
    const openedOrder = await request<{
      order: { id: string; site_id: string };
    }>(reviewer, readOrderPath, 200);
    assert.equal(openedOrder.order.id, orderId);
    assert.equal(openedOrder.order.site_id, site.id);
    await request(
      reviewer,
      `/sites/${other.id}/purchase-orders/${orderId}`,
      404,
    );
    await request(lead, readOrderPath, 404);
    await request(outsider, readOrderPath, 404);
    const threadPath = `/comments?table=purchase_order&record=${orderId}`;
    const orderComment = {
      id: randomUUID(),
      table: "purchase_order",
      record: orderId,
      body: "@Reviewer @Lead",
      mentions: [
        { kind: "person", id: reviewer, label: "Reviewer", at: 0 },
        { kind: "person", id: lead, label: "Lead", at: 10 },
      ],
    };
    await request(lead, threadPath, 404);
    await request(outsider, threadPath, 404);
    await request(lead, "/comments", 404, "POST", orderComment);
    await request(buyer, "/comments", 201, "POST", orderComment);
    let offlineTransport: FaultInjectingTransport | undefined;
    const phone = await h.device(
      buyer,
      "purchase-offline-comments",
      (transport) => {
        offlineTransport = new FaultInjectingTransport(transport, {}, 1110);
        return offlineTransport;
      },
      undefined,
      () => true,
    );
    assert.ok(offlineTransport);
    offlineTransport.setProfile({ offline: true });
    const photoId = randomUUID();
    const label = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const labelHash = createHash("sha256").update(label).digest();
    const photoFields = {
      byte_size: label.length,
      part_size: 65536,
      part_count: 1,
      digest: createHash("sha256").update(labelHash).digest("hex"),
    };
    const mentions = [
      {
        kind: "person",
        id: backup,
        label: "Example Escalation Manager",
        at: 0,
      },
    ] as const;
    const queued = phone.store.savePurchaseCommentPhoto(
      site.id,
      orderId,
      "@Example Escalation Manager Queued delivery note",
      { id: photoId, path: "/fixture/label.jpg", fields: photoFields },
      mentions,
    );
    assert.deepEqual(phone.store.mediaToUpload(), []);
    phone.store.create("comment_version", site.id, {
      comment_id: queued.record_id,
      kind: "edit",
      body: "Corrected delivery note",
    });
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    offlineTransport.setProfile({ offline: false, dropReplyRate: 1 });
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    offlineTransport.setProfile({ dropReplyRate: 0 });
    assert.equal(await phone.engine.push(), true);
    assert.equal(await phone.engine.pull(), true);
    assert.equal(phone.store.mediaToUpload()[0]?.media_id, photoId);
    const partUpload = await h.app.request(
      `http://hum.test/api/media/${photoId}/parts/0`,
      {
        method: "PUT",
        headers: {
          ...h.bearer((await h.signIn(buyer)).token),
          origin: "https://hum.example.test",
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": labelHash.toString("hex"),
        },
        body: new Uint8Array(label),
      },
    );
    assert.equal(partUpload.status, 200, await partUpload.clone().text());
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT id, verified_at IS NOT NULL AS verified FROM media WHERE comment_id = $1",
          [queued.record_id],
        )
      ).rows,
      [{ id: photoId, verified: true }],
    );
    const { rows: offlineVersions } = await h.pool.query(
      `SELECT c.purchase_order_id, v.body, v.mentions, v.made_offline, v.number
       FROM comment c JOIN comment_version v ON v.comment_id = c.id
       WHERE c.id = $1 ORDER BY v.number`,
      [queued.record_id],
    );
    assert.deepEqual(offlineVersions, [
      {
        purchase_order_id: orderId,
        body: "@Example Escalation Manager Queued delivery note",
        mentions,
        made_offline: true,
        number: 1,
      },
      {
        purchase_order_id: orderId,
        body: "Corrected delivery note",
        mentions: [],
        made_offline: true,
        number: 2,
      },
    ]);
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM sync_conflict WHERE record_id = $1", [
          queued.record_id,
        ])
      ).rowCount,
      0,
    );
    const offlineRecordingId = randomUUID();
    const offlineRecording = phone.store.savePurchaseCommentPhoto(
      site.id,
      orderId,
      "Queued delivery recording",
      {
        id: offlineRecordingId,
        path: "/fixture/delivery.m4a",
        fields: { ...photoFields, duration_ms: 1500 },
      },
    );
    offlineTransport.setProfile({ offline: true });
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    offlineTransport.setProfile({ offline: false, dropReplyRate: 1 });
    assert.equal(await phone.engine.push(), false);
    phone.restart();
    offlineTransport.setProfile({ dropReplyRate: 0 });
    assert.equal(await phone.engine.push(), true);
    assert.equal(await phone.engine.pull(), true);
    assert.ok(
      phone.store
        .mediaToUpload()
        .some((entry) => entry.media_id === offlineRecordingId),
    );
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT id, kind, mime_type, duration_ms FROM media WHERE comment_id = $1",
          [offlineRecording.record_id],
        )
      ).rows,
      [
        {
          id: offlineRecordingId,
          kind: "recording",
          mime_type: "audio/mp4",
          duration_ms: 1500,
        },
      ],
    );

    const buyerPhone = { ...(await h.signIn(buyer)), client: "phone" as const };
    const staleAccess = (await h.sync.pull(buyerPhone, { cursors: {} })).access;
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE person SET access_generation = access_generation + 1 WHERE id = $1",
        [buyer],
      ),
    );
    const heldPhotoId = randomUUID();
    const heldMedia = () =>
      h.pool.query<{ comment_id: string }>(
        "SELECT comment_id FROM media WHERE id = $1",
        [heldPhotoId],
      );
    const expired: Change = {
      change_id: randomUUID(),
      table: "comment",
      op: "create",
      site_id: site.id,
      record_id: randomUUID(),
      base: {},
      fields: {
        purchase_order_id: orderId,
        body: "Held delivery note",
        photos: [{ id: heldPhotoId, mime_type: "image/jpeg", ...photoFields }],
      },
      made_at: new Date().toISOString(),
      made_offline: true,
      access: staleAccess,
    };
    const [held] = await h.sync.push(buyerPhone, [expired]);
    assert.equal(held?.outcome, "late", JSON.stringify(held));
    assert.ok(held?.outcome === "late");
    const [retried] = await h.sync.push(buyerPhone, [expired]);
    assert.deepEqual(retried, { ...held, replayed: true });
    assert.equal((await heldMedia()).rowCount, 0);
    const [changed] = await h.sync.push(buyerPhone, [
      { ...expired, fields: { ...expired.fields, photos: [] } },
    ]);
    assert.equal(changed?.outcome, "refused");
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM comment WHERE id = $1", [
          expired.record_id,
        ])
      ).rowCount,
      0,
    );
    const reviewerQueue = await request<{ review: { row: { id: string } }[] }>(
      reviewer,
      `/sites/${site.id}/conflicts`,
      200,
    );
    assert.equal(
      reviewerQueue.review.some(({ row }) => row.id === held.review_id),
      true,
    );
    const leadQueue = await request<{ review: { row: { id: string } }[] }>(
      lead,
      `/sites/${site.id}/conflicts`,
      200,
    );
    assert.equal(
      leadQueue.review.some(({ row }) => row.id === held.review_id),
      false,
    );
    const supervisor = await h.person("Supervisor without purchasing access");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: supervisor,
        roles: ["Supervisor"],
      });
    });
    const accept: Change = {
      ...expired,
      change_id: randomUUID(),
      table: "sync_conflict",
      op: "command",
      record_id: held.review_id,
      fields: { kind: "accept", seen: 0 },
      made_offline: false,
      access: undefined,
    };
    const supervisorPhone = {
      ...(await h.signIn(supervisor)),
      client: "phone" as const,
    };
    const [denied] = await h.sync.push(supervisorPhone, [accept]);
    assert.equal(denied?.outcome, "refused", JSON.stringify(denied));
    const restrictedPull = await h.sync.pull(supervisorPhone, { cursors: {} });
    assert.ok(
      restrictedPull.pages.every(({ rows }) =>
        rows.every(({ row }) => row.id !== held.review_id),
      ),
    );
    const [acceptedReview] = await h.sync.push(
      { ...(await h.signIn(reviewer)), client: "phone" },
      [{ ...accept, change_id: randomUUID() }],
    );
    assert.equal(
      acceptedReview?.outcome,
      "applied",
      JSON.stringify(acceptedReview),
    );
    const reviewerRole = (role: string) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", fixture.member.id, { roles: [role] }),
      );
    await reviewerRole("Technician");
    skew += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await h.sync.finalizeDue(), 1);
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM comment WHERE id = $1", [
          expired.record_id,
        ])
      ).rowCount,
      0,
    );
    assert.equal((await heldMedia()).rowCount, 0);
    await reviewerRole("Manager");
    const [approvedAgain] = await h.sync.push(
      { ...(await h.signIn(reviewer)), client: "phone" },
      [{ ...accept, change_id: randomUUID() }],
    );
    assert.equal(
      approvedAgain?.outcome,
      "applied",
      JSON.stringify(approvedAgain),
    );
    skew += REVIEW_UNDO_GRACE_MS + 1;
    assert.equal(await h.sync.finalizeDue(), 1);
    assert.equal(await h.sync.finalizeDue(), 0);
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT body, made_offline FROM comment_version WHERE comment_id = $1",
          [expired.record_id],
        )
      ).rows,
      [{ body: "Held delivery note", made_offline: true }],
    );
    assert.deepEqual((await heldMedia()).rows, [
      { comment_id: expired.record_id },
    ]);
    const attachmentId = randomUUID();
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const partHash = createHash("sha256").update(bytes).digest();
    const attachedComment = {
      ...orderComment,
      id: randomUUID(),
      body: "Delivery label",
      mentions: [],
      photos: [
        {
          id: attachmentId,
          mime_type: "image/jpeg",
          byte_size: bytes.length,
          part_size: 65536,
          part_count: 1,
          digest: createHash("sha256").update(partHash).digest("hex"),
        },
      ],
    };
    await request(lead, "/comments", 404, "POST", attachedComment);
    assert.equal(
      (await h.pool.query("SELECT 1 FROM media WHERE id = $1", [attachmentId]))
        .rowCount,
      0,
    );
    await request(buyer, "/comments", 201, "POST", attachedComment);
    const content = `/media/${attachmentId}/content`;
    await request(lead, content, 404);
    const uploadRequestHeaders = {
      ...h.bearer((await h.signIn(buyer)).token),
      origin: "https://hum.example.test",
      "content-type": "application/octet-stream",
      "x-hum-part-sha256": partHash.toString("hex"),
    };
    const upload = await h.app.request(
      `http://hum.test/api/media/${attachmentId}/parts/0`,
      {
        method: "PUT",
        headers: uploadRequestHeaders,
        body: new Uint8Array(bytes),
      },
    );
    assert.equal(upload.status, 200, await upload.clone().text());
    const verified = (await upload.json()) as { verified_at: string | null };
    assert.ok(verified.verified_at);
    await request(lead, content, 404);
    const downloaded = await h.app.request(`http://hum.test/api${content}`, {
      headers: h.bearer((await h.signIn(reviewer)).token),
    });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), bytes);
    const recordingId = randomUUID();
    const recording = {
      ...attachedComment,
      id: randomUUID(),
      body: "Delivery recording",
      photos: [
        {
          ...attachedComment.photos[0],
          id: recordingId,
          mime_type: "audio/mp4",
          duration_ms: 1500,
        },
      ],
    };
    await request(lead, "/comments", 404, "POST", recording);
    await request(buyer, "/comments", 201, "POST", recording);
    await request(buyer, "/comments", 201, "POST", recording);
    const recordingContent = `/media/${recordingId}/content`;
    await request(lead, recordingContent, 404);
    const recordingUpload = await h.app.request(
      `http://hum.test/api/media/${recordingId}/parts/0`,
      {
        method: "PUT",
        headers: uploadRequestHeaders,
        body: new Uint8Array(bytes),
      },
    );
    assert.equal(
      recordingUpload.status,
      200,
      await recordingUpload.clone().text(),
    );
    const downloadedRecording = await h.app.request(
      `http://hum.test/api${recordingContent}`,
      {
        headers: h.bearer((await h.signIn(buyer)).token),
      },
    );
    assert.equal(downloadedRecording.status, 200);
    assert.equal(downloadedRecording.headers.get("content-type"), "audio/mp4");
    assert.deepEqual(
      Buffer.from(await downloadedRecording.arrayBuffer()),
      bytes,
    );
    const threadWithRecording = await request<{
      media: { id: string; kind: string; duration_ms: number }[];
    }>(reviewer, threadPath, 200);
    assert.deepEqual(
      threadWithRecording.media
        .filter((media) => media.id === recordingId)
        .map(({ id, kind, duration_ms }) => ({ id, kind, duration_ms })),
      [{ id: recordingId, kind: "recording", duration_ms: 1500 }],
    );
    const generalAudit = await request<{ entries: unknown[] }>(
      admin,
      `/sites/${site.id}/audit?kind=Comments`,
      200,
    );
    assert.deepEqual(generalAudit.entries, []);
    await dispatch();

    const mention = async (person: string) =>
      (
        await request<NotificationPage>(person, "/notifications", 200)
      ).notifications.filter(
        (n) => n.kind === "mentioned" && n.record_id === orderId,
      );
    assert.equal((await mention(reviewer)).length, 1);
    assert.equal((await mention(lead)).length, 0);
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT mentions FROM comment_version WHERE id = $1",
          [orderComment.id],
        )
      ).rows[0]?.mentions,
      [orderComment.mentions[0]],
    );

    const readerIdentity = {
      ...(await h.signIn(reviewer)),
      client: "phone" as const,
    };
    const staffIdentity = {
      ...(await h.signIn(lead)),
      client: "phone" as const,
    };
    const readerPull = await h.sync.pull(readerIdentity, { cursors: {} });
    const readerPage = readerPull.pages.find(
      (page) => page.site_id === site.id,
    );
    assert.ok(readerPage);
    const carriesComment = (page: typeof readerPage) =>
      page.rows.filter(({ row }) => row.id === orderComment.id);
    assert.deepEqual(
      carriesComment(readerPage)
        .map(({ table }) => table)
        .sort(),
      ["comment", "comment_version"],
    );
    const staffPull = await h.sync.pull(staffIdentity, { cursors: {} });
    const staffPage = staffPull.pages.find((page) => page.site_id === site.id);
    assert.ok(staffPage);
    assert.deepEqual(carriesComment(staffPage), []);
    const carriesPhoto = (page: typeof readerPage) =>
      page.rows.some(
        ({ table, row }) => table === "media" && row.id === attachmentId,
      );
    assert.equal(carriesPhoto(readerPage), true);
    assert.equal(carriesPhoto(staffPage), false);

    const setRole = (role: string) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", fixture.member.id, { roles: [role] }),
      );
    await setRole("Technician");
    await request(reviewer, readOrderPath, 404);
    await request(reviewer, content, 404);
    await request(reviewer, threadPath, 404);
    assert.equal((await mention(reviewer)).length, 0);
    await assert.rejects(
      h.sync.pull(readerIdentity, {
        cursors: { [site.id]: readerPage.cursor },
      }),
      { name: "CursorRefused" },
    );
    const freshPull = await h.sync.pull(readerIdentity, { cursors: {} });
    const revokedPage = freshPull.pages.find(
      (page) => page.site_id === site.id,
    );
    assert.ok(revokedPage);
    assert.deepEqual(carriesComment(revokedPage), []);
    assert.equal(carriesPhoto(revokedPage), false);
    await setRole("Manager");
    assert.deepEqual(
      (
        await h.pool.query(
          `SELECT c.purchase_order_id, c.created_by, v.body, v.number
           FROM comment c JOIN comment_version v ON v.comment_id = c.id
           WHERE c.id = $1`,
          [commentId],
        )
      ).rows,
      [
        {
          purchase_order_id: orderId,
          created_by: buyer,
          body: "Check the delivery docket.",
          number: 1,
        },
      ],
    );
    assert.deepEqual(
      (await request<PurchaseResponse>(buyer, path, 200)).request,
      final,
    );
    assert.deepEqual(await stock(), {
      on_hand: "10.000",
      reserved: "7.000",
      on_order: "16.000",
    });
    assert.equal(
      final.history.filter((entry) => entry.action === "dispatched").length,
      1,
    );
    assert.equal(
      final.history.find(
        (entry) => entry.order_id === null && entry.action === "approved",
      )?.terms?.vendor_id,
      submitted.terms?.vendor_id,
    );
    assert.equal(
      final.history.find(
        (entry) =>
          entry.terms?.stock_units === 120 && entry.action === "approved",
      )?.ceiling_minor,
      "60000",
    );
    assert.ok(
      !SYNC_REGISTRY.some((entry) => entry.table.startsWith("purchase_")),
    );
    // With limits off an unchanged order can rely on the Manager's human
    // decision. The act of preparing it must never be logged as an approval.
    assert.equal(await configure(h.pool, admin, site.id, rules), true);
    const simple = (
      await request<PurchaseResponse>(buyer, root, 201, "POST", input)
    ).request;
    const simplePath = `${root}/${simple.id}`;
    const signed = (
      await request<PurchaseResponse>(
        reviewer,
        `${simplePath}/decision`,
        200,
        "POST",
        { version: simple.version, decision: "approve" },
      )
    ).request;
    const prepared = (
      await request<PurchaseResponse>(
        buyer,
        `${simplePath}/order`,
        201,
        "POST",
        { version: signed.version },
      )
    ).request;
    assert.equal(prepared.order?.status, "approved");
    assert.deepEqual(
      prepared.history
        .filter((h) => h.action === "approved")
        .map((h) => h.actor_id),
      [reviewer],
    );
    assert.equal((await stock()).on_order, "16.000");
    const manual = { version: prepared.order?.version, confirmed: true };
    await request(
      buyer,
      `${simplePath}/order/dispatch-fixture`,
      200,
      "POST",
      manual,
    );
    assert.equal((await stock()).on_order, "28.000");
    const audit = await h.pool.query(
      "SELECT action, created_by FROM audit_entry WHERE table_name = 'purchase_order' AND record_id = $1 ORDER BY id",
      [final.order?.id],
    );
    assert.equal(audit.rows.at(-1)?.created_by, buyer);
    assert.equal(audit.rows.at(-1)?.action, "update");

    // Exercise the same command adapter used by both fixture screens. Actors
    // come from separate signed-in harness sessions, never from request JSON.
    const client = purchaseFixture(false);
    let person = buyer;
    let savedId = "";
    const writes = purchaseWrites(client, {
      siteId: site.id,
      binId: fixture.placement.id,
      jobId: fixture.job.id,
      offerIds: new Map([["north-box", fixture.first.id]]),
      comments: {
        personId: () => person,
        newId: randomUUID,
        request: (path, body) =>
          request(
            person,
            path,
            body === undefined ? 200 : 201,
            body === undefined ? "GET" : "POST",
            body,
          ),
      },
      async request(url, method, body) {
        const status =
          method === "POST" && (url === root || url.endsWith("/order"))
            ? 201
            : 200;
        const saved = (
          await request<PurchaseResponse>(person, url, status, method, body)
        ).request;
        savedId = saved.id;
        return saved;
      },
    });
    function selected() {
      const row = client.rows[0];
      assert.ok(row);
      return row;
    }
    assert.ok(
      await writes.submit({ ...client.draft(), jobUnits: "2" }),
      client.notice,
    );
    assert.equal(selected().quote.terms.expected_date, "2028-03-01");
    await dispatch();
    assert.equal(await notices(reviewer, savedId), 1);
    person = reviewer;
    client.as("Manager");
    assert.ok(await writes.act(selected(), "approve"), client.notice);
    person = buyer;
    client.as("Storekeeper");
    assert.ok(await writes.act(selected(), "create"), client.notice);
    const old = selected();
    assert.ok(
      await writes.act(old, "edit", { ...client.draft(old), units: "24" }),
      client.notice,
    );
    assert.equal(selected().status, "pending");
    assert.equal(await writes.act(old, "dispatch"), false);
    await dispatch();
    assert.equal(await notices(reviewer, savedId), 2);
    person = reviewer;
    client.as("Manager");
    assert.ok(await writes.act(selected(), "approve"), client.notice);
    person = buyer;
    client.as("Storekeeper");
    assert.ok(await writes.act(selected(), "dispatch"), client.notice);
    const persisted = (
      await request<PurchaseResponse>(buyer, root + "/" + savedId, 200)
    ).request;
    assert.equal(persisted.order?.status, "dispatched");
    assert.equal(persisted.order?.version, selected().version);
    assert.equal(persisted.history.length, selected().history.length);
    assert.equal((await stock()).on_order, "52.000");

    const fixtureOrder = selected();
    assert.notEqual(fixtureOrder.orderId, persisted.order?.id);
    assert.deepEqual(await writes.orderComments(fixtureOrder), {
      comments: [],
      mayComment: true,
    });
    const posted = await writes.orderComments(fixtureOrder, {
      body: "Fixture order comment",
    });
    const [comment] = posted.comments;
    assert.ok(comment);
    assert.equal(comment.body, "Fixture order comment");
    assert.equal(comment.mine, true);
    assert.equal(comment.queued, false);
    const edited = await writes.orderComments(fixtureOrder, {
      id: comment.id,
      body: "Fixture order edit",
    });
    assert.equal(edited.comments[0]?.body, "Fixture order edit");

    assert.deepEqual(edited.comments[0]?.previous, ["Fixture order comment"]);

    // Keep the Storekeeper display role while reading as the signed-in reviewer.
    person = reviewer;
    const readback = await writes.orderComments(fixtureOrder);
    assert.equal(readback.comments[0]?.body, "Fixture order edit");
    assert.equal(readback.comments[0]?.mine, false);
    assert.deepEqual(readback.comments[0]?.previous, ["Fixture order comment"]);

    await setRole("Storekeeper");
    const readbackWithoutHistory = await writes.orderComments(fixtureOrder);
    assert.equal(
      readbackWithoutHistory.comments[0]?.body,
      "Fixture order edit",
    );
    assert.deepEqual(readbackWithoutHistory.comments[0]?.previous, []);

    person = buyer;
    client.as("Storekeeper");
    const withdrawn = await writes.orderComments(fixtureOrder, {
      withdraw: comment.id,
    });
    assert.equal(withdrawn.comments[0]?.withdrawn, true);
    assert.equal(withdrawn.comments[0]?.body, "");
    assert.equal(withdrawn.comments[0]?.editable, false);

    const [photoPlan] = attachedComment.photos;
    assert.ok(photoPlan);
    const photoDraft = {
      body: "Fixture photo retry",
      postId: randomUUID(),
      photo: { ...photoPlan, id: randomUUID() },
    };
    // Repeat the phone's exact POST after a lost reply, then repeat the same PUT.
    for (let i = 0; i < 2; i++) {
      const answer = await writes.orderComments(fixtureOrder, photoDraft);
      const saved = answer.comments.find(
        (entry) => entry.id === photoDraft.postId,
      );
      assert.ok(saved);
      assert.deepEqual(saved.photos, []);
    }
    for (let i = 0; i < 2; i++) {
      const sent = await h.app.request(
        `http://hum.test/api/media/${photoDraft.photo.id}/parts/0`,
        {
          method: "PUT",
          headers: {
            ...h.bearer((await h.signIn(buyer)).token),
            origin: "https://hum.example.test",
            "content-type": "application/octet-stream",
            "x-hum-part-sha256": partHash.toString("hex"),
          },
          body: new Uint8Array(bytes),
        },
      );
      assert.equal(sent.status, 200, await sent.clone().text());
    }
    const thread = await writes.orderComments(fixtureOrder);
    assert.deepEqual(
      thread.comments
        .filter((entry) => entry.id === photoDraft.postId)
        .map((entry) => entry.photos),
      [[photoDraft.photo.id]],
    );
    assert.deepEqual(
      (
        await h.pool.query("SELECT id FROM media WHERE comment_id = $1", [
          photoDraft.postId,
        ])
      ).rows,
      [{ id: photoDraft.photo.id }],
    );
    assert.equal((await stock()).on_order, "52.000");
  } finally {
    await h.close();
  }
});
