import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type {
  AssetMachineSignals,
  MachineCoverage,
  MachineFeedView,
  MachineHeartbeatReceipt,
} from "@hum/session";
import {
  DAY,
  type Event,
  event,
  HOUR,
  iso,
  MINUTE,
  type Plant,
  pause,
  SECOND,
  startPlant,
} from "./machine-harness.ts";
import { startServer } from "./server-process.ts";

/** Which machine events are evidence, whatever their sender was answered (#1737). */

describe("the evidence a machine event is", () => {
  let p: Plant;
  before(async () => {
    p = await startPlant();
  });
  afterEach(() => {
    p.clock.at = null;
    p.clock.ahead = 0;
  });
  after(() => p?.h.close());

  const evidence = async (feed: string) =>
    Object.fromEntries(
      (await p.listed(feed)).map((e) => [e.event_id, e.evidence]),
    );
  const coverage = (feed: string, from: number, until?: number) =>
    p.ok<MachineCoverage>(
      "GET",
      p.at(
        `/${feed}/coverage?${new URLSearchParams({
          from: iso(from),
          ...(until !== undefined && { until: iso(until) }),
        })}`,
      ),
    );
  const detail = (feed: string) =>
    p.ok<MachineFeedView>("GET", p.at(`/${feed}`));

  it("uses the machine at window end when a signal moves", async () => {
    const { feed, first, second } = await p.changed({ asset_id: p.spare });
    p.clock.ahead = HOUR;
    await p.send(feed.id, [event("before", first), event("after", second)]);
    const then = await coverage(feed.id, first - MINUTE, first + 1);
    assert.deepEqual(then.signals[0]?.last_valid, {
      reading: { kind: "number", value: 71.5, unit: "°C" },
      observed_at: iso(first),
      evidence: "late",
      mapping: 1,
    });
    assert.equal(then.last_valid_at, iso(first));
    assert.equal((await coverage(feed.id, first, second)).last_valid_at, null);
    assert.equal((await coverage(feed.id, first)).last_valid_at, iso(second));
  });

  it("counts unusable times once at receipt even for unknown signals", async () => {
    const feed = await p.feedOn();
    const received = p.now();
    p.clock.at = received;
    const limit = received + 5 * MINUTE;
    const unknown = { signal: "unknown" };
    const receipts = await p.send(feed.id, [
      event("edge", limit, unknown),
      event("masked", limit + 1, unknown),
      event("ahead", limit + 1),
      event("invalid", received, { observed_at: "invalid" }),
    ]);
    assert.deepEqual(
      receipts.map((r) => r.reason),
      ["unknown_signal", "unknown_signal", "time_ahead", "time_invalid"],
    );
    p.clock.at = limit + MINUTE;
    const count = async (from: number, until: number) =>
      (await coverage(feed.id, from, until)).events.rejected;
    assert.deepEqual(
      [
        await count(received, limit),
        await count(limit, limit + 1),
        await count(limit + 1, limit + 2),
        await count(received, limit + 2),
      ],
      [3, 1, 0, 4],
    );
  });

  describe("in one delivery", () => {
    /** A feed that has been on for a minute. */
    async function running(names?: string[]) {
      const feed = await p.feedOn(names);
      p.clock.ahead = MINUTE;
      return { id: feed.id, at: p.now() - 50 * SECOND };
    }

    it("is never live when one from its signal that came before it is newer", async () => {
      const { id, at } = await running();
      await p.send(id, [event("new", at + 30 * SECOND), event("old", at)]);
      assert.deepEqual(await evidence(id), { new: "live", old: "late" });
    });

    it("is live throughout when sent in order, two at one moment included", async () => {
      const { id, at } = await running();
      await p.send(
        id,
        [0, 1, 1, 2, 3].map((n, i) => event(`e-${i}`, at + n * SECOND)),
      );
      assert.deepEqual(
        new Set(Object.values(await evidence(id))),
        new Set(["live"]),
      );
    });

    it("is what it would be had each event come by itself", async () => {
      const on = (signal: string, e: Event): Event => ({ ...e, signal });
      const sample = (at: number): Event[] => [
        ...[0, 1, 2, 3, 3].map((n, i) => event(`t-${i}`, at + n * SECOND)),
        ...[1, 2, 2, 5].map((n, i) =>
          on("oil", event(`o-${i}`, at + n * SECOND)),
        ),
        // Later than all of them, and no good: they move nothing.
        event("held", at + 20 * SECOND, { quality: "uncertain" }),
        event("wrong", at + 21 * SECOND, { unit: "°F" }),
        event("unread", at + 22 * SECOND, { value: "hot" }),
        on("nobody", event("unknown", at + 23 * SECOND)),
        { ...event("refused", at + 24 * SECOND), extra: 1 } as Event,
        // The same again, and other values under an ID.
        event("t-1", at + SECOND),
        event("t-2", at + 25 * SECOND),
      ];
      // A small fixed generator, so a failure comes back.
      let seed = 1737;
      const random = () => {
        seed = (seed * 48271) % 2147483647;
        return seed / 2147483647;
      };
      for (let round = 0; round < 6; round += 1) {
        p.clock.ahead = 0;
        const together = await running(["temp", "oil"]);
        const apart = await running(["temp", "oil"]);
        const order = sample(together.at)
          .map((e) => ({ e, r: round === 0 ? 0 : random() }))
          .sort((a, b) => a.r - b.r)
          .map(({ e }) => e);
        const receipts = await p.send(together.id, order);
        const one: typeof receipts = [];
        for (const e of order) one.push(...(await p.send(apart.id, [e])));
        const plain = (rs: typeof receipts) =>
          rs.map(({ received_at, ...r }) => r);
        assert.deepEqual(plain(receipts), plain(one), `round ${round}`);
        assert.deepEqual(
          await evidence(together.id),
          await evidence(apart.id),
          `round ${round}: ${order.map((e) => e.event_id)}`,
        );
      }
    });

    it("is never live when the signal moved to another machine and has a newer one there", async () => {
      const feed = await p.feedOn();
      // A clock 2 minutes fast, then the signal moves.
      await p.send(feed.id, [event("fast", p.now() + 2 * MINUTE)]);
      await pause();
      const moved = await p.turn(
        await p.edit(feed, { asset_id: p.spare }),
        "on",
      );
      await pause();
      await p.send(moved.id, [event("after", p.now())]);
      assert.deepEqual(await evidence(feed.id), {
        fast: "live",
        after: "late",
      });
    });

    it("crosses a change of machine with each part read as it was then", async () => {
      const { feed, first, second } = await p.changed({ asset_id: p.spare });
      const receipts = await p.send(feed.id, [
        event("b", second),
        event("a", first),
        event("c", second + 1),
      ]);
      assert.deepEqual(await evidence(feed.id), {
        a: "late",
        b: "live",
        c: "live",
      });
      assert.deepEqual(
        receipts.map((r) => r.evidence_mapping),
        [2, 1, 2],
      );
    });

    it("stays what it was when the delivery comes again, at once or after a restart", async () => {
      const feed = await p.feedOn();
      const at = p.now();
      await pause();
      const batch = [3, 0, 2, 5].map((n) => event(`r-${n}`, at + n));
      const first = await p.send(feed.id, batch);
      assert.deepEqual(
        first.map((r) => r.evidence),
        ["live", "late", "late", "live"],
      );
      const rows = async () =>
        (
          await p.h.pool.query(
            "SELECT to_jsonb(e) AS row FROM machine_event e WHERE feed_id = $1 ORDER BY id",
            [feed.id],
          )
        ).rows;
      const saved = await rows();
      const again = first.map((r) => ({ ...r, repeated: true }));
      for (const answer of await Promise.all(
        [1, 2, 3, 4].map(() => p.send(feed.id, batch)),
      ))
        assert.deepEqual(answer, again);
      const server = startServer(p.h.appPool.options.connectionString ?? "");
      try {
        const base = await server.listening;
        assert.deepEqual(await p.send(feed.id, batch, "", base), again);
      } finally {
        server.child.kill("SIGKILL");
        await server.exited;
      }
      assert.deepEqual(await rows(), saved);
    });

    it("follows the order deliveries were saved in when several come at once", async () => {
      const { id, at } = await running();
      await Promise.all(
        [4, 1, 6, 3, 0, 5, 2, 7].map((n) =>
          p.send(id, [
            event(`x-${n}-b`, at + n * SECOND + 500),
            event(`x-${n}-a`, at + n * SECOND),
          ]),
        ),
      );
      const { rows } = await p.h.pool.query<{ at: Date; event_id: string }>(
        "SELECT event_id, observed_at AS at FROM machine_event WHERE feed_id = $1 ORDER BY sync_seq",
        [id],
      );
      const told = await evidence(id);
      assert.equal(rows.length, 16);
      let newest = 0;
      for (const row of rows) {
        const moment = row.at.getTime();
        assert.equal(
          told[row.event_id],
          moment >= newest ? "live" : "late",
          row.event_id,
        );
        newest = Math.max(newest, moment);
      }
    });
  });

  describe("apart from what its sender is answered", () => {
    it("is none for a time no approved setup covers, or more than 7 days ago", async () => {
      const before = p.now() - SECOND;
      await pause();
      const feed = await p.feedOn();
      const old = p.now() - 8 * DAY;
      const facts = (
        await p.send(feed.id, [
          event("before", before, { value: 90 }),
          event("old", old, { value: 91 }),
          event("bad", before, { unit: "°F" }),
          event("ahead", p.now() + HOUR),
          event("live", p.now(), { value: 40 }),
        ])
      ).map((r) => [
        r.event_id,
        r.result,
        r.evidence,
        r.evidence_reason,
        r.evidence_mapping,
        r.evidence_message !== null,
      ]);
      assert.deepEqual(facts, [
        [
          "before",
          "accepted",
          "not_eligible",
          "mapping_not_in_force",
          null,
          true,
        ],
        ["old", "accepted", "not_eligible", "time_too_old", null, true],
        ["bad", "rejected", "not_eligible", "mapping_not_in_force", null, true],
        ["ahead", "rejected", "rejected", "time_ahead", null, true],
        ["live", "accepted", "live", null, 1, false],
      ]);
    });

    it("never becomes a last good reading, coverage or a last valid observation when it isn't eligible", async () => {
      const place = await p.machine("M-310", "Mixer Motor");
      const before = p.now() - SECOND;
      await pause();
      const made = await p.newFeed(["temp"], place);
      await p.ok("PUT", p.at(`/${made.id}/heartbeat`), {
        version: made.version,
        heartbeat_seconds: 60,
      });
      const feed = await p.turn(await detail(made.id), "on");
      await p.send(feed.id, [
        event("before", before),
        event("old", p.now() - 8 * DAY),
      ]);
      const gaps = async () =>
        (await coverage(feed.id, before - HOUR)).gaps.map((g) => g.cause);
      const answer = await coverage(feed.id, before - HOUR);
      assert.deepEqual(
        [answer.covered, answer.last_valid_at, answer.signals[0]?.last_valid],
        [[], null, null],
      );
      assert.deepEqual(answer.events, {
        live: 0,
        late: 0,
        unrecorded: 0,
        held: 0,
        rejected: 0,
        not_eligible: 1,
      });
      assert.deepEqual(await gaps(), ["off", "missed"]);
      assert.equal((await detail(feed.id)).signals[0]?.last_good, null);
      const machine = () =>
        p.ok<AssetMachineSignals>(
          "GET",
          `/api/sites/${p.home}/assets/${place}/machine-signals`,
        );
      assert.deepEqual((await machine()).signals, []);

      // An earlier good one shows once an older but eligible reading came.
      await p.send(feed.id, [event("good", p.now(), { value: 44 })]);
      assert.deepEqual((await machine()).signals[0]?.reading, {
        kind: "number",
        value: 44,
        unit: "°C",
      });
    });

    it("is read with the setup that was approved then, not the one its sender was answered with", async () => {
      const { feed, first, between } = await p.changed({
        asset_id: p.spare,
        unit: "°F",
      });
      const receipts = await p.send(feed.id, [
        event("a", first),
        event("b", first, { unit: "°F", value: 160 }),
        event("c", between, { unit: "°F", value: 161 }),
      ]);
      assert.deepEqual(
        receipts.map((r) => [
          r.result,
          r.mapping,
          r.evidence,
          r.evidence_reason,
          r.evidence_mapping,
        ]),
        [
          ["rejected", 2, "late", null, 1],
          ["accepted", 2, "rejected", "unit_wrong", 1],
          ["accepted", 2, "not_eligible", "mapping_not_in_force", null],
        ],
      );
      const list = Object.fromEntries(
        (await p.listed(feed.id)).map((e) => [e.event_id, e]),
      );
      assert.deepEqual(
        [
          list.a?.reading,
          list.a?.original?.reading,
          list.a?.original?.asset.id,
          list.a?.original?.read_with.number,
        ],
        [null, { kind: "number", value: 71.5, unit: "°C" }, p.motor, 1],
      );
      assert.equal(list.b?.original?.reading, null);
      assert.equal(list.c?.original, null);
      const view = await detail(feed.id);
      assert.equal(
        view.signals[0]?.last_good,
        null,
        "nothing valid was read with the setup of now",
      );
      const { signals } = await coverage(feed.id, first - HOUR);
      assert.equal(
        signals[0]?.last_valid,
        null,
        "the signal has moved, and that reading is the other machine's",
      );

      const same = await p.changed({ unit: "°F" });
      await p.send(same.feed.id, [
        event("a", same.first),
        event("b", same.between, { unit: "°F", value: 161 }),
      ]);
      assert.deepEqual(
        (await coverage(same.feed.id, same.first - HOUR)).signals[0]
          ?.last_valid,
        {
          reading: { kind: "number", value: 71.5, unit: "°C" },
          observed_at: iso(same.first),
          evidence: "late",
          mapping: 1,
        },
      );
    });

    it("is a test's own on the test address", async () => {
      const feed = await p.feedOn();
      const [receipt] = await p.send(
        feed.id,
        [event("t", p.now() - 8 * DAY)],
        "/test",
      );
      assert.deepEqual(
        [receipt?.result, receipt?.evidence, receipt?.evidence_mapping],
        ["accepted", "test", null],
      );
    });
  });

  describe("of a refused event, while a change waits for an Admin", () => {
    /** Each table's rows, apart from those a call itself, or a server's timed sweep, moves. */
    async function tables() {
      const { rows } = await p.h.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
           AND table_name NOT IN ('agent_key', 'auth_session', 'sync_transaction')`,
      );
      const found: Record<string, unknown> = {};
      for (const { table_name } of rows)
        found[table_name] = (
          await p.h.pool.query(
            `SELECT count(*) AS n, md5(coalesce(string_agg(t::text, '' ORDER BY t::text), '')) AS all
             FROM "${table_name}" t
             ${table_name === "hum_event" ? "WHERE kind <> 'work_due_sweep'" : ""}`,
          )
        ).rows[0];
      assert.ok(found.machine_event && found.hum_event && found.work_order);
      return found;
    }
    /** All that could show it: each table, and each read. */
    async function everything(feed: string, from: number) {
      const window = `from=${encodeURIComponent(iso(from))}&until=${encodeURIComponent(iso(from + HOUR))}`;
      const { as_of, ...known } = await p.ok<MachineCoverage>(
        "GET",
        p.at(`/${feed}/coverage?${window}`),
      );
      return {
        tables: await tables(),
        coverage: known,
        feed: await detail(feed),
        events: await p.listed(feed),
        machine: await p.ok<AssetMachineSignals>(
          "GET",
          `/api/sites/${p.home}/assets/${p.motor}/machine-signals`,
        ),
      };
    }
    /** An event read before the change, one after it, and the feed that waits. */
    async function waiting() {
      const before = await p.feedOn();
      await p.send(before.id, [event("kept", p.now(), { value: 30 })]);
      await pause();
      const first = p.now();
      await pause();
      const feed = await p.edit(before, { asset_id: p.spare, unit: "°F" });
      await pause();
      return { feed, first, between: p.now() };
    }
    const refused = (event_id: string) => ({
      event_id,
      result: "refused",
      reason: "signal_not_approved",
      message:
        "Not saved. This signal changed, and an Admin hasn’t turned the change on yet.",
      received_at: null,
      mapping: null,
      repeated: false,
      evidence: null,
      evidence_reason: null,
      evidence_message: null,
      evidence_mapping: null,
    });

    it("is none, and nothing anywhere shows it", async () => {
      const { feed, first, between } = await waiting();
      const batch = [
        event("v1", first),
        event("v2", between, { unit: "°F" }),
        event("v1", first, { value: 12 }),
      ];
      const was = await everything(feed.id, first - HOUR);
      const answer = [refused("v1"), refused("v2"), refused("v1")];
      assert.deepEqual(await p.send(feed.id, batch), answer);
      assert.deepEqual(await everything(feed.id, first - HOUR), was);

      await p.edit(feed, { asset_id: p.spare, measures: "Winding" });
      const third = await everything(feed.id, first - HOUR);
      assert.deepEqual(await p.send(feed.id, batch), answer);
      assert.deepEqual(await everything(feed.id, first - HOUR), third);

      // Nobody ever approves it.
      p.clock.ahead = 20 * DAY;
      assert.deepEqual(await p.send(feed.id, batch), answer);
      assert.deepEqual(
        (await p.listed(feed.id)).map((e) => e.event_id),
        ["kept"],
      );
    });

    it("leaves its ID free, and is judged by the mapping of its time once the change is on", async () => {
      const { feed, first, between } = await waiting();
      const batch = [
        event("same", first),
        event("other", first),
        event("between", between, { unit: "°F" }),
      ];
      await p.send(feed.id, batch);
      await p.turn(feed, "on");
      const was = await tables();
      const retry = [batch[0], event("other", first, { value: 12 }), batch[2]];
      const server = startServer(p.h.appPool.options.connectionString ?? "");
      let saved: Awaited<ReturnType<typeof p.send>>;
      try {
        const base = await server.listening;
        saved = await p.send(feed.id, retry as Event[], "", base);
      } finally {
        server.child.kill("SIGKILL");
        await server.exited;
      }
      assert.deepEqual(
        saved.map((r) => [
          r.event_id,
          r.result,
          r.mapping,
          r.repeated,
          r.evidence,
          r.evidence_mapping,
        ]),
        [
          ["same", "rejected", 2, false, "late", 1],
          ["other", "rejected", 2, false, "late", 1],
          ["between", "accepted", 2, false, "not_eligible", null],
        ],
      );
      assert.deepEqual(
        await p.send(feed.id, retry as Event[]),
        saved.map((r) => ({ ...r, repeated: true })),
      );
      const { events } = await coverage(feed.id, first - HOUR);
      assert.deepEqual([events.late, events.not_eligible], [2, 1]);
      const now = await tables();
      assert.deepEqual(
        Object.keys(now)
          .filter(
            (name) => JSON.stringify(now[name]) !== JSON.stringify(was[name]),
          )
          .sort(),
        ["machine_event", "machine_event_repeat"],
        "and nothing acted on it",
      );
    });

    it("is still asked who sends it, and whether the feed is on", async () => {
      const { feed, first } = await waiting();
      const events = [event("v1", first)];
      const post = async (path: string) => {
        const { status, body } = await p.ask<{ error?: string }>(
          p.gateway(feed.id),
          "POST",
          path,
          { events },
        );
        return [status, body.error];
      };
      const east = (await p.h.createSite("East Plant", [])).id;
      assert.deepEqual(await post(p.to(feed.id).replace(p.home, east)), [
        404,
        "not_found",
      ]);
      const off = await p.turn(await detail(feed.id), "off");
      assert.deepEqual(await post(p.to(feed.id)), [403, "feed_off"]);
      await p.turn(off, "on");
      await p.asAda((tx) =>
        tx.client.query(
          "UPDATE agent_key SET revoked_at = now(), revoked_by = created_by::uuid WHERE agent_id = (SELECT sender_id FROM machine_feed WHERE id = $1)",
          [feed.id],
        ),
      );
      assert.equal((await post(p.to(feed.id)))[0], 401);
      assert.equal((await p.listed(feed.id)).length, 1);
    });

    it("can't be evidence once approval took more than 7 days", async () => {
      const { feed, first } = await waiting();
      await p.send(feed.id, [event("v1", first)]);
      await p.turn(feed, "on");
      p.clock.ahead = 8 * DAY;
      const [late] = await p.send(feed.id, [event("v1", first)]);
      assert.deepEqual(
        [late?.result, late?.mapping, late?.evidence, late?.evidence_reason],
        ["rejected", 2, "not_eligible", "time_too_old"],
      );
    });
  });

  describe("a period called sent, while a change waits for an Admin", () => {
    const says = (
      period_id: string,
      from: number,
      until: number,
      word = "sent",
    ) => ({
      period_id,
      from: iso(from),
      until: iso(until),
      says: word,
    });
    async function beat(
      feed: string,
      periods: ReturnType<typeof says>[],
      base?: string,
    ) {
      const { status, body } = await p.ask<MachineHeartbeatReceipt>(
        p.gateway(feed),
        "POST",
        p.to(feed, "/heartbeat"),
        { sent_at: iso(p.now()), periods },
        base,
      );
      assert.equal(status, 200, JSON.stringify(body));
      return body;
    }
    const told = (body: MachineHeartbeatReceipt) =>
      body.periods.map((r) => [r.period_id, r.result, r.reason, r.repeated]);
    const gaps = async (feed: string, from: number, until: number) =>
      (
        await p.ok<MachineCoverage>(
          "GET",
          p.at(
            `/${feed}/coverage?from=${encodeURIComponent(iso(from))}&until=${encodeURIComponent(iso(until))}`,
          ),
        )
      ).gaps.map((g) => g.cause);
    /** A feed that expects heartbeats, with a gap its sender can fill. */
    async function gapped(names?: string[]) {
      const on = await p.feedOn(names);
      const feed = await p.ok<MachineFeedView>(
        "PUT",
        p.at(`/${on.id}/heartbeat`),
        { version: on.version, heartbeat_seconds: 60 },
      );
      await pause();
      const from = p.now();
      await pause();
      const until = p.now();
      await pause();
      return { feed, from, until };
    }
    const waits = ["period", "refused", "signal_not_approved", false];

    it("is refused, and closes the gap only once the events came after approval", async () => {
      for (const restarted of [false, true]) {
        const { feed, from, until } = await gapped();
        const events = [event("v1", from + 5)];
        const before = says("before", from - 1, from);
        const [first] = (await beat(feed.id, [before])).periods;
        assert.equal(first?.result, "saved");
        const waiting = await p.edit(feed, { unit: "°F" });
        assert.equal((await p.send(feed.id, events))[0]?.result, "refused");
        const word = says("period", from, until);
        const body = await beat(feed.id, [word, word, before]);
        assert.equal(body.heartbeat, "counted", "the sender is there");
        assert.deepEqual(told(body), [
          waits,
          waits,
          ["before", "saved", null, true],
        ]);
        assert.match(body.periods[0]?.message ?? "", /^Not saved\. .*Admin/);
        assert.deepEqual(body.periods[2], { ...first, repeated: true });
        assert.deepEqual(
          [body.periods[0]?.counts, body.periods[0]?.received_at],
          [null, null],
        );
        const saved = await p.h.pool.query(
          "SELECT period_id FROM machine_period WHERE feed_id = $1",
          [feed.id],
        );
        assert.deepEqual(saved.rows, [{ period_id: "before" }]);
        assert.deepEqual(await gaps(feed.id, from, until), ["missed"]);

        await p.turn(waiting, "on");
        await pause();
        const server = restarted
          ? startServer(p.h.appPool.options.connectionString ?? "")
          : null;
        try {
          const base = await server?.listening;
          const [late] = await p.send(feed.id, events, "", base);
          assert.deepEqual(
            [late?.evidence, late?.evidence_mapping],
            ["late", 1],
          );
          assert.deepEqual(
            await gaps(feed.id, from, until),
            ["missed"],
            "events alone fill nothing",
          );
          // Its ID was free, for other values too.
          const other = says("period", from - 1, until);
          assert.deepEqual(told(await beat(feed.id, [other], base)), [
            ["period", "saved", null, false],
          ]);
          assert.deepEqual(told(await beat(feed.id, [other], base)), [
            ["period", "saved", null, true],
          ]);
        } finally {
          server?.child.kill("SIGKILL");
          await server?.exited;
        }
        assert.deepEqual(await gaps(feed.id, from, until), []);
      }
    });

    it("is refused for one waiting signal among others, until that one is removed", async () => {
      const { feed, from, until } = await gapped(["temp", "oil"]);
      const waiting = await p.edit(feed, { unit: "°F" });
      const [oil] = await p.send(feed.id, [
        { ...event("o", from + 5), signal: "oil" },
      ]);
      assert.equal(oil?.evidence, "live", "the other still sends");
      const word = says("period", from, until);
      assert.deepEqual(told(await beat(feed.id, [word])), [waits]);
      const signal = waiting.signals.find((s) => s.name === "temp");
      await p.ok(
        "DELETE",
        p.at(`/${feed.id}/signals/${signal?.id}?mapping=${signal?.mapping}`),
      );
      assert.deepEqual(told(await beat(feed.id, [word])), [
        ["period", "saved", null, false],
      ]);
      assert.deepEqual(await gaps(feed.id, from, until), []);
    });

    it("is refused for a signal added since, and never stops what was lost", async () => {
      const { feed, from, until } = await gapped();
      const more = await p.addSignal(feed.id, "oil");
      assert.deepEqual(
        told(
          await beat(feed.id, [
            says("period", from, until),
            says("gone", from, until, "lost"),
          ]),
        ),
        [waits, ["gone", "saved", null, false]],
      );
      assert.deepEqual(await gaps(feed.id, from, until), ["lost"]);
      await p.turn(more, "on");
      assert.deepEqual(
        told(await beat(feed.id, [says("period", from, until)])),
        [["period", "saved", null, false]],
      );
      assert.deepEqual(await gaps(feed.id, from, until), ["lost"], "for good");
    });
  });
});
