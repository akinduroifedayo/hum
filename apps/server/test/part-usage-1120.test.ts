import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parsePartUsage, partUsagePath, partUsagePeriod } from "@hum/session";
import { startSyncHarness } from "./sync-harness.ts";

test("part usage scopes posted decimal quantities by movement time and fixed storeroom before paging", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const viewer = await h.person("Example Usage Viewer");
  const outsider = await h.person("Example Usage Outsider");
  const zone = "America/Santiago";
  const site = await h.createSite(
    "Example Usage Site",
    [viewer],
    ["Viewer"],
    zone,
  );
  const other = await h.createSite(
    "Example Other Site",
    [outsider],
    ["Viewer"],
  );
  const fixture = await withActor(h.pool, h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      site_id: site.id,
      organisation_id: site.organisation_id,
      name: "Example Gasket",
      code: "GASKET",
      stock_unit: "each",
    });
    async function place(name: string, siteId = site.id) {
      const room = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: room.id,
        name: "Example Bin",
      });
      return { room, bin };
    }
    const selected = await place("Example Main Store");
    const elsewhere = await place("Example Second Store");
    const remote = await place("Example Remote Store", other.id);

    async function post(
      binId: string,
      madeAt: string,
      quantity: string,
      issueId: string | null = null,
    ) {
      return createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site.id,
        part_id: part.id,
        part_bin_id: binId,
        made_at: madeAt,
        issue_id: issueId,
        cost_centre: "Example Outage",
        reason: "Example repair",
        quantity,
        unit_cost: "4.0000",
        amount: (Number(quantity) * 4).toFixed(4),
        receipt_unit_cost: issueId ? "4.0000" : null,
        currency: "EUR",
        no_cost: false,
      });
    }
    async function placement(place: typeof selected) {
      return createRecord(tx, "part_bin", {
        site_id: site.id,
        part_id: part.id,
        storeroom_id: place.room.id,
        bin_id: place.bin.id,
      });
    }
    const main = await placement(selected);
    const second = await placement(elsewhere);
    const issue = await post(main.id, "2026-11-01T00:00:00.000Z", "3.125");
    const later = await post(main.id, "2026-11-18T14:10:00.000001Z", "0.050");
    const returned = await post(
      main.id,
      "2026-11-18T14:10:00.000002Z",
      "1.100",
      issue.id,
    );
    await post(second.id, "2026-11-13T00:00:00Z", "90.000");
    await post(main.id, "2026-12-01T00:00:00Z", "80.000");
    await post(main.id, "2026-10-31T23:59:59Z", "70.000");
    const beforeGap = await post(
      main.id,
      "2026-09-06T03:59:59.999999Z",
      "1.000",
    );
    const atGap = await post(main.id, "2026-09-06T04:00:00Z", "2.000");
    const nextDay = await post(main.id, "2026-09-07T03:00:00Z", "4.000");
    return {
      part,
      selected,
      remote,
      issue,
      later,
      returned,
      beforeGap,
      atGap,
      nextDay,
    };
  });

  const path = `/api/sites/${site.id}/parts/${fixture.part.id}/usage`;
  const params = {
    storeroom_id: fixture.selected.room.id,
    from: "2026-11-01T00:00:00Z",
    until: "2026-12-01T00:00:00Z",
    limit: "1",
  };
  const viewerToken = (await h.signIn(viewer)).token;
  const outsiderToken = (await h.signIn(outsider)).token;
  const get = (options: Record<string, string> = {}, token = viewerToken) =>
    h.app.request(`${path}?${new URLSearchParams({ ...params, ...options })}`, {
      headers: h.bearer(token),
    });
  let cursor: string | null = null;
  const usage = { issued: "3.175", returned: "1.100", netUsed: "2.075" };
  for (const id of [fixture.returned.id, fixture.later.id, fixture.issue.id]) {
    const response = await get(cursor ? { cursor } : {});
    assert.equal(response.status, 200);
    const page = parsePartUsage(await response.json());
    assert.deepEqual(page.usage, usage);
    assert.deepEqual(
      page.movements.map((row) => row.id),
      [id],
    );
    assert.equal(page.movements[0]?.binId, fixture.selected.bin.id);
    assert.equal(
      page.movements[0]?.originalIssue?.id ?? null,
      id === fixture.returned.id ? fixture.issue.id : null,
    );
    cursor = page.nextCursor;
  }
  assert.equal(cursor, null);
  const returnsOnly = await get({ from: "2026-11-18T14:10:00.000002Z" });
  assert.equal(returnsOnly.status, 200);
  const returnPage = parsePartUsage(await returnsOnly.json());
  assert.deepEqual(returnPage.usage, {
    issued: "0.000",
    returned: "1.100",
    netUsed: "-1.100",
  });
  assert.deepEqual(returnPage.movements[0]?.originalIssue, {
    id: fixture.issue.id,
    madeAt: "2026-11-01T00:00:00.000000Z",
    quantity: "3.125",
    amount: "12.5000",
    currency: "EUR",
  });
  assert.equal(returnPage.movements[0]?.amount, "4.4000");
  assert.equal(returnPage.nextCursor, null);
  const empty = await get({ from: "2026-11-19T00:00:00Z" });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), {
    movements: [],
    usage: { issued: "0.000", returned: "0.000", net_used: "0.000" },
    next_cursor: null,
  });
  for (const [day, movement, issued] of [
    ["2026-09-05", fixture.beforeGap, "1.000"],
    ["2026-09-06", fixture.atGap, "2.000"],
    ["2026-09-07", fixture.nextDay, "4.000"],
  ] as const) {
    const period = partUsagePeriod(day, day, zone);
    assert.ok(period);
    const response = await h.app.request(
      partUsagePath(site.id, fixture.part.id, {
        ...period,
        storeroom: fixture.selected.room.id,
        mode: "usage",
      }),
      { headers: h.bearer(viewerToken) },
    );
    assert.equal(response.status, 200);
    const page = parsePartUsage(await response.json());
    assert.deepEqual(
      page.movements.map((row) => row.id),
      [movement.id],
    );
    assert.equal(page.usage.issued, issued);
    assert.equal(page.nextCursor, null);
  }
  assert.equal((await get({}, outsiderToken)).status, 404);
  assert.equal(
    (await get({ storeroom_id: fixture.remote.room.id })).status,
    404,
  );
  assert.equal((await get({ cursor: randomUUID() })).status, 400);
  assert.equal((await get({ from: "2026-11-31T00:00:00Z" })).status, 400);
});
