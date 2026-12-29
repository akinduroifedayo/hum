import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type {
  FirstWeek,
  FirstWeekStep,
  FirstWeekSuggestion,
} from "@hum/session";
import { createCaller, observeWrites, writeSignal } from "../src/api-call.ts";
import { memoryStore } from "../src/device.ts";
import {
  createFirstWeekApi,
  type FirstWeekApi,
} from "../src/first-week-api.ts";
import { createFirstWeekStore } from "../src/home/first-week-store.ts";
import {
  createFirstWeekWriting,
  suggestionLines,
  suggestionSubject,
} from "../src/home/first-week-suggestion.ts";
import { firstWeek, SITE } from "./first-week-sample.ts";

const AT = "2026-12-21T06:58:00.000Z";
const LATER = "0193b1a0-0000-7000-8000-0000000000a1";
const settle = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

const suggestion = (
  change: Partial<FirstWeekSuggestion> = {},
): FirstWeekSuggestion => ({
  site_id: SITE,
  step: "pms",
  fact: "imported_pms_off",
  total: 12,
  critical: 1,
  critical_assets: 1,
  assets: [{ id: LATER, code: "BP-1", name: "Boiler" }],
  sources: ["PM-0107", "PM-0112", "PM-0118"].map((code) => ({
    kind: "pm" as const,
    id: LATER,
    code,
  })),
  written_at: AT,
  ...change,
});

const PMS = { pms: 12, on: 0, imported_off: 12 };
/** Labels and people are skipped, so the PMs are next. */
const onPms = (pms: Record<string, number> = PMS) =>
  firstWeek({
    done: ["data"],
    skipped: ["labels", "people"],
    counts: { labels: { assets: 8, labelled: 0 }, pms },
  });

interface Asked {
  signal: AbortSignal | undefined;
  /** A check the page makes by itself, not the first question of a visit. */
  automatic: boolean;
  answer: (value: FirstWeekSuggestion | null) => Promise<void>;
  fail: () => Promise<void>;
}

/** Home on `list`: the real store and the suggestion it follows. */
async function home(list: FirstWeek = onPms()) {
  const world = { list, down: false, site: SITE, online: true };
  const asked: Asked[] = [];
  const lost = { ok: false, error: { error: "no_connection" } } as const;
  const saved = async (change: (list: FirstWeek) => FirstWeek) => {
    if (world.down) return lost;
    world.list = change(world.list);
    // Hum's answer to a write is what makes the list read again.
    queueMicrotask(() => store.dataChanged());
    return { ok: true, value: undefined } as const;
  };
  const suggest =
    (automatic: boolean): FirstWeekApi["suggest"] =>
    (signal) =>
      new Promise((resolve) => {
        asked.push({
          signal,
          automatic,
          answer: async (value) => {
            resolve({ ok: true, value });
            await settle();
          },
          fail: async () => {
            resolve(lost);
            await settle();
          },
        });
      });
  const api: FirstWeekApi = {
    read: async () =>
      world.down ? lost : { ok: true, value: structuredClone(world.list) },
    skip: (_install, step, skipped) =>
      saved((list) => ({
        ...list,
        steps: list.steps.map((each) =>
          each.step === step && each.known ? { ...each, skipped } : each,
        ) as FirstWeek["steps"],
      })),
    setHidden: (_install, hidden) => saved((list) => ({ ...list, hidden })),
    completionSeen: () => saved((list) => list),
    reportOpened: () => saved((list) => list),
    suggest: suggest(false),
  };
  const store = createFirstWeekStore({
    api,
    kept: memoryStore(),
    personId: "p1",
  });
  const writing = createFirstWeekWriting(api, { suggest: suggest(true) });
  const follow = () => {
    const state = store.current();
    writing.follow(
      suggestionSubject(state, { siteId: world.site, online: world.online }),
      state,
    );
  };
  follow();
  store.subscribe(follow);
  store.refresh();
  await settle();
  return {
    world,
    store,
    asked,
    writing,
    follow,
    said: () => writing.current(),
    tick: async () => {
      store.tick();
      await settle();
    },
  };
}

describe("the AI suggestion on Home (#1500)", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("asks once the list is read, and shows the answer", async () => {
    const { asked, said } = await home();
    assert.equal(asked.length, 1);
    assert.equal(said(), null);
    await asked[0]?.answer(suggestion());
    assert.deepEqual(said(), suggestion());
  });

  it("holds the place after a moment, and gives it up after three seconds", async () => {
    const { asked, said } = await home();
    mock.timers.tick(299);
    assert.equal(said(), null, "a site with AI off answers before any bars");
    mock.timers.tick(1);
    assert.equal(said(), "waiting");
    mock.timers.tick(2_699);
    assert.equal(said(), "waiting");
    mock.timers.tick(1);
    assert.equal(said(), null);
    assert.equal(asked[0]?.signal?.aborted, true);
    await asked[0]?.answer(suggestion());
    assert.equal(said(), null, "a late answer waits for the next visit");
  });

  it("leaves nothing behind when there is nothing to say", async () => {
    const nothing = await home();
    mock.timers.tick(1_000);
    await nothing.asked[0]?.answer(null);
    assert.equal(nothing.said(), null);
    mock.timers.tick(5_000);
    assert.equal(nothing.said(), null);

    const failed = await home();
    mock.timers.tick(1_000);
    await failed.asked[0]?.fail();
    assert.equal(failed.said(), null);
  });

  it("checks what it shows on each read, and doesn't swap what is being read", async () => {
    const { asked, said, tick } = await home();
    await asked[0]?.answer(suggestion());
    const shown = said();
    for (const check of [1, 2]) {
      await tick();
      assert.equal(asked.length, check + 1);
      mock.timers.tick(1_000);
      assert.equal(said(), shown, "no bars over words someone reads");
      await asked[check]?.answer(suggestion());
      assert.equal(said(), shown);
    }
  });

  it("goes when AI is off by the next read, and comes back once it is on", async () => {
    const { asked, said, tick } = await home();
    await asked[0]?.answer(suggestion());
    await tick();
    await asked[1]?.answer(null);
    assert.equal(said(), null);
    await tick();
    await asked[2]?.answer(null);
    assert.equal(said(), null);
    await tick();
    await asked[3]?.answer(suggestion());
    assert.deepEqual(said(), suggestion());
    assert.equal(asked.length, 4);
  });

  it("goes when the check fails or takes too long", async () => {
    const failed = await home();
    await failed.asked[0]?.answer(suggestion());
    await failed.tick();
    await failed.asked[1]?.fail();
    assert.equal(failed.said(), null);

    const slow = await home();
    await slow.asked[0]?.answer(suggestion());
    await slow.tick();
    mock.timers.tick(3_000);
    assert.equal(slow.said(), null);
    await slow.asked[1]?.answer(suggestion());
    assert.equal(slow.said(), null);
  });

  it("shows the new words when other records make up the same counts", async () => {
    const { asked, said, tick } = await home();
    await asked[0]?.answer(suggestion());
    await tick();
    const other = suggestion({
      assets: [{ id: LATER, code: "K-2", name: "Compressor" }],
    });
    await asked[1]?.answer(other);
    assert.deepEqual(said(), other);
  });

  const quiet: [string, (one: Asked | undefined) => unknown][] = [
    ["had nothing to say", (one) => one?.answer(null)],
    ["failed", (one) => one?.fail()],
    ["took too long", () => mock.timers.tick(3_000)],
  ];
  for (const [why, end] of quiet)
    it(`checks on each read after it ${why}, and shows what a record now gives`, async () => {
      const { asked, said, tick } = await home();
      assert.equal(asked[0]?.automatic, false);
      await end(asked[0]);
      await tick();
      assert.equal(asked.length, 2);
      assert.equal(asked[1]?.automatic, true, "Hum may leave the AI alone");
      mock.timers.tick(2_000);
      assert.equal(said(), null, "no bars open up on a page someone reads");
      await asked[1]?.answer(null);
      await tick();
      await asked[2]?.answer(suggestion());
      assert.deepEqual(said(), suggestion());
    });

  it("asks once for each read, however often Home draws", async () => {
    const { asked, follow } = await home();
    await asked[0]?.answer(null);
    for (const _ of [1, 2, 3]) follow();
    await settle();
    assert.equal(asked.length, 1);
  });

  it("asks nothing while the list is being read", async () => {
    const { asked, store } = await home();
    await asked[0]?.answer(null);
    store.tick();
    assert.equal(store.current().reading, true);
    assert.equal(asked.length, 1);
    await settle();
    assert.equal(asked.length, 2);
  });

  it("drops an old answer that comes after a newer question", async () => {
    const { asked, said, tick } = await home();
    mock.timers.tick(1_000);
    assert.equal(said(), "waiting");
    await tick();
    assert.equal(asked[0]?.signal?.aborted, true);
    assert.equal(asked[1]?.automatic, false, "the visit has had no answer yet");
    assert.equal(said(), "waiting", "the bars stay where they are");
    await asked[0]?.answer(suggestion({ total: 11 }));
    assert.equal(said(), "waiting");
    await asked[1]?.answer(suggestion());
    await asked[0]?.answer(suggestion({ total: 11 }));
    assert.deepEqual(said(), suggestion());
  });

  it("gives up three seconds after it first asked, however often the list is read", async () => {
    const { asked, said, tick } = await home();
    mock.timers.tick(1_500);
    await tick();
    mock.timers.tick(1_400);
    assert.equal(said(), "waiting");
    mock.timers.tick(100);
    assert.equal(said(), null);
    assert.equal(asked[1]?.signal?.aborted, true);
  });

  it("asks again when the step's records change", async () => {
    const { asked, said, tick, world } = await home();
    await asked[0]?.answer(suggestion());
    world.list = onPms({ pms: 13, on: 0, imported_off: 13 });
    await tick();
    assert.equal(asked.length, 2);
    assert.equal(said(), null, "the old words count the old records");
    await asked[1]?.answer(suggestion({ total: 13 }));
    assert.deepEqual(said(), suggestion({ total: 13 }));
  });

  it("drops an answer about a step that was skipped, and asks once that is saved", async () => {
    const { asked, said, store } = await home(
      firstWeek({
        done: ["data"],
        skipped: ["people"],
        counts: { labels: { assets: 8, labelled: 0 }, pms: PMS },
      }),
    );
    assert.equal(asked.length, 1);
    const saving = store.skip("labels", true);
    assert.equal(asked[0]?.signal?.aborted, true);
    assert.equal(asked.length, 1, "Hum doesn't have the skip yet");
    await saving;
    await settle();
    assert.equal(asked.length, 2);
    await asked[0]?.answer(suggestion({ step: "labels" }));
    assert.equal(said(), null);
    await asked[1]?.answer(suggestion());
    assert.deepEqual(said(), suggestion());

    await store.skip("labels", false);
    await settle();
    assert.equal(said(), null, "put back, so labels are next again");
    assert.equal(asked.length, 3);
  });

  it("is never settled between a press and the list read after it", async () => {
    const { world, store, tick } = await home();
    const seen: string[] = [];
    store.subscribe(() => {
      const { saving, reading, list } = store.current();
      const labels = list?.steps.find(({ step }) => step === "labels");
      seen.push(
        `${saving || reading ? "busy" : "settled"} ${labels?.known && labels.skipped}`,
      );
    });
    await store.skip("labels", false);
    await settle();
    assert.deepEqual([...new Set(seen)], ["busy false", "settled false"]);
    assert.equal(seen.at(-1), "settled false");
    assert.equal(seen.filter((each) => each === "settled false").length, 1);

    // One pressed while a read was already on its way needs another read.
    seen.length = 0;
    const reading = tick();
    await store.skip("labels", true);
    await reading;
    await settle();
    assert.equal(seen.filter((each) => each.startsWith("settled")).length, 1);
    assert.equal(seen.at(-1), "settled true");
    assert.equal(world.list.hidden, false);
  });

  it("drops an answer from before a skip that was put back at once", async () => {
    const { asked, said, store } = await home();
    const saves = [store.skip("pms", true), store.skip("pms", false)];
    assert.equal(asked[0]?.signal?.aborted, true);
    await Promise.all(saves);
    await settle();
    await asked[0]?.answer(suggestion());
    assert.equal(said(), null);
    assert.equal(asked.length, 2);
    await asked[1]?.answer(suggestion());
    assert.deepEqual(said(), suggestion());
  });

  it("starts over in a restored or copied Hum, asked or shown", async () => {
    const { asked, said, tick, world } = await home();
    const install = (mark: string) => {
      world.list = { ...world.list, install: mark.repeat(64) };
      return tick();
    };
    mock.timers.tick(1_000);
    await install("b");
    assert.equal(asked[0]?.signal?.aborted, true);
    await asked[0]?.answer(suggestion());
    assert.equal(said(), null);
    assert.equal(asked.length, 2);
    await asked[1]?.answer(suggestion());
    assert.deepEqual(said(), suggestion());
    await install("c");
    assert.equal(said(), null);
    assert.equal(asked.length, 3);
  });

  it("takes only an answer about this site and step", async () => {
    const step: Partial<FirstWeekSuggestion> = {
      step: "labels",
      fact: "assets_unlabelled",
    };
    for (const wrong of [step, { site_id: LATER }]) {
      const { asked, said } = await home();
      await asked[0]?.answer(suggestion(wrong));
      assert.equal(said(), null);
    }
  });

  const ends: [string, (open: Awaited<ReturnType<typeof home>>) => unknown][] =
    [
      ["the list is hidden", ({ store }) => store.setHidden(true)],
      [
        "the step is done",
        ({ world, tick }) => {
          world.list = firstWeek({ done: ["data", "labels", "people", "pms"] });
          return tick();
        },
      ],
      [
        "the person has no list now",
        ({ world, follow }) => {
          world.site = LATER;
          follow();
        },
      ],
      [
        "the connection goes",
        ({ world, follow }) => {
          world.online = false;
          follow();
        },
      ],
      [
        "the list can't be read",
        ({ world, tick }) => {
          world.down = true;
          return tick();
        },
      ],
      [
        "Home closes, as when someone signs out",
        ({ writing }) => writing.stop(),
      ],
    ];
  for (const [when, end] of ends)
    it(`goes when ${when}, asked or shown`, async () => {
      const waiting = await home();
      mock.timers.tick(1_000);
      await end(waiting);
      await settle();
      assert.equal(waiting.said(), null);
      assert.equal(waiting.asked[0]?.signal?.aborted, true);
      await waiting.asked[0]?.answer(suggestion());
      assert.equal(waiting.said(), null);
      assert.equal(waiting.asked.length, 1);

      const shown = await home();
      await shown.asked[0]?.answer(suggestion());
      await end(shown);
      await settle();
      assert.equal(shown.said(), null);
    });

  it("asks again after the connection comes back, once the list is read", async () => {
    const { world, follow, store, asked } = await home();
    await asked[0]?.answer(suggestion());
    world.online = false;
    follow();
    world.online = true;
    follow();
    assert.equal(asked.length, 1);
    store.refresh();
    await settle();
    assert.equal(asked.length, 2);
  });

  it("asks nothing where Hum has no fact to offer", async () => {
    const lists: [string, FirstWeek][] = [
      ["the data step", firstWeek()],
      ["an unknown next step", firstWeek({ unknown: ["data"] })],
      [
        "every asset labelled",
        firstWeek({
          done: ["data"],
          counts: { labels: { assets: 8, labelled: 8 } },
        }),
      ],
      ["no PMs", onPms({ pms: 0, on: 0, imported_off: 0 })],
      ["nothing left", firstWeek({ done: ["data"], skipped: skippedRest })],
    ];
    for (const [why, list] of lists)
      assert.equal((await home(list)).asked.length, 0, why);
  });
});

const skippedRest: FirstWeekStep[] = [
  "labels",
  "people",
  "pms",
  "close",
  "report",
];

describe("the suggestion's words", () => {
  const context = {
    timeZone: "Europe/Berlin",
    now: new Date("2026-12-21T09:00:00Z"),
  };

  it("counts what it doesn't link, and says when it was written", () => {
    assert.deepEqual(suggestionLines(suggestion(), context), {
      text: "12 imported PMs are still switched off, 1 on a critical asset: Boiler BP-1. Start there.",
      more: "and 9 more",
      written: "Today, 07:58",
    });
    const next = { ...context, now: new Date("2026-12-22T09:00:00Z") };
    assert.equal(
      suggestionLines(suggestion({ total: 3 }), next).more,
      null,
      "all three are linked",
    );
    assert.equal(
      suggestionLines(suggestion(), next).written,
      "Mon 21 Dec, 07:58",
    );
  });
});

describe("asking for the suggestion", () => {
  it("posts no fact, and isn't a write that makes every screen read again", async () => {
    const seen: [string, unknown, unknown][] = [];
    const api = createFirstWeekApi(
      observeWrites(async (path, init) => {
        seen.push([String(path), init?.method, init?.body]);
        return Response.json({ suggestion: suggestion() });
      }),
    );
    const before = writeSignal.current();
    assert.deepEqual(await api.suggest(), { ok: true, value: suggestion() });
    assert.equal(writeSignal.current(), before);
    assert.deepEqual(seen, [["/api/first-week/suggestion", "POST", "{}"]]);

    const near = createCaller(
      observeWrites(async () => Response.json({})),
      () => null,
    );
    await near("/api/first-week/suggestion/x", { method: "POST" }, () => null);
    assert.equal(writeSignal.current(), before + 1);
  });
});
