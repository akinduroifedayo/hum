import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Hold reason icons (#356, 0055): a reason in a site's list may carry the
// icon an Admin picked when adding it. The check reads only its shape.

const ADMIN = "person:ana-admin";

const reason = (key: string, name: string, extra: object = {}) => ({
  key,
  name,
  retired_at: null,
  retired_by: null,
  ...extra,
});

// A site's list keeps every reason it had, the starter five included.
const STARTERS = [
  reason("parts", "Waiting for parts"),
  reason("machine_access", "Machine access"),
  reason("vendor", "Vendor"),
  reason("approval", "Approval"),
  reason("information", "Information"),
];

describe("hold reason icons in the database (#356)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let siteId = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    siteId = await withActor(pool, ADMIN, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Dallas Works",
      });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Dallas Plant 02",
        code: "DAL",
        time_zone: "UTC",
        currency: "USD",
      });
      return site.id;
    });
  });
  after(() => close());

  const save = (reasons: unknown[]) =>
    withActor(pool, ADMIN, async (tx) => {
      const found = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_hold_reasons WHERE site_id = $1",
        [siteId],
      );
      const id = found.rows[0]?.id;
      const fields = { reasons: JSON.stringify(reasons) };
      return id
        ? updateRecord<RecordFields>(tx, "site_hold_reasons", id, fields)
        : createRecord<RecordFields>(tx, "site_hold_reasons", {
            site_id: siteId,
            ...fields,
          });
    });

  it("keeps the four-field shape every reason had before", async () => {
    await save(STARTERS);
  });

  it("takes a picked icon beside the four fields, on a new or a retired reason", async () => {
    await save([
      ...STARTERS,
      reason("r-crane", "Waiting for crane", { icon_key: "vendor" }),
      reason("r-scaffold", "Scaffold", {
        icon_key: "machine-access",
        retired_at: "2026-12-07T09:00:00.000Z",
        retired_by: ADMIN,
      }),
    ]);
    const stored = await pool.query<{ reasons: Record<string, unknown>[] }>(
      "SELECT reasons FROM site_hold_reasons WHERE site_id = $1",
      [siteId],
    );
    assert.deepEqual(
      stored.rows[0]?.reasons.map((r) => r.icon_key ?? null),
      [null, null, null, null, null, "vendor", "machine-access"],
    );
    // A later icon set needs no migration: the check reads only the shape.
    // A writer's null reads as none picked.
    await save([
      ...STARTERS,
      reason("r-crane", "Waiting for crane", { icon_key: "crane-2" }),
      reason("r-scaffold", "Scaffold", {
        icon_key: null,
        retired_at: "2026-12-07T09:00:00.000Z",
        retired_by: ADMIN,
      }),
    ]);
  });

  it("refuses an icon that isn't a lower-case word, or any other field", async () => {
    for (const bad of [
      { icon_key: 5 },
      { icon_key: true },
      { icon_key: "Bad Icon" },
      { icon_key: "" },
      { icon_key: "-hold" },
      { icon_key: "machine_access" },
      { icon_key: "x".repeat(41) },
      { colour: "red" },
    ])
      await assert.rejects(
        save([
          ...STARTERS,
          reason("r-crane", "Waiting for crane", bad),
          reason("r-scaffold", "Scaffold", {
            retired_at: "2026-12-07T09:00:00.000Z",
            retired_by: ADMIN,
          }),
        ]),
        { code: "23514" },
        JSON.stringify(bad),
      );
  });
});
