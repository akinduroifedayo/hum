import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

type Coded = RecordFields & { code: string };

describe("unique and editable label codes by site", () => {
  const actor = "person:test-planner";
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let siteId: string;
  const recordId = randomUUID();

  before(async () => {
    db = await freshDatabase();
    siteId = await withActor(db.appPool, actor, async (tx) => {
      const organisation = await createRecord(tx, "organisation", {
        name: "Example Code Works",
      });
      const site = await createRecord(tx, "site", {
        organisation_id: organisation.id,
        name: "Example Plant",
        code: "TEST",
        time_zone: "UTC",
        currency: "USD",
      });
      await createRecord(tx, "location", {
        id: recordId,
        site_id: site.id,
        name: "Test Corner",
      });
      await createRecord(tx, "asset", {
        id: recordId,
        site_id: site.id,
        location_id: recordId,
        name: "Test Pump",
      });
      return site.id;
    });
  });

  after(async () => db?.close());

  it("refuses a shared code even when an asset and location have the same UUID", async () => {
    await withActor(db.appPool, actor, (tx) =>
      updateRecord(tx, "location", recordId, { code: "CORNER-42" }),
    );
    await assert.rejects(
      withActor(db.appPool, actor, (tx) =>
        updateRecord(tx, "asset", recordId, { code: "CORNER-42" }),
      ),
      /code_taken/,
    );
  });

  it("allows a location code edit while an asset is added to that location", async () => {
    let markLocked = () => {};
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    let reportCreator = (_pid: number) => {};
    const creating = new Promise<number>((resolve) => {
      reportCreator = resolve;
    });

    const edit = withActor(db.appPool, actor, async (tx) => {
      await tx.client.query(
        "SELECT id FROM location WHERE id = $1 FOR UPDATE",
        [recordId],
      );
      markLocked();
      const pid = await creating;
      for (let attempts = 0; attempts < 200; attempts++) {
        const { rows } = await db.pool.query<{ wait_event_type: string }>(
          "SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1",
          [pid],
        );
        if (rows[0]?.wait_event_type === "Lock") break;
        await setTimeout(10);
      }
      return updateRecord<Coded>(tx, "location", recordId, {
        code: "CORNER-43",
      });
    });

    const create = withActor(db.appPool, actor, async (tx) => {
      await locked;
      const { rows } = await tx.client.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid",
      );
      assert.ok(rows[0]);
      reportCreator(rows[0].pid);
      return createRecord<Coded>(tx, "asset", {
        site_id: siteId,
        location_id: recordId,
        name: "Second Pump",
      });
    });

    const [edited, created] = await Promise.allSettled([edit, create]);
    if (edited.status === "rejected") throw edited.reason;
    if (created.status === "rejected") throw created.reason;
    assert.equal(edited.value.code, "CORNER-43");
    assert.match(String(created.value.code), /^AST-\d+$/);
  });

  it("keeps a retired asset's code read-only", async () => {
    await withActor(db.appPool, actor, (tx) =>
      updateRecord(tx, "asset", recordId, { state: "retired" }),
    );
    await assert.rejects(
      withActor(db.appPool, actor, (tx) =>
        updateRecord(tx, "asset", recordId, { code: "PUMP-43" }),
      ),
      /asset_retired/,
    );
  });
});
