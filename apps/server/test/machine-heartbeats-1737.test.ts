import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, describe, it } from "node:test";
import type {
  MachineCoverage,
  MachineFeedView,
  MachineHeartbeatReceipt,
} from "@hum/session";
import {
  iso,
  MINUTE,
  type Plant,
  pause,
  SECOND,
  startPlant,
} from "./machine-harness.ts";
import { startServer } from "./server-process.ts";

/** What a heartbeat shows, sent again or on either side of a time off (#1737), on PostgreSQL. */

describe("a heartbeat", () => {
  let p: Plant;
  before(async () => {
    p = await startPlant();
  });
  afterEach(() => {
    p.clock.ahead = 0;
  });
  after(() => p?.h.close());

  async function beat(feed: string, sentAt: number, base?: string) {
    const { status, body } = await p.ask<MachineHeartbeatReceipt>(
      p.gateway(feed),
      "POST",
      p.to(feed, "/heartbeat"),
      { sent_at: iso(sentAt) },
      base,
    );
    assert.equal(status, 200, JSON.stringify(body));
    return body;
  }
  const expect = async (feed: string, heartbeat_seconds: number | null) => {
    const { version } = await p.ok<MachineFeedView>("GET", p.at(`/${feed}`));
    return p.ok<MachineFeedView>("PUT", p.at(`/${feed}/heartbeat`), {
      version,
      heartbeat_seconds,
    });
  };
  async function expecting(seconds: number) {
    const feed = await p.feedOn();
    const set = await expect(feed.id, seconds);
    await pause();
    return set;
  }
  const coverage = (feed: string, from: number) =>
    p.ok<MachineCoverage>(
      "GET",
      p.at(`/${feed}/coverage?from=${encodeURIComponent(iso(from))}`),
    );
  const stretches = async (feed: string) =>
    (
      await p.h.pool.query<{ from_at: Date; until_at: Date; seconds: number }>(
        "SELECT from_at, until_at, seconds FROM machine_heartbeat WHERE feed_id = $1 ORDER BY from_at",
        [feed],
      )
    ).rows.map((r) => [r.from_at.getTime(), r.until_at.getTime(), r.seconds]);

  describe("sent again", () => {
    it("shows nothing new when its clock runs ahead", async () => {
      const feed = await expecting(10);
      const start = p.now();
      const first = await beat(feed.id, start + MINUTE);
      const was = await stretches(feed.id);
      p.clock.ahead = 30 * SECOND;
      const again = await beat(feed.id, start + MINUTE);
      const { health, reconnects, covered } = await coverage(feed.id, start);
      assert.deepEqual(
        [health.state, reconnects, covered],
        ["missing", [], []],
        "not back",
      );
      assert.deepEqual(await stretches(feed.id), was);
      assert.deepEqual(again, { ...first, repeated: true });
      // Also once its own time has come.
      p.clock.ahead = 65 * SECOND;
      await beat(feed.id, start + MINUTE);
      assert.equal((await coverage(feed.id, start)).health.state, "missing");
      // A new one counts, from the same fast clock.
      assert.equal(
        (await beat(feed.id, start + 2 * MINUTE)).heartbeat,
        "counted",
      );
      const back = await coverage(feed.id, start);
      assert.deepEqual(
        [back.health.state, back.reconnects.length],
        ["connected", 1],
      );
    });

    it("shows nothing new after others came, at once, or after a restart", async () => {
      const feed = await expecting(60);
      const start = p.now();
      await beat(feed.id, start + MINUTE);
      for (const n of [1, 2, 3]) {
        p.clock.ahead = n * SECOND;
        await beat(feed.id, start + MINUTE + n * SECOND);
      }
      const was = await stretches(feed.id);
      p.clock.ahead = 20 * SECOND;
      const answers = await Promise.all(
        Array.from({ length: 6 }, (_, n) =>
          beat(feed.id, start + MINUTE + (n % 2) * SECOND),
        ),
      );
      assert.ok(answers.every((a) => a.repeated));
      assert.deepEqual(await stretches(feed.id), was);
      const fresh = await Promise.all(
        Array.from({ length: 6 }, () => beat(feed.id, start + 90 * SECOND)),
      );
      assert.equal(fresh.filter((a) => !a.repeated).length, 1);

      const other = await expecting(60);
      const sentAt = Date.now() + 2 * MINUTE;
      p.clock.ahead = 0;
      const first = await beat(other.id, sentAt);
      const before = await stretches(other.id);
      await pause();
      const server = startServer(p.h.appPool.options.connectionString ?? "");
      try {
        assert.deepEqual(await beat(other.id, sentAt, await server.listening), {
          ...first,
          repeated: true,
        });
      } finally {
        server.child.kill("SIGKILL");
        await server.exited;
      }
      assert.deepEqual(await stretches(other.id), before);
    });

    it("isn't counted later when it first came too far ahead", async () => {
      const feed = await expecting(10);
      const sentAt = p.now() + 6 * MINUTE;
      assert.equal((await beat(feed.id, sentAt)).heartbeat, "ahead");
      p.clock.ahead = 3 * MINUTE;
      assert.equal((await beat(feed.id, sentAt)).heartbeat, "ahead");
      assert.deepEqual(await stretches(feed.id), []);
    });

    it("is remembered for 2 days, and no longer", async () => {
      const feed = await expecting(60);
      await p.h.pool.query(
        `INSERT INTO machine_heartbeat_sent (feed_id, site_id, sent_at, received_at, answer)
         SELECT $1, $2, now() - n * interval '1 day', now() - n * interval '1 day', 'counted'
         FROM generate_series(1, 5) n`,
        [feed.id, p.home],
      );
      await beat(feed.id, p.now());
      const { rows } = await p.h.pool.query(
        "SELECT count(*)::int AS n FROM machine_heartbeat_sent WHERE feed_id = $1",
        [feed.id],
      );
      assert.equal(rows[0].n, 2, "yesterday's and this one");
    });
  });

  describe("on either side of a boundary", () => {
    const cycle = async (feed: MachineFeedView) => {
      const off = await p.turn(feed, "off");
      const gone = p.now();
      await pause();
      const on = await p.turn(off, "on");
      await pause();
      return { on, gone };
    };
    /** The feed's spans of coverage, and its gaps by cause. */
    const shown = async (feed: string, from: number) => {
      const { covered, gaps, reconnects, health } = await coverage(feed, from);
      return {
        covered: covered.map((s) => [Date.parse(s.from), Date.parse(s.until)]),
        causes: gaps.map((g) => g.cause),
        gaps,
        reconnects,
        state: health.state,
      };
    };

    it("starts a stretch of its own each time the feed is turned on", async () => {
      let feed = await expecting(60);
      const sent: number[][] = [];
      for (let n = 0; n < 3; n += 1) {
        const pair = [p.now()];
        await beat(feed.id, pair[0] as number);
        await pause();
        pair.push(p.now());
        await beat(feed.id, pair[1] as number);
        sent.push(pair);
        await pause();
        if (n < 2) feed = (await cycle(feed)).on;
      }
      const answer = await shown(feed.id, sent[0]?.[0] ?? 0);
      assert.deepEqual(answer.covered, sent);
      assert.deepEqual(
        answer.causes,
        ["missed", "off", "missed", "missed", "off", "missed"],
        "from the last heartbeat to off, and from on to the next",
      );
      assert.deepEqual([answer.reconnects, answer.state], [[], "connected"]);
    });

    it("joins the stretch of when it was sent, however late it comes", async () => {
      const feed = await expecting(60);
      const a = p.now();
      await beat(feed.id, a);
      await pause();
      const b = p.now();
      await pause();
      const { on, gone } = await cycle(feed);
      assert.equal((await shown(feed.id, a)).state, "missing");
      const c = p.now();
      await beat(on.id, c);
      await pause();
      const d = p.now();
      await beat(on.id, d);
      assert.equal((await beat(on.id, b)).heartbeat, "counted");
      const { rows } = await p.h.pool.query<{ on: Date; off: Date }>(
        `SELECT max(created_at) FILTER (WHERE after_value ->> 'state' = 'on') AS on,
                max(created_at) FILTER (WHERE after_value ->> 'state' = 'off') AS off
         FROM audit_entry WHERE table_name = 'machine_feed' AND record_id = $1`,
        [feed.id],
      );
      assert.deepEqual((await shown(feed.id, a)).covered, [
        [a, b],
        [c, d],
      ]);
      // While it was off it was no heartbeat of either. At the moment it was
      // turned on it is one of the new stretch, and of turned off, of neither.
      assert.equal((await beat(on.id, gone + 5)).heartbeat, "not_expected");
      const turnedOn = rows[0]?.on.getTime() ?? 0;
      const turnedOff = rows[0]?.off.getTime() ?? 0;
      assert.equal((await beat(on.id, turnedOff)).heartbeat, "not_expected");
      assert.equal((await beat(on.id, turnedOn)).heartbeat, "counted");
      assert.deepEqual((await shown(feed.id, a)).covered, [
        [a, b],
        [turnedOn, d],
      ]);
    });

    it("starts over when the Admin clears the heartbeat and sets it again", async () => {
      const feed = await expecting(60);
      const a = p.now();
      await beat(feed.id, a);
      await pause();
      await expect(feed.id, null);
      await pause();
      await expect(feed.id, 60);
      await pause();
      assert.equal((await shown(feed.id, a)).state, "missing");
      await beat(feed.id, p.now());
      const answer = await shown(feed.id, a);
      assert.deepEqual(answer.covered, []);
      assert.deepEqual(answer.reconnects, []);
      assert.deepEqual(answer.causes, ["missed", "not_expected", "missed"]);
      // A longer time alone is no new start.
      await expect(feed.id, 90);
      await pause();
      await beat(feed.id, p.now());
      assert.equal((await shown(feed.id, a)).covered.length, 1);
    });

    it("starts over after a restore", async () => {
      const feed = await expecting(60);
      const a = p.now();
      await beat(feed.id, a);
      await pause();
      const backup = p.now();
      await pause();
      // As a restore leaves it: the feed off, and its own entry with the backup's time.
      await p.asAda((tx) =>
        tx.client.query(
          `INSERT INTO audit_entry (organisation_id, table_name, record_id, action, after_value, created_by, sync_seq, created_at)
         SELECT organisation_id, 'restore_completion', $1, 'create',
                  jsonb_build_object('package_at', $2::timestamptz), created_by, nextval('hum_sync_seq'), now()
         FROM audit_entry ORDER BY id DESC LIMIT 1`,
          [randomUUID(), iso(backup)],
        ),
      );
      await pause();
      assert.equal((await beat(feed.id, p.now())).heartbeat, "not_expected");
      const { on } = await cycle(
        await p.ok<MachineFeedView>("GET", p.at(`/${feed.id}`)),
      );
      const c = p.now();
      await beat(on.id, c);
      await pause();
      const d = p.now();
      await beat(on.id, d);
      const answer = await shown(feed.id, a);
      assert.deepEqual(answer.covered, [[c, d]]);
      assert.deepEqual(answer.causes, ["missed", "off", "missed"]);
      assert.deepEqual(answer.reconnects, []);
    });
  });
});
