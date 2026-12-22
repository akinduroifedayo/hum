import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import type { ReportDates } from "@hum/session";
import {
  parsePartUsageReport,
  partUsageEvidence,
  partUsageReport,
} from "../../../packages/session/src/report-parts.ts";
import { createPartUsageReportService } from "../src/report-parts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const byPartAndStoreroom = {
  filters: { part: null, storeroom: null },
  group: "part_storeroom",
  sort: { field: "date", direction: "desc" },
} as const;

const addPart = (site: Site, name: string) =>
  withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "part", {
      site_id: null,
      organisation_id: site.organisation_id,
      name,
      code: "",
      stock_unit: "each",
    }),
  );

const addPlace = (site: Site, part: string, name: string) =>
  withActor(h.pool, h.admin, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site.id,
      name,
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site.id,
      storeroom_id: room.id,
      name: "Example Bin",
    });
    const placement = await createRecord(tx, "part_bin", {
      site_id: site.id,
      part_id: part,
      storeroom_id: room.id,
      bin_id: bin.id,
    });
    return { room: room.id, bin: bin.id, placement: placement.id };
  });

const post = (
  site: Site,
  part: string,
  placement: string,
  made_at: string,
  quantity: string,
  issue: string | null = null,
) =>
  withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site.id,
      part_id: part,
      part_bin_id: placement,
      made_at,
      issue_id: issue,
      cost_centre: "Example Outage",
      reason: "Example repair",
      quantity,
      unit_cost: "4.0000",
      amount: (Number(quantity) * 4).toFixed(4),
      receipt_unit_cost: issue ? "4.0000" : null,
      currency: "EUR",
      no_cost: false,
    }),
  );

it("counts issues and returns by storeroom and leaves a transfer out", async () => {
  const tech = await h.person("Example Usage Technician");
  const site = await h.createSite("Example Press Site", [tech], ["Technician"]);
  const part = (await addPart(site, "Example Coupling")).id;
  const main = await addPlace(site, part, "Example Main Store");
  const second = await addPlace(site, part, "Example Second Store");
  const tokens = new Map([
    [tech, (await h.signIn(tech)).token],
    [h.admin, (await h.signIn(h.admin)).token],
  ]);
  async function send(person: string, to: string, body: object, status = 200) {
    const res = await h.app.request(`/api/sites/${site.id}/${to}`, {
      method: "POST",
      headers: {
        ...h.bearer(tokens.get(person) ?? ""),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, JSON.stringify(await res.json()));
  }

  await send(h.admin, "parts/opening-balances", {
    source: "person",
    rows: [{ part_id: part, bin_id: main.bin, quantity: 5, unit_cost: 10 }],
  });
  const transfer = randomUUID();
  await send(
    tech,
    "part-transfers",
    {
      id: transfer,
      source_part_bin_id: main.placement,
      destination_site_id: site.id,
      destination_bin_id: second.bin,
      quantity: 1,
      source_on_hand: 5,
    },
    201,
  );
  await send(tech, `part-transfers/${transfer}/receive`, {
    change_id: randomUUID(),
    destination_on_hand: 0,
  });
  const issue = randomUUID();
  await send(tech, "part-issues", {
    id: issue,
    part_bin_id: main.placement,
    quantity: 3,
    cost_centre: "Example Bench",
    reason: "Example repair",
  });
  const returned = randomUUID();
  await send(tech, `part-issues/${issue}/returns`, {
    id: returned,
    quantity: 1,
  });

  const answer = await createPartUsageReportService({ pool: h.appPool }).read(
    tech,
    site.id,
    { kind: "days", days: 7 },
  );
  const { movements } = parsePartUsageReport(
    JSON.parse(JSON.stringify(answer)),
  );
  const report = partUsageReport(movements, byPartAndStoreroom);
  assert.deepEqual(
    report.groups.map(({ storeroom, usage }) => [storeroom, usage]),
    [[main.room, { issued: "3.000", returned: "1.000", netUsed: "2.000" }]],
  );
  assert.deepEqual(
    partUsageEvidence(report, "parts_net_used", report.groups[0])
      .map((row) => row.id)
      .sort(),
    [returned, issue].sort(),
  );
});

it("uses the site's own days, and dates a return when it was made", async () => {
  const viewer = await h.person("Example Usage Viewer");
  const site = await h.createSite(
    "Example Bottling Works",
    [viewer],
    ["Viewer"],
    "America/Santiago",
  );
  const part = (await addPart(site, "Example Gasket")).id;
  const { placement } = await addPlace(site, part, "Example Store");
  const early = await post(
    site,
    part,
    placement,
    "2026-09-06T03:59:59.999999Z",
    "1.000",
  );
  const atGap = await post(
    site,
    part,
    placement,
    "2026-09-06T04:00:00Z",
    "2.000",
  );
  const next = await post(
    site,
    part,
    placement,
    "2026-09-07T03:00:00Z",
    "4.000",
  );
  const back = await post(
    site,
    part,
    placement,
    "2026-09-07T05:00:00Z",
    "0.500",
    early.id,
  );
  const usage = createPartUsageReportService({
    pool: h.appPool,
    now: () => Date.parse("2026-09-10T12:00:00Z"),
  });
  const read = async (dates: ReportDates) =>
    parsePartUsageReport(await usage.read(viewer, site.id, dates));
  const on = (day: string) => read({ kind: "fixed", from: day, to: day });

  assert.deepEqual(
    (await on("2026-09-05")).movements.map((row) => row.id),
    [early.id],
  );
  assert.deepEqual(
    (await on("2026-09-06")).movements.map((row) => row.id),
    [atGap.id],
  );
  const later = await on("2026-09-07");
  assert.deepEqual(
    later.movements.map((row) => row.id),
    [back.id, next.id],
  );
  assert.deepEqual(later.movements[0]?.original_issue, {
    id: early.id,
    made_at: "2026-09-06T03:59:59.999999Z",
  });
  assert.deepEqual(
    partUsageReport(later.movements, byPartAndStoreroom).total.usage,
    { issued: "4.000", returned: "0.500", netUsed: "3.500" },
  );

  const week = await read({ kind: "days", days: 7 });
  assert.deepEqual(week.range, {
    from: "2026-09-04",
    to: "2026-09-10",
    today: "2026-09-10",
  });
  assert.equal(week.movements.length, 4);
  assert.deepEqual((await on("2026-09-08")).movements, []);
  assert.deepEqual(
    await usage.read(viewer, site.id, {
      kind: "fixed",
      from: "2026-09-08",
      to: "2026-09-11",
    }),
    { error: "bad_request", field: "to", problem: "after_today" },
  );
});

it("keeps usage to its site, hides cost and checks access on every read", async () => {
  const viewer = await h.person("Example North Viewer");
  const outsider = await h.person("Example South Viewer");
  const requester = await h.person("Example North Requester");
  const north = await h.createSite("Example North Works", [viewer]);
  const south = await h.createSite("Example South Works", [outsider]);
  const part = (await addPart(north, "Example Shared Belt")).id;
  const here = await addPlace(north, part, "Example North Store");
  const there = await addPlace(south, part, "Example South Store");
  const at = "2026-11-10T12:00:00Z";
  const ours = await post(north, part, here.placement, at, "3.000");
  await post(south, part, there.placement, at, "90.000");
  const member = await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: north.id,
      person_id: requester,
      roles: ["Requester"],
    });
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [north.id, viewer],
    );
    return rows[0]?.id ?? "";
  });
  const usage = createPartUsageReportService({
    pool: h.appPool,
    now: () => Date.parse("2026-11-20T12:00:00Z"),
  });
  const read = (person: string, site: string) =>
    usage.read(person, site, { kind: "days", days: 30 });

  const seen = await read(viewer, north.id);
  assert.deepEqual(
    parsePartUsageReport(seen).movements.map((row) => row.id),
    [ours.id],
  );
  assert.doesNotMatch(
    JSON.stringify(seen),
    /amount|unit_cost|currency|Example South/,
  );
  for (const [person, site] of [
    [outsider, north.id],
    [viewer, south.id],
    [requester, north.id],
    [viewer, randomUUID()],
  ] as const)
    assert.deepEqual(await read(person, site), { error: "not_found" });
  assert.deepEqual(
    await usage.read(outsider, north.id, {
      kind: "fixed",
      from: "2026-11-01",
      to: "2027-01-01",
    }),
    { error: "not_found" },
  );

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
  );
  assert.deepEqual(await read(viewer, north.id), { error: "not_found" });
});
