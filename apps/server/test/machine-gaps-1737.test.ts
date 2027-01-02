import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { createRecord, migrationFiles, updateRecord, withActor } from "@hum/db";
import {
  MACHINE_REPLAY_MS,
  type MachineCoverage,
  type MachineEventPage,
  type MachineFeedView,
  type MachineHeartbeatReceipt,
  type MachineMapping,
  type MachineReceipts,
  type MachineSent,
  type Role,
} from "@hum/session";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, readArchive, server } from "./restore-fixture.ts";
import { startServer } from "./server-process.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Feed gaps and late data (#1737) through the app on PostgreSQL. An Admin's
// changes happen at the database's time, and what a sender does at the server's
// clock, which each test moves on. Invented data: Example Foods Ltd.

type Headers = Record<string, string>;
type Sender = { id: string; keyId: string; headers: Headers };
type Event = Partial<MachineSent> & { event_id: string };

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe("feed gaps and late data", () => {
  let h: SyncHarness;
  let home: string;
  let east: string;
  let ada: Headers;
  let motor: string;
  let spare: string;
  let worn: string;
  let bridge: Sender;
  let ahead = 0;
  const now = () => Date.now() + ahead;
  const iso = (at: number) => new Date(at).toISOString();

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
  async function sender(name: string): Promise<Sender> {
    const res = await h.app.request("http://hum.test/api/agents", {
      method: "POST",
      headers: callHeaders(ada),
      body: JSON.stringify({
        kind: "integration",
        name,
        acts_for_id: null,
        sites: [{ site_id: home, roles: ["Technician"] }],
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
  const to = (feed: string, rest = "", site = home) =>
    `/api/sites/${site}/machine-events/${feed}${rest}`;
  const temperature = (over: Partial<MachineMapping> = {}): MachineMapping => ({
    asset_id: motor,
    meaning: "condition",
    measures: "Bearing temperature",
    unit: "°C",
    words: [],
    ...over,
  });
  const seen = (feed: MachineFeedView) => ({
    version: feed.version,
    signals: feed.signals.map(({ id, mapping }) => ({ id, mapping })),
  });
  const turn = (feed: MachineFeedView, to: "on" | "off") =>
    ok<MachineFeedView>("POST", at(`/${feed.id}/turn-${to}`), seen(feed));
  let feeds = 0;
  /** A feed with one signal, turned on, expecting a heartbeat each minute. */
  async function feedOn({
    from = bridge,
    heartbeat = 60,
    machine = motor,
  }: {
    from?: Sender;
    machine?: string;
    heartbeat?: number | null;
  } = {}): Promise<MachineFeedView> {
    const made = await ok<MachineFeedView>("POST", at(), {
      id: randomUUID(),
      name: `Line ${++feeds} gateway`,
      sender_id: from.id,
    });
    await ok("PUT", at(`/${made.id}/heartbeat`), {
      version: made.version,
      heartbeat_seconds: heartbeat,
    });
    return turn(
      await ok("POST", at(`/${made.id}/signals`), {
        id: randomUUID(),
        name: "m304.temp",
        ...temperature({ asset_id: machine }),
      }),
      "on",
    );
  }
  async function edit(
    feed: MachineFeedView,
    over: Partial<MachineMapping>,
  ): Promise<MachineFeedView> {
    const [signal] = feed.signals;
    return ok("PUT", at(`/${feed.id}/signals/${signal?.id}`), {
      mapping: signal?.mapping,
      ...temperature(over),
    });
  }

  const event = (
    id: string,
    happened: number,
    over: Partial<MachineSent> = {},
  ): Event => ({
    event_id: id,
    signal: "m304.temp",
    observed_at: iso(happened),
    value: 71.5,
    unit: "°C",
    quality: "good",
    ...over,
  });
  const send = (feed: string, events: Event[], from = bridge) =>
    ask<MachineReceipts & { error?: string }>(from.headers, "POST", to(feed), {
      events,
    });
  async function sent(feed: string, events: Event[]) {
    const { status, body } = await send(feed, events);
    assert.equal(status, 200, JSON.stringify(body));
    return body.receipts;
  }
  const judged = async (feed: string, events: Event[]) =>
    (await sent(feed, events)).map((r) => [
      r.event_id,
      r.evidence,
      r.evidence_reason,
    ]);
  const outcomes = async (feed: string, events: Event[]) =>
    (await sent(feed, events)).map((r) => [r.event_id, r.result, r.reason]);
  const beat = (feed: string, body: object, from = bridge) =>
    ask<MachineHeartbeatReceipt & { error?: string }>(
      from.headers,
      "POST",
      to(feed, "/heartbeat"),
      body,
    );
  async function beats(feed: string, periods?: unknown[]) {
    const { status, body } = await beat(feed, {
      sent_at: iso(now()),
      ...(periods && { periods }),
    });
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  }
  const coverage = (feed: string, from?: number, until?: number) =>
    ok<MachineCoverage>(
      "GET",
      at(
        `/${feed}/coverage?${new URLSearchParams({
          ...(from !== undefined && { from: iso(from) }),
          ...(until !== undefined && { until: iso(until) }),
        })}`,
      ),
    );
  const listed = async (feed: string) =>
    (await ok<MachineEventPage>("GET", at(`/${feed}/events`))).events;
  const pause = () => new Promise((done) => setTimeout(done, 15));

  /** Every table a machine's event must not write to. */
  async function consequences() {
    const { rows } = await h.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name NOT IN ('machine_event', 'machine_event_repeat', 'machine_heartbeat',
           'machine_heartbeat_sent', 'machine_period', 'agent_key', 'auth_session', 'sync_transaction')
       ORDER BY table_name`,
    );
    const names = rows.map((r) => r.table_name);
    for (const name of [
      "meter_reading",
      "pm",
      "asset_downtime",
      "stop_observation",
      "work_order",
      "request",
      "notification",
      "hum_event",
    ])
      assert.ok(names.includes(name), name);
    const found: Record<string, unknown> = {};
    for (const name of names)
      found[name] = (
        await h.pool.query(
          `SELECT count(*) AS n, md5(coalesce(string_agg(md5(t::text), '' ORDER BY t::text), '')) AS all
           FROM "${name}" t`,
        )
      ).rows[0];
    return found;
  }

  before(async () => {
    h = await startSyncHarness({ now });
    ada = await signedIn(h.admin);
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    east = (await h.createSite("East Plant", [])).id;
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
    motor = await machine("M-304", "Drive Motor");
    spare = await machine("M-305", "Spare Motor");
    worn = await machine("M-306", "Worn Motor");
    bridge = await sender("Meter Bridge");
  });
  afterEach(() => {
    ahead = 0;
  });
  after(() => h?.close());

  it("tells a quiet healthy source from a lost one, and shows the reconnect", async () => {
    const feed = await feedOn();
    const none = await coverage(feed.id);
    assert.deepEqual(
      [none.health.state, none.health.last_heartbeat_at],
      ["missing", null],
      "nothing shows it is there yet",
    );
    const start = now();
    for (let n = 0; n < 5; n += 1) {
      assert.equal((await beats(feed.id)).heartbeat, "counted");
      ahead += 50 * SECOND;
    }
    const quiet = await coverage(feed.id, start);
    assert.equal(quiet.health.state, "connected");
    assert.deepEqual(
      quiet.gaps.filter((g) => g.until === null),
      [],
    );
    assert.equal(quiet.covered.length, 1);
    assert.equal(quiet.waiting_from, quiet.health.last_heartbeat_at);
    assert.deepEqual(quiet.events, {
      live: 0,
      late: 0,
      unrecorded: 0,
      held: 0,
      rejected: 0,
      not_eligible: 0,
    });
    assert.equal(quiet.last_valid_at, null, "a heartbeat is no observation");
    assert.equal(quiet.health.last_received_at, null);

    const [good] = await sent(feed.id, [event("good", now())]);
    assert.equal(good?.result, "accepted");
    const valid = (await coverage(feed.id, start)).last_valid_at;
    const lost = quiet.health.last_heartbeat_at;
    ahead += 10 * MINUTE;
    const missing = await coverage(feed.id, start);
    assert.equal(missing.health.state, "missing");
    assert.deepEqual(missing.gaps.at(-1), {
      from: lost,
      until: null,
      cause: "missed",
      can_fill: true,
    });
    assert.equal(missing.waiting_from, null);
    assert.equal(missing.last_valid_at, valid, "not stretched over the gap");

    // An event isn't a heartbeat, and bad data is no valid observation.
    assert.deepEqual(
      await outcomes(feed.id, [
        event("f", now(), { value: 160, unit: "°F" }),
        event("q", now(), { quality: "bad" }),
      ]),
      [
        ["f", "rejected", "unit_wrong"],
        ["q", "held", "quality_bad"],
      ],
    );
    const bad = await coverage(feed.id, start);
    assert.equal(bad.health.state, "missing");
    assert.deepEqual(
      [bad.events.held, bad.events.rejected, bad.last_valid_at],
      [1, 1, valid],
    );

    await beats(feed.id);
    const back = await coverage(feed.id, start);
    const again = back.health.last_heartbeat_at;
    assert.equal(back.health.state, "connected");
    assert.deepEqual(back.reconnects, [{ lost_at: lost, at: again }]);
    assert.deepEqual(back.gaps.at(-1), {
      from: lost,
      until: again,
      cause: "missed",
      can_fill: true,
    });
    assert.equal(back.last_valid_at, valid, "a reconnect proves nothing new");
    assert.deepEqual(back.signals[0]?.last_valid, {
      reading: { kind: "number", value: 71.5, unit: "°C" },
      observed_at: valid,
      evidence: "live",
      mapping: 1,
    });
  });

  it("counts only a heartbeat that shows the sender is there now", async () => {
    const feed = await feedOn();
    for (const [sent_at, heartbeat] of [
      [now() - 61 * SECOND, "late"],
      [now() + 6 * MINUTE, "ahead"],
    ] as const)
      assert.equal(
        (await beat(feed.id, { sent_at: iso(sent_at) })).body.heartbeat,
        heartbeat,
      );
    assert.equal((await coverage(feed.id)).health.state, "missing");
    // A clock a little ahead is taken at the time it reached Hum.
    await beat(feed.id, { sent_at: iso(now() + 2 * MINUTE) });
    const { health } = await coverage(feed.id);
    assert.equal(health.state, "connected");
    assert.ok(Date.parse(health.last_heartbeat_at ?? "") <= now());

    const plain = await feedOn({ heartbeat: null });
    assert.equal((await beats(plain.id)).heartbeat, "not_expected");
    await sent(plain.id, [event("e", now())]);
    const unknown = await coverage(plain.id);
    assert.equal(unknown.health.state, "unknown");
    assert.deepEqual(unknown.covered, []);

    for (const body of [
      {},
      { sent_at: "yesterday" },
      { sent_at: iso(now()), state: "running" },
      { sent_at: iso(now()), periods: {} },
      { sent_at: iso(now()), periods: Array(101).fill({}) },
      [],
    ]) {
      const { status, body: refused } = await beat(feed.id, body);
      assert.deepEqual([status, refused.error], [400, "bad_request"]);
    }
    await turn(feed, "off");
    assert.deepEqual(
      [(await beat(feed.id, { sent_at: iso(now()) })).body.error],
      ["feed_off"],
    );
    assert.equal((await coverage(feed.id)).health.state, "off");
  });

  it("joins heartbeats that came out of order or at once into one stretch", async () => {
    const feed = await feedOn();
    const start = now() + SECOND;
    // 0, then 100, then 50 seconds: as if they came in order.
    ahead = SECOND;
    await beat(feed.id, { sent_at: iso(start) });
    ahead = 101 * SECOND;
    await beat(feed.id, { sent_at: iso(start + 100 * SECOND) });
    assert.equal((await coverage(feed.id, start)).reconnects.length, 1);
    await beat(feed.id, { sent_at: iso(start + 50 * SECOND) });
    const joined = await coverage(feed.id, start);
    assert.deepEqual([joined.reconnects, joined.gaps], [[], []]);
    await Promise.all(Array.from({ length: 8 }, () => beats(feed.id)));
    assert.equal((await coverage(feed.id, start)).covered.length, 1);
  });

  it("fills a gap only when the sender says it sent everything, and never what it lost", async () => {
    const feed = await feedOn();
    await beats(feed.id);
    const lost = now();
    ahead += 2 * HOUR;
    await beats(feed.id);
    const back = now();
    const whole = {
      period_id: "p-1",
      from: iso(lost - SECOND),
      until: iso(back),
      says: "sent",
    };
    await sent(feed.id, [event("late-1", lost + HOUR)]);
    assert.equal(
      (await coverage(feed.id, lost)).gaps.length,
      1,
      "an event alone fills nothing",
    );
    const first = (await beats(feed.id, [whole])).periods;
    assert.deepEqual(
      first.map((p) => [p.result, p.reason, p.repeated]),
      [["saved", null, false]],
    );
    const filled = await coverage(feed.id, lost);
    assert.deepEqual(filled.gaps, []);
    assert.equal(filled.reconnects.length, 1, "it was still lost for a while");
    assert.deepEqual(
      (await beats(feed.id, [whole])).periods,
      [{ ...first[0], repeated: true }],
      "the same ID answers as it first did",
    );

    const gone = {
      period_id: "p-2",
      from: iso(lost + 10 * MINUTE),
      until: iso(lost + 20 * MINUTE),
      says: "lost",
    };
    const refusals = await beats(feed.id, [
      gone,
      { ...whole, says: "lost" },
      { ...whole, period_id: "p-3", until: whole.from },
      { ...whole, period_id: "p-4", until: iso(now() + 10 * MINUTE) },
      { ...whole, period_id: "p-5", note: "all of it" },
      7,
    ]);
    assert.deepEqual(
      refusals.periods.map((p) => [p.period_id, p.reason]),
      [
        ["p-2", null],
        ["p-1", "period_id_reused"],
        ["p-3", "period_invalid"],
        ["p-4", "period_ahead"],
        ["p-5", "period_invalid"],
        [null, "period_invalid"],
      ],
    );
    assert.ok(refusals.periods.slice(1).every((p) => p.message));
    assert.deepEqual((await coverage(feed.id, lost)).gaps, [
      { from: gone.from, until: gone.until, cause: "lost", can_fill: false },
    ]);
  });

  describe("late events", () => {
    /** Changes what the signal means partway, and answers when each stood. */
    async function changedMidway(machine = motor) {
      const feed = await feedOn({ machine });
      const first = now() + 1;
      await pause();
      const waiting = await edit(feed, { asset_id: spare, unit: "°F" });
      await pause();
      const between = now();
      await pause();
      const on = await turn(waiting, "on");
      await pause();
      return { feed: on, first, between, second: now() };
    }
    const facts = async (feed: string) =>
      (await listed(feed))
        .map((e) => ({
          id: e.event_id,
          evidence: e.evidence,
          reason: e.evidence_reason,
          mapping: e.original?.read_with.number ?? null,
          asset: e.original?.asset.id ?? null,
          reading: e.original?.reading ?? null,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));

    it("are evidence read with the mapping in force when they happened, in any order", async () => {
      const answers: unknown[] = [];
      for (const order of [
        [0, 1, 2, 3, 4],
        [4, 2, 0, 3, 1],
      ]) {
        ahead = 0;
        const { feed, first, between, second } = await changedMidway();
        ahead = 2 * HOUR;
        const all = [
          event("a", first),
          event("b", between, { unit: "°F" }),
          event("c", second, { unit: "°F", value: 160 }),
          event("d", second + HOUR, { unit: "°F", value: 161 }),
          event("e", first - HOUR),
        ];
        for (const n of order) await sent(feed.id, [all[n] as Event]);
        const list = await facts(feed.id);
        const none = {
          evidence: "not_eligible",
          reason: "mapping_not_in_force",
          mapping: null,
          asset: null,
          reading: null,
        };
        const late = { evidence: "late", reason: null };
        assert.deepEqual(list, [
          {
            id: "a",
            ...late,
            mapping: 1,
            asset: motor,
            reading: { kind: "number", value: 71.5, unit: "°C" },
          },
          { id: "b", ...none },
          {
            id: "c",
            ...late,
            mapping: 2,
            asset: spare,
            reading: { kind: "number", value: 160, unit: "°F" },
          },
          {
            id: "d",
            ...late,
            mapping: 2,
            asset: spare,
            reading: { kind: "number", value: 161, unit: "°F" },
          },
          { id: "e", ...none },
        ]);
        const view = await ok<MachineFeedView>("GET", at(`/${feed.id}`));
        assert.deepEqual(view.signals[0]?.last_good?.reading, {
          kind: "number",
          value: 161,
          unit: "°F",
        });
        answers.push(list);
        const { signals } = await coverage(feed.id, first - HOUR);
        assert.deepEqual(
          signals[0]?.in_force.map((s) => [s.mapping, s.until === null]),
          [
            [1, false],
            [2, true],
          ],
        );
      }
      assert.deepEqual(answers[0], answers[1]);
    });

    it("judge the machine as it is now, for the mapping they were read with", async () => {
      const { feed, first } = await changedMidway(worn);
      await asAda((tx) =>
        updateRecord(tx, "asset", worn, { state: "retired" }),
      );
      assert.deepEqual(await judged(feed.id, [event("a", first)]), [
        ["a", "rejected", "asset_unavailable"],
      ]);
      assert.deepEqual(await judged(feed.id, [event("b", now())]), [
        ["b", "rejected", "unit_wrong"],
      ]);
    });

    it("are no evidence for a time the feed was off", async () => {
      const feed = await feedOn();
      await pause();
      const off = await turn(feed, "off");
      await pause();
      const during = now();
      await pause();
      await turn(off, "on");
      assert.deepEqual(await judged(feed.id, [event("x", during)]), [
        ["x", "not_eligible", "mapping_not_in_force"],
      ]);
    });

    it("repair history and never replace or pass for what is current", async () => {
      const feed = await feedOn();
      const start = now();
      ahead = HOUR;
      const newest = now();
      await sent(feed.id, [event("now", newest, { value: 80 })]);
      assert.deepEqual(
        (
          await sent(feed.id, [
            event("recent", newest - MINUTE, { value: 20 }),
            event("old", start + MINUTE, { value: 10 }),
          ])
        ).map((r) => r.result),
        ["accepted", "accepted"],
      );
      const view = await ok<MachineFeedView>("GET", at(`/${feed.id}`));
      assert.deepEqual(view.signals[0]?.last_good, {
        reading: { kind: "number", value: 80, unit: "°C" },
        observed_at: iso(newest),
      });
      assert.deepEqual(
        (await facts(feed.id)).map((e) => [e.id, e.evidence]),
        [
          ["now", "live"],
          ["old", "late"],
          ["recent", "late"],
        ],
      );
      const then = await coverage(feed.id, start, start + 30 * MINUTE);
      assert.equal(then.last_valid_at, iso(start + MINUTE), "as it was then");
      assert.deepEqual([then.events.late, then.events.live], [1, 0]);

      // Two at one moment: whichever came first, the same one is current.
      const tied = async (ids: string[]) => {
        const other = await feedOn();
        const moment = now();
        for (const id of ids)
          await sent(other.id, [
            event(id, moment, { value: id === "x" ? 1 : 2 }),
          ]);
        const { signals } = await ok<MachineFeedView>(
          "GET",
          at(`/${other.id}`),
        );
        return signals[0]?.last_good?.reading;
      };
      assert.deepEqual(await tied(["x", "y"]), await tied(["y", "x"]));
    });

    it("from before the replay bound repair nothing, and say so", async () => {
      const feed = await feedOn();
      const start = now();
      await beats(feed.id);
      ahead = MACHINE_REPLAY_MS + 2 * HOUR;
      await beats(feed.id);
      const reach = now() - MACHINE_REPLAY_MS;
      const [old, kept] = await sent(feed.id, [
        event("old", reach - MINUTE),
        event("kept", reach + MINUTE),
      ]);
      assert.deepEqual(
        [old?.result, old?.evidence, old?.evidence_reason, kept?.evidence],
        ["accepted", "not_eligible", "time_too_old", "late"],
      );
      assert.match(old?.evidence_message ?? "", /more than 7 days/);
      const say = (id: string, from: number, until: number) => ({
        period_id: id,
        from: iso(from),
        until: iso(until),
        says: "sent",
      });
      const { periods } = await beats(feed.id, [
        say("too-old", start, reach - MINUTE),
        say("partly", start, reach + HOUR),
      ]);
      assert.deepEqual(
        periods.map((p) => p.reason),
        ["period_too_old", null],
      );
      const counts = Date.parse(periods[1]?.counts?.from ?? "");
      assert.ok(Math.abs(counts - reach) < MINUTE);
      const answer = await coverage(feed.id, start);
      assert.deepEqual(
        answer.gaps.map((g) => [g.cause, g.can_fill]),
        [
          ["missed", false],
          ["missed", true],
        ],
        "past the bound for good, then what can still come",
      );
      assert.equal(answer.events.not_eligible, 1);
      assert.equal(answer.last_valid_at, iso(reach + MINUTE));
      // Kept answers don't age.
      ahead += 2 * HOUR;
      assert.deepEqual(await sent(feed.id, [event("kept", reach + MINUTE)]), [
        { ...kept, repeated: true },
      ]);
    });

    it("sent again, at once or after a restart, answer as first and change nothing", async () => {
      const feed = await feedOn();
      const start = now();
      await beats(feed.id);
      await pause();
      // A real server has the real clock, so this gap is a short one.
      const gap = [3, 1, 4, 0, 2].map((n) => event(`r-${n}`, start + n * 2));
      const periods = [
        {
          period_id: "r",
          from: iso(start),
          until: iso(start + 10),
          says: "sent",
        },
      ];
      const together = await Promise.all([
        ...[0, 1, 2, 3].map((n) =>
          sent(feed.id, [...gap.slice(n), ...gap.slice(0, n)]),
        ),
        beats(feed.id, periods),
        beats(feed.id, periods),
      ]);
      const receipts = together.slice(0, 4) as Awaited<
        ReturnType<typeof sent>
      >[];
      assert.equal(
        receipts.flat().filter((r) => !r.repeated).length,
        gap.length,
      );
      const state = async () =>
        (
          await h.pool.query(
            `SELECT (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM machine_event e WHERE feed_id = $1) AS events,
                    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM machine_period p WHERE feed_id = $1) AS periods`,
            [feed.id],
          )
        ).rows[0];
      const before = await state();
      assert.equal(before.events.length, gap.length);
      assert.equal(before.periods.length, 1);
      const answers: unknown[] = [];
      for (const _ of [1, 2]) {
        const server = startServer(h.appPool.options.connectionString ?? "");
        try {
          const base = await server.listening;
          const again = await ask<MachineReceipts>(
            bridge.headers,
            "POST",
            to(feed.id),
            { events: gap },
            base,
          );
          assert.ok(again.body.receipts.every((r) => r.repeated));
          const told = await ask<MachineHeartbeatReceipt>(
            bridge.headers,
            "POST",
            to(feed.id, "/heartbeat"),
            { sent_at: iso(Date.now()), periods },
            base,
          );
          assert.equal(told.body.periods[0]?.repeated, true);
          answers.push([again.body, told.body.periods]);
        } finally {
          server.child.kill("SIGKILL");
          await server.exited;
        }
      }
      assert.deepEqual(answers[0], answers[1]);
      assert.deepEqual(await state(), before);
      const [clash] = await sent(feed.id, [event("r-0", start, { value: 99 })]);
      assert.equal(clash?.reason, "event_id_reused");
    });

    it("write to the machine tables alone", async () => {
      const feed = await feedOn();
      const start = now();
      await beats(feed.id);
      ahead = 3 * HOUR;
      const before = await consequences();
      await sent(feed.id, [
        event("2", start + 2 * HOUR, { value: 99 }),
        event("1", start + HOUR),
        event("3", start - HOUR),
        event("4", start + HOUR, { unit: "°F" }),
        event("5", start - MACHINE_REPLAY_MS),
        event("6", now()),
      ]);
      await beats(feed.id, [
        {
          period_id: "all",
          from: iso(start),
          until: iso(now()),
          says: "sent",
        },
      ]);
      await coverage(feed.id, start);
      assert.deepEqual(await consequences(), before);
    });
  });

  it("calls an event from before Hum kept it neither live nor late", async () => {
    const feed = await feedOn();
    await sent(feed.id, [event("new", now())]);
    await asAda((tx) =>
      tx.client.query(
        `INSERT INTO machine_event (site_id, feed_id, event_id, sent, observed_at, received_at,
           result, signal_id, mapping_id, asset_id)
         SELECT site_id, feed_id, 'before', sent, observed_at, received_at, result, signal_id, mapping_id, asset_id
         FROM machine_event WHERE feed_id = $1`,
        [feed.id],
      ),
    );
    assert.deepEqual(
      (await listed(feed.id)).map((e) => [e.event_id, e.evidence]).sort(),
      [
        ["before", "unrecorded"],
        ["new", "live"],
      ],
    );
    const { tests } = await ok<{ tests: { evidence: string }[] }>(
      "POST",
      at(`/${feed.id}/tests`),
      event("t", now()),
    );
    assert.deepEqual(
      tests.map((t) => t.evidence),
      ["test"],
    );
    const { events } = await coverage(feed.id);
    assert.deepEqual([events.live, events.unrecorded], [1, 1]);
  });

  it("takes only a window it can answer", async () => {
    const feed = await feedOn();
    const path = at(`/${feed.id}/coverage`);
    const month = iso(now() - 32 * 24 * HOUR);
    for (const query of [
      "?from=yesterday",
      `?from=${iso(now() + HOUR)}`,
      `?from=${month}`,
      `?from=${iso(now())}&until=${iso(now() - HOUR)}`,
      "?from=2026-12-03T08:00:00Z&from=2026-12-03T08:00:00Z",
      "?feed=x",
    ]) {
      const { status } = await ask(ada, "GET", path + query);
      assert.equal(status, 400, query);
    }
    // A time still to come is cut to now, so nothing is said of it.
    const answer = await coverage(feed.id, now() - HOUR, now() + HOUR);
    assert.equal(answer.until, answer.as_of);
  });

  it("checks the key, site and role at every heartbeat and read", async () => {
    const from = await sender("Cut Bridge");
    const feed = await feedOn({ from });
    const path = `/${feed.id}/coverage`;
    const other = await sender("Other Bridge");
    const body = { sent_at: iso(now()) };
    for (const [who, url, status, code] of [
      [other.headers, to(feed.id, "/heartbeat"), 404, "not_found"],
      [from.headers, to(feed.id, "/heartbeat", east), 404, "not_found"],
      [from.headers, to(randomUUID(), "/heartbeat"), 404, "not_found"],
      [ada, to(feed.id, "/heartbeat"), 403, "role_refused"],
    ] as const) {
      const answer = await ask<{ error: string }>(who, "POST", url, body);
      assert.deepEqual([answer.status, answer.body.error], [status, code]);
    }
    const admin = await personWith("Una Admin", home, ["Admin"]);
    const una = await signedIn(admin);
    assert.equal((await ask(una, "GET", at(path))).status, 200);
    await asAda(async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id FROM site_member WHERE person_id = $1",
        [admin],
      );
      await updateRecord(tx, "site_member", rows[0].id, { roles: ["Viewer"] });
    });
    assert.equal((await ask(una, "GET", at(path))).status, 403);
    assert.equal((await ask(from.headers, "GET", at(path))).status, 403);

    assert.equal((await beat(feed.id, body, from)).status, 200);
    assert.equal((await coverage(feed.id)).health.state, "connected");
    const revoked = await ask(
      ada,
      "POST",
      `/api/agents/${from.id}/keys/${from.keyId}/revoke`,
    );
    assert.equal(revoked.status, 200);
    const refused = await beat(feed.id, body, from);
    assert.deepEqual(
      [refused.status, refused.body.error],
      [401, "key_refused"],
    );
    assert.equal(
      (await coverage(feed.id)).health.state,
      "missing",
      "no longer connected, though its last heartbeat isn't due yet",
    );
  });

  it("keeps who changed the heartbeat in the audit trail, and refuses an older look", async () => {
    const feed = await feedOn({ heartbeat: null });
    const path = at(`/${feed.id}/heartbeat`);
    const set = { version: feed.version, heartbeat_seconds: 90 };
    const changed = await ok<MachineFeedView>("PUT", path, set);
    assert.equal(changed.version, feed.version + 1);
    assert.deepEqual(await ok("PUT", path, set), changed, "sent again");
    const stale = await ask<{ error: string }>(ada, "PUT", path, {
      ...set,
      heartbeat_seconds: 30,
    });
    assert.deepEqual([stale.status, stale.body.error], [409, "changed"]);
    for (const heartbeat_seconds of [9, 86_401, 30.5, "60", undefined])
      assert.equal(
        (
          await ask(ada, "PUT", path, {
            version: changed.version,
            heartbeat_seconds,
          })
        ).status,
        400,
      );
    const res = await h.app.request(
      `http://hum.test/api/sites/${home}/audit?kind=Settings`,
      { headers: callHeaders(ada) },
    );
    assert.match(await res.text(), /Heartbeat expected, in seconds/);
  });

  it("exports the evidence, and restores it with no feed connected or covered since", async (t) => {
    const from = await sender("Export gateway");
    const feed = await feedOn({ from });
    await beat(feed.id, { sent_at: iso(now()) }, from);
    await pause();
    await send(feed.id, [event("kept", now())], from);
    await beat(
      feed.id,
      {
        sent_at: iso(now()),
        periods: [
          {
            period_id: "gone",
            from: iso(now() - 5),
            until: iso(now() - 2),
            says: "lost",
          },
        ],
      },
      from,
    );
    const dir = await mkdtemp(join(tmpdir(), "hum-gaps-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "export.zip");
    server.migrations = migrationFiles();
    assert.ok((await exported(h.pool, h.admin, path)).ok);
    const backup = Date.now();
    const files = await readArchive(path);
    const text = (name: string) =>
      Buffer.from(files.get(`records/${name}.jsonl`) ?? []).toString();
    assert.match(text("machine_period"), /"period_id":"gone"/);
    assert.match(text("machine_heartbeat"), new RegExp(feed.id));
    assert.match(text("machine_heartbeat_sent"), /"answer":"counted"/);
    assert.match(text("machine_event"), /"evidence":"live"/);

    const db = await restoreDatabase();
    t.after(() => db.close());
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok);
    const client = await db.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check,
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
    const restored = services(db.app).machineFeeds;
    const read = async () => {
      const answer = await restored.coverage(h.admin, home, feed.id, {});
      assert.ok("health" in answer, JSON.stringify(answer));
      return answer;
    };
    const off = await read();
    assert.equal(off.health.state, "off");
    const open = off.gaps.at(-1);
    assert.deepEqual([open?.cause, open?.until], ["off", null]);
    assert.ok(Date.parse(open?.from ?? "") <= backup, "from the backup on");
    assert.equal(off.signals[0]?.last_valid?.evidence, "live");
    assert.notEqual(off.signals[0]?.in_force.at(-1)?.until, null);

    const view = await restored.detail(h.admin, home, feed.id);
    assert.ok("signals" in view);
    const on = await restored.turnOn(h.admin, home, feed.id, seen(view));
    assert.ok("state" in on && on.state === "on");
    const after = await read();
    assert.equal(after.health.state, "missing", "on isn't connected");
    assert.deepEqual(
      after.gaps.slice(-2).map((g) => [g.cause, g.can_fill]),
      [
        ["off", false],
        ["missed", true],
      ],
      "and the time between stays uncovered",
    );
  });
});
