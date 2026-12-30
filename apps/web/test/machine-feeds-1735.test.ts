import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import type {
  MachineEventView,
  MachineFeedView,
  MachineSignalView,
} from "@hum/session";
import type { Result } from "../src/api-call.ts";
import { toastPlace } from "../src/machine-feeds/toast-clear.ts";
import {
  createMachineFeedsApi,
  type MachineFailure,
  type MachineFeedsApi,
} from "../src/machine-feeds-api.ts";
import { createMachineFeedsDesk } from "../src/machine-feeds-desk.ts";
import {
  draftOf,
  eventTitle,
  exampleEvent,
  failureNote,
  feedSaved,
  keysText,
  mappingLine,
  meaningPatch,
  readAs,
  readDraft,
  reasonText,
  rowTime,
  seenFeed,
  sentInFull,
  signalFailure,
  signalSaved,
  stateLine,
  testReadAs,
  turnOnWords,
  turnWords,
  typedEvent,
  waitingSignals,
} from "../src/machine-feeds-model.ts";
import { compareWeight, cssRules, weight } from "./css-rules.ts";

// Settings › Machine feeds (#1735). Invented data: Dallas Plant 02.

const zone = "America/Chicago";
const temperature: MachineSignalView = {
  id: "s1",
  name: "m304.temp",
  asset_id: "a1",
  asset_code: "AST-0001",
  asset_name: "Drive Motor M-304",
  meaning: "condition",
  measures: "Bearing temperature",
  unit: "°C",
  words: [],
  mapping: 1,
  approved: true,
  last_good: null,
};
const running: MachineSignalView = {
  ...temperature,
  id: "s2",
  name: "cp04.run",
  asset_id: "a2",
  asset_code: "AST-0002",
  asset_name: "Case Packer CP-04",
  meaning: "state",
  measures: null,
  unit: null,
  words: [
    { value: "1", means: "running" },
    { value: "0", means: "stopped" },
  ],
};
const feed: MachineFeedView = {
  id: "f1",
  name: "Line 3 gateway",
  version: 1,
  state: "testing",
  state_since: "2026-12-03T14:00:00.000Z",
  state_by: null,
  sender: { id: "p1", name: "Meter Bridge", keys: ["4T8c"], problem: null },
  signals: [temperature, running],
};
const event: MachineEventView = {
  id: "e1",
  event_id: "gw3-000184",
  sent: {
    signal: "m304.temp",
    observed_at: "2026-12-03T08:05:00-06:00",
    value: 71.5,
    unit: "°C",
    quality: "good",
  },
  observed_at: "2026-12-03T14:05:00.000Z",
  received_at: "2026-12-03T14:07:12.000Z",
  result: "accepted",
  reason: null,
  read_with: { ...temperature, number: 1, created_at: "2026-12-03T13:00:00Z" },
  asset: { id: "a1", code: "AST-0001", name: "Drive Motor M-304" },
  reading: { kind: "number", value: 71.5, unit: "°C" },
  times_sent: 2,
  conflicts: 0,
};

describe("machine feeds, in words", () => {
  it("says a feed being tested saves nothing, and who turned one on", () => {
    assert.match(stateLine(feed, zone), /nothing it sends is saved/);
    assert.equal(
      stateLine({ ...feed, state: "on", state_by: "Ada Admin" }, zone),
      "On since Thu 3 Dec, 08:00, turned on by Ada Admin",
    );
    assert.equal(keysText(["4T8c"]), "key …4T8c");
    assert.equal(keysText([]), null);
  });

  it("shows both times to the second, in site time", () => {
    const now = new Date("2026-12-03T20:00:00Z");
    assert.equal(rowTime(event.observed_at ?? "", zone, now), "08:05:00");
    assert.equal(rowTime(event.received_at, zone, now), "08:07:12");
    assert.equal(
      rowTime(event.received_at, zone, new Date("2026-12-04T20:00:00Z")),
      "3 Dec 08:07:12",
    );
  });

  it("names an event by what Hum read, and by what came when it read nothing", () => {
    assert.equal(eventTitle(event), "Bearing temperature, 71.5 °C");
    assert.equal(readAs(event), "Drive Motor M-304, Bearing temperature");
    assert.equal(sentInFull(event.sent), "71.5 °C, good");
    const wrong: MachineEventView = {
      ...event,
      sent: { ...event.sent, value: 160, unit: "°F", quality: null },
      result: "rejected",
      reason: "unit_wrong",
      reading: null,
    };
    assert.equal(eventTitle(wrong), "m304.temp, 160 °F");
    assert.equal(readAs(wrong), "–");
    assert.equal(reasonText(wrong), "Set up in °C, sent in °F.");
    assert.equal(sentInFull(wrong.sent), "160 °F, no quality");
  });

  it("reads a test back as the sketch does", () => {
    const test = {
      ...event,
      read_with: {
        ...temperature,
        number: 1,
      },
    };
    assert.equal(
      testReadAs(test, zone),
      "Drive Motor M-304, Bearing temperature, 71.5 °C at 08:05",
    );
    assert.equal(
      testReadAs(
        {
          ...test,
          read_with: { ...running, number: 1 },
          reading: { kind: "state", state: "running" },
        },
        zone,
      ),
      "Case Packer CP-04, Running at 08:05",
    );
    assert.equal(testReadAs({ ...test, reading: null }, zone), "–");
  });

  it("says what each meaning's values are", () => {
    assert.equal(mappingLine(running), "1 Running, 0 Stopped");
    assert.equal(mappingLine(temperature), "Bearing temperature");
    assert.equal(
      mappingLine({ ...temperature, meaning: "hours", measures: null }),
      "Doesn’t change its meter",
    );
    assert.equal(
      mappingLine({
        ...temperature,
        meaning: "fault",
        words: [
          { value: "E12", text: "Air pressure low" },
          { value: "E13", text: "Guard open" },
        ],
      }),
      "E12 Air pressure low and 1 more",
    );
  });

  it("asks for a changed signal's approval, and turns on only what was seen", () => {
    assert.deepEqual(waitingSignals(feed), []);
    const first = turnOnWords(feed, "Dallas Plant 02");
    assert.equal(first.title, "Turn on Line 3 gateway at Dallas Plant 02?");
    assert.match(first.body, /2 signals on 2 machines/);
    const changed: MachineFeedView = {
      ...feed,
      state: "on",
      signals: [{ ...temperature, mapping: 2, approved: false }, running],
    };
    assert.deepEqual(
      waitingSignals(changed).map(({ id }) => id),
      ["s1"],
    );
    assert.deepEqual(turnOnWords(changed, "Dallas Plant 02").lines, [
      "m304.temp: Drive Motor M-304, Condition, Bearing temperature, °C",
    ]);
    assert.deepEqual(seenFeed(changed), {
      version: 1,
      signals: [
        { id: "s1", mapping: 2 },
        { id: "s2", mapping: 1 },
      ],
    });
  });
});

describe("the signal form", () => {
  it("reads a saved signal back as it was", () => {
    for (const signal of [temperature, running]) {
      const { mapping } = readDraft(draftOf(signal));
      assert.deepEqual(mapping, {
        asset_id: signal.asset_id,
        meaning: signal.meaning,
        measures: signal.measures,
        unit: signal.unit,
        words: signal.words,
      });
    }
  });

  it("names every missing field at once", () => {
    assert.deepEqual(Object.keys(readDraft(draftOf(null)).problems ?? {}), [
      "name",
      "asset",
      "meaning",
    ]);
    assert.deepEqual(
      Object.keys(
        readDraft({ ...draftOf(null), meaning: "condition" }).problems ?? {},
      ),
      ["name", "asset", "measures", "unit"],
    );
  });

  it("refuses one value that means two things", () => {
    const { problems } = readDraft({
      ...draftOf(running),
      running: "1, 2",
      stopped: "0, 2",
    });
    assert.deepEqual(Object.keys(problems ?? {}), ["words"]);
  });

  it("drops a unit that doesn't fit the new meaning", () => {
    const draft = draftOf(temperature);
    assert.equal(meaningPatch(draft, "hours").unit, "");
    assert.equal(meaningPatch(draft, "condition").unit, "°C");
  });

  it("puts a refusal on its field", () => {
    assert.ok(signalFailure({ error: "name_taken" }).problems.name);
    assert.ok(
      signalFailure({ error: "invalid", field: "asset", problem: "unknown" })
        .problems.asset,
    );
    assert.ok(signalFailure({ error: "changed" }).note);
  });

  it("starts a test from a signal, and tells JSON from anything else", () => {
    const typed = exampleEvent(temperature, new Date("2026-12-03T14:05:00Z"));
    assert.deepEqual(typedEvent(typed), {
      event: {
        event_id: "t-1",
        signal: "m304.temp",
        observed_at: "2026-12-03T14:05:00Z",
        value: 71.5,
        unit: "°C",
        quality: "good",
      },
    });
    assert.equal(typedEvent("{"), null);
  });
});

describe("the dialog that turns a feed on or off", () => {
  const site = "Dallas Plant 02";
  const on = { ...feed, state: "on" as const, state_by: "Mei Tanaka" };
  const changed = {
    ...temperature,
    unit: "°F",
    mapping: 2,
    approved: false,
  };
  const words = (
    to: "on" | "off",
    now: MachineFeedView,
    look: "opened" | "changed" = "changed",
  ) => turnWords(to, now, look, site, zone);

  it("opens as it always has", () => {
    const { title, lines, notice, go } = words("on", feed, "opened");
    assert.deepEqual(
      [title, lines, notice, go],
      ["Turn on Line 3 gateway at Dallas Plant 02?", [], null, "Turn on"],
    );
    assert.deepEqual(
      words("on", { ...on, signals: [changed, running] }, "opened").lines,
      [
        {
          text: "m304.temp: Drive Motor M-304, Condition, Bearing temperature, °F",
          waiting: null,
        },
      ],
    );
  });

  it("shows every signal as it is now set up, whatever the feed's state", () => {
    for (const state of ["testing", "off", "restored", "on"] as const)
      for (const to of ["on", "off"] as const) {
        if (to === "off" && state !== "on") continue;
        const now = { ...feed, state, signals: [changed, running] };
        const { lines, notice, go } = words(to, now);
        assert.deepEqual(
          lines.map(({ text }) => text),
          [
            "m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F",
            "cp04.run: Case Packer CP-04 AST-0002, State, 1 Running, 0 Stopped",
          ],
        );
        assert.equal(lines[0]?.waiting !== null, state === "on");
        assert.match(notice ?? "", /nothing was saved/);
        assert.ok(go);
      }
  });

  it("shows every code of a fault, not only the first", () => {
    const fault: MachineSignalView = {
      ...running,
      meaning: "fault",
      words: [
        { value: "E12", text: "Jam" },
        { value: "E13", text: "Door open" },
      ],
    };
    const { lines } = words("on", { ...feed, signals: [fault] });
    assert.match(lines[0]?.text ?? "", /E12 Jam, E13 Door open$/);
  });

  it("offers only a way to close when nothing is left to do", () => {
    const cases: ["on" | "off", MachineFeedView, string][] = [
      ["on", on, "Line 3 gateway is already on"],
      ["on", { ...feed, signals: [] }, "Line 3 gateway has no signals"],
      ["on", { ...on, signals: [] }, "Line 3 gateway has no signals"],
      ["off", { ...on, state: "off" }, "Line 3 gateway is already off"],
    ];
    for (const [to, now, title] of cases) {
      const said = words(to, now);
      assert.deepEqual(
        [said.title, said.go, said.keep],
        [title, null, "Close"],
      );
      assert.match(said.notice ?? "", /othing/);
    }
    assert.match(words("on", on).intro, /turned on by Mei Tanaka/);
  });

  it("moves focus off the confirm button each time the question changes", () => {
    const page = readFileSync(
      new URL("../src/machine-feeds/MachineFeedsPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      page,
      /if \(turns > 0\) \(closer\.current \?\? noticed\.current\)\?\.focus\(\);\s+\}, \[turns\]\);/,
    );
    // The second half of a double click, and a key held down on Close.
    assert.match(
      page,
      /if \(turns > 0 && event\.detail > 1\) event\.preventDefault/,
    );
    assert.match(page, /if \(event\.repeat\) event\.preventDefault/);
  });
});

describe("a change whose answer was lost", () => {
  const here = { online: true, offline: false };
  const lost: MachineFailure[] = [
    { error: "no_connection" },
    { error: "server_error", status: 500 },
    { error: "server_error", status: 200 },
  ];

  it("doesn't say it was or wasn't saved, or that the person is offline", () => {
    for (const failure of lost)
      for (const what of ["change", "removal"] as const) {
        const note = failureNote(failure, here, what) ?? "";
        assert.match(note, /couldn’t confirm whether this was (saved|removed)/);
        assert.doesNotMatch(note, /Not saved|offline/i);
        // Hum out of reach is not the browser offline.
        assert.equal(
          failureNote(failure, { ...here, online: false }, what),
          note,
        );
        assert.match(
          failureNote(failure, { online: false, offline: true }, what) ?? "",
          /^You’re offline\. Hum couldn’t confirm whether/,
        );
      }
    assert.equal(
      signalFailure({ error: "no_connection" }).note,
      failureNote({ error: "no_connection" }, here),
    );
  });

  it("says it may still arrive when it isn't there yet", () => {
    assert.match(
      failureNote({ error: "not_yet" }, here) ?? "",
      /wasn’t saved when Hum checked right after, but it may still be/,
    );
    assert.match(
      failureNote({ error: "not_yet" }, here, "removal") ?? "",
      /wasn’t removed when Hum checked right after, but it may still be/,
    );
  });

  it("still says so when Hum refused it", () => {
    assert.equal(
      failureNote({ error: "server_error", status: 400 }, here),
      "Hum couldn’t do that. Try again.",
    );
    assert.equal(
      failureNote(null, { online: false, offline: true }),
      "You’re offline",
    );
  });

  it("names no one when a feed is gone", () => {
    assert.equal(
      t("web.machineFeeds.said.wasRemoved", { name: "Line 3 gateway" }),
      "Line 3 gateway was removed.",
    );
  });
});

describe("a toast over a dialog on this page", () => {
  it("goes above a dialog with room over it", () => {
    assert.deepEqual(
      toastPlace({ window: 844, top: 565, head: 663, foot: 723, toast: 60 }),
      { low: 844 - 565 + 8, most: 549, onHead: false },
    );
  });

  it("lies on the head when neither has room, and never on the buttons", () => {
    // A dialog with no body: its head ends where its buttons start.
    for (const [window, top, head, foot] of [
      [200, 32, 132, 132],
      [240, 35, 135, 135],
      [300, 40, 260, 285],
    ] as const) {
      const { low, most, onHead } = toastPlace({
        window,
        top,
        head,
        foot,
        toast: 124,
      });
      assert.ok(onHead);
      assert.ok(window - low <= foot);
      assert.ok(window - low - most >= top);
    }
  });

  it("else lies between its head and its buttons, and never covers either", () => {
    for (const toast of [44, 120, 400]) {
      const { low, most } = toastPlace({
        window: 568,
        top: 32,
        head: 203,
        foot: 427,
        toast,
      });
      const bottom = 568 - low;
      assert.ok(bottom <= 427);
      assert.ok(bottom - Math.min(toast, most) >= 203);
    }
  });
});

describe("the machine feeds desk", () => {
  type Answer<T> = Result<T, MachineFailure>;
  function open(
    list: () => Promise<Answer<MachineFeedView[]>>,
    more: Partial<MachineFeedsApi> = {},
  ) {
    let refused = 0;
    const gone: string[] = [];
    const api = { list, ...more } as MachineFeedsApi;
    const desk = createMachineFeedsDesk({
      api,
      onRefused: () => {
        refused += 1;
      },
      onGone: (feeds) => gone.push(...feeds.map(({ name }) => name)),
    });
    return { desk, gone, refused: () => refused };
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const ok = <T>(value: T): Answer<T> => ({ ok: true, value });

  it("reads again by itself, and a failed quiet read keeps what it shows", async () => {
    const { desk } = open(async () => ok([feed]));
    desk.start();
    await settle();
    await desk.load({ list: async () => ok([{ ...feed, name: "Line 4" }]) });
    assert.equal(desk.get().feeds[0]?.name, "Line 4");
    await desk.load({
      list: async () => ({ ok: false, error: { error: "no_connection" } }),
    });
    assert.equal(desk.get().load, "ready");
    assert.equal(desk.get().feeds[0]?.name, "Line 4");
  });

  it("shows the feed a change answered with, not a list read before it", async () => {
    const answers: ((a: Answer<MachineFeedView[]>) => void)[] = [];
    const { desk } = open(() => new Promise((r) => answers.push(r)));
    desk.start();
    answers.shift()?.(ok([feed]));
    await settle();
    void desk.load();
    const on = { ...feed, state: "on" as const };
    assert.equal(await desk.change(async () => ok(on)), null);
    answers.shift()?.(ok([feed]));
    await settle();
    assert.equal(desk.get().feeds[0]?.state, "on");
    answers.shift()?.(ok([on]));
    await settle();
    assert.equal(desk.get().feeds[0]?.state, "on");
  });

  it("reads again when someone else changed it, and closes when the role ends", async () => {
    let reads = 0;
    const { desk, refused } = open(async () => {
      reads += 1;
      return ok([{ ...feed, version: reads }]);
    });
    desk.start();
    await settle();
    const failure = await desk.change(async () => ({
      ok: false,
      error: { error: "changed" },
    }));
    assert.equal(failure?.error, "changed");
    assert.equal(desk.get().feeds[0]?.version, 2);
    desk.heard({ error: "role_refused" });
    assert.equal(refused(), 1);
    assert.deepEqual(desk.get().feeds, [], "nothing stays on screen");
  });

  /** A desk with one feed as Hum has it, which another Admin can change, and what was sent. */
  async function shared(first: MachineFeedView) {
    const hum = {
      feeds: [first],
      lists: true,
      answers: [] as unknown[],
      /** What the next send leaves Hum with, whatever it answers. */
      saves: null as MachineFeedView[] | null,
    };
    const sent: unknown[] = [];
    const answer = async (...args: unknown[]) => {
      sent.push(args);
      hum.feeds = hum.saves ?? hum.feeds;
      const error = hum.answers.shift() as MachineFailure | undefined;
      return error ? { ok: false as const, error } : ok(first);
    };
    const opened = open(
      async () =>
        hum.lists
          ? ok(hum.feeds)
          : { ok: false, error: { error: "no_connection" } },
      {
        turnOn: answer,
        turnOff: answer,
        remove: async () => {
          const { ok, ...rest } = await answer();
          return ok ? { ok, value: null } : { ok, ...rest };
        },
      } as Partial<MachineFeedsApi>,
    );
    opened.desk.start();
    await settle();
    return { ...opened, hum, sent };
  }
  const changed: MachineFailure = { error: "changed" };
  const off = { ...feed, state: "off" as const, version: 4 };
  const fahrenheit = {
    ...off,
    signals: [
      { ...temperature, unit: "°F", mapping: 2, approved: false },
      running,
    ],
  };

  it("turns on the feed the dialog opened on, whatever a read brings meanwhile", async () => {
    const { desk, hum, sent } = await shared(off);
    // Another Admin's change lands while the dialog is open.
    const now = { ...off, version: 6 };
    hum.feeds = [now];
    await desk.load();
    hum.answers = [{ error: "no_connection" }, changed];
    const lost = await desk.turn("on", off);
    assert.deepEqual(
      [lost.failure?.error, lost.look, lost.read],
      ["no_connection", "opened", off],
    );
    const stale = await desk.turn("on", lost.read);
    assert.deepEqual([stale.look, stale.read], ["changed", now]);
    // The dialog said so and shows it as it is, so the next answer is about that.
    const done = await desk.turn("on", stale.read);
    assert.deepEqual([done.failure, done.look], [null, "opened"]);
    const { signals } = seenFeed(feed);
    assert.deepEqual(sent, [
      ["f1", { version: 4, signals }],
      ["f1", { version: 4, signals }],
      ["f1", { version: 6, signals }],
    ]);
  });

  it("stays busy until the feed as it is now can be shown", async () => {
    let list: ((a: Answer<MachineFeedView[]>) => void) | undefined;
    const lists = [ok([off]), ok([off])];
    const { desk } = open(
      () =>
        new Promise((resolve) => {
          const next = lists.shift();
          if (next) resolve(next);
          else list = resolve;
        }),
      { turnOn: async () => ({ ok: false, error: changed }) },
    );
    desk.start();
    await settle();
    const turning = desk.turn("on", off);
    await settle();
    assert.equal(desk.get().busy, true, "a second press does nothing");
    list?.(ok([fahrenheit]));
    assert.deepEqual((await turning).read, fahrenheit);
    assert.equal(desk.get().busy, false);
  });

  it("offers no approval when it can't load what changed", async () => {
    const { desk, hum } = await shared(off);
    hum.lists = false;
    hum.answers = [changed];
    const { look, read } = await desk.turn("on", off);
    assert.equal(look, "unread");
    const words = turnWords("on", read, look, "Dallas Plant 02", zone);
    assert.equal(words.go, null);
    assert.match(words.notice ?? "", /couldn’t load how it’s set up now/);
    assert.deepEqual(words.lines, []);
  });

  it("sends nothing when there is nothing left to turn on or off", async () => {
    const on = { ...feed, state: "on" as const, version: 5 };
    const cases: ["on" | "off", MachineFeedView, MachineFeedView][] = [
      ["on", off, on],
      ["on", off, { ...off, version: 5, signals: [] }],
      ["on", { ...on, signals: fahrenheit.signals }, on],
      ["off", on, { ...off, version: 6 }],
    ];
    for (const [to, seen, now] of cases) {
      const { desk, hum, sent } = await shared(seen);
      hum.feeds = [now];
      const answer = await desk.turn(to, seen);
      assert.deepEqual(answer, { failure: null, read: now, look: "changed" });
      assert.deepEqual(sent, []);
      assert.deepEqual([desk.get().busy, desk.get().feeds], [false, [now]]);
    }
  });

  it("settles a turn whose answer was lost by what the feed shows after it", async () => {
    const on = { ...feed, state: "on" as const, version: 5 };
    const waiting = { ...on, signals: fahrenheit.signals };
    const cases: ["on" | "off", MachineFeedView, MachineFeedView][] = [
      ["on", off, on],
      ["off", on, { ...off, version: 6 }],
      [
        "on",
        waiting,
        {
          ...on,
          signals: [{ ...temperature, unit: "°F", mapping: 2 }, running],
        },
      ],
    ];
    const lost: MachineFailure[] = [
      { error: "no_connection" },
      { error: "server_error", status: 502 },
      { error: "server_error", status: 200 },
    ];
    for (const failure of lost)
      for (const [to, seen, saved] of cases) {
        // Hum saved it, and only the answer was lost.
        const after = await shared(seen);
        after.hum.answers = [failure];
        after.hum.saves = [saved];
        assert.deepEqual(await after.desk.turn(to, seen), {
          failure: null,
          read: saved,
          look: "changed",
        });
        // It never reached Hum. Sending it again asks for the same look.
        const before = await shared(seen);
        before.hum.answers = [failure];
        const { failure: said, read, look } = await before.desk.turn(to, seen);
        assert.deepEqual(
          [said?.error, read, look],
          ["not_yet", seen, "opened"],
        );
        await before.desk.turn(to, seen);
        assert.deepEqual(before.sent[0], before.sent[1]);
        // Neither the answer nor the read after it came.
        const blind = await shared(seen);
        blind.hum.answers = [failure];
        blind.hum.lists = false;
        assert.deepEqual(await blind.desk.turn(to, seen), {
          failure,
          read: seen,
          look: "opened",
        });
      }
  });

  it("says what Hum saved when an add is changed after its answer was lost", async () => {
    // As Hum's server does: an id it has already is answered with what it saved.
    let kept: MachineFeedView | null = null;
    let lost = true;
    const answer = (made: MachineFeedView): Answer<MachineFeedView> => {
      kept ??= made;
      const first = lost;
      lost = false;
      return first
        ? { ok: false, error: { error: "no_connection" } }
        : ok(kept);
    };
    const { desk } = open(async () => ok(kept ? [kept] : []), {
      create: async ({ id, name, sender_id }) =>
        answer({
          ...feed,
          id,
          name,
          sender: { ...feed.sender, id: sender_id },
        }),
      addSignal: async (_feed, { id, name, ...mapping }) =>
        answer({
          ...feed,
          signals: [{ ...temperature, ...mapping, id, name }],
        }),
    });
    desk.start();
    await settle();
    const already = (name: string) =>
      `Hum already had ${name}. What you just entered wasn’t saved.`;

    const first = { name: "Line 3 gateway", sender_id: "p1" };
    for (const [again, said] of [
      [{ ...first, name: "Line 4 gateway" }, already("Line 3 gateway")],
      [{ ...first, sender_id: "p2" }, already("Line 3 gateway")],
      [first, "Line 3 gateway saved."],
    ] as const) {
      kept = null;
      lost = true;
      const add = (asked: typeof first) =>
        desk.change((api) => api.create({ id: "f1", ...asked }));
      assert.equal((await add(first))?.error, "no_connection");
      assert.equal(await add(again), null);
      const saved = desk.get().feeds.find(({ id }) => id === "f1");
      assert.ok(saved);
      assert.equal(feedSaved(again, saved), said);
    }

    const { asset_id, meaning, measures, unit, words } = temperature;
    const signal = {
      name: "m304.temp",
      asset_id,
      meaning,
      measures,
      unit,
      words,
    };
    for (const [again, said] of [
      [{ ...signal, name: "m304.heat" }, already("m304.temp")],
      [{ ...signal, unit: "°F" }, already("m304.temp")],
      [signal, "m304.temp saved."],
    ] as const) {
      kept = null;
      lost = true;
      const add = (asked: typeof signal) =>
        desk.change((api) => api.addSignal("f1", { id: "s9", ...asked }));
      assert.equal((await add(signal))?.error, "no_connection");
      assert.equal(await add(again), null);
      const saved = desk.get().feeds[0]?.signals.find(({ id }) => id === "s9");
      assert.ok(saved);
      assert.equal(signalSaved(again, saved), said);
    }
  });

  it("never sends a setup the Admin wasn't shown after a lost answer", async () => {
    const { desk, hum, sent } = await shared(off);
    hum.answers = [{ error: "no_connection" }];
    hum.saves = [{ ...fahrenheit, state: "on", version: 5 }];
    const lost = await desk.turn("on", off);
    assert.deepEqual(
      [lost.failure?.error, lost.read, lost.look],
      ["no_connection", off, "opened"],
    );
    hum.answers = [changed];
    await desk.turn("on", lost.read);
    assert.deepEqual(sent[1], ["f1", seenFeed(off)]);
  });

  it("settles a removal whose answer was lost the same way", async () => {
    const lost: MachineFailure = { error: "no_connection" };
    for (const [saves, lists, said, went] of [
      [[], true, "no_connection", ["Line 3 gateway"]],
      [null, true, "not_yet", []],
      [null, false, "no_connection", []],
    ] as const) {
      const { desk, gone, hum } = await shared(off);
      hum.answers = [lost];
      hum.lists = lists;
      if (saves) hum.saves = [...saves];
      assert.equal((await desk.remove(off))?.error, said);
      assert.deepEqual(gone, went);
    }
  });

  it("says which feeds are gone, and not the ones removed here", async () => {
    const { desk, gone, hum } = await shared(off);
    hum.answers = [{ error: "not_found" }];
    hum.feeds = [];
    await desk.turn("on", off);
    assert.deepEqual([gone, desk.get().feeds], [["Line 3 gateway"], []]);

    const mine = open(async () => ok([off]), { remove: async () => ok(null) });
    mine.desk.start();
    await settle();
    assert.equal(await mine.desk.remove(off), null);
    assert.deepEqual(mine.gone, []);
  });

  it("drops an answer that comes after leaving", async () => {
    let answer: ((a: Answer<MachineFeedView[]>) => void) | undefined;
    const { desk } = open(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    desk.start();
    desk.stop();
    answer?.(ok([feed]));
    await settle();
    assert.deepEqual(desk.get().feeds, []);
  });
});

describe("the machine feeds API client", () => {
  it("asks for one page of one result, and refuses an answer it can't read", async () => {
    const asked: string[] = [];
    const answers = [
      { events: [event], next: "c1" },
      { events: [{ ...event, result: "maybe" }], next: null },
    ];
    const api = createMachineFeedsApi("site 1", async (input) => {
      asked.push(String(input));
      return Response.json(answers.shift());
    });
    const page = await api.events("f1", { result: "held", before: "c0" });
    assert.ok(page.ok);
    assert.equal(page.value.next, "c1");
    assert.deepEqual(asked, [
      "/api/sites/site%201/machine-feeds/f1/events?result=held&before=c0",
    ]);
    const bad = await api.events("f1", { result: null, before: null });
    assert.equal(bad.ok, false);
  });

  it("sends the version the Admin saw with a turn on and a turn off", async () => {
    const asked: unknown[] = [];
    const api = createMachineFeedsApi("site 1", async (input, init) => {
      asked.push([String(input), JSON.parse(String(init?.body))]);
      return Response.json(feed);
    });
    assert.ok((await api.turnOn("f1", { version: 3, signals: [] })).ok);
    assert.ok((await api.turnOff("f1", 4)).ok);
    const path = "/api/sites/site%201/machine-feeds/f1";
    assert.deepEqual(asked, [
      [`${path}/turn-on`, { version: 3, signals: [] }],
      [`${path}/turn-off`, { version: 4 }],
    ]);
  });
});

describe("machine feeds on a narrow window", () => {
  const src = new URL("../src/", import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, src), "utf8");
  const setting = (file: string, selector: string, declared: string) =>
    cssRules(read(file)).find(
      (rule) =>
        rule.selectors.includes(selector) &&
        rule.declarations.some((pair) => pair.join(": ") === declared),
    ) ?? assert.fail(`${file} has no ${selector} { ${declared} }`);

  it("shortens a long feed name on one line, and keeps the way back to the list", () => {
    const page = read("machine-feeds/MachineFeedsPage.tsx");
    assert.match(page, /<nav className="at-crumbs-nav"/);
    assert.match(page, /\$\{feed \? " at-crumbs mf-crumbs" : ""\}/);
    assert.match(page, /<li className="mf-back">/);
    assert.match(page, /<span className="at-crumb" title=\{feed\.name\}>/);
    setting("asset-types.css", ".at-crumb", "white-space: nowrap");
    setting("asset-types.css", ".at-crumb", "text-overflow: ellipsis");
    // What hides the earlier crumbs on a phone weighs less than what keeps this one.
    const hides = ".sheet-crumbs.at-crumbs li:not(:last-child)";
    const keeps = ".sheet-crumbs.at-crumbs.mf-crumbs > .mf-back";
    setting("asset-types.css", hides, "display: none");
    const kept = setting("machine-feeds.css", keeps, "display: flex");
    assert.deepEqual(kept.within, []);
    assert.ok(compareWeight(weight(keeps), weight(hides)) > 0);
  });

  it("keeps an asset's stacked signals off the edge of their card", () => {
    const row = setting(
      "machine-feeds.css",
      ".asset-page .mf-asset > .mf-table tbody tr",
      "padding-inline: var(--record-pad)",
    );
    assert.deepEqual(row.within, ["@container (max-width: 640px)"]);
  });

  it("puts its column's name before every value in a stacked row", () => {
    for (const file of [
      "AssetMachineSignals.tsx",
      "EventsPanel.tsx",
      "MachineFeedsPage.tsx",
      "TestDialog.tsx",
    ]) {
      const cells = read(`machine-feeds/${file}`).match(/<td\b[^>]*>/g) ?? [];
      // A row's first line is the signal itself, and its menu has no value.
      const bare = cells.filter((cell) => !cell.includes("data-label="));
      const allowed =
        file === "TestDialog.tsx"
          ? ['<td className="webhook-mono">']
          : file === "MachineFeedsPage.tsx"
            ? ['<td className="mf-lead">', '<td className="mf-more">']
            : ['<td className="mf-lead">'];
      assert.deepEqual(bare, allowed, file);
    }
  });
});
