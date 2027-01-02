import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MACHINE_LIVE_MS, MACHINE_REPLAY_MS } from "@hum/session";
import {
  arrivalOf,
  type Beats,
  coverageOf,
  inForceAt,
  type Period,
  type SetupChange,
  setupHistory,
} from "../src/machine-coverage.ts";

// What a feed's evidence covers (#1737), with no database. Invented times:
// minutes after 08:00 on 3 December.

const START = Date.UTC(2026, 11, 3, 8);
const at = (minutes: number) => START + minutes * 60_000;
const back = (ms: number) => (ms - START) / 60_000;
const MINUTE = 60;

const turned = (
  minutes: number,
  on: boolean,
  heartbeat: number | null = MINUTE,
): SetupChange => ({ of: "feed", at: at(minutes), on, heartbeat });
const approved = (minutes: number, mapping: number | null): SetupChange => ({
  of: "signal",
  signal: "s1",
  at: at(minutes),
  mapping,
});
const beats = (from: number, until: number, seconds = MINUTE): Beats => ({
  from: at(from),
  until: at(until),
  seconds,
});
const period = (
  from: number,
  until: number,
  says: Period["says"] = "sent",
  received = until,
): Period => ({
  from: at(from),
  until: at(until),
  says,
  received: at(received),
});

/** The window's answer in minutes, as short lists. */
function cover(
  now: number,
  given: {
    setup?: SetupChange[];
    beats?: Beats[];
    periods?: Period[];
    window?: [number, number];
  },
) {
  const [from, until] = given.window ?? [0, now];
  const { on, expected } = setupHistory(given.setup ?? [turned(0, true)]);
  const answer = coverageOf({
    window: { from: at(from), until: at(until) },
    now: at(now),
    on,
    expected,
    beats: given.beats ?? [],
    periods: given.periods ?? [],
  });
  return {
    health: answer.health,
    covered: answer.covered.map((s) => [back(s.from), back(s.until)]),
    gaps: answer.gaps.map((g) => [
      back(g.from),
      g.until === null ? null : back(g.until),
      g.cause,
      g.canFill,
    ]),
    waiting: answer.waitingFrom === null ? null : back(answer.waitingFrom),
    reconnects: answer.reconnects.map((r) => [back(r.lostAt), back(r.at)]),
  };
}

describe("a feed's health", () => {
  it("is connected with a current heartbeat and no events", () => {
    assert.deepEqual(cover(10.5, { beats: [beats(0, 10)] }), {
      health: "connected",
      covered: [[0, 10]],
      gaps: [],
      waiting: 10,
      reconnects: [],
    });
  });

  it("holds exactly until the heartbeat is due, and not a millisecond after", () => {
    const given = { beats: [beats(0, 10)] };
    assert.equal(cover(11, given).health, "connected");
    assert.deepEqual(cover(11, given).gaps, []);
    const late = cover(11 + 1 / 60_000, given);
    assert.equal(late.health, "missing");
    assert.deepEqual(
      late.gaps.map(([from, until, cause]) => [from, until, cause]),
      [[10, null, "missed"]],
      "and the gap began at the last heartbeat",
    );
    assert.equal(late.waiting, null);
  });

  it("is unknown with no heartbeat expected, whatever arrived", () => {
    const answer = cover(10, { setup: [turned(0, true, null)] });
    assert.equal(answer.health, "unknown");
    assert.deepEqual(answer.covered, []);
    assert.deepEqual(answer.gaps, [[0, null, "not_expected", true]]);
    // Heartbeats from before an Admin cleared it make it no healthier.
    assert.equal(
      cover(10, {
        setup: [turned(0, true), turned(9.9, true, null)],
        beats: [beats(0, 9.8)],
      }).health,
      "unknown",
    );
  });

  it("is missing until the first heartbeat since it was turned on", () => {
    assert.equal(cover(0.5, {}).health, "missing");
    const again = {
      setup: [turned(0, true), turned(5, false), turned(5.5, true)],
      beats: [beats(0, 5)],
    };
    assert.equal(
      cover(5.7, again).health,
      "missing",
      "one from before doesn't count",
    );
    assert.deepEqual(cover(5.7, again).gaps, [
      [5, 5.5, "off", false],
      [5.5, null, "missed", true],
    ]);
  });

  it("is off whenever the feed is", () => {
    const answer = cover(10, {
      setup: [turned(0, true), turned(9.9, false)],
      beats: [beats(0, 9.9)],
    });
    assert.equal(answer.health, "off");
    assert.deepEqual(answer.gaps, [[9.9, null, "off", false]]);
  });
});

describe("what a window covers", () => {
  it("shows a missed heartbeat as a gap, and the reconnect that ended it", () => {
    assert.deepEqual(cover(20, { beats: [beats(0, 5), beats(12, 20)] }), {
      health: "connected",
      covered: [
        [0, 5],
        [12, 20],
      ],
      gaps: [[5, 12, "missed", true]],
      waiting: null,
      reconnects: [[5, 12]],
    });
  });

  it("fills a gap only with the sender's word, and keeps the reconnect", () => {
    const given = {
      beats: [beats(0, 5), beats(12, 20)],
      periods: [period(5, 12, "sent", 13)],
    };
    const answer = cover(20, given);
    assert.deepEqual([answer.covered, answer.gaps], [[[0, 20]], []]);
    assert.deepEqual(answer.reconnects, [[5, 12]]);
    const part = cover(20, { ...given, periods: [period(6, 9)] });
    assert.deepEqual(part.gaps, [
      [5, 6, "missed", true],
      [9, 12, "missed", true],
    ]);
  });

  it("keeps what the sender lost as lost, over its heartbeats and its word", () => {
    const answer = cover(20, {
      beats: [beats(0, 20)],
      periods: [period(2, 8), period(4, 6, "lost"), period(3, 7)],
    });
    assert.deepEqual(answer.covered, [
      [0, 4],
      [6, 20],
    ]);
    assert.deepEqual(answer.gaps, [[4, 6, "lost", false]]);
  });

  it("answers the same whatever order overlapping facts come in", () => {
    const facts = {
      beats: [beats(0, 5), beats(4, 7), beats(12, 16), beats(19, 19)],
      periods: [
        period(6, 10),
        period(9, 11),
        period(13, 14, "lost"),
        period(14, 15, "lost"),
      ],
    };
    const first = cover(25, facts);
    assert.deepEqual(first.gaps, [
      [11, 12, "missed", true],
      [13, 15, "lost", false],
      [16, null, "missed", true],
    ]);
    for (let turn = 1; turn < 4; turn += 1)
      assert.deepEqual(
        cover(25, {
          beats: [...facts.beats.slice(turn), ...facts.beats.slice(0, turn)],
          periods: [
            ...facts.periods.slice(turn),
            ...facts.periods.slice(0, turn),
          ].reverse(),
        }),
        first,
      );
  });

  it("splits a gap where late data can no longer reach", () => {
    const week = MACHINE_REPLAY_MS / 60_000;
    const now = week + 30;
    const answer = cover(now, { beats: [beats(0, 10), beats(50, now)] });
    assert.deepEqual(answer.gaps, [
      [10, 30, "missed", false],
      [30, 50, "missed", true],
    ]);
    // A gap that ends exactly at the bound can't be filled, and one from it can.
    assert.deepEqual(
      cover(now, { beats: [beats(0, 10), beats(30, now)] }).gaps,
      [[10, 30, "missed", false]],
    );
    assert.deepEqual(
      cover(now, { beats: [beats(0, 30), beats(50, now)] }).gaps,
      [[30, 50, "missed", true]],
    );
  });

  it("counts a sender's word only as far back as late data reached when it came", () => {
    const week = MACHINE_REPLAY_MS / 60_000;
    const answer = cover(week + 30, {
      beats: [beats(50, week + 30)],
      periods: [period(0, 50, "sent", week + 20)],
    });
    assert.deepEqual(answer.covered, [[20, week + 30]]);
    assert.deepEqual(answer.gaps, [[0, 20, "missed", false]]);
  });

  it("covers nothing while the feed was off, whatever was said of it", () => {
    const answer = cover(20, {
      setup: [turned(2, true), turned(8, false), turned(12, true)],
      beats: [beats(2, 8), beats(12, 20)],
      periods: [period(0, 20)],
    });
    assert.deepEqual(answer.covered, [
      [2, 8],
      [12, 20],
    ]);
    assert.deepEqual(answer.gaps, [
      [0, 2, "off", false],
      [8, 12, "off", false],
    ]);
    assert.deepEqual(answer.reconnects, [], "an Admin turned it off and on");
  });

  it("covers nothing between a backup and the restored feed's next turn on", () => {
    const setup: SetupChange[] = [
      turned(0, true),
      approved(0, 1),
      // Made at 10, restored at 30.
      { of: "restore", at: at(30), backup: at(10) },
    ];
    const waiting = cover(40, { setup, beats: [beats(0, 9.5)] });
    assert.equal(waiting.health, "off");
    assert.deepEqual(waiting.gaps, [
      [9.5, 10, "missed", true],
      [10, null, "off", false],
    ]);
    const on = [...setup, turned(45, true)];
    assert.deepEqual(
      cover(50, { setup: on, beats: [beats(0, 10), beats(45, 50)] }).gaps,
      [[10, 45, "off", false]],
    );
    const history = setupHistory(on);
    assert.equal(inForceAt(history, "s1", at(9))?.mapping, 1);
    assert.equal(inForceAt(history, "s1", at(20)), null);
    assert.equal(inForceAt(history, "s1", at(46))?.mapping, 1);
  });

  it("cuts everything to the window asked for", () => {
    const given = { beats: [beats(0, 5), beats(12, 20)] };
    assert.deepEqual(cover(30, { ...given, window: [3, 10] }), {
      health: "missing",
      covered: [[3, 5]],
      gaps: [[5, 10, "missed", true]],
      waiting: null,
      reconnects: [],
    });
    assert.deepEqual(cover(30, { ...given, window: [10, 14] }).reconnects, [
      [5, 12],
    ]);
    assert.deepEqual(cover(20.5, { ...given, window: [14, 18] }).waiting, null);
  });

  it("starts over each time the feed is turned on, or expects heartbeats again", () => {
    // Two stretches on either side of a short time off: no reconnect, and the
    // time until the first heartbeat is a gap.
    const off = cover(4.5, {
      setup: [turned(0, true), turned(2, false), turned(3, true)],
      beats: [beats(1, 1), beats(4, 4)],
    });
    assert.deepEqual(off.covered, [], "one heartbeat covers no time");
    assert.deepEqual(off.gaps, [
      [0, 2, "missed", true],
      [2, 3, "off", false],
      [3, 4, "missed", true],
    ]);
    assert.deepEqual([off.health, off.reconnects], ["connected", []]);
    // Cleared and set again while it stays on.
    const cleared = {
      setup: [turned(0, true), turned(5, true, null), turned(6, true)],
      beats: [beats(0, 5)],
    };
    assert.equal(
      cover(6.5, cleared).health,
      "missing",
      "a heartbeat from before it was cleared shows nothing now",
    );
    const again = cover(8, { ...cleared, beats: [beats(0, 5), beats(7, 8)] });
    assert.deepEqual(again.gaps, [
      [5, 6, "not_expected", true],
      [6, 7, "missed", true],
    ]);
    assert.deepEqual(again.reconnects, [], "an Admin changed what Hum expects");
  });

  describe("before the next heartbeat is due", () => {
    // The last heartbeat was at 5, and the next is due at 6.
    const given = { beats: [beats(0, 5)] };
    const look = (now: number, from: number, until: number, more = {}) => {
      const { covered, gaps, waiting, health } = cover(now, {
        ...given,
        ...more,
        window: [from, until],
      });
      return { covered, gaps, waiting, health };
    };

    it("says nothing is missing yet, wherever the window ends", () => {
      const health = "connected";
      const covered = [[2, 5]];
      for (const [until, answer] of [
        [4, { covered: [[2, 4]], gaps: [], waiting: null, health }],
        [5, { covered, gaps: [], waiting: null, health }],
        [5.25, { covered, gaps: [], waiting: 5, health }],
        [5.5, { covered, gaps: [], waiting: 5, health }],
      ] as const)
        assert.deepEqual(look(5.5, 2, until), answer, `until ${until}`);
      // Exactly when it is due it isn't late.
      assert.deepEqual(look(6, 2, 6), {
        covered,
        gaps: [],
        waiting: 5,
        health,
      });
      assert.deepEqual(look(6, 5.2, 5.4), {
        covered: [],
        gaps: [],
        waiting: 5.2,
        health,
      });
    });

    it("shows the same window as a gap once that heartbeat is missed", () => {
      assert.deepEqual(look(6.5, 2, 5.25), {
        covered: [[2, 5]],
        gaps: [[5, 5.25, "missed", true]],
        waiting: null,
        health: "missing",
      });
    });

    it("still shows what the sender lost in it", () => {
      const more = { periods: [period(5.2, 5.3, "lost", 5.4)] };
      const answer = {
        covered: [[2, 5]],
        gaps: [[5.2, 5.3, "lost", false]],
        waiting: 5,
        health: "connected",
      };
      assert.deepEqual(look(5.5, 2, 5.4, more), answer);
      assert.deepEqual(look(5.5, 2, 5.5, more), answer);
      assert.equal(look(5.5, 5.2, 5.5, more).waiting, 5.3);
    });
  });

  it("keeps a sender's word apart on each side of a time off or a restore", () => {
    for (const between of [
      [turned(8, false), turned(12, true)],
      [{ of: "restore", at: at(10), backup: at(8) } as const, turned(12, true)],
    ]) {
      const setup = [turned(0, true), ...between];
      const sent = cover(20, { setup, periods: [period(5, 15)] });
      assert.deepEqual(sent.covered, [
        [5, 8],
        [12, 15],
      ]);
      assert.deepEqual(sent.gaps, [
        [0, 5, "missed", true],
        [8, 12, "off", false],
        [15, null, "missed", true],
      ]);
      const lost = cover(20, { setup, periods: [period(5, 15, "lost")] });
      assert.deepEqual(lost.gaps, [
        [0, 5, "missed", true],
        [5, 8, "lost", false],
        [8, 12, "off", false],
        [12, 15, "lost", false],
        [15, null, "missed", true],
      ]);
    }
  });

  it("judges silence by what was promised at the last heartbeat", () => {
    const setup = [turned(0, true, 60), turned(13, true, 600)];
    const answer = cover(14, { setup, beats: [beats(0, 10, 60)] });
    assert.equal(
      answer.health,
      "missing",
      "a longer time set since hides none",
    );
  });
});

describe("the mapping in force", () => {
  const history = setupHistory([
    approved(0, 1),
    turned(0, true),
    approved(10, null), // Edited: version 2 waits.
    approved(15, 2),
    turned(20, false),
    turned(25, true),
  ]);
  const mapping = (minutes: number) =>
    inForceAt(history, "s1", at(minutes))?.mapping ?? null;

  it("is the one an Admin had approved then, not today's", () => {
    assert.deepEqual(
      [-1, 0, 9.99, 10, 14.99, 15, 19.99, 20, 25, 99].map(mapping),
      [null, 1, 1, null, null, 2, 2, null, 2, 2],
    );
    assert.equal(inForceAt(history, "another", at(5)), null);
  });

  it("is right through many changes and times off", () => {
    // Each 10 minutes: a change waits at 2, is approved at 4, and the feed is off from 6 to 8.
    const rounds = 2000;
    const history = setupHistory([
      turned(0, true),
      ...Array.from({ length: rounds }, (_, n) => [
        approved(n * 10 + 2, null),
        approved(n * 10 + 4, n + 1),
        turned(n * 10 + 6, false),
        turned(n * 10 + 8, true),
      ]).flat(),
    ]);
    assert.deepEqual(
      history.inForce.get("s1"),
      Array.from({ length: rounds }, (_, n) => [
        { from: at(n * 10 + 4), until: at(n * 10 + 6), mapping: n + 1 },
        {
          from: at(n * 10 + 8),
          until: n + 1 === rounds ? Infinity : at(n * 10 + 12),
          mapping: n + 1,
        },
      ]).flat(),
    );
  });
});

describe("live or late", () => {
  const received = at(100);
  const judge = (
    observed: number,
    over: Partial<Parameters<typeof arrivalOf>[0]> = {},
  ) => arrivalOf({ observed, received, current: true, newest: null, ...over });

  it("is live only when it is recent, the newest, and read with today's mapping", () => {
    assert.equal(judge(received), "live");
    assert.equal(judge(received - MACHINE_LIVE_MS), "live");
    assert.equal(judge(received - MACHINE_LIVE_MS - 1), "late");
    assert.equal(judge(received - 1000, { newest: received - 999 }), "late");
    assert.equal(judge(received - 1000, { newest: received - 1000 }), "live");
    assert.equal(judge(received, { current: false }), "late");
  });
});
