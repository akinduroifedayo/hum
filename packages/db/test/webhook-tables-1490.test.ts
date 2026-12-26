import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/index.ts";
import { freshDatabase } from "../src/testing.ts";

const ACTOR = "system:test";

describe("webhook tables", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org = "";
  let site = "";
  let elsewhere = "";

  const write = <T extends RecordFields>(
    table: string,
    fields: Record<string, unknown>,
  ) => withActor(pool, ACTOR, (tx) => createRecord<T>(tx, table, fields));
  const change = (table: string, id: string, fields: Record<string, unknown>) =>
    withActor(pool, ACTOR, (tx) => updateRecord(tx, table, id, fields));
  const remove = (table: string, id: string, fields = {}) =>
    withActor(pool, ACTOR, (tx) => removeRecord(tx, table, id, fields));

  async function account(kind: string, organisation = org): Promise<string> {
    const { id } = await write("person", {
      organisation_id: organisation,
      name: "Line Watch",
    });
    await write("agent", { id, organisation_id: organisation, kind });
    return id;
  }
  async function webhook(fields: Record<string, unknown> = {}) {
    const id = randomUUID();
    return write("webhook", {
      id,
      site_id: site,
      name: "Line board",
      address: `https://hooks.example.test/${randomUUID()}`,
      address_host: "hooks.example.test",
      address_needs: "nothing",
      account_id: fields.account_id ?? (await account("integration")),
      last_intent: id,
      ...fields,
    });
  }
  const secret = (webhookId: string, fields: Record<string, unknown> = {}) =>
    write("webhook_secret", {
      site_id: site,
      webhook_id: webhookId,
      secret_ciphertext: `sealed-${randomUUID()}`,
      ...fields,
    });

  before(async () => {
    ({ pool, close } = await freshDatabase());
    ({ id: org } = await write<Organisation>("organisation", {
      name: "Example Foods Ltd",
    }));
    const at = (code: string, organisation: string) =>
      write<Site>("site", {
        organisation_id: organisation,
        name: `Plant ${code}`,
        code,
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
    ({ id: site } = await at("QX1", org));
    ({ id: elsewhere } = await at("QX2", org));
  });
  after(() => close());

  it("keeps an address, its host and a secret out of the audit trail", async () => {
    const hook = await webhook();
    const sealed = await secret(hook.id);
    const [entry] = await readAuditTrail(pool, "webhook", hook.id);
    assert.equal(entry?.after_value.address, "[redacted]");
    // A host's label can be the token.
    assert.equal(entry?.after_value.address_host, "[redacted]");
    const [kept] = await readAuditTrail(pool, "webhook_secret", sealed.id);
    assert.equal(kept?.after_value.secret_ciphertext, "[redacted]");
  });

  it("holds one current secret for a webhook, cleared as it is removed and never changed", async () => {
    const hook = await webhook();
    const first = await secret(hook.id);
    await assert.rejects(secret(hook.id), /webhook_secret_current/);
    await assert.rejects(
      change("webhook_secret", first.id, { secret_ciphertext: "other" }),
      /webhook_secret_fixed/,
    );
    await assert.rejects(
      remove("webhook_secret", first.id),
      /webhook_secret_cleared/,
    );
    const until = new Date();
    await change("webhook_secret", first.id, { works_until: until });
    await assert.rejects(
      change("webhook_secret", first.id, { works_until: null }),
      /webhook_secret_fixed/,
    );
    const second = await secret(hook.id);
    await remove("webhook_secret", first.id, { secret_ciphertext: null });
    await assert.rejects(
      remove("webhook", hook.id),
      /webhook_secret_still_works/,
    );
    await remove("webhook_secret", second.id, { secret_ciphertext: null });
    await remove("webhook", hook.id);
    await assert.rejects(secret(hook.id), /webhook_removed/);
    await assert.rejects(
      change("webhook", hook.id, { name: "Again" }),
      /webhook_removed/,
    );
  });

  it("keeps a webhook and its secrets at one site", async () => {
    const hook = await webhook();
    await assert.rejects(
      change("webhook", hook.id, { site_id: elsewhere }),
      /webhook_fixed/,
    );
    await assert.rejects(
      secret(hook.id, { site_id: elsewhere }),
      /webhook_secret_webhook|webhook_removed/,
    );
  });

  it("takes only known reasons and needs, with the reason and the time together", async () => {
    for (const fields of [
      { off_reason: "restore" },
      { off_since: new Date() },
      { off_reason: "tired", off_since: new Date() },
      { address_needs: "luck" },
      { name: " " },
    ])
      await assert.rejects(webhook(fields), JSON.stringify(fields));
    await webhook({ off_reason: "restore", off_since: new Date() });
  });

  it("goes without an address only while off since a restore, or removed", async () => {
    const none = { address: null, address_host: null };
    const off = (off_reason: string) => ({ off_reason, off_since: new Date() });
    for (const fields of [
      none,
      { ...none, ...off("paused") },
      { ...none, ...off("failures") },
      { ...off("restore"), address: null },
      { ...off("restore"), address_host: null },
    ])
      await assert.rejects(webhook(fields), /webhook_address/);
    const on = await webhook();
    await assert.rejects(change("webhook", on.id, none), /webhook_address/);

    const restored = await webhook({ ...none, ...off("restore") });
    for (const off_reason of [null, "paused", "failures"])
      await assert.rejects(
        change("webhook", restored.id, {
          off_reason,
          off_since: off_reason && new Date(),
        }),
        /webhook_address/,
      );
    await change("webhook", restored.id, {
      address: "https://hooks.example.test/again",
      address_host: "hooks.example.test",
    });
    await change("webhook", restored.id, { off_reason: null, off_since: null });

    const gone = await webhook({ ...none, ...off("restore") });
    await remove("webhook", gone.id);
  });

  it("uses an intent once", async () => {
    const hook = await webhook();
    await assert.rejects(webhook({ last_intent: hook.id }), /webhook_intent/);
  });

  it("holds one private setting for a site, from three values", async () => {
    const setting = (value: string) =>
      write("site_webhook_setting", {
        site_id: site,
        private_addresses: value,
        last_intent: randomUUID(),
      });
    await assert.rejects(setting("any"));
    await setting("https");
    await assert.rejects(setting("http"), /site_webhook_setting_once/);
  });

  it("runs only as an outside account of the organisation that acts for nobody", async () => {
    const { id: staff } = await write("person", {
      organisation_id: org,
      name: "Priya Natarajan",
    });
    await write("login", {
      organisation_id: org,
      person_id: staff,
      email: "priya@example.test",
    });
    const { id: helper } = await write("person", {
      organisation_id: org,
      name: "Helper",
    });
    await write("agent", {
      id: helper,
      organisation_id: org,
      acts_for_id: staff,
    });
    for (const account_id of [staff, helper, randomUUID()])
      await assert.rejects(webhook({ account_id }), /webhook_account_invalid/);
  });

  it("gives a dedicated account to one webhook, and refuses it a login, a key, a grant and a person to act for", async () => {
    const own = await account("webhook");
    const hook = await webhook({ account_id: own });
    await assert.rejects(webhook({ account_id: own }), /webhook_account_taken/);
    const shared = await account("agent");
    await webhook({ account_id: shared });
    await webhook({ account_id: shared });

    await assert.rejects(
      write("login", {
        organisation_id: org,
        person_id: own,
        email: "line-board@example.test",
      }),
      /agent_has_no_login/,
    );
    await assert.rejects(
      write("agent_key", {
        organisation_id: org,
        agent_id: own,
        key_hash: "0".repeat(64),
        last_four: "abcd",
      }),
      /webhook_account_refused/,
    );
    await assert.rejects(
      write("agent_grant", {
        site_id: site,
        agent_id: own,
        action: "editWorkOrders",
      }),
      /webhook_account_refused/,
    );
    const { id: staff } = await write("person", {
      organisation_id: org,
      name: "Dana Whitfield",
    });
    await write("login", {
      organisation_id: org,
      person_id: staff,
      email: "dana@example.test",
    });
    const { id: helper } = await write("person", {
      organisation_id: org,
      name: "Helper",
    });
    await assert.rejects(
      write("agent", {
        id: helper,
        organisation_id: org,
        kind: "webhook",
        acts_for_id: staff,
      }),
      /agent_webhook_alone/,
    );
    await assert.rejects(
      withActor(pool, own, (tx) =>
        updateRecord(tx, "webhook", hook.id, { name: "Mine" }),
      ),
      /audit_entry_source_check/,
    );
  });
});
