import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { SYNC_REGISTRY } from "@hum/sync";
import type { NotificationPage } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import {
  createPurchasingService,
  type PurchasingPolicy,
} from "../src/purchasing.ts";
import type { purchaseView } from "../src/purchasing-data.ts";
import { purchasingFixture } from "../src/purchasing-fixture.ts";
import { startSyncHarness } from "./sync-harness.ts";

type PurchaseResponse = { request: Awaited<ReturnType<typeof purchaseView>> };

test("purchase approvals, history, live access and fixture dispatch follow the site", async () => {
  const { configure, policy: sitePolicy } = purchasingFixture();
  const policy: PurchasingPolicy = {
    ...sitePolicy,
    demand: () => ({ minimum: 5, maximum: 15, shortages: 0 }),
  };
  const h = await startSyncHarness({
    purchasing: {
      policy,
      fixtureDispatch: true,
      now: () => new Date("2028-02-28T12:00:00Z"),
    },
  });
  try {
    const editor = await h.person("Example Purchasing Editor");
    const buyer = await h.person("Example Purchasing Buyer");
    const admin = await h.person("Example Site Admin");
    const backup = await h.person("Example Escalation Manager");
    const reviewer = await h.person("Example Purchasing Reviewer");
    const lead = await h.person("Example Job Lead");
    const outsider = await h.person("Example Other Site Buyer");
    const site = await h.createSite(
      "Example Valve Works",
      [buyer, editor],
      ["Storekeeper", "Manager"],
    );
    const other = await h.createSite(
      "Example Gasket Works",
      [outsider],
      ["Storekeeper"],
    );

    const fixture = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: admin,
        roles: ["Admin"],
      });
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: backup,
        roles: ["Manager"],
      });
      const member = await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: reviewer,
        roles: ["Manager"],
      });
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: lead,
        roles: ["Technician"],
      });
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Seal Store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "Seal Rack",
      });
      const part = await createRecord(tx, "part", {
        organisation_id: site.organisation_id,
        site_id: site.id,
        name: "Return Seal",
        stock_unit: "each",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
        on_hand: 10,
        reserved: 7,
        on_order: 4,
      });
      async function offer(name: string) {
        const vendor = await createRecord(tx, "vendor", {
          site_id: site.id,
          organisation_id: site.organisation_id,
          name,
        });
        return createRecord(tx, "part_vendor", {
          site_id: site.id,
          part_id: part.id,
          vendor_id: vendor.id,
          pack_size: 12,
          whole_pack_only: true,
          last_price: "60.00",
          lead_time_days: 2,
        });
      }
      const first = await offer("Example Seal Trade");
      const second = await offer("Example Spares Supply");
      const place = await createRecord(tx, "location", {
        site_id: site.id,
        name: "Seal Line",
      });
      const job = await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: place.id,
        title: "Check the return seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2028-02-28T12:00:00Z",
        finish_by: "2028-03-06T12:00:00Z",
      });
      await updateRecord(tx, "work_order", job.id, { lead_id: lead });
      return { member, placement, first, second, job };
    });

    const rules = { primary: reviewer, escalation: backup };
    assert.equal(await configure(h.pool, buyer, site.id, rules), false);
    assert.equal(await configure(h.pool, admin, other.id, rules), false);
    assert.equal(
      await configure(h.pool, admin, site.id, {
        ...rules,
        escalation: outsider,
      }),
      false,
    );
    assert.equal(await configure(h.pool, admin, site.id, rules), true);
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
    assert.deepEqual(submitted.jobs, input.jobs);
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
  } finally {
    await h.close();
  }
});
