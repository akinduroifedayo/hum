import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  restoreRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Direct-write grants and read-only in the database (#573; AI rules 4, 6
// and 7, Foundation rule 10). Invented sample data only.

const SETUP = "system:test-setup";

describe("agent grants and read-only in the database (#573)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org = "";
  let otherOrg = "";
  let siteId = "";
  let otherSite = "";
  let admin = "";

  const person = (tx: ActorTx, name: string, organisation = org) =>
    createRecord<RecordFields>(tx, "person", {
      organisation_id: organisation,
      name,
    }).then((p) => p.id);

  const agent = (name: string) =>
    withActor(pool, admin, async (tx) => {
      const id = await person(tx, name);
      await createRecord(tx, "agent", { id, organisation_id: org });
      return id;
    });

  const grant = (
    actor: string,
    agentId: string,
    fields: Record<string, unknown> = {},
  ) =>
    withActor(pool, actor, (tx) =>
      createRecord<RecordFields>(tx, "agent_grant", {
        site_id: siteId,
        agent_id: agentId,
        action: "planWorkOrders",
        ...fields,
      }),
    );

  /** The source and grant rows the audit trail kept for a new location. */
  const located = async (
    actor: string,
    settings: Record<string, string>,
  ): Promise<{ source: string; grant_actions: string[] | null }> => {
    const id = await withActor(pool, actor, async (tx) => {
      for (const [name, value] of Object.entries(settings))
        await tx.client.query("SELECT set_config($1, $2, true)", [name, value]);
      return (
        await createRecord(tx, "location", {
          site_id: siteId,
          name: `Bay ${Math.random().toString(36).slice(2, 8)}`,
        })
      ).id;
    });
    const res = await pool.query(
      `SELECT source, grant_actions FROM audit_entry
       WHERE table_name = 'location' AND record_id = $1`,
      [id],
    );
    return res.rows[0];
  };

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      org = (
        await createRecord<Organisation>(tx, "organisation", {
          name: "Example Foods Ltd",
        })
      ).id;
      otherOrg = (
        await createRecord<Organisation>(tx, "organisation", {
          name: "Sample Mills",
        })
      ).id;
      admin = await person(tx, "Ada Sample");
      const site = (organisation: string, code: string) =>
        createRecord<Site>(tx, "site", {
          organisation_id: organisation,
          name: `Sample Plant ${code}`,
          code,
          time_zone: "UTC",
          currency: "EUR",
        }).then((s) => s.id);
      siteId = await site(org, "S1");
      otherSite = await site(otherOrg, "S9");
    });
  });
  after(() => close());

  it("lets only a person give a grant, at a site of the agent's own company, for a grantable row", async () => {
    const bot = await agent("Plant Copilot");
    const other = await agent("Round Bot");
    await assert.rejects(grant(other, bot), /agent_grant_by_person/);
    await assert.rejects(
      grant(admin, bot, { site_id: otherSite }),
      /agent_grant_wrong_organisation/,
    );
    await assert.rejects(
      grant(admin, bot, { action: "lockWeek" }),
      /agent_grant_action_check/,
    );
    await assert.rejects(
      grant(admin, admin),
      /agent_grant_agent_id_fkey|agent_grant_wrong_organisation/,
    );
    const made = await grant(admin, bot);
    await assert.rejects(grant(admin, bot), /agent_grant_once/);
    await assert.rejects(
      withActor(pool, admin, (tx) =>
        updateRecord(tx, "agent_grant", made.id, {
          action: "editWorkOrders",
        }),
      ),
      /agent_grant_fixed/,
    );
    await assert.rejects(
      withActor(pool, other, (tx) => removeRecord(tx, "agent_grant", made.id)),
      /agent_grant_by_person/,
    );
    await withActor(pool, admin, (tx) =>
      removeRecord(tx, "agent_grant", made.id),
    );
    await withActor(pool, admin, (tx) =>
      restoreRecord(tx, "agent_grant", made.id),
    );
    const trail = await pool.query<{ action: string }>(
      "SELECT action FROM audit_entry WHERE table_name = 'agent_grant' AND record_id = $1 ORDER BY id",
      [made.id],
    );
    assert.deepEqual(
      trail.rows.map((r) => r.action),
      ["create", "remove", "restore"],
      "each switch is an entry",
    );
  });

  it("takes a grant for the asset and location row and the triage row (#575)", async () => {
    const bot = await agent("Asset Register Bot");
    for (const action of ["editAssetsAndLocations", "triageRequests"])
      await grant(admin, bot, { action });
    const rows = await pool.query<{ action: string }>(
      "SELECT action FROM agent_grant WHERE agent_id = $1 ORDER BY action",
      [bot],
    );
    assert.deepEqual(
      rows.rows.map((r) => r.action),
      ["editAssetsAndLocations", "triageRequests"],
    );
  });

  it("lets only a person switch read-only, naming a person, with both columns set or neither", async () => {
    const bot = await agent("Shift Report Bot");
    const other = await agent("Parts Sync");
    const set = (actor: string, fields: Record<string, unknown>) =>
      withActor(pool, actor, (tx) => updateRecord(tx, "agent", bot, fields));
    await assert.rejects(
      set(other, { read_only_at: new Date(), read_only_by: admin }),
      /agent_read_only_by_person/,
    );
    await assert.rejects(
      set(admin, { read_only_at: new Date(), read_only_by: other }),
      /agent_read_only_by_person/,
    );
    await assert.rejects(
      set(admin, { read_only_at: new Date() }),
      /agent_read_only_by/,
    );
    await set(admin, { read_only_at: new Date(), read_only_by: admin });
    await set(admin, { read_only_at: null, read_only_by: null });
  });

  it("keeps grant rows only on an agent's own entry, never a person's or Hum's", async () => {
    const bot = await agent("Plant Copilot Two");
    const rows = { "hum.grant_actions": "planWorkOrders,editWorkOrders" };
    assert.deepEqual(await located(bot, rows), {
      source: "agent",
      grant_actions: ["planWorkOrders", "editWorkOrders"],
    });
    assert.deepEqual(await located(bot, {}), {
      source: "agent",
      grant_actions: null,
    });
    assert.deepEqual(await located(admin, rows), {
      source: "person",
      grant_actions: null,
    });
    // Hum's own AI writes as a system actor with source 'hum' (#165, #178).
    assert.deepEqual(
      await located("system:ai", { ...rows, "hum.source": "hum" }),
      { source: "hum", grant_actions: null },
    );
  });
});
