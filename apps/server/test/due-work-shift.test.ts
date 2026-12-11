import assert from "node:assert/strict";
import { test } from "node:test";
import { type CrewShift, localClock } from "@hum/session";
import { stretchAt, wallInstant } from "../src/due-work.ts";

// The premise of the due-work shift model (#748 round 4), tested directly,
// without a database:
// 1. A shift's run on a working day D covers the site's wall clock from
//    D start_time to end_time (on D+1 when the end is not after the start).
// 2. A wall-clock stamp is the earliest instant the site's clock reads it
//    or later: the spring-forward jump for a stamp in the gap, the first of
//    the two for a stamp in the fall-back fold.
// 3. Overlapping or touching runs are one stretch; the lead is on shift
//    while start <= now < end, by those instants. So a start used for a
//    push is never later than now, and a shift is never off mid-run because
//    the clock went back.

/** Each zone's 2026 clock changes, by local day. */
const CHANGES: Record<string, string[]> = {
  "Europe/Berlin": ["2026-03-29", "2026-10-25"],
  "America/Chicago": ["2026-03-08", "2026-11-01"],
  "Australia/Sydney": ["2026-04-05", "2026-10-04"],
  "Asia/Kolkata": [],
  "America/St_Johns": ["2026-03-08", "2026-11-01"],
};

const shift = (start: string, end: string): CrewShift => ({
  start_time: start,
  end_time: end,
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  cycle_pattern: null,
  effective_on: "2026-01-01",
});

const stamp = (at: Date, zone: string) => {
  const { day, clock } = localClock(at, zone);
  return `${day} ${clock}`;
};
const iso = (at: Date | undefined) => at?.toISOString();

test("a wall-clock stamp is the earliest instant the site's clock reads it or later", () => {
  // Ordinary: Berlin is UTC+1 in December, Chicago UTC−6.
  assert.equal(
    iso(wallInstant("2026-12-07 06:00", "Europe/Berlin")),
    "2026-12-07T05:00:00.000Z",
  );
  assert.equal(
    iso(wallInstant("2026-12-07 06:00", "America/Chicago")),
    "2026-12-07T12:00:00.000Z",
  );
  // Spring forward: Berlin skips 02:00–03:00 on 29 Mar 2026, so 02:30 is
  // the jump, 03:00 CEST (01:00Z), not 03:30.
  assert.equal(
    iso(wallInstant("2026-03-29 02:30", "Europe/Berlin")),
    "2026-03-29T01:00:00.000Z",
  );
  assert.equal(
    iso(wallInstant("2026-03-08 02:30", "America/Chicago")),
    "2026-03-08T08:00:00.000Z",
  );
  // Fall back: Berlin reads 02:00–03:00 twice on 25 Oct 2026; 02:30 is the
  // first, in CEST (00:30Z), not the second (01:30Z).
  assert.equal(
    iso(wallInstant("2026-10-25 02:30", "Europe/Berlin")),
    "2026-10-25T00:30:00.000Z",
  );
  assert.equal(
    iso(wallInstant("2026-11-01 01:30", "America/Chicago")),
    "2026-11-01T06:30:00.000Z",
  );

  // Every 5 minutes of each zone's clock-change days and of an ordinary
  // day, gap and fold included: the clock reads the stamp or later at the
  // instant, and earlier a minute before.
  for (const [zone, changes] of Object.entries(CHANGES))
    for (const day of [...changes, "2026-12-07"])
      for (let minute = 0; minute < 24 * 60; minute += 5) {
        const hh = String(Math.floor(minute / 60)).padStart(2, "0");
        const want = `${day} ${hh}:${String(minute % 60).padStart(2, "0")}`;
        const got = wallInstant(want, zone).getTime();
        assert.ok(stamp(new Date(got), zone) >= want, `${zone} ${want}`);
        assert.ok(
          stamp(new Date(got - 60_000), zone) < want,
          `${zone} ${want} is the earliest`,
        );
      }
});

test("on shift means start <= now < end by instants, across midnight, overlaps and both DST days, in several zones", () => {
  const berlin = "Europe/Berlin";
  const day = shift("06:00", "14:00");
  const at = (when: string, shifts = [day], zone = berlin) =>
    stretchAt(shifts, new Date(when), zone);

  // Monday 7 Dec: off at 05:59 (Sunday's shift ended), on 06:00 to 13:59.
  assert.deepEqual(at("2026-12-07T04:59:00Z"), {
    on: false,
    stretch: {
      start: "2026-12-06 06:00",
      from: new Date("2026-12-06T05:00:00Z"),
      to: new Date("2026-12-06T13:00:00Z"),
    },
  });
  assert.equal(at("2026-12-07T05:00:00Z")?.on, true);
  assert.equal(at("2026-12-07T12:59:00Z")?.on, true);
  assert.deepEqual(at("2026-12-07T13:00:00Z"), {
    on: false,
    stretch: {
      start: "2026-12-07 06:00",
      from: new Date("2026-12-07T05:00:00Z"),
      to: new Date("2026-12-07T13:00:00Z"),
    },
  });

  // Overlapping 06:00–14:00 and 10:00–18:00 are one stretch from 06:00.
  const both = [day, shift("10:00", "18:00")];
  assert.equal(
    at("2026-12-07T16:00:00Z", both)?.stretch.start,
    "2026-12-07 06:00",
  );
  assert.equal(
    iso(at("2026-12-07T16:00:00Z", both)?.stretch.to),
    "2026-12-07T17:00:00.000Z",
  );

  // A night shift is one run across midnight, named by its start.
  const night = [shift("22:00", "06:00")];
  assert.deepEqual(at("2026-12-07T23:30:00Z", night), {
    on: true,
    stretch: {
      start: "2026-12-07 22:00",
      from: new Date("2026-12-07T21:00:00Z"),
      to: new Date("2026-12-08T05:00:00Z"),
    },
  });

  // Spring forward, 02:30–10:30 on 29 Mar: off until the jump, on from it,
  // and the start (03:00 CEST) is never after now.
  const early = [shift("02:30", "10:30")];
  assert.equal(at("2026-03-29T00:59:00Z", early)?.on, false);
  assert.deepEqual(at("2026-03-29T01:00:00Z", early), {
    on: true,
    stretch: {
      start: "2026-03-29 02:30",
      from: new Date("2026-03-29T01:00:00Z"),
      to: new Date("2026-03-29T08:30:00Z"),
    },
  });
  // Fall back, 25 Oct: on from the first 02:30, still on when the clock
  // goes back to 02:00 and through the second 02:30.
  for (const when of [
    "2026-10-25T00:30:00Z",
    "2026-10-25T00:50:00Z",
    "2026-10-25T01:10:00Z",
    "2026-10-25T01:30:00Z",
    "2026-10-25T01:50:00Z",
  ])
    assert.deepEqual(
      at(when, early),
      {
        on: true,
        stretch: {
          start: "2026-10-25 02:30",
          from: new Date("2026-10-25T00:30:00Z"),
          to: new Date("2026-10-25T09:30:00Z"),
        },
      },
      when,
    );
  assert.equal(at("2026-10-25T00:29:00Z", early)?.on, false);

  // Directly: every 13 minutes of the two days around each zone's clock
  // changes, for day, night, overlapping, DST-hour and all-day shifts, an
  // on stretch holds now and an ended one ended by now.
  const shapes = [[day], night, early, both, [shift("01:30", "01:30")]];
  for (const [zone, changes] of Object.entries(CHANGES))
    for (const shifts of shapes) {
      const times: number[] = [];
      for (const change of changes) {
        const from = Date.parse(`${change}T00:00:00Z`) - 12 * 3_600_000;
        for (let t = from; t < from + 2 * 86_400_000; t += 13 * 60_000)
          times.push(t);
      }
      for (const t of times) {
        const found = stretchAt(shifts, new Date(t), zone);
        assert.ok(found, `${zone} ${new Date(t).toISOString()}`);
        const { from, to } = found.stretch;
        assert.ok(from < to);
        if (found.on) assert.ok(from.getTime() <= t && t < to.getTime());
        else assert.ok(to.getTime() <= t);
        assert.equal(
          iso(wallInstant(found.stretch.start, zone)),
          iso(from),
          "a stretch starts at its stamp",
        );
      }
    }
});

test("a run that starts tomorrow inside today's run extends the stretch now, not only after midnight (#769)", () => {
  const zone = "Europe/Berlin";
  const night = shift("22:00", "06:00");
  const early = shift("05:00", "10:00");
  // Monday 7 Dec 2026, 22:00 Berlin = 21:00Z.
  const at = stretchAt([night, early], new Date("2026-12-07T21:00:00Z"), zone);
  assert.equal(at?.on, true);
  assert.equal(at?.stretch.start, "2026-12-07 22:00");
  assert.equal(iso(at?.stretch.to), "2026-12-08T09:00:00.000Z");
  // The same stretch after midnight: same start, same end.
  const later = stretchAt(
    [night, early],
    new Date("2026-12-08T05:30:00Z"),
    zone,
  );
  assert.equal(later?.stretch.start, "2026-12-07 22:00");
  assert.equal(iso(later?.stretch.to), "2026-12-08T09:00:00.000Z");
});

test("a stretch chained across two midnights ends with its last run, seen from its first night (#769)", () => {
  const zone = "Europe/Berlin";
  const on = (start: string, end: string, days: number[]): CrewShift => ({
    ...shift(start, end),
    days_of_week: days,
  });
  // Mon and Tue nights 22–06, Tue 05–14 and 14–22, Wed 05–10: one stretch
  // from Mon 22:00 to Wed 10:00 Berlin (Wed 9 Dec 09:00Z).
  const shifts = [
    on("22:00", "06:00", [1, 2]),
    on("05:00", "14:00", [2]),
    on("14:00", "22:00", [2]),
    on("05:00", "10:00", [3]),
  ];
  for (const now of ["2026-12-07T21:00:00Z", "2026-12-08T12:00:00Z"]) {
    const at = stretchAt(shifts, new Date(now), zone);
    assert.equal(at?.on, true, now);
    assert.equal(at?.stretch.start, "2026-12-07 22:00", now);
    assert.equal(iso(at?.stretch.to), "2026-12-09T09:00:00.000Z", now);
  }
});
