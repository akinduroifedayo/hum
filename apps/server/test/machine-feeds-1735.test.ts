import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, migrationFiles, updateRecord, withActor } from "@hum/db";
import type {
  AssetMachineSignals,
  MachineEventPage,
  MachineFeedView,
  MachineMapping,
  MachineReceipts,
  MachineSent,
  MachineTestView,
  Role,
} from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, readArchive, server } from "./restore-fixture.ts";
import { startServer } from "./server-process.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Machine feeds (#1735) through the app on PostgreSQL: who may set one up, what
// a gateway's key can send, and what is kept. Invented data: Example Foods Ltd.

type Headers = Record<string, string>;
type Sender = { id: string; keyId: string; headers: Headers };
type Event = Partial<MachineSent> & { event_id: string };

/**
 * When the sample events happened: after every feed here is turned on, since an
 * event is read with the mapping in force then (#1737), and within the 5
 * minutes a gateway's clock may run ahead.
 */
const HAPPENED = Date.now() + 4 * 60_000;
const happened = (seconds = 0) =>
  new Date(HAPPENED + seconds * 1000).toISOString();

describe("machine feeds", () => {
  let h: SyncHarness;
  let home: string;
  let east: string;
  let ada: Headers;
  let packer: string;
  let motor: string;
  let eastMotor: string;
  let bridge: Sender;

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
    assert.equal(res.headers.get("cache-control"), "no-store", path);
    return { status: res.status, body: (await res.json()) as T };
  }
  async function ok<T>(
    method: string,
    path: string,
    body?: unknown,
    who = ada,
  ): Promise<T> {
    const answer = await ask<T>(who, method, path, body);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return answer.body;
  }

  const asAda = <T>(run: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, run);
  const signedIn = async (person: string) =>
    h.bearer((await h.signIn(person)).token);
  async function personWith(name: string, site: string, roles: Role[]) {
    const id = await h.person(name);
    await asAda((tx) =>
      createRecord(tx, "site_member", { site_id: site, person_id: id, roles }),
    );
    return id;
  }

  async function sender(
    name: string,
    over: { kind?: string; site?: string; roles?: Role[] } = {},
  ): Promise<Sender> {
    const res = await h.app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: callHeaders(ada),
      body: JSON.stringify({
        kind: over.kind ?? "integration",
        name,
        acts_for_id: null,
        sites: [
          { site_id: over.site ?? home, roles: over.roles ?? ["Technician"] },
        ],
        company_role: null,
      }),
    });
    const text = await res.text();
    assert.equal(res.status, 201, text);
    const { agent, key } = JSON.parse(text);
    return {
      id: agent.id,
      keyId: agent.keys[0].id,
      headers: { authorization: `Bearer ${key.key}` },
    };
  }

  const at = (rest = "", site = home) =>
    `/api/sites/${site}/machine-feeds${rest}`;
  const to = (feed: string, site = home) =>
    `/api/sites/${site}/machine-events/${feed}`;
  const assetSignals = (asset: string) =>
    `/api/sites/${home}/assets/${asset}/machine-signals`;

  const temperature = (over: Partial<MachineMapping> = {}): MachineMapping => ({
    asset_id: motor,
    meaning: "condition",
    measures: "Bearing temperature",
    unit: "°C",
    words: [],
    ...over,
  });
  const running = (): MachineMapping => ({
    asset_id: packer,
    meaning: "state",
    measures: null,
    unit: null,
    words: [
      { value: "1", means: "running" },
      { value: "0", means: "stopped" },
    ],
  });

  let feeds = 0;
  async function feedWith(
    from: Sender,
    signals: Record<string, MachineMapping> = { "m304.temp": temperature() },
    site = home,
  ): Promise<MachineFeedView> {
    let feed = await ok<MachineFeedView>("POST", at("", site), {
      id: randomUUID(),
      name: `Line ${++feeds} gateway`,
      sender_id: from.id,
    });
    for (const [name, mapping] of Object.entries(signals))
      feed = await ok("POST", at(`/${feed.id}/signals`, site), {
        id: randomUUID(),
        name,
        ...mapping,
      });
    return feed;
  }
  const seen = (feed: MachineFeedView) => ({
    version: feed.version,
    signals: feed.signals.map(({ id, mapping }) => ({ id, mapping })),
  });
  const turnOn = (feed: MachineFeedView, site = home) =>
    ok<MachineFeedView>("POST", at(`/${feed.id}/turn-on`, site), seen(feed));
  const turnOff = (feed: MachineFeedView, who = ada) =>
    ok<MachineFeedView>("POST", at(`/${feed.id}/turn-off`), seen(feed), who);

  const event = (id: string, over: Partial<MachineSent> = {}): Event => ({
    event_id: id,
    signal: "m304.temp",
    observed_at: happened(),
    value: 71.5,
    unit: "°C",
    quality: "good",
    ...over,
  });
  const send = (from: Sender, feed: string, events: Event[], site = home) =>
    ask<MachineReceipts & { error?: string }>(
      from.headers,
      "POST",
      to(feed, site),
      {
        events,
      },
    );
  async function sent(from: Sender, feed: string, one: Event) {
    const { status, body } = await send(from, feed, [one]);
    assert.equal(status, 200, JSON.stringify(body));
    const [receipt] = body.receipts;
    assert.ok(receipt);
    return receipt;
  }
  const saved = (feed: string) =>
    count(
      h.pool,
      `SELECT count(*) AS n FROM machine_event WHERE feed_id = '${feed}'`,
    );

  /** Everything a machine could wrongly change, as the database holds it. */
  async function consequences() {
    const { rows } = await h.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name NOT LIKE 'machine\\_%'
         AND table_name NOT IN ('agent_key', 'auth_session', 'audit_entry', 'sync_transaction')
       ORDER BY table_name`,
    );
    const found: Record<string, unknown> = {};
    for (const { table_name: name } of rows)
      found[name] = (
        await h.pool.query(
          `SELECT count(*) AS n, md5(coalesce(string_agg(md5(t::text), '' ORDER BY t::text), '')) AS all
           FROM "${name}" t`,
        )
      ).rows[0];
    return found;
  }

  before(async () => {
    h = await startSyncHarness();
    ada = await signedIn(h.admin);
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    east = (await h.createSite("East Plant", [])).id;
    const machine = (site_id: string, code: string, name: string) =>
      asAda(async (tx) => {
        const place = await createRecord(tx, "location", {
          site_id,
          name: `Bay ${code}`,
        });
        return (
          await createRecord(tx, "asset", {
            site_id,
            name,
            code,
            location_id: place.id,
          })
        ).id;
      });
    packer = await machine(home, "CP-04", "Case Packer");
    motor = await machine(home, "M-304", "Drive Motor");
    eastMotor = await machine(east, "M-9", "East Motor");
    bridge = await sender("Meter Bridge");
  });
  after(() => h?.close());

  it("lets only an Admin of the site set one up or read one", async () => {
    const feed = await feedWith(bridge);
    const signal = feed.signals[0];
    assert.ok(signal);
    const calls = (site: string): [string, string, unknown?][] => [
      ["GET", at("", site)],
      ["GET", at("/senders", site)],
      [
        "POST",
        at("", site),
        { id: randomUUID(), name: "New", sender_id: bridge.id },
      ],
      ["GET", at(`/${feed.id}`, site)],
      [
        "PUT",
        at(`/${feed.id}`, site),
        { version: feed.version, name: "Other" },
      ],
      [
        "POST",
        at(`/${feed.id}/signals`, site),
        { id: randomUUID(), name: "x", ...temperature() },
      ],
      [
        "PUT",
        at(`/${feed.id}/signals/${signal.id}`, site),
        { mapping: 1, ...temperature({ unit: "°F" }) },
      ],
      ["POST", at(`/${feed.id}/turn-on`, site), seen(feed)],
      ["POST", at(`/${feed.id}/turn-off`, site), seen(feed)],
      [
        "PUT",
        at(`/${feed.id}/heartbeat`, site),
        { version: feed.version, heartbeat_seconds: 60 },
      ],
      ["GET", at(`/${feed.id}/coverage`, site)],
      ["GET", at(`/${feed.id}/events`, site)],
      ["GET", at(`/${feed.id}/events/${randomUUID()}`, site)],
      ["GET", at(`/${feed.id}/tests`, site)],
      ["POST", at(`/${feed.id}/tests`, site), event("t")],
      ["DELETE", at(`/${feed.id}/signals/${signal.id}?mapping=1`, site)],
      ["DELETE", at(`/${feed.id}?version=${feed.version}`, site)],
    ];
    const refused: [string, Headers, number, string][] = [];
    for (const role of ["Viewer", "Technician", "Planner", "Manager"] as const)
      refused.push([
        role,
        await signedIn(await personWith(`Pat ${role}`, home, [role])),
        403,
        "role_refused",
      ]);
    refused.push([
      "an Admin of another site",
      await signedIn(await personWith("Eli East", east, ["Admin"])),
      404,
      "not_found",
    ]);
    refused.push(["the gateway", bridge.headers, 403, "person_only"]);
    refused.push(["nobody", {}, 401, "signed_out"]);
    const before = await count(h.pool, "SELECT count(*) AS n FROM audit_entry");
    for (const [who, headers, status, code] of refused)
      for (const [method, path, body] of calls(home)) {
        const answer = await ask<{ error: string }>(
          headers,
          method,
          path,
          body,
        );
        assert.deepEqual(
          [answer.status, answer.body.error],
          [status, code],
          `${method} ${path} as ${who}`,
        );
      }
    // An Admin of both, naming the other site's: every ID is looked up at the site in the path.
    for (const [method, path, body] of calls(east)) {
      if (/machine-feeds(\/senders)?$/.test(path)) continue;
      const answer = await ask<{ error: string }>(ada, method, path, body);
      assert.deepEqual(
        [answer.status, answer.body.error],
        [404, "not_found"],
        `${method} ${path}`,
      );
    }
    assert.equal(
      await count(h.pool, "SELECT count(*) AS n FROM audit_entry"),
      before,
      "nothing changed",
    );
  });

  it("keeps a feed, its key, its machine and its events at one site", async () => {
    const both = await sender("Two Site Bridge");
    await asAda((tx) =>
      createRecord(tx, "site_member", {
        site_id: east,
        person_id: both.id,
        roles: ["Technician"],
      }),
    );
    const here = await turnOn(await feedWith(both));
    const there = await turnOn(
      await feedWith(
        both,
        { "m9.temp": temperature({ asset_id: eastMotor }) },
        east,
      ),
      east,
    );

    const mixed = await ask<{ error: string }>(
      ada,
      "POST",
      at(`/${here.id}/signals`),
      {
        id: randomUUID(),
        name: "m9.temp",
        ...temperature({ asset_id: eastMotor }),
      },
    );
    assert.deepEqual(
      [mixed.status, mixed.body],
      [400, { error: "invalid", field: "asset", problem: "unknown" }],
    );
    const onlyEast = await sender("East Bridge", { site: east });
    assert.equal(
      (
        await ask<{ error: string }>(ada, "POST", at(), {
          id: randomUUID(),
          name: "Someone else's",
          sender_id: onlyEast.id,
        })
      ).body.error,
      "sender_unavailable",
    );

    for (const [name, from, feed, site] of [
      ["another site's path", both, here.id, east],
      ["its feed at this path", both, there.id, home],
      ["another integration's feed", bridge, here.id, home],
      ["a key with no role here", onlyEast, here.id, home],
      ["a feed nobody made", both, randomUUID(), home],
    ] as const) {
      const answer = await send(from, feed, [event("guess-1")], site);
      assert.deepEqual(
        [answer.status, answer.body.error],
        [404, "not_found"],
        name,
      );
    }
    // The other site's signal name means nothing here.
    assert.equal(
      (await sent(both, here.id, event("cross", { signal: "m9.temp" }))).reason,
      "unknown_signal",
    );

    const receipt = await sent(both, here.id, event("e-1"));
    assert.equal(receipt.result, "accepted");
    const { events } = await ok<MachineEventPage>(
      "GET",
      at(`/${here.id}/events`),
    );
    const mine = events.find((e) => e.event_id === "e-1");
    assert.ok(mine);
    assert.equal(
      (await ask(ada, "GET", at(`/${there.id}/events/${mine.id}`, east)))
        .status,
      404,
    );
    await assert.rejects(
      asAda((tx) =>
        createRecord(tx, "machine_signal", {
          site_id: home,
          feed_id: here.id,
          name: "forced",
          ...temperature({ asset_id: eastMotor }),
          words: "[]",
        }),
      ),
      /machine_signal_asset/,
      "the database refuses it too",
    );
  });

  it("saves nothing until an Admin turns the feed on", async () => {
    const feed = await feedWith(bridge);
    for (const _ of [1, 2]) {
      const answer = await send(bridge, feed.id, [event("early")]);
      assert.deepEqual([answer.status, answer.body.error], [403, "feed_off"]);
    }
    const on = await turnOn(feed);
    assert.equal(on.state, "on");
    assert.equal(on.state_by, "Ada Admin");
    assert.equal(await saved(feed.id), 0, "what came before stays out");
    assert.equal(
      (await sent(bridge, feed.id, event("early"))).result,
      "accepted",
    );

    const off = await turnOff(on);
    assert.equal(off.state, "off");
    assert.equal(
      (await send(bridge, feed.id, [event("later")])).body.error,
      "feed_off",
    );
    assert.equal(await saved(feed.id), 1);

    const { rows } = await h.pool.query<{
      actor: string;
      after: { state: string };
    }>(
      `SELECT created_by AS actor, after_value->>'state' AS state FROM audit_entry
       WHERE table_name = 'machine_feed' AND record_id = $1 ORDER BY id`,
      [feed.id],
    );
    assert.deepEqual(
      rows,
      ["testing", "on", "off"].map((state) => ({ actor: h.admin, state })),
      "each change of access is in the audit trail",
    );
  });

  it("turns on only what the Admin saw", async () => {
    const feed = await feedWith(bridge);
    const signal = feed.signals[0];
    assert.ok(signal);
    await ok("PUT", at(`/${feed.id}/signals/${signal.id}`), {
      mapping: 1,
      ...temperature({ unit: "°F" }),
    });
    const stale = await ask<{ error: string }>(
      ada,
      "POST",
      at(`/${feed.id}/turn-on`),
      seen(feed),
    );
    assert.deepEqual([stale.status, stale.body.error], [409, "changed"]);
    const empty = await feedWith(bridge, {});
    assert.equal(
      (
        await ask<{ error: string }>(
          ada,
          "POST",
          at(`/${empty.id}/turn-on`),
          seen(empty),
        )
      ).body.error,
      "no_signals",
    );
  });

  describe("a turn on or off made on an older look", () => {
    const asked = (
      who: Headers,
      feed: MachineFeedView,
      turn: "on" | "off",
      body: unknown = seen(feed),
    ) =>
      ask<MachineFeedView & { error?: string }>(
        who,
        "POST",
        at(`/${feed.id}/turn-${turn}`),
        body,
      );
    const second = async (name: string) =>
      signedIn(await personWith(name, home, ["Admin"]));
    /** The feed, its signals with their approvals, and their audit trail. */
    const kept = async (feed: MachineFeedView) =>
      (
        await h.pool.query(
          `SELECT to_jsonb(f) AS feed,
             (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM machine_signal s WHERE s.feed_id = f.id) AS signals,
             (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM audit_entry e
              WHERE e.record_id = f.id OR e.record_id IN (SELECT id FROM machine_signal WHERE feed_id = f.id)) AS trail
           FROM machine_feed f WHERE f.id = $1`,
          [feed.id],
        )
      ).rows[0];

    it("leaves a feed off that another Admin turned off, when the first turn on arrives again", async () => {
      const feed = await feedWith(bridge);
      const first = seen(feed);
      assert.equal((await asked(ada, feed, "on", first)).body.state, "on");
      const on = await ok<MachineFeedView>("GET", at(`/${feed.id}`));
      const ben = await second("Ben Second");
      assert.equal((await turnOff(on, ben)).state, "off");
      const before = await kept(feed);

      const again = await asked(ada, feed, "on", first);
      const now = await ok<MachineFeedView>("GET", at(`/${feed.id}`));
      const live = await send(bridge, feed.id, [event("after-off")]);
      assert.deepEqual(
        {
          again: [again.status, again.body.error],
          state: [now.state, now.state_by],
          live: [live.status, live.body.error],
          saved: await saved(feed.id),
        },
        {
          again: [409, "changed"],
          state: ["off", "Ben Second"],
          live: [403, "feed_off"],
          saved: 0,
        },
      );
      assert.deepEqual(await kept(feed), before, "nothing was written");
    });

    it("leaves a feed on that was turned off and on again, when the first turn off arrives again", async () => {
      const on = await turnOn(await feedWith(bridge));
      const off = await turnOff(on);
      await turnOn(off);
      const before = await kept(on);
      const again = await asked(ada, on, "off");
      assert.deepEqual([again.status, again.body.error], [409, "changed"]);
      assert.deepEqual(await kept(on), before, "nothing was written");
      assert.equal(
        (await sent(bridge, on.id, event("still-on"))).result,
        "accepted",
      );
    });

    it("turns off no feed whose signals another Admin changed since", async () => {
      const ben = await second("Ben Changes");
      const both = { "m304.temp": temperature(), "cp04.run": running() };
      const changes: [string, (feed: MachineFeedView) => Promise<unknown>][] = [
        [
          "the unit",
          ({ id, signals: [signal] }) =>
            ok(
              "PUT",
              at(`/${id}/signals/${signal?.id}`),
              { mapping: 1, ...temperature({ unit: "°F" }) },
              ben,
            ),
        ],
        [
          "a signal added",
          ({ id }) =>
            ok(
              "POST",
              at(`/${id}/signals`),
              { id: randomUUID(), name: "late", ...temperature() },
              ben,
            ),
        ],
        [
          "a signal removed",
          ({ id, signals: [signal] }) =>
            ok(
              "DELETE",
              at(`/${id}/signals/${signal?.id}?mapping=1`),
              undefined,
              ben,
            ),
        ],
      ];
      for (const [what, change] of changes) {
        const on = await turnOn(await feedWith(bridge, both));
        await change(on);
        const now = await ok<MachineFeedView>("GET", at(`/${on.id}`));
        assert.equal(now.version, on.version, `${what} leaves the version`);
        assert.notDeepEqual(seen(now), seen(on), what);
        const before = await kept(on);
        const late = await asked(ada, on, "off");
        assert.deepEqual(
          [late.status, late.body.error, (await kept(on)).feed.state],
          [409, "changed", "on"],
          what,
        );
        assert.deepEqual(await kept(on), before, `${what}: nothing written`);
        assert.equal((await turnOff(now)).state, "off", what);
      }
    });

    it("lets no signal change between a turn off's look and its write, in either order", async () => {
      const ben = await second("Ben In Between");
      /** How many wait for a lock, and for what they wait. */
      const waiting = async (): Promise<string[]> =>
        (
          await h.pool.query(
            `SELECT a.query FROM pg_stat_activity a
             WHERE a.datname = current_database() AND cardinality(pg_blocking_pids(a.pid)) > 0
             ORDER BY a.query_start`,
          )
        ).rows.map(({ query }) => query);
      const wait = async (n: number) => {
        for (let tries = 0; tries < 200; tries += 1) {
          const found = await waiting();
          if (found.length === n) return found;
          await new Promise((done) => setTimeout(done, 20));
        }
        throw new Error(`never ${n} waiting: ${await waiting()}`);
      };
      const signalAt = ({ id, signals: [signal] }: MachineFeedView) =>
        at(`/${id}/signals/${signal?.id}`);
      type Call = (
        feed: MachineFeedView,
      ) => ReturnType<typeof ask<{ error?: string }>>;
      const changes: Record<string, Call> = {
        edit: (feed) =>
          ask(ben, "PUT", signalAt(feed), {
            mapping: 1,
            ...temperature({ unit: "°F" }),
          }),
        add: (feed) =>
          ask(ben, "POST", at(`/${feed.id}/signals`), {
            id: randomUUID(),
            name: "late",
            ...temperature(),
          }),
        remove: (feed) => ask(ben, "DELETE", `${signalAt(feed)}?mapping=1`),
      };
      const off: Call = (feed) => asked(ada, feed, "off");
      for (const [what, change] of Object.entries(changes))
        for (const offFirst of [true, false]) {
          const on = await turnOn(await feedWith(bridge));
          const [first, then] = offFirst ? [off, change] : [change, off];
          // Each write is audited, so the first stops after its look, before it commits.
          const stop = await h.pool.connect();
          await stop.query("BEGIN; LOCK TABLE audit_entry IN SHARE MODE");
          const one = first(on);
          await wait(1);
          const two = then(on);
          const [, held] = await wait(2);
          assert.match(held ?? "", /machine_feed[\s\S]*FOR NO KEY UPDATE/);
          await stop.query("COMMIT");
          stop.release();
          const answers = [await one, await two];
          const now = await ok<MachineFeedView>("GET", at(`/${on.id}`));
          const order = `${what}, turn off ${offFirst ? "first" : "second"}`;
          assert.deepEqual(
            [...answers.map(({ status }) => status), now.state],
            offFirst ? [200, 200, "off"] : [200, 409, "on"],
            order,
          );
          assert.notDeepEqual(now.signals, on.signals, order);
          assert.equal(now.version, on.version + (offFirst ? 1 : 0), order);
        }
    });

    it("answers a turn off by whether the feed is on, then by what was seen", async () => {
      const ben = await second("Ben After");
      const feed = await feedWith(bridge);
      // Not on: left as it is, also with an old look or none of its signals.
      for (const body of [seen(feed), { version: 99, signals: [] }]) {
        const before = await kept(feed);
        const answer = await asked(ada, feed, "off", body);
        assert.deepEqual([answer.status, answer.body.state], [200, "testing"]);
        assert.deepEqual(await kept(feed), before);
      }
      // The reply to a turn off was lost, and a signal has changed since.
      const on = await turnOn(feed);
      await turnOff(on);
      const signal = `/${feed.id}/signals/${feed.signals[0]?.id}`;
      await ok(
        "PUT",
        at(signal),
        { mapping: 1, ...temperature({ unit: "°F" }) },
        ben,
      );
      const before = await kept(feed);
      const again = await asked(ada, on, "off");
      assert.deepEqual([again.status, again.body.state], [200, "off"]);
      assert.deepEqual(await kept(feed), before);
      // On with no signals left.
      const last = await turnOn(await feedWith(bridge));
      const bare = await ok<MachineFeedView>(
        "DELETE",
        at(`/${last.id}/signals/${last.signals[0]?.id}?mapping=1`),
      );
      assert.deepEqual([bare.state, bare.signals], ["on", []]);
      assert.equal((await turnOff(bare)).state, "off");
      // Without what was seen there is nothing to compare, so it isn't taken.
      const old = await turnOn(await feedWith(bridge));
      const { version } = old;
      const short = await asked(ada, old, "off", { version });
      assert.deepEqual([short.status, short.body.error], [400, "bad_request"]);
    });

    it("approves no changed signal from an older look", async () => {
      const on = await turnOn(await feedWith(bridge));
      const [signal] = on.signals;
      assert.ok(signal);
      const edited = await ok<MachineFeedView>(
        "PUT",
        at(`/${on.id}/signals/${signal.id}`),
        { mapping: 1, ...temperature({ unit: "°F" }) },
      );
      await turnOff(edited);
      const before = await kept(on);
      const late = await asked(ada, edited, "on");
      assert.deepEqual([late.status, late.body.error], [409, "changed"]);
      assert.deepEqual(await kept(on), before, "nothing was written");
    });

    it("answers a repeat as the first, and writes nothing, while the feed is still as it asked", async () => {
      const feed = await feedWith(bridge);
      const on = await turnOn(feed);
      let before = await kept(feed);
      assert.deepEqual(await turnOn(feed), on);
      assert.deepEqual(await kept(feed), before);
      const off = await turnOff(on);
      before = await kept(feed);
      assert.deepEqual(await turnOff(on), off);
      assert.deepEqual(await kept(feed), before);
    });

    it("lets one of a turn on and a turn off sent at once change the feed", async () => {
      const ben = await second("Ben At Once");
      const from = {
        off: async () => turnOff(await turnOn(await feedWith(bridge))),
        on: async () => turnOn(await feedWith(bridge)),
      };
      // From off only the turn on has something to do, and from on only the turn off.
      for (const [start, end] of [
        ["off", "on"],
        ["on", "off"],
      ] as const)
        for (let n = 0; n < 4; n += 1) {
          const feed = await from[start]();
          const answers = await Promise.all([
            asked(ada, feed, "on"),
            asked(ben, feed, "off"),
          ]);
          for (const { status, body } of answers)
            assert.ok(
              status === 200 || (status === 409 && body.error === "changed"),
              JSON.stringify(body),
            );
          const { feed: now } = await kept(feed);
          assert.deepEqual(
            [now.state, now.version],
            [end, feed.version + 1],
            "one change, and the feed is as it left it",
          );
          const live = await send(bridge, feed.id, [event(`once-${n}`)]);
          assert.equal(live.status, end === "on" ? 200 : 403);
        }
    });
  });

  it("stops a changed signal until it is approved again, and keeps the mapping each event had", async () => {
    const feed = await turnOn(
      await feedWith(bridge, {
        "m304.temp": temperature(),
        "cp04.run": running(),
      }),
    );
    const temp = feed.signals.find((s) => s.name === "m304.temp");
    assert.ok(temp);
    const first = await sent(bridge, feed.id, event("v1"));
    assert.deepEqual([first.result, first.mapping], ["accepted", 1]);

    const edited = await ok<MachineFeedView>(
      "PUT",
      at(`/${feed.id}/signals/${temp.id}`),
      { mapping: 1, ...temperature({ measures: "Winding temperature" }) },
    );
    const changed = edited.signals.find((s) => s.id === temp.id);
    assert.deepEqual([changed?.mapping, changed?.approved], [2, false]);

    const refused = await sent(bridge, feed.id, event("v2"));
    assert.deepEqual(
      [refused.result, refused.reason, refused.received_at],
      ["refused", "signal_not_approved", null],
    );
    assert.equal(
      (
        await sent(
          bridge,
          feed.id,
          event("other", { signal: "cp04.run", value: 1, unit: null }),
        )
      ).result,
      "accepted",
      "its other signals go on",
    );
    assert.deepEqual(
      await sent(bridge, feed.id, event("v1")),
      { ...first, repeated: true },
      "what was already saved is still answered as it was",
    );

    await turnOn(edited);
    const second = await sent(bridge, feed.id, event("v2"));
    assert.deepEqual([second.result, second.mapping], ["accepted", 2]);
    const { events } = await ok<MachineEventPage>(
      "GET",
      at(`/${feed.id}/events`),
    );
    assert.deepEqual(
      ["v1", "v2"].map((id) => {
        const read = events.find((e) => e.event_id === id)?.read_with;
        return [read?.number, read?.measures];
      }),
      [
        [1, "Bearing temperature"],
        [2, "Winding temperature"],
      ],
    );
  });

  it("saves an event once however often it is sent, and answers as it first did", async () => {
    const feed = await turnOn(await feedWith(bridge));
    const together = await Promise.all(
      Array.from({ length: 8 }, () => sent(bridge, feed.id, event("e-1"))),
    );
    assert.equal(await saved(feed.id), 1);
    assert.equal(together.filter((r) => !r.repeated).length, 1);
    const [first] = together;
    assert.ok(first);
    for (const receipt of together)
      assert.deepEqual(
        { ...receipt, repeated: false },
        { ...first, repeated: false },
      );

    const changed = await sent(bridge, feed.id, event("e-1", { value: 99 }));
    assert.deepEqual(
      [changed.result, changed.reason],
      ["refused", "event_id_reused"],
    );
    assert.deepEqual(
      [
        await saved(feed.id),
        (await sent(bridge, feed.id, event("e-1"))).result,
      ],
      [1, "accepted"],
    );
    const {
      events: [kept],
    } = await ok<MachineEventPage>("GET", at(`/${feed.id}/events`));
    assert.deepEqual(
      [kept?.sent.value, kept?.times_sent, kept?.conflicts],
      [71.5, 9, 1],
    );

    // The same ID in one delivery, and from another source connection.
    const twice = await send(bridge, feed.id, [event("e-2"), event("e-2")]);
    assert.deepEqual(
      twice.body.receipts.map((r) => r.repeated),
      [false, true],
    );
    const other = await turnOn(await feedWith(bridge));
    const apart = await sent(bridge, other.id, event("e-1", { value: 20 }));
    assert.deepEqual([apart.result, apart.repeated], ["accepted", false]);

    // A held or rejected event is answered the same way.
    const held = await sent(bridge, feed.id, event("h", { quality: null }));
    assert.deepEqual(
      await sent(bridge, feed.id, event("h", { quality: null })),
      {
        ...held,
        repeated: true,
      },
    );
    await assert.rejects(
      h.pool.query(
        `INSERT INTO machine_event (site_id, feed_id, event_id, sent, received_at, result, reason)
         VALUES ($1, $2, 'e-1', '{}', now(), 'rejected', 'unknown_signal')`,
        [home, feed.id],
      ),
      /machine_event_once|actor/,
    );
  });

  it("keeps its answer across a server restart", async () => {
    const feed = await turnOn(await feedWith(bridge));
    const over = async () => {
      const server = startServer(h.appPool.options.connectionString ?? "");
      try {
        const { status, body } = await ask<MachineReceipts>(
          bridge.headers,
          "POST",
          to(feed.id),
          { events: [event("lost-answer")] },
          await server.listening,
        );
        assert.equal(status, 200, JSON.stringify(body));
        return body.receipts[0];
      } finally {
        server.child.kill("SIGKILL");
        await server.exited;
      }
    };
    const first = await over();
    assert.equal(first?.repeated, false);
    assert.deepEqual(await over(), { ...first, repeated: true });
    assert.equal(await saved(feed.id), 1);
  });

  it("checks access before it looks for an earlier answer", async () => {
    const cut: [
      string,
      (from: Sender, feed: string) => unknown,
      number,
      string,
    ][] = [
      [
        "the key",
        (from) =>
          h.app.request(
            `http://hum.test/api/agents/${from.id}/keys/${from.keyId}/revoke`,
            { method: "POST", headers: callHeaders(ada), body: "{}" },
          ),
        401,
        "key_refused",
      ],
      [
        "its role at the site",
        (from) =>
          asAda(async (tx) => {
            const { rows } = await tx.client.query(
              "SELECT id FROM site_member WHERE person_id = $1",
              [from.id],
            );
            await updateRecord(tx, "site_member", rows[0].id, { roles: [] });
          }),
        404,
        "not_found",
      ],
      [
        "its access",
        (from) =>
          asAda((tx) =>
            updateRecord(tx, "person", from.id, {
              access_ended_at: new Date(),
              access_ended_by: h.admin,
            }),
          ),
        401,
        "key_refused",
      ],
      [
        "writing",
        (from) =>
          h.app.request(`http://hum.test/api/agents/${from.id}/read-only`, {
            method: "PUT",
            headers: callHeaders(ada),
            body: JSON.stringify({ on: true }),
          }),
        403,
        "agent_read_only",
      ],
      [
        "the feed",
        async (_, feed) =>
          turnOff(await ok<MachineFeedView>("GET", at(`/${feed}`))),
        403,
        "feed_off",
      ],
      [
        "the feed, removed",
        async (_, feed) => {
          const { version } = await ok<MachineFeedView>("GET", at(`/${feed}`));
          await ok("DELETE", at(`/${feed}?version=${version}`));
        },
        404,
        "not_found",
      ],
    ];
    for (const [name, end, status, code] of cut) {
      const from = await sender(`Cut ${name}`);
      const feed = await turnOn(await feedWith(from));
      assert.equal(
        (await sent(from, feed.id, event("e-1"))).result,
        "accepted",
      );
      const ended = await end(from, feed.id);
      if (ended instanceof Response)
        assert.equal(ended.status, 200, await ended.text());
      const again = await send(from, feed.id, [event("e-1")]);
      assert.deepEqual([again.status, again.body.error], [status, code], name);
      assert.equal(
        again.body.receipts,
        undefined,
        "no earlier answer comes back",
      );
      assert.equal(await saved(feed.id), 1);
    }
  });

  it("refuses a delivery whose access ends while it waits", async () => {
    const from = await sender("Slow Bridge");
    const feed = await turnOn(await feedWith(from));
    await sent(from, feed.id, event("e-1"));
    const client = await h.pool.connect();
    let waiting: ReturnType<typeof send>;
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT 1 FROM person WHERE id = $1 FOR NO KEY UPDATE",
        [from.id],
      );
      await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
      await client.query(
        "UPDATE agent_key SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
        [from.keyId, h.admin],
      );
      waiting = send(from, feed.id, [event("e-1")]);
      const blocked = async () =>
        count(
          h.pool,
          "SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()",
        );
      for (let tries = 0; (await blocked()) === 0 && tries < 100; tries++)
        await new Promise((r) => setTimeout(r, 20));
      assert.ok((await blocked()) > 0, "the delivery waits for the change");
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const answer = await waiting;
    assert.deepEqual([answer.status, answer.body.error], [401, "key_refused"]);
  });

  it("rejects what is wrong and holds what is in doubt, and neither is a good reading", async () => {
    const feed = await turnOn(await feedWith(bridge));
    const good = await sent(bridge, feed.id, event("good"));
    assert.deepEqual(
      [good.result, good.reason, good.message],
      ["accepted", null, null],
    );
    for (const [id, over, result, reason] of [
      ["f", { value: 160, unit: "°F" }, "rejected", "unit_wrong"],
      ["u", { unit: null }, "held", "unit_missing"],
      ["q", { quality: null, value: 90 }, "held", "quality_missing"],
      ["b", { quality: "bad", value: 91 }, "held", "quality_bad"],
      ["n", { signal: "nobody" }, "rejected", "unknown_signal"],
    ] as const) {
      const receipt = await sent(
        bridge,
        feed.id,
        event(id, { observed_at: happened(30), ...over }),
      );
      assert.deepEqual([receipt.result, receipt.reason], [result, reason]);
      assert.ok(receipt.message, "in plain words too");
    }
    const page = async (query: string) =>
      (
        await ok<MachineEventPage>("GET", at(`/${feed.id}/events${query}`))
      ).events.map((e) => e.event_id);
    assert.deepEqual(await page("?result=held"), ["b", "q", "u"]);
    assert.deepEqual(await page("?result=rejected"), ["n", "f"]);
    assert.deepEqual(await page("?result=accepted"), ["good"]);
    const { events, next } = await ok<MachineEventPage>(
      "GET",
      at(`/${feed.id}/events?limit=4`),
    );
    assert.equal(events.length, 4);
    assert.ok(next);
    assert.deepEqual(
      await page(`?limit=4&before=${encodeURIComponent(next)}`),
      ["f", "good"],
    );

    const [shown] = (await ok<MachineFeedView>("GET", at(`/${feed.id}`)))
      .signals;
    assert.deepEqual(shown?.last_good, {
      reading: { kind: "number", value: 71.5, unit: "°C" },
      observed_at: happened(),
    });
  });

  it("shows accepted readings to anyone who reads the machine, and nothing else", async () => {
    const from = await sender("Reading Bridge");
    const feed = await turnOn(await feedWith(from));
    const mine = async (who: Headers) =>
      (
        await ok<AssetMachineSignals>(
          "GET",
          assetSignals(motor),
          undefined,
          who,
        )
      ).signals.filter((s) => s.sender_name === "Reading Bridge");
    const viewer = await signedIn(
      await personWith("Vi Viewer", home, ["Viewer"]),
    );
    await sent(from, feed.id, event("held", { quality: "uncertain" }));
    assert.deepEqual(await mine(viewer), []);
    await sent(from, feed.id, event("late", { value: 70 }));
    await sent(
      from,
      feed.id,
      event("early", { value: 60, observed_at: happened(-60) }),
    );
    const [shown, ...rest] = await mine(viewer);
    assert.deepEqual(rest, []);
    assert.deepEqual(shown, {
      signal_id: feed.signals[0]?.id,
      meaning: "condition",
      measures: "Bearing temperature",
      reading: { kind: "number", value: 70, unit: "°C" },
      observed_at: happened(),
      sender_name: "Reading Bridge",
    });
    const stranger = await signedIn(
      await personWith("Emi East", east, ["Viewer"]),
    );
    assert.equal((await ask(stranger, "GET", assetSignals(motor))).status, 404);
    const requester = await signedIn(
      await personWith("Rae Requester", home, ["Requester"]),
    );
    assert.equal(
      (await ask(requester, "GET", assetSignals(motor))).status,
      404,
    );
  });

  it("changes nothing but its own records when it saves an event", async () => {
    const all = {
      "cp04.run": running(),
      "cp04.alarm": {
        asset_id: packer,
        meaning: "fault" as const,
        measures: null,
        unit: null,
        words: [{ value: "E12", text: "Air pressure low" }],
      },
      "m304.hours": temperature({
        meaning: "hours",
        measures: null,
        unit: "hr",
      }),
      "m304.starts": temperature({
        meaning: "cycles",
        measures: null,
        unit: "starts",
      }),
      "m304.temp": temperature(),
    };
    const meter = await h.app.request(
      `http://hum.test/api/sites/${home}/assets/${motor}/meters`,
      {
        method: "POST",
        headers: callHeaders(ada),
        body: JSON.stringify({
          name: "Run hours",
          kind: "counter",
          unit: "hr",
          flag_multiple: 3,
        }),
      },
    );
    assert.equal(meter.status, 200, await meter.text());
    const feed = await turnOn(await feedWith(bridge, all));
    const before = await consequences();
    const entries = await count(
      h.pool,
      "SELECT count(*) AS n FROM audit_entry",
    );
    const { status, body } = await send(bridge, feed.id, [
      event("1", { signal: "cp04.run", value: 0, unit: null }),
      event("2", { signal: "cp04.alarm", value: "E12", unit: null }),
      event("3", { signal: "m304.hours", value: 3210, unit: "hr" }),
      event("4", { signal: "m304.starts", value: 118, unit: "starts" }),
      event("5"),
    ]);
    assert.equal(status, 200);
    assert.deepEqual(
      body.receipts.map((r) => r.result),
      Array(5).fill("accepted"),
    );
    assert.deepEqual(await consequences(), before);
    assert.equal(
      await count(h.pool, "SELECT count(*) AS n FROM audit_entry"),
      entries,
    );
  });

  it("gives a meter key no feed, and a feed no other right", async () => {
    const meterKey = await sender("Meter Only");
    const grant = await h.app.request(
      `http://hum.test/api/agents/${meterKey.id}/grants`,
      {
        method: "PUT",
        headers: callHeaders(ada),
        body: JSON.stringify({
          site_id: home,
          action: "recordMeterReading",
          on: true,
        }),
      },
    );
    assert.equal(grant.status, 200, await grant.text());
    const feed = await turnOn(await feedWith(bridge));
    assert.deepEqual(
      (await send(meterKey, feed.id, [event("m")])).body.error,
      "not_found",
      "not even someone else's feed that is on",
    );
    const own = await feedWith(meterKey);
    assert.equal(
      (await send(meterKey, own.id, [event("m")])).body.error,
      "feed_off",
      "its meter grant turns no feed on",
    );
    const grants = await count(
      h.pool,
      `SELECT count(*) AS n FROM agent_grant WHERE agent_id = '${bridge.id}'`,
    );
    assert.equal(grants, 0, "turning a feed on grants no action");
    const person = await ask<{ error: string }>(ada, "POST", to(feed.id), {
      events: [event("by-hand")],
    });
    assert.deepEqual(
      [person.status, person.body.error],
      [403, "role_refused"],
      "a person can't send as a machine",
    );
  });

  it("gives a test's time only when it is one, and keeps the words sent", async () => {
    const feed = await feedWith(bridge);
    const read = async (id: string, observed_at: string | null) => {
      const { tests } = await ok<{ tests: MachineTestView[] }>(
        "POST",
        at(`/${feed.id}/tests`),
        event(id, { observed_at }),
      );
      const test = tests[0];
      return [test?.reason, test?.observed_at, test?.sent.observed_at];
    };
    for (const words of ["not-a-time", "2026-02-30T08:05:00Z", null])
      assert.deepEqual(await read("t-1", words), ["time_invalid", null, words]);
    const local = new Date(HAPPENED - 6 * 3_600_000)
      .toISOString()
      .replace("Z", "-06:00");
    assert.deepEqual(await read("t-2", local), [null, happened(), local]);
  });

  it("keeps tests apart, with any part of a feed set up", async () => {
    const feed = await feedWith(bridge);
    const before = await consequences();
    const signals = await ok<AssetMachineSignals>("GET", assetSignals(motor));
    const over = await ask<MachineReceipts>(
      bridge.headers,
      "POST",
      `${to(feed.id)}/test`,
      {
        events: [
          event("t-1"),
          event("t-2", { signal: "cp04.run", value: 1, unit: null }),
          event("t-3", { value: 160, unit: "°F" }),
        ],
      },
    );
    assert.equal(over.status, 200, JSON.stringify(over.body));
    assert.deepEqual(
      over.body.receipts.map((r) => [r.result, r.reason]),
      [
        ["accepted", null],
        ["rejected", "unknown_signal"],
        ["rejected", "unit_wrong"],
      ],
    );
    const { tests } = await ok<{ tests: MachineTestView[] }>(
      "POST",
      at(`/${feed.id}/tests`),
      event("t-4", { quality: null }),
    );
    assert.deepEqual(
      tests.map((t) => [t.result, t.reading !== null]),
      [
        ["held", true],
        ["rejected", false],
        ["rejected", false],
        ["accepted", true],
      ],
    );
    assert.deepEqual(await consequences(), before);
    assert.equal(await saved(feed.id), 0);
    await turnOn(feed);
    assert.equal(await saved(feed.id), 0, "turning it on brings none in");
    assert.deepEqual(
      (await ok<MachineEventPage>("GET", at(`/${feed.id}/events`))).events,
      [],
    );
    assert.deepEqual(
      await ok<AssetMachineSignals>("GET", assetSignals(motor)),
      signals,
    );
    const real = await sent(bridge, feed.id, event("t-1", { value: 50 }));
    assert.deepEqual(
      [real.result, real.repeated],
      ["accepted", false],
      "a test's ID is still free",
    );

    await h.pool.query(
      "UPDATE machine_test SET received_at = received_at - interval '7 days' WHERE feed_id = $1",
      [feed.id],
    );
    assert.deepEqual(
      (await ok<{ tests: unknown[] }>("GET", at(`/${feed.id}/tests`))).tests,
      [],
    );
    await h.appPool.query("SELECT hum_prune_machine_tests()");
    assert.equal(
      await count(
        h.pool,
        `SELECT count(*) AS n FROM machine_test WHERE feed_id = '${feed.id}'`,
      ),
      0,
      "and they are deleted",
    );
  });

  it("takes a save sent again once, and refuses one made on an older look", async () => {
    const id = randomUUID();
    const make = { id, name: "Twice", sender_id: bridge.id };
    const first = await ok<MachineFeedView>("POST", at(), make);
    assert.deepEqual(await ok("POST", at(), make), first);
    assert.equal(
      (
        await ask<{ error: string }>(ada, "POST", at(), {
          ...make,
          id: randomUUID(),
        })
      ).body.error,
      "name_taken",
    );
    const signal = { id: randomUUID(), name: "a", ...temperature() };
    await ok("POST", at(`/${id}/signals`), signal);
    const feed = await ok<MachineFeedView>(
      "POST",
      at(`/${id}/signals`),
      signal,
    );
    assert.equal(feed.signals.length, 1);
    const edit = { mapping: 1, ...temperature({ unit: "°F" }) };
    const path = at(`/${id}/signals/${signal.id}`);
    const edited = await ok<MachineFeedView>("PUT", path, edit);
    assert.deepEqual(await ok("PUT", path, edit), edited, "sent again");
    assert.equal(
      (
        await ask<{ error: string }>(ada, "PUT", path, {
          mapping: 1,
          ...temperature({ unit: "bar" }),
        })
      ).body.error,
      "changed",
    );
    const gone = await ok<MachineFeedView>("DELETE", `${path}?mapping=2`);
    assert.deepEqual(gone.signals, []);
    await ok("POST", at(`/${id}/signals`), { ...signal, id: randomUUID() });
  });

  it("answers a delivery it can't read without saving any of it", async () => {
    const feed = await turnOn(await feedWith(bridge));
    for (const body of [
      {},
      { events: [] },
      { events: Array.from({ length: 101 }, (_, i) => event(`x${i}`)) },
      { events: [event("x")], site_id: east },
      [event("x")],
    ]) {
      const answer = await ask<{ error: string }>(
        bridge.headers,
        "POST",
        to(feed.id),
        body,
      );
      assert.deepEqual(
        [answer.status, answer.body.error],
        [400, "bad_request"],
      );
    }
    const mixed = await send(bridge, feed.id, [
      { event_id: 7 } as unknown as Event,
      event("fine"),
    ]);
    assert.deepEqual(
      mixed.body.receipts.map((r) => [r.event_id, r.result, r.reason]),
      [
        [null, "refused", "event_invalid"],
        ["fine", "accepted", null],
      ],
    );
    assert.equal(await saved(feed.id), 1);
  });

  it("puts no feed table on a phone and no credential in history", async () => {
    assert.deepEqual(
      SYNC_REGISTRY.filter((t) => t.table.startsWith("machine_")),
      [],
    );
    const key = String(bridge.headers.authorization).replace("Bearer ", "");
    const { rows } = await h.pool.query<{ t: string }>(
      `SELECT table_name AS t FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    for (const { t } of rows)
      assert.equal(
        await count(
          h.pool,
          `SELECT count(*) AS n FROM "${t}" x WHERE x::text LIKE '%${key}%'`,
        ),
        0,
        t,
      );
  });

  it("names each change in the audit trail to the site's Admins only", async () => {
    const from = await sender("Trail gateway");
    let feed = await turnOn(await feedWith(from));
    const [signal] = feed.signals;
    assert.ok(signal);
    feed = await ok("PUT", at(`/${feed.id}/signals/${signal.id}`), {
      ...temperature({ measures: "Winding temperature" }),
      mapping: signal.mapping,
    });
    await turnOff(await turnOn(feed));
    const trail = async (who: Headers) => {
      const res = await h.app.request(
        `http://hum.test/api/sites/${home}/audit?kind=Settings`,
        { headers: callHeaders(who) },
      );
      return { status: res.status, text: await res.text() };
    };
    const mine = await trail(ada);
    assert.equal(mine.status, 200);
    for (const words of [
      feed.name,
      `${feed.name} · m304.temp`,
      "Winding temperature",
      "Trail gateway",
      "Condition",
    ])
      assert.ok(mine.text.includes(words), words);
    for (const raw of ["state_since", "sender_id", "[object", "Not available"])
      assert.ok(!mine.text.includes(raw), raw);
    const manager = await signedIn(
      await personWith("Mo Trail", home, ["Manager"]),
    );
    const theirs = await trail(manager);
    assert.ok(!theirs.text.includes(feed.name), "not a setting they see");
  });

  it("exports what it kept but no test or key, and restores with every feed off", async (t) => {
    const from = await sender("Export gateway");
    const on = await turnOn(await feedWith(from));
    const testing = await feedWith(from);
    const kept = await sent(from, on.id, event("kept-1"));
    assert.equal(kept.result, "accepted");
    await sent(from, on.id, event("kept-1"));
    await sent(from, on.id, event("held-1", { quality: "uncertain" }));
    await ask(from.headers, "POST", `${to(testing.id)}/test`, {
      events: [event("canary-test-event")],
    });

    const dir = await mkdtemp(join(tmpdir(), "hum-feeds-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "export.zip");
    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, path);
    assert.ok(check.ok);
    const files = await readArchive(path);
    const secret = (from.headers.authorization ?? "").replace("Bearer ", "");
    for (const [name, bytes] of files) {
      const text = Buffer.from(bytes).toString();
      assert.ok(!text.includes(secret), name);
      assert.ok(!text.includes("canary-test-event"), name);
      assert.ok(name !== "records/machine_test.jsonl");
    }
    assert.ok(
      Buffer.from(files.get("records/machine_event.jsonl") ?? [])
        .toString()
        .includes("kept-1"),
    );

    const db = await restoreDatabase();
    t.after(() => db.close());
    const again = await checkRestore(path, server, limits);
    assert.ok(again.ok);
    const client = await db.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check: again,
        admin: {
          personId: h.admin,
          passwordHash: await hashPassword("Sample restore phrase 77!"),
        },
        restoreId: randomUUID(),
      });
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      client.release(true);
    }
    const restored = services(db.app);
    const states = await restored.machineFeeds.list(h.admin, home);
    assert.ok("feeds" in states);
    assert.deepEqual(
      states.feeds.filter(({ state }) => state === "on"),
      [],
      "none came back on",
    );
    const back = states.feeds.find(({ id }) => id === on.id);
    assert.equal(back?.state, "restored");
    assert.equal(back?.state_by, null);
    assert.equal(
      states.feeds.find(({ id }) => id === testing.id)?.state,
      "testing",
    );
    const events = await restored.machineFeeds.events(h.admin, home, on.id, {});
    assert.ok("events" in events);
    assert.deepEqual(
      events.events.map(({ event_id, result, times_sent }) => [
        event_id,
        result,
        times_sent,
      ]),
      [
        ["held-1", "held", 1],
        ["kept-1", "accepted", 2],
      ],
    );
  });
});
