import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  MachineFeedView,
  MachineHeartbeatReceipt,
  MachineMapping,
  MachineReceipts,
} from "@hum/session";
import { callHeaders, type SyncHarness } from "../sync-harness.ts";

/**
 * Machine feeds (#1735) at an invented mill: one in each state, a signal of each
 * meaning, and an accepted, a late, a held and a rejected event, one of them sent again.
 * The feed also promises a heartbeat, sent one, says it lost a minute, and that it sent the rest (#1737).
 * Returns the gateway's key, which no package may hold.
 */
export async function seedMachines(h: SyncHarness): Promise<string[]> {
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
  assert.equal(late.receipts[0]?.result, "accepted");
  await send("/test", [good]);

  const { version } = await ask<MachineFeedView>(
    admin,
    `${base}/${on.id}/heartbeat`,
    { version: on.version, heartbeat_seconds: 60 },
    "PUT",
  );
  assert.equal(version, on.version + 1);
  const now = Date.now();
  const beat = await ask<MachineHeartbeatReceipt>(
    gateway,
    `/api/sites/${site}/machine-events/${on.id}/heartbeat`,
    {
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
    },
  );
  assert.deepEqual(
    beat.periods.map(({ result }) => result),
    ["saved", "saved"],
  );
  return [key.key];
}
