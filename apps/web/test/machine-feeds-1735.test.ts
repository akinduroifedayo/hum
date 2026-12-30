import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  MachineEventView,
  MachineFeedView,
  MachineSignalView,
} from "@hum/session";
import type { Result } from "../src/api-call.ts";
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
  stateLine,
  testReadAs,
  turnOnWords,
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

describe("the machine feeds desk", () => {
  type Answer<T> = Result<T, MachineFailure>;
  function open(
    list: () => Promise<Answer<MachineFeedView[]>>,
    more: Partial<MachineFeedsApi> = {},
  ) {
    let refused = 0;
    const api = { list, ...more } as MachineFeedsApi;
    const desk = createMachineFeedsDesk({
      api,
      onRefused: () => {
        refused += 1;
      },
    });
    return { desk, refused: () => refused };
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

  it("turns on or off the feed the dialog opened on, whatever a read brings meanwhile", async () => {
    const off = { ...feed, state: "off" as const, version: 4 };
    const now = { ...off, version: 6 };
    let list = [off];
    const sent: unknown[] = [];
    const answers: MachineFailure[] = [
      { error: "no_connection" },
      { error: "changed" },
      { error: "changed" },
    ];
    const answer = async (...args: unknown[]) => {
      sent.push(args);
      const error = answers.shift();
      return error ? { ok: false as const, error } : ok(now);
    };
    const { desk } = open(async () => ok(list), {
      turnOn: answer,
      turnOff: answer,
    });
    desk.start();
    await settle();

    // Another Admin's change lands while the dialog is open.
    list = [now];
    await desk.load();
    const lost = await desk.turn("on", off);
    assert.deepEqual([lost.failure?.error, lost.read], ["no_connection", off]);
    const stale = await desk.turn("on", lost.read);
    assert.deepEqual([stale.failure?.error, stale.read], ["changed", now]);
    const { signals } = seenFeed(feed);
    assert.deepEqual(sent.splice(0), [
      ["f1", { version: 4, signals }],
      ["f1", { version: 4, signals }],
    ]);

    // The dialog said so and shows it as it is, so the next answer is about that.
    assert.deepEqual((await desk.turn("off", off)).read, now);
    assert.equal((await desk.turn("off", now)).failure, null);
    assert.deepEqual(sent, [
      ["f1", 4],
      ["f1", 6],
    ]);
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
});
