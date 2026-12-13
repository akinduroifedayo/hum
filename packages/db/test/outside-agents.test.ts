import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Outside agents in the database (#571; AI rule 7). Invented sample data only.

const SETUP = "system:test-setup";
const HASH = "scrypt$32768$8$3$c2FsdA==$a2V5";

describe("outside agents in the database (#571)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org = "";
  let otherOrg = "";
  let siteId = "";
  let admin = "";
  let tech = "";
  let guest = "";
  let hashes = 0;

  const person = (tx: ActorTx, name: string, organisation = org) =>
    createRecord<RecordFields>(tx, "person", {
      organisation_id: organisation,
      name,
    }).then((p) => p.id);

  const login = (
    tx: ActorTx,
    id: string,
    email: string,
    kind: "staff" | "guest" = "staff",
    organisation = org,
  ) =>
    createRecord(tx, "login", {
      organisation_id: organisation,
      person_id: id,
      email,
      password_hash: HASH,
      kind,
    });

  const nextHash = () => (++hashes).toString(16).padStart(64, "0");

  const agent = (actsFor: string | null = null, name = "Parts Bot") =>
    withActor(pool, admin, async (tx) => {
      const id = await person(tx, name);
      await createRecord(tx, "agent", {
        id,
        organisation_id: org,
        acts_for_id: actsFor,
      });
      return id;
    });

  const key = (agentId: string, fields: Record<string, unknown> = {}) =>
    withActor(pool, admin, (tx) =>
      createRecord<RecordFields & { key_hash: string }>(tx, "agent_key", {
        organisation_id: org,
        agent_id: agentId,
        key_hash: nextHash(),
        last_four: "x9Q_",
        ...fields,
      }),
    );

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
      tech = await person(tx, "Tia Sample");
      guest = await person(tx, "Kai Sample");
      await login(tx, admin, "ada@example.test");
      await login(tx, tech, "tia@example.test");
      await login(tx, guest, "kai@example.test", "guest");
      siteId = (
        await createRecord<Site>(tx, "site", {
          organisation_id: org,
          name: "Sample Plant",
          code: "S1",
          time_zone: "UTC",
          currency: "EUR",
        })
      ).id;
      await createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: admin,
        roles: ["Admin"],
      });
    });
  });
  after(() => close());

  it("never gives an agent a login, before or after it is an agent", async () => {
    const bot = await agent();
    await assert.rejects(
      withActor(pool, admin, (tx) => login(tx, bot, "bot@example.test")),
      /agent_has_no_login/,
    );
    const signedIn = await withActor(pool, admin, async (tx) => {
      const id = await person(tx, "Lee Sample");
      await login(tx, id, "lee@example.test");
      return id;
    });
    await assert.rejects(
      withActor(pool, admin, (tx) =>
        createRecord(tx, "agent", { id: signedIn, organisation_id: org }),
      ),
      /agent_has_no_login/,
    );
  });

  it("acts only for a staff person of its own company, never itself, an agent or a guest, and never changes who", async () => {
    const service = await agent();
    await assert.rejects(agent(guest), /agent_acts_for_invalid/);
    await assert.rejects(agent(service), /agent_acts_for_invalid/);
    const outsider = await withActor(pool, SETUP, async (tx) => {
      const id = await person(tx, "Max Sample", otherOrg);
      await login(tx, id, "max@example.test", "staff", otherOrg);
      return id;
    });
    await assert.rejects(agent(outsider), /agent_acts_for_invalid/);
    await assert.rejects(
      withActor(pool, admin, async (tx) => {
        const id = await person(tx, "Self Bot");
        await createRecord(tx, "agent", {
          id,
          organisation_id: org,
          acts_for_id: id,
        });
      }),
      /agent_acts_for_invalid/,
    );
    await assert.rejects(
      withActor(pool, admin, async (tx) => {
        const id = await person(tx, "Elsewhere Bot");
        await createRecord(tx, "agent", { id, organisation_id: otherOrg });
      }),
      /agent_not_person/,
    );
    const helper = await agent(tech, "Helper Bot");
    await assert.rejects(
      withActor(pool, admin, (tx) =>
        updateRecord(tx, "agent", helper, { acts_for_id: admin }),
      ),
      /agent_fixed/,
    );
  });

  it("stores only a sha256 hex of a key, once, and never shows it in the audit trail", async () => {
    const bot = await agent();
    for (const key_hash of ["hum_sa_plain", "A".repeat(64), "a".repeat(63)])
      await assert.rejects(key(bot, { key_hash }), /agent_key_key_hash_check/);
    await assert.rejects(
      key(bot, { last_four: "abc" }),
      /agent_key_last_four_check/,
    );
    const made = await key(bot);
    await assert.rejects(
      key(bot, { key_hash: made.key_hash }),
      /agent_key_hash_once/,
    );
    const trail = await readAuditTrail(pool, "agent_key", made.id);
    const text = JSON.stringify(trail);
    assert.ok(text.includes("[redacted]"));
    assert.ok(!text.includes(String(made.key_hash)));
  });

  it("starts a key active, keeps it once revoked, and never removes or changes it", async () => {
    const bot = await agent();
    await assert.rejects(
      key(bot, { revoked_at: new Date(), revoked_by: admin }),
      /agent_key_starts_active/,
    );
    const made = await key(bot);
    const update = (fields: Record<string, unknown>) =>
      withActor(pool, admin, (tx) =>
        updateRecord(tx, "agent_key", made.id, fields),
      );
    await assert.rejects(update({ key_hash: nextHash() }), /agent_key_fixed/);
    await assert.rejects(update({ last_four: "zzzz" }), /agent_key_fixed/);
    await assert.rejects(
      update({ revoked_at: new Date() }),
      /agent_key_revoked_by/,
    );
    await assert.rejects(
      withActor(pool, admin, (tx) => removeRecord(tx, "agent_key", made.id)),
      /agent_key_kept/,
    );
    await update({ revoked_at: new Date(), revoked_by: admin });
    await assert.rejects(
      update({ revoked_at: null, revoked_by: null }),
      /agent_key_stays_revoked/,
    );
    await assert.rejects(
      update({ revoked_at: new Date(0) }),
      /agent_key_stays_revoked/,
    );
    await assert.rejects(
      key(bot, { organisation_id: otherOrg }),
      /agent_key_not_agent/,
    );
    await assert.rejects(
      key(tech),
      /agent_key_not_agent|agent_key_agent_id_fkey/,
    );
  });

  it("never counts an agent as someone who may work at a site, or gives it a labour rate", async () => {
    const bot = await agent();
    await withActor(pool, admin, async (tx) => {
      for (const id of [bot, tech])
        await createRecord(tx, "site_member", {
          site_id: siteId,
          person_id: id,
          roles: ["Technician"],
        });
    });
    const worker = async (who: string) =>
      (
        await pool.query<{ ok: boolean }>(
          "SELECT hum_site_worker($1, $2) AS ok",
          [siteId, who],
        )
      ).rows[0]?.ok;
    assert.equal(await worker(tech), true);
    assert.equal(await worker(bot), false);
    const rate = (who: string) =>
      withActor(pool, admin, async (tx) => {
        await setAuditContext(tx, { role: { role: "Admin", company: false } });
        await tx.client.query(
          `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
           VALUES ($1, 'person', $2, 40, $3)`,
          [siteId, who, new Date().toISOString().slice(0, 10)],
        );
      });
    await assert.rejects(rate(bot), /labour_rate_person_invalid/);
    await rate(tech);
  });
});
