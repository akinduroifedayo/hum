import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  MachineEventPage,
  MachineFeedView,
  MachineMapping,
  MachineReceipts,
  MachineSent,
} from "@hum/session";
import { callHeaders, startSyncHarness } from "./sync-harness.ts";

/** One plant with two motors and one gateway, for tests of machine feeds (#1737). Invented data. */

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

type Headers = Record<string, string>;
export type Event = Partial<MachineSent> & { event_id: string };
export const iso = (at: number) => new Date(at).toISOString();
/** Lets the database's clock move on between two steps. */
export const pause = () => new Promise((done) => setTimeout(done, 15));

export const event = (
  id: string,
  happened: number,
  over: Partial<MachineSent> = {},
): Event => ({
  event_id: id,
  signal: "temp",
  observed_at: iso(happened),
  value: 71.5,
  unit: "°C",
  quality: "good",
  ...over,
});

export type Plant = Awaited<ReturnType<typeof startPlant>>;
export async function startPlant(
  options: Pick<
    NonNullable<Parameters<typeof startSyncHarness>[0]>,
    "migrationDirectory"
  > = {},
) {
  /** `at` stops the server's clock there. */
  const clock: { ahead: number; at: number | null } = { ahead: 0, at: null };
  const now = () => clock.at ?? Date.now() + clock.ahead;
  const h = await startSyncHarness({ now, ...options });
  const ada = h.bearer((await h.signIn(h.admin)).token);
  const home: string = (await h.pool.query("SELECT id FROM site")).rows[0].id;
  const asAda = <T>(run: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, run);

  async function ask<T = unknown>(
    who: Headers,
    method: string,
    path: string,
    body?: unknown,
    base?: string,
  ): Promise<{ status: number; body: T }> {
    const init = {
      method,
      headers: callHeaders(who),
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    };
    const res = base
      ? await fetch(`${base}${path}`, init)
      : await h.app.request(`http://hum.test${path}`, init);
    return { status: res.status, body: (await res.json()) as T };
  }
  async function ok<T>(method: string, path: string, body?: unknown) {
    const answer = await ask<T>(ada, method, path, body);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return answer.body;
  }
  const machine = (code: string, name: string) =>
    asAda(async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: home,
        name: `Bay ${code}`,
      });
      return (
        await createRecord(tx, "asset", {
          site_id: home,
          name,
          code,
          location_id: place.id,
        })
      ).id;
    });
  const motor = await machine("M-304", "Drive Motor");
  const spare = await machine("M-305", "Spare Motor");

  /** An integration of its own for each feed, as each key may only call so often. */
  async function sender(name: string) {
    const made = await ask<{ agent: { id: string }; key: { key: string } }>(
      ada,
      "POST",
      "/api/agents",
      {
        kind: "integration",
        name,
        acts_for_id: null,
        sites: [{ site_id: home, roles: ["Technician"] }],
        company_role: null,
      },
    );
    assert.equal(made.status, 201);
    return {
      id: made.body.agent.id,
      headers: { authorization: `Bearer ${made.body.key.key}` },
    };
  }
  const gateways = new Map<string, Headers>();
  const gateway = (feed: string) => gateways.get(feed) ?? {};

  const at = (rest = "") => `/api/sites/${home}/machine-feeds${rest}`;
  const to = (feed: string, rest = "") =>
    `/api/sites/${home}/machine-events/${feed}${rest}`;
  const temperature = (over: Partial<MachineMapping> = {}): MachineMapping => ({
    asset_id: motor,
    meaning: "condition",
    measures: "Bearing temperature",
    unit: "°C",
    words: [],
    ...over,
  });
  const turn = (feed: MachineFeedView, way: "on" | "off") =>
    ok<MachineFeedView>("POST", at(`/${feed.id}/turn-${way}`), {
      version: feed.version,
      signals: feed.signals.map(({ id, mapping }) => ({ id, mapping })),
    });
  const addSignal = (feed: string, name: string, asset_id = motor) =>
    ok<MachineFeedView>("POST", at(`/${feed}/signals`), {
      id: randomUUID(),
      name,
      ...temperature({ asset_id }),
    });
  let feeds = 0;
  async function newFeed(
    names: string[] = ["temp"],
    asset = motor,
  ): Promise<MachineFeedView> {
    const from = await sender(`Line ${++feeds} bridge`);
    let feed = await ok<MachineFeedView>("POST", at(), {
      id: randomUUID(),
      name: `Line ${feeds} gateway`,
      sender_id: from.id,
    });
    gateways.set(feed.id, from.headers);
    for (const name of names) feed = await addSignal(feed.id, name, asset);
    return feed;
  }
  /** A feed turned on, with each of these signals reading one machine in °C. */
  async function feedOn(names?: string[], asset?: string) {
    const feed = await turn(await newFeed(names, asset), "on");
    await pause();
    return feed;
  }
  /** Changes the first signal, which then waits for an Admin to turn it on. */
  const edit = (feed: MachineFeedView, over: Partial<MachineMapping>) =>
    ok<MachineFeedView>(
      "PUT",
      at(`/${feed.id}/signals/${feed.signals[0]?.id}`),
      { mapping: feed.signals[0]?.mapping, ...temperature(over) },
    );
  /** What the first signal means changes partway. Answers a moment in each part. */
  async function changed(over: Partial<MachineMapping>, asset?: string) {
    const before = await feedOn(["temp"], asset);
    const first = now();
    await pause();
    const waiting = await edit(before, over);
    await pause();
    const between = now();
    await pause();
    const feed = await turn(waiting, "on");
    await pause();
    return { feed, first, between, second: now() };
  }
  async function send(feed: string, events: Event[], rest = "", base?: string) {
    const { status, body } = await ask<MachineReceipts>(
      gateway(feed),
      "POST",
      to(feed, rest),
      { events },
      base,
    );
    assert.equal(status, 200, JSON.stringify(body));
    return body.receipts;
  }
  const retire = (id: string) =>
    asAda((tx) => updateRecord(tx, "asset", id, { state: "retired" }));
  const listed = async (feed: string, query = "") =>
    (await ok<MachineEventPage>("GET", at(`/${feed}/events${query}`))).events;

  /**
   * Lets `ms` pass for a feed and for PostgreSQL, whose own clock a test can't
   * move: everything that happened did so that much earlier.
   */
  const pass = (ms: number) =>
    withActor(h.pool, h.admin, async ({ client }) => {
      await client.query("SET LOCAL session_replication_role = replica");
      const by = [`${ms} milliseconds`];
      await client.query(
        "UPDATE audit_entry SET created_at = created_at - $1::interval",
        by,
      );
      await client.query(
        "UPDATE machine_heartbeat SET from_at = from_at - $1::interval, until_at = until_at - $1::interval",
        by,
      );
      await client.query(
        "UPDATE machine_heartbeat_sent SET sent_at = sent_at - $1::interval, received_at = received_at - $1::interval",
        by,
      );
    });

  return {
    h,
    pass,
    ada,
    home,
    clock,
    now,
    machine,
    motor,
    spare,
    gateway,
    at,
    to,
    ask,
    ok,
    asAda,
    turn,
    newFeed,
    addSignal,
    feedOn,
    edit,
    changed,
    send,
    retire,
    listed,
  };
}
