import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { migrate, migrationsDir } from "@hum/db";
import type {
  MachineCoverage,
  MachineFeedView,
  MachineHeartbeatReceipt,
} from "@hum/session";
import {
  DAY,
  HOUR,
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
    p.clock.at = null;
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

  describe("dated days ahead", () => {
    /** What coverage says, without when it was asked. */
    const says = async (feed: string, from: number, base?: string) => {
      const { status, body } = await p.ask<MachineCoverage>(
        p.ada,
        "GET",
        p.at(`/${feed}/coverage?from=${encodeURIComponent(iso(from))}`),
        undefined,
        base,
      );
      assert.equal(status, 200);
      const { health, gaps, reconnects, covered } = body;
      return { health, gaps, reconnects, covered };
    };

    it("isn't a new one when its time comes, or after a restart", async () => {
      for (const first of ["ahead", "not_expected"] as const) {
        const feed = await expecting(10);
        if (first === "not_expected") await expect(feed.id, null);
        const sentAt = p.now() + 3 * DAY;
        const answer = await beat(feed.id, sentAt);
        assert.equal(answer.heartbeat, first);
        if (first === "not_expected") await expect(feed.id, 10);
        // Another comes more than 2 days later, which clears what is old.
        await p.pass(2 * DAY + HOUR);
        assert.equal((await beat(feed.id, p.now())).heartbeat, "counted");
        await p.pass(DAY - HOUR);
        const due = sentAt - 3 * DAY;
        const from = p.now() - DAY;
        const was = await says(feed.id, from);
        assert.equal(was.health.state, "missing");
        const again = {
          heartbeat: first,
          received_at: iso(Date.parse(answer.received_at) - 3 * DAY),
          repeated: true,
          periods: [],
        };
        assert.deepEqual(await beat(feed.id, due), again);
        assert.deepEqual(await says(feed.id, from), was);
        const server = startServer(p.h.appPool.options.connectionString ?? "");
        try {
          const base = await server.listening;
          assert.deepEqual(await beat(feed.id, due, base), again);
          assert.deepEqual(await says(feed.id, from, base), was);
        } finally {
          server.child.kill("SIGKILL");
          await server.exited;
        }
      }
    });

    it("is known at the last moment it could count, and just after it", async () => {
      // A day is the longest wait an Admin can set.
      const feed = await expecting(86_400);
      await p.pass(3 * DAY);
      const at = p.now();
      p.clock.at = at;
      const fresh = async (sentAt: number) =>
        (await beat(feed.id, sentAt)).heartbeat;
      assert.equal(await fresh(at - DAY), "counted", "the last moment");
      assert.equal(await fresh(at - DAY - 1), "late", "just after it");
      assert.equal(await fresh(at + 5 * MINUTE), "counted", "the first moment");
      assert.equal(await fresh(at + 5 * MINUTE + 1), "ahead", "just before it");

      const sentAt = at + 3 * DAY;
      assert.equal(await fresh(sentAt), "ahead");
      p.clock.at = null;
      await p.pass(4 * DAY - 10 * MINUTE);
      const due = sentAt - (4 * DAY - 10 * MINUTE);
      await beat(feed.id, p.now());
      const was = await stretches(feed.id);
      for (const moment of [due + DAY, due + DAY + 1]) {
        p.clock.at = moment;
        const { heartbeat, repeated } = await beat(feed.id, due);
        assert.deepEqual([heartbeat, repeated], ["ahead", true]);
      }
      assert.deepEqual(await stretches(feed.id), was);
    });

    it("is forgotten 2 days after both its times, with no other feed's", async () => {
      const [feed, other] = [await expecting(60), await expecting(60)];
      const day = "interval '1 day'";
      const rows: [string, string, string, boolean][] = [
        ["just forgotten", `-2 * ${day}`, `-2 * ${day}`, false],
        ["long past", `-9 * ${day}`, `-5 * ${day}`, false],
        ["was ahead, and now past", `-3 * ${day}`, `-9 * ${day}`, false],
        ["came last", `-7 * ${day}`, `-2 * ${day} + ${day} / 864e8`, true],
        ["sent last", `-2 * ${day} + ${day} / 864e8`, `-9 * ${day}`, true],
        ["can still count", `-1 * ${day}`, `-4 * ${day}`, true],
        ["still to come", `3 * ${day}`, `-4 * ${day}`, true],
      ];
      const client = await p.h.pool.connect();
      try {
        await client.query("BEGIN");
        for (const [, sent, came] of rows)
          for (const id of [feed.id, other.id])
            await client.query(
              `INSERT INTO machine_heartbeat_sent (feed_id, site_id, sent_at, received_at, answer)
               VALUES ($1, $2, now() + ${sent}, now() + ${came}, 'ahead')`,
              [id, p.home],
            );
        for (const sent of ["2000-01-01", "10000-01-01 13:59:59.999+00"])
          await client.query(
            `INSERT INTO machine_heartbeat_sent (feed_id, site_id, sent_at, received_at, answer)
             VALUES ($1, $2, $3, now() - 9 * ${day}, 'late')`,
            [feed.id, p.home, sent],
          );
        await client.query("SELECT hum_prune_machine_heartbeats($1)", [
          feed.id,
        ]);
        for (const [what, sent, came, stays] of rows) {
          const { rows: left } = await client.query<{ feed_id: string }>(
            `SELECT feed_id FROM machine_heartbeat_sent
             WHERE feed_id = ANY($1::uuid[]) AND sent_at = now() + ${sent} AND received_at = now() + ${came}`,
            [[feed.id, other.id]],
          );
          assert.deepEqual(
            left.map((r) => r.feed_id).sort(),
            [other.id, ...(stays ? [feed.id] : [])].sort(),
            what,
          );
        }
        const { rows: ends } = await client.query<{ year: number }>(
          `SELECT extract(year FROM sent_at AT TIME ZONE 'UTC')::int AS year FROM machine_heartbeat_sent
           WHERE feed_id = $1 AND (sent_at < '2001-01-01' OR sent_at > '9000-01-01')`,
          [feed.id],
        );
        assert.deepEqual(ends, [{ year: 10_000 }]);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });

    it("keeps the earliest and latest times a sender can give", async () => {
      const feed = await expecting(60);
      const send = async (sent_at: string) =>
        p.ask<MachineHeartbeatReceipt & { error?: string }>(
          p.gateway(feed.id),
          "POST",
          p.to(feed.id, "/heartbeat"),
          { sent_at },
        );
      const given = [
        ["2000-01-01T00:00:00Z", "late"],
        ["9999-12-31T23:59:59.999999999Z", "ahead"],
        ["9999-12-31T23:59:59.999-14:59", "ahead"],
      ] as const;
      for (const [at, answer] of given)
        assert.equal((await send(at)).body.heartbeat, answer, at);
      assert.equal((await send("1999-12-31T23:59:59.999Z")).status, 400);
      await p.pass(HOUR);
      await beat(feed.id, p.now());
      const { rows } = await p.h.pool.query(
        "SELECT count(*)::int AS n FROM machine_heartbeat_sent WHERE feed_id = $1",
        [feed.id],
      );
      assert.equal(rows[0].n, 4);
    });

    it("is still known after an upgrade from 0263", async (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-heartbeats-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      for (const name of fs.readdirSync(migrationsDir))
        if (name < "0264_")
          fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
      const ours = p;
      const old = await startPlant({ migrationDirectory: dir });
      t.after(() => old.h.close());
      p = old;
      try {
        const feed = await expecting(10);
        const sentAt = p.now() + 3 * DAY;
        assert.equal((await beat(feed.id, sentAt)).heartbeat, "ahead");
        await beat(feed.id, p.now() - DAY);
        await p.pass(2 * DAY + HOUR);
        const all = async () =>
          (
            await p.h.pool.query(
              "SELECT * FROM machine_heartbeat_sent ORDER BY sent_at",
            )
          ).rows;
        const access = async () =>
          (
            await p.h.pool.query(
              `SELECT proowner::regrole::text, prosecdef, proconfig, proacl::text, provolatile,
                      oid::regprocedure::text
               FROM pg_proc WHERE proname = 'hum_prune_machine_heartbeats'`,
            )
          ).rows;
        const [rows, held] = [await all(), await access()];
        assert.equal(rows.length, 2);
        assert.deepEqual(held[0].proconfig, ["search_path=public, pg_temp"]);
        const added = await migrate(p.h.pool);
        assert.ok(added.includes("0269_machine_heartbeat_memory.sql"));
        assert.deepEqual(await all(), rows, "none lost");
        assert.deepEqual(await access(), held);
        await beat(feed.id, p.now());
        assert.equal((await all()).length, 2, "the old one goes");
        await p.pass(DAY - HOUR);
        const was = await stretches(feed.id);
        const again = await beat(feed.id, sentAt - 3 * DAY);
        assert.deepEqual([again.heartbeat, again.repeated], ["ahead", true]);
        assert.deepEqual(await stretches(feed.id), was);
      } finally {
        p = ours;
      }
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
