import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  MachineFeedView,
  MachineHeartbeatReceipt,
  MachineMapping,
  MachineReceipts,
} from "@hum/session";
import type { Pool } from "pg";
import { fixedReadingMessage } from "../../src/fixed-reading-proof.ts";
import { createFixedReadings } from "../../src/fixed-readings.ts";
import { callHeaders, type SyncHarness } from "../sync-harness.ts";

/**
 * Machine feeds (#1735) at an invented mill: one in each state, a signal of each
 * meaning, and an accepted, a late, a held and a rejected event, one of them sent again,
 * and one from before the feed was on, which is no evidence. The feed also promises a
 * heartbeat, sent one of each kind, says it lost a minute, and that it sent the rest (#1737).
 * Also signs a fixed reading and checks that restore retains its receipt.
 */
export async function seedMachines(h: SyncHarness) {
  const site = (await h.createSite("Gantry Mill", [])).id;
  const admin = h.bearer((await h.signIn(h.admin)).token);
  async function ask<T>(
    headers: Record<string, string>,
    path: string,
    body: unknown,
    method = "POST",
  ): Promise<T> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(headers),
      body: JSON.stringify(body),
    });
    const text = await res.text();
    assert.ok(res.ok, `${path}: ${text}`);
    return JSON.parse(text) as T;
  }
  const change = <T>(run: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, run);
  const asset_id = await change(async (tx) => {
    const { id } = await createRecord(tx, "location", {
      site_id: site,
      name: "Gantry bay",
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Gantry motor",
        location_id: id,
      })
    ).id;
  });
  const { agent, key } = await ask<{
    agent: { id: string };
    key: { key: string };
  }>(admin, "/api/agents", {
    kind: "integration",
    name: "Gantry bridge",
    acts_for_id: null,
    sites: [{ site_id: site, roles: ["Technician"] }],
    company_role: null,
  });
  const gateway = { authorization: `Bearer ${key.key}` };

  const base = `/api/sites/${site}/machine-feeds`;
  const plain = { asset_id, measures: null, unit: null, words: [] };
  const signals: Record<string, MachineMapping> = {
    run: {
      ...plain,
      meaning: "state",
      words: [{ value: "1", means: "running" }],
    },
    alarm: {
      ...plain,
      meaning: "fault",
      words: [{ value: "E12", text: "Air pressure low" }],
    },
    hours: { ...plain, meaning: "hours", unit: "hr" },
    starts: { ...plain, meaning: "cycles", unit: "starts" },
    temp: {
      ...plain,
      meaning: "condition",
      measures: "Bearing temperature",
      unit: "°C",
    },
  };
  const add = (name: string) =>
    ask<MachineFeedView>(admin, base, {
      id: randomUUID(),
      name,
      sender_id: agent.id,
    });
  const seen = ({ version, signals }: MachineFeedView) => ({
    version,
    signals: signals.map(({ id, mapping }) => ({ id, mapping })),
  });
  async function turnedOn(name: string, named: string[]) {
    let feed = await add(name);
    for (const signal of named)
      feed = await ask(admin, `${base}/${feed.id}/signals`, {
        id: randomUUID(),
        name: signal,
        ...signals[signal],
      });
    return ask<MachineFeedView>(
      admin,
      `${base}/${feed.id}/turn-on`,
      seen(feed),
    );
  }

  await add("Being tested");
  const off = await turnedOn("Turned off", ["run"]);
  await ask(admin, `${base}/${off.id}/turn-off`, seen(off));
  const before = await turnedOn("Restored before", ["run"]);
  await change((tx) =>
    updateRecord(tx, "machine_feed", before.id, {
      state: "restored",
      state_by: null,
    }),
  );
  const on = await turnedOn("Line gateway", Object.keys(signals));
  const earlier = new Date().toISOString();
  await setTimeout(5);
  const observed_at = new Date().toISOString();
  const temp = { signal: "temp", observed_at, unit: "°C", quality: "good" };
  const good = { ...temp, event_id: "g-1", value: 71.5 };
  const send = (path: string, events: unknown[]) =>
    ask<MachineReceipts>(
      gateway,
      `/api/sites/${site}/machine-events/${on.id}${path}`,
      { events },
    );
  const { receipts } = await send("", [
    good,
    { ...temp, event_id: "g-2", value: 70, quality: "uncertain" },
    { ...temp, event_id: "g-3", value: 160, unit: "°F" },
    good,
  ]);
  assert.deepEqual(
    receipts.map(({ result, repeated }) => [result, repeated]),
    [
      ["accepted", false],
      ["held", false],
      ["rejected", false],
      ["accepted", true],
    ],
  );
  const late = await send("", [
    { ...good, event_id: "g-0", value: 69, observed_at: earlier },
  ]);
  assert.equal(late.receipts[0]?.evidence, "late");
  const old = await send("", [
    {
      ...good,
      event_id: "g-before",
      observed_at: new Date(Date.now() - 3_600_000).toISOString(),
    },
  ]);
  assert.equal(old.receipts[0]?.evidence, "not_eligible");
  await send("/test", [good]);

  const beats = (body: { sent_at: string; periods?: unknown[] }) =>
    ask<MachineHeartbeatReceipt>(
      gateway,
      `/api/sites/${site}/machine-events/${on.id}/heartbeat`,
      body,
    );
  const beatAt = async (ago: number) =>
    (await beats({ sent_at: new Date(Date.now() - ago).toISOString() }))
      .heartbeat;
  assert.equal(await beatAt(0), "not_expected");
  const { version } = await ask<MachineFeedView>(
    admin,
    `${base}/${on.id}/heartbeat`,
    { version: on.version, heartbeat_seconds: 60 },
    "PUT",
  );
  assert.equal(version, on.version + 1);
  assert.equal(await beatAt(120_000), "late");
  assert.equal(await beatAt(-600_000), "ahead");
  await setTimeout(5);
  const now = Date.now();
  const beat = await beats({
    sent_at: new Date(now).toISOString(),
    periods: [
      {
        period_id: "lost-1",
        from: new Date(now - 60_000).toISOString(),
        until: new Date(now).toISOString(),
        says: "lost",
      },
      {
        period_id: "sent-1",
        from: earlier,
        until: new Date(now).toISOString(),
        says: "sent",
      },
    ],
  });
  assert.equal(beat.heartbeat, "counted");
  assert.deepEqual(
    beat.periods.map(({ result }) => result),
    ["saved", "saved"],
  );

  const meter = await change((tx) =>
    createRecord(tx, "meter", {
      site_id: site,
      asset_id,
      name: "Gantry runtime",
      kind: "hours",
      unit: "hr",
    }),
  );
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const fixed = createFixedReadings({ pool: h.appPool });
  const input = {
    agent_id: agent.id,
    meter_id: meter.id,
    source_revision: "gantry-counter/1",
    mapping_revision: "runtime-hours/1",
    public_key: publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64url"),
    minimum: 0,
    maximum: 1000,
  };
  const approval = await fixed.approve(h.admin, site, input);
  assert.ok("key" in approval);
  const event = { eventId: randomUUID(), value: 42, recordedAt: observed_at };
  const message = fixedReadingMessage(
    {
      approvalId: approval.approval_id,
      siteId: site,
      agentId: agent.id,
      keyId: approval.key.id,
      meterId: meter.id,
      sourceRevision: input.source_revision,
      mappingRevision: input.mapping_revision,
      minimum: input.minimum,
      maximum: input.maximum,
    },
    event,
  );
  const saved = await fixed.record(
    { agentId: agent.id, keyId: approval.key.id, fixedReadingOnly: true },
    site,
    meter.id,
    {
      approval_id: approval.approval_id,
      event_id: event.eventId,
      value: event.value,
      recorded_at: event.recordedAt,
      signature: sign(null, message, privateKey).toString("base64url"),
    },
    event.eventId,
  );
  assert.ok("written" in saved);
  const eventAt = (pool: Pool) =>
    pool.query("SELECT * FROM fixed_reading_event WHERE event_id = $1", [
      event.eventId,
    ]);
  const receipt = (await eventAt(h.appPool)).rows;
  assert.equal(receipt.length, 1);

  return {
    keys: [key.key, approval.key.key],
    async verifyFixedReading(pool: Pool) {
      assert.deepEqual((await eventAt(pool)).rows, receipt);
      const held = await pool.query(
        `SELECT v.revoked_at IS NOT NULL AS approval_revoked, v.revoked_by AS approver,
                k.revoked_at IS NOT NULL AS key_revoked
         FROM fixed_reading_approval v JOIN agent_key k ON k.id = v.key_id WHERE v.id = $1`,
        [approval.approval_id],
      );
      assert.deepEqual(held.rows, [
        { approval_revoked: true, approver: h.admin, key_revoked: true },
      ]);
      const reading = await pool.query(
        "SELECT value FROM meter_reading WHERE id = $1",
        [saved.written.reading.id],
      );
      assert.deepEqual(reading.rows, [{ value: event.value }]);
    },
  };
}
