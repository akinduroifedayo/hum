import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type Site, setAuditContext, withActor } from "@hum/db";
import type { AuditPage } from "@hum/session";
import { rolesAt } from "../src/access.ts";
import { bookOpeningRows } from "../src/opening-balances.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1482: the audit trail names the storeroom and bin a stock record points to.

const UNSHOWN = "Not available";

describe("storeroom and bin names in the audit trail (#1482)", () => {
  let h: SyncHarness;
  let keeper: string;
  let site: Site;
  let part: string;
  let mine: { room: string; bin: string };

  const store = (site_id: string, room: string, bin: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "storeroom", {
        site_id,
        name: room,
      });
      const made = await createRecord(tx, "storeroom_bin", {
        site_id,
        storeroom_id: id,
        name: bin,
      });
      return { room: id, bin: made.id };
    });

  const call = async (path: string, body?: object, who = keeper) =>
    h.app.request(`/api/sites/${site.id}/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        ...h.bearer((await h.signIn(who)).token),
      },
      ...(body && { body: JSON.stringify(body) }),
    });

  /** What the part's Activity shows after each change to this table, by field. */
  async function shown(table: string) {
    const res = await call(`audit?table=part&record=${part}`);
    assert.equal(res.status, 200);
    return ((await res.json()) as AuditPage).entries
      .filter((e) => e.table === table)
      .map(({ fields }) =>
        Object.fromEntries(fields.map((f) => [f.name, f.after])),
      );
  }
  const exported = async () => {
    const res = await call("audit/exports", { kind: "Parts" });
    assert.equal(res.status, 200);
    return res.text();
  };

  /** An entry as if the site's record pointed at these ids. */
  const entry = (table: string, value: object) =>
    withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id,
           action, after_value, sync_seq, created_at, created_by)
         VALUES ($1, $2, $3, $4, 'create', $5, 0, now(), $6)`,
        [
          site.organisation_id,
          site.id,
          table,
          randomUUID(),
          JSON.stringify({ site_id: site.id, ...value }),
          h.admin,
        ],
      ),
    );

  before(async () => {
    h = await startSyncHarness();
    keeper = await h.person("Example Keeper", "Admin");
    site = await h.createSite("North Mill", [keeper]);
    mine = await store(site.id, "Main store", "A-01");
    part = await withActor(h.pool, h.admin, async (tx) => {
      const made = await createRecord(tx, "part", {
        organisation_id: site.organisation_id,
        site_id: site.id,
        name: "Sample gasket",
        stock_unit: "each",
      });
      return made.id;
    });
  });
  after(() => h.close());

  it("names them on a balance posted by hand and on an imported one, and still does once they are removed", async () => {
    const row = { part_id: part, bin_id: mine.bin, quantity: 2, unit_cost: 1 };
    const posted = await call("parts/opening-balances", {
      source: "person",
      rows: [row],
    });
    assert.match(await posted.text(), /"status":"posted"/);
    await withActor(h.appPool, keeper, async (tx) => {
      const role = { role: "Admin", company: true } as const;
      const batchId = randomUUID();
      await setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id: batchId,
          name: "parts.csv",
          by: { personId: keeper, role },
        },
      });
      const booked = await bookOpeningRows(
        tx,
        await rolesAt(tx.client, keeper, site.id),
        site.id,
        { batchId, source: "import", rows: [{ ...row, source_ref: "N1" }] },
      );
      assert.ok(!("error" in booked) && booked.rows[0]?.status === "posted");
    });
    const check = async () => {
      const balances = await shown("part_opening_balance");
      assert.equal(balances.length, 2);
      for (const fields of balances) {
        assert.equal(fields.Storeroom, "Main store");
        assert.equal(fields.Bin, "A-01");
      }
      const placed = (await shown("part_bin")).find((f) => "Storeroom" in f);
      assert.equal(placed?.Storeroom, "Main store");
      assert.equal(placed?.Bin, "A-01");
    };
    await check();
    // The bin still holds stock, so its rules step aside for the removal.
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query("SET LOCAL session_replication_role = replica");
      await tx.client.query(
        "UPDATE storeroom_bin SET deleted_at = now() WHERE id = $1",
        [mine.bin],
      );
      await tx.client.query(
        "UPDATE storeroom SET deleted_at = now() WHERE id = $1",
        [mine.room],
      );
    });
    await check();
  });

  it("never names another site's or company's, on the screen or in the export", async () => {
    const sibling = await h.createSite("South Mill", [keeper]);
    const foreign = await withActor(h.pool, h.admin, async (tx) => {
      const organisation = await createRecord(tx, "organisation", {
        name: "Example Materials",
      });
      return createRecord<Site>(tx, "site", {
        organisation_id: organisation.id,
        name: "Other Company Plant",
        code: "OTHER",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
    });
    const theirs = [
      await store(sibling.id, "Sibling store", "Sibling bin"),
      await store(foreign.id, "Foreign store", "Foreign bin"),
    ];
    const before = (await shown("part_opening_balance")).length;
    for (const { room, bin } of theirs) {
      const of = { part_id: part, storeroom_id: room };
      await entry("part_opening_balance", { ...of, bin_id: bin });
      await entry("part_bin", { ...of, bin_id: bin });
      await entry("part_stock_target", of);
      await entry("storeroom_bin", { storeroom_id: room, name: "B-02" });
    }
    const balances = (await shown("part_opening_balance")).slice(0, -before);
    assert.equal(balances.length, 2);
    for (const fields of balances) {
      assert.equal(fields.Storeroom, UNSHOWN);
      assert.equal(fields.Bin, UNSHOWN);
    }
    const screen = await (await call("audit?kind=Parts")).text();
    const csv = await exported();
    for (const text of [screen, csv]) {
      assert.match(text, /Main store/);
      assert.match(text, /Not available/);
      assert.doesNotMatch(text, /Sibling|Foreign/);
    }
  });

  it("gives a person without the audit grant nothing", async () => {
    const outsider = await h.person("Example Outsider");
    for (const res of [
      await call("audit?kind=Parts", undefined, outsider),
      await call("audit/exports", { kind: "Parts" }, outsider),
    ]) {
      assert.ok([403, 404].includes(res.status), String(res.status));
      assert.doesNotMatch(await res.text(), /Main store|A-01/);
    }
  });
});
