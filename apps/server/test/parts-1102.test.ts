import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, updateRecord, withActor } from "@hum/db";
import {
  type AuditPage,
  type LabelLookup,
  labelToken,
  parseLabelToken,
} from "@hum/session";
import { PDFDocument } from "pdf-lib";
import { createAuditService } from "../src/audit.ts";
import type {
  PartSummary,
  StoreroomBinSummary,
  StoreroomSummary,
} from "../src/parts.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/**
 * Test-only fixture helper simulating future stock movement updates on `part_bin`.
 * Live mutations belong to later movement tickets; this populates counts to prove
 * per-bin, per-storeroom, and site-total math without duplication (#1102).
 */
async function seedPartBinCountsFixture(
  h: SyncHarness,
  actorId: string,
  placementId: string,
  counts: { on_hand: number; reserved: number; on_order: number },
): Promise<void> {
  await withActor(h.pool, actorId, async (tx) => {
    await updateRecord(tx, "part_bin", placementId, counts);
  });
}

describe("Parts catalogue, storerooms, bins and stock counts (#1102)", () => {
  let h: SyncHarness;
  let siteA: Site;
  let siteB: Site;
  let storekeeperA: string;
  let companyManager: string;
  let companyAdmin: string;
  let techA: string;
  let viewerB: string;
  const tokens = new Map<string, string>();

  const as = async (person: string) => {
    let token = tokens.get(person);
    if (!token) {
      token = (await h.signIn(person)).token;
      tokens.set(person, token);
    }
    return token;
  };

  const get = async (path: string, person: string) =>
    h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(await as(person)),
    });

  const send = async (
    method: string,
    path: string,
    person: string,
    body: unknown,
  ) =>
    h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(await as(person)),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify(body),
    });

  before(async () => {
    h = await startSyncHarness();
    storekeeperA = await h.person("Example Storekeeper A");
    companyManager = await h.person("Example Company Manager");
    companyAdmin = await h.person("Example Company Admin");
    techA = await h.person("Example Technician A");
    viewerB = await h.person("Example Viewer B");

    siteA = await h.createSite("North Mill", [storekeeperA], ["Storekeeper"]);
    siteB = await h.createSite("South Mill", [viewerB], ["Viewer"]);

    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: siteA.id,
        person_id: techA,
        roles: ["Technician"],
      });
      await updateRecord(tx, "person", companyAdmin, { company_role: "Admin" });
      await updateRecord(tx, "person", companyManager, {
        company_role: "Manager",
      });
    });
  });

  after(async () => {
    await h.close();
  });

  it("creates storerooms and initially empty bins, enforces role permissions, and places parts across multiple bins", async () => {
    // Viewer/Technician cannot create storerooms or parts.
    const deniedSr = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms`,
      techA,
      { name: "Main Store" },
    );
    assert.equal(deniedSr.status, 403);

    // Storekeeper creates two storerooms and three empty bins at Site A.
    const sr1Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms`,
      storekeeperA,
      { name: "Main Store", description: "Central spares room" },
    );
    assert.equal(sr1Res.status, 201);
    const { storeroom: sr1 } = (await sr1Res.json()) as {
      storeroom: StoreroomSummary;
    };
    assert.deepEqual(sr1.bins, []);

    const sr2Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms`,
      storekeeperA,
      { name: "Line 2 Cabinet" },
    );
    assert.equal(sr2Res.status, 201);
    const { storeroom: sr2 } = (await sr2Res.json()) as {
      storeroom: StoreroomSummary;
    };

    const binA1Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${sr1.id}/bins`,
      storekeeperA,
      { name: "Aisle 1 / Bin A" },
    );
    assert.equal(binA1Res.status, 201);
    const { bin: binA1 } = (await binA1Res.json()) as {
      bin: StoreroomBinSummary;
    };
    assert.equal(binA1.part_count, 0);

    const binA2Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${sr1.id}/bins`,
      storekeeperA,
      { name: "Aisle 1 / Bin B" },
    );
    assert.equal(binA2Res.status, 201);
    const { bin: binA2 } = (await binA2Res.json()) as {
      bin: StoreroomBinSummary;
    };
    assert.equal(binA2.part_count, 0);

    const binB1Res = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${sr2.id}/bins`,
      storekeeperA,
      { name: "Shelf 3 / Bin C" },
    );
    assert.equal(binB1Res.status, 201);
    const { bin: binB1 } = (await binB1Res.json()) as {
      bin: StoreroomBinSummary;
    };
    assert.equal(binB1.part_count, 0);

    // Duplicate bin name in the same storeroom is rejected.
    const dupBin = await send(
      "POST",
      `/api/sites/${siteA.id}/storerooms/${sr1.id}/bins`,
      storekeeperA,
      { name: "aisle 1 / bin a" },
    );
    assert.equal(dupBin.status, 409);

    // Site-only Storekeeper cannot create a shared catalogue part; company Manager can.
    const deniedShared = await send(
      "POST",
      `/api/sites/${siteA.id}/parts`,
      storekeeperA,
      { scope: "shared", name: "6205 Ball Bearing", stock_unit: "each" },
    );
    assert.equal(deniedShared.status, 403);

    const sharedRes = await send(
      "POST",
      `/api/sites/${siteA.id}/parts`,
      companyManager,
      {
        scope: "shared",
        name: "6205 Ball Bearing",
        stock_unit: "each",
        manufacturer: "Example Bearings Co",
        manufacturer_part_number: "EB-6205-2RS",
      },
    );
    assert.equal(sharedRes.status, 201);
    const { part: sharedPart } = (await sharedRes.json()) as {
      part: PartSummary;
    };
    assert.equal(sharedPart.scope, "shared");
    assert.equal(sharedPart.site_id, null);
    assert.match(sharedPart.code, /^PRT-\d{4}$/);
    assert.deepEqual(parseLabelToken(sharedPart.qr_token), {
      kind: "part",
      id: sharedPart.id,
    });

    // Storekeeper creates a local part at Site A.
    const localRes = await send(
      "POST",
      `/api/sites/${siteA.id}/parts`,
      storekeeperA,
      {
        scope: "local",
        name: "Hydraulic Return Filter",
        stock_unit: "filter",
      },
    );
    assert.equal(localRes.status, 201);
    const { part: localPart } = (await localRes.json()) as {
      part: PartSummary;
    };
    assert.equal(localPart.scope, "local");
    assert.equal(localPart.site_id, siteA.id);

    // Place sharedPart into 3 bins across 2 storerooms at Site A; all start at 0.
    const p1 = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/${sharedPart.id}/bins`,
      storekeeperA,
      { bin_id: binA1.id },
    );
    assert.equal(p1.status, 201);
    const p1Body = (await p1.json()) as {
      part: PartSummary;
      placement: {
        id: string;
        on_hand: number;
        reserved: number;
        available: number;
        on_order: number;
      };
    };
    assert.deepEqual(
      {
        on_hand: p1Body.placement.on_hand,
        reserved: p1Body.placement.reserved,
        available: p1Body.placement.available,
        on_order: p1Body.placement.on_order,
      },
      { on_hand: 0, reserved: 0, available: 0, on_order: 0 },
    );

    // Duplicate placement in the same bin is refused (prevents double counting).
    const dupPlace = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/${sharedPart.id}/bins`,
      storekeeperA,
      { bin_id: binA1.id },
    );
    assert.equal(dupPlace.status, 409);

    const p2 = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/${sharedPart.id}/bins`,
      storekeeperA,
      { bin_id: binA2.id },
    );
    assert.equal(p2.status, 201);
    const p2Body = (await p2.json()) as { placement: { id: string } };

    const p3 = await send(
      "POST",
      `/api/sites/${siteA.id}/parts/${sharedPart.id}/bins`,
      storekeeperA,
      { bin_id: binB1.id },
    );
    assert.equal(p3.status, 201);
    const p3Body = (await p3.json()) as { placement: { id: string } };

    // Populate stock counts with fixtures across the 3 bins (including negative on_hand).
    await seedPartBinCountsFixture(h, companyManager, p1Body.placement.id, {
      on_hand: 10,
      reserved: 4,
      on_order: 5,
    });
    await seedPartBinCountsFixture(h, companyManager, p2Body.placement.id, {
      on_hand: 3.5,
      reserved: 1.5,
      on_order: 0,
    });
    await seedPartBinCountsFixture(h, companyManager, p3Body.placement.id, {
      on_hand: -1,
      reserved: 0,
      on_order: 6,
    });

    // Technician at Site A reads part detail: exact per-bin, per-storeroom, and site totals without duplication.
    const detailRes = await get(
      `/api/sites/${siteA.id}/parts/${sharedPart.id}`,
      techA,
    );
    assert.equal(detailRes.status, 200);
    const { part: detail } = (await detailRes.json()) as { part: PartSummary };
    assert.deepEqual(detail.totals, {
      on_hand: 12.5,
      reserved: 5.5,
      available: 7,
      on_order: 11,
    });
    assert.equal(detail.storerooms.length, 2);
    const mainStore = detail.storerooms.find((s) => s.id === sr1.id);
    const lineCab = detail.storerooms.find((s) => s.id === sr2.id);
    assert.ok(mainStore && lineCab);
    assert.deepEqual(mainStore.totals, {
      on_hand: 13.5,
      reserved: 5.5,
      available: 8,
      on_order: 5,
    });
    assert.equal(mainStore.bins.length, 2);
    assert.deepEqual(lineCab.totals, {
      on_hand: -1,
      reserved: 0,
      available: -1,
      on_order: 6,
    });

    // Scoped search by name, code, MPN, and bin name at Site A.
    for (const q of ["6205", sharedPart.code, "EB-6205", "Shelf 3"]) {
      const searchRes = await get(
        `/api/sites/${siteA.id}/parts?q=${encodeURIComponent(q)}`,
        techA,
      );
      assert.equal(searchRes.status, 200);
      const body = (await searchRes.json()) as { parts: PartSummary[] };
      assert.equal(body.parts.length, 1);
      assert.equal(body.parts[0]?.id, sharedPart.id);
    }

    // Site membership limits visibility even for shared items:
    // Viewer at Site B cannot see Site A's local part at all, and on the shared part sees zero Site A bins/counts.
    const siteBListRes = await get(`/api/sites/${siteB.id}/parts`, viewerB);
    assert.equal(siteBListRes.status, 200);
    const siteBList = (await siteBListRes.json()) as { parts: PartSummary[] };
    assert.equal(
      siteBList.parts.some((p) => p.id === localPart.id),
      false,
    );
    const sharedAtB = siteBList.parts.find((p) => p.id === sharedPart.id);
    assert.ok(sharedAtB);
    assert.deepEqual(sharedAtB.storerooms, []);
    assert.deepEqual(sharedAtB.totals, {
      on_hand: 0,
      reserved: 0,
      available: 0,
      on_order: 0,
    });

    // Viewer at Site B gets 404 for Site A's local part and Site A's endpoints.
    assert.equal(
      (await get(`/api/sites/${siteB.id}/parts/${localPart.id}`, viewerB))
        .status,
      404,
    );
    assert.equal(
      (await get(`/api/sites/${siteA.id}/parts`, viewerB)).status,
      404,
    );

    // QR lookup protects other sites' local parts and resolves accessible parts.
    const localScanAllowed = (await (
      await get(
        `/api/labels/${labelToken({ kind: "part", id: localPart.id })}`,
        techA,
      )
    ).json()) as LabelLookup;
    assert.equal(localScanAllowed.outcome, "found");
    if (localScanAllowed.outcome === "found") {
      assert.equal(localScanAllowed.record.kind, "part");
      assert.equal(localScanAllowed.record.code, localPart.code);
    }

    const localScanDenied = (await (
      await get(
        `/api/labels/${labelToken({ kind: "part", id: localPart.id })}`,
        viewerB,
      )
    ).json()) as LabelLookup;
    assert.equal(localScanDenied.outcome, "no_access");

    const sharedScanAtB = (await (
      await get(
        `/api/labels/${labelToken({ kind: "part", id: sharedPart.id })}`,
        viewerB,
      )
    ).json()) as LabelLookup;
    assert.equal(sharedScanAtB.outcome, "found");
    if (sharedScanAtB.outcome === "found") {
      assert.equal(sharedScanAtB.site_id, siteB.id);
      assert.equal(sharedScanAtB.record.kind, "part");
    }

    // Generate a scannable part QR label PDF at Site A.
    const printRes = await send(
      "POST",
      `/api/sites/${siteA.id}/labels`,
      storekeeperA,
      {
        handoff: "download",
        options: { size: "standard", stock: "avery_5163", cut_guides: false },
        entries: [
          { kind: "part", id: sharedPart.id, copies: 1 },
          { kind: "part", id: localPart.id, copies: 1 },
        ],
      },
    );
    assert.equal(printRes.status, 200);
    const pdf = await PDFDocument.load(await printRes.arrayBuffer());
    assert.equal(pdf.getPageCount(), 2);

    // Audit trail: Parts filter, part Activity (field edits + placements), and Manager CSV export.
    const patchRes = await send(
      "PATCH",
      `/api/sites/${siteA.id}/parts/${localPart.id}`,
      storekeeperA,
      { name: "Hydraulic Return Filter 10um", code: "HRF-10" },
    );
    assert.equal(patchRes.status, 200);

    const audit = createAuditService({ pool: h.pool });
    const partsAudit = (await audit.page(companyManager, siteA.id, {
      kind: "Parts",
    })) as AuditPage;
    assert.ok(partsAudit.entries.length >= 4);
    assert.ok(partsAudit.entries.every((e) => e.kind === "Parts"));

    const activity = (await audit.page(companyManager, siteA.id, {
      table: "part",
      record: sharedPart.id,
    })) as AuditPage;
    assert.ok(
      activity.entries.some((e) => e.table === "part" && e.created === true),
    );
    assert.ok(
      activity.entries.some(
        (e) => e.table === "part_bin" && e.activityKind === "Placements",
      ),
    );

    const csvRes = await audit.startExport(companyManager, siteA.id, {
      kind: "Parts",
    });
    assert.equal("csv" in csvRes, true);
    if ("csv" in csvRes) {
      assert.match(csvRes.csv, /HRF-10/);
      assert.match(csvRes.csv, /6205 Ball Bearing/);
    }

    // Shared event list recorded part_created and part_placed events.
    const events = await h.pool.query<{ kind: string }>(
      `SELECT kind FROM hum_event WHERE record_table = 'part' AND record_id = ANY($1::uuid[])`,
      [[sharedPart.id, localPart.id]],
    );
    const kinds = new Set(events.rows.map((r) => r.kind));
    assert.ok(kinds.has("part_created"));
    assert.ok(kinds.has("part_placed"));
  });

  it("authorizes count policy writes at the bin and site", async () => {
    const prefix = `/api/sites/${siteA.id}`;
    const room = await send("POST", `${prefix}/storerooms`, storekeeperA, {
      name: "Count policy room",
    });
    assert.equal(room.status, 201);
    const { storeroom } = (await room.json()) as { storeroom: { id: string } };
    const created = await send(
      "POST",
      `${prefix}/storerooms/${storeroom.id}/bins`,
      storekeeperA,
      { name: "Count policy bin" },
    );
    assert.equal(created.status, 201);
    const { bin } = (await created.json()) as { bin: { id: string } };
    const binPath = `storeroom-bins/${bin.id}/count-priority`;
    assert.equal(
      (await send("PATCH", `${prefix}/${binPath}`, techA, { priority: true }))
        .status,
      403,
    );
    assert.equal(
      (
        await send(
          "PATCH",
          `/api/sites/${siteB.id}/${binPath}`,
          companyManager,
          { priority: true },
        )
      ).status,
      404,
    );
    const prioritized = await send(
      "PATCH",
      `${prefix}/${binPath}`,
      storekeeperA,
      {
        priority: true,
      },
    );
    assert.equal(prioritized.status, 200, await prioritized.text());
    const storedBin = await h.pool.query(
      "SELECT count_priority FROM storeroom_bin WHERE id = $1",
      [bin.id],
    );
    assert.equal(storedBin.rows[0].count_priority, true);

    const setting = `${prefix}/count-approval-threshold`;
    assert.equal(
      (await send("PATCH", setting, storekeeperA, { threshold: "25.50" }))
        .status,
      403,
    );
    assert.equal(
      (await send("PATCH", setting, companyAdmin, { threshold: "-1" })).status,
      400,
    );
    const set = await send("PATCH", setting, companyAdmin, {
      threshold: "25.50",
    });
    assert.equal(set.status, 200, await set.text());
    const storedThreshold = async () =>
      (
        await h.pool.query(
          "SELECT count_approval_threshold FROM site WHERE id = $1",
          [siteA.id],
        )
      ).rows[0].count_approval_threshold;
    assert.equal(await storedThreshold(), "25.5000");
    const cleared = await send("PATCH", setting, companyAdmin, {
      threshold: null,
    });
    assert.equal(cleared.status, 200, await cleared.text());
    assert.equal(await storedThreshold(), null);
  });
});
