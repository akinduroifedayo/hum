import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  type SimilarFix,
  type SimilarFixSummary,
  timeSheet,
} from "@hum/session";
import { type Transport, TransportError } from "@hum/sync/device";
import { requestsCopy } from "../src/requests/copy.ts";
import { codeOf } from "../src/work-orders/model.ts";
import * as fixesModel from "../src/work-orders/similar-fixes.ts";
import * as model from "../src/work-orders/similar-summary.ts";
import type { WorkOrderNode } from "../src/work-orders/store.ts";
import { order } from "./phone-week-1359-samples.ts";
import { type Drawn, h, mount } from "./render-bar.ts";

const SERVER = "https://hum.example.test";
const WRITTEN = "2026-08-20T07:58:00.000Z";
/** What each fixture's work took, and the lines a real Hum writes for two of them. */
const WORKED = 6 * 60_000;
const TEXT =
  "The same cause was recorded on 2 of 2 work orders. Work usually took about 6 min.";
const finished = "2026-08-12T10:00:00.000Z";

function job(n: number, extra: Partial<WorkOrderNode> = {}): WorkOrderNode {
  return {
    ...order(`40000000-0000-4000-8000-${String(n).padStart(12, "0")}`, {
      status: "closed",
      status_since: finished,
      title: "Belt slipping",
      code: `WO-${n}`,
      assignee_ids: ["reader"],
    }),
    sync: "synced",
    refusal: null,
    media: null,
    ...extra,
  };
}
const open = job(7, { status: "in_progress" });
const jobs = [job(2), job(1)];
const NOTES = { cause: "Worn roller", remedy: "Replaced roller" };
const fix = (w: WorkOrderNode, over: Partial<SimilarFix> = {}): SimilarFix => ({
  id: w.id,
  code: codeOf(w),
  problem: "Belt slipping",
  ...NOTES,
  parts: [],
  worked_ms: WORKED,
  completed_at: finished,
  other_asset: null,
  ...over,
});
const FIXES = jobs.map((w) => fix(w));

const written = (fixes = FIXES, text = TEXT): SimilarFixSummary => ({
  ai_on: true,
  ready: true,
  summary: { text, written_at: WRITTEN, fixes: structuredClone(fixes) },
});
const OFF: SimilarFixSummary = { ai_on: false, ready: false, summary: null };
/** AI is on, but the list has too little in common to say anything. */
const NOTHING_TO_SEND: SimilarFixSummary = {
  ai_on: true,
  ready: false,
  summary: null,
};
const UNWRITTEN: SimilarFixSummary = {
  ai_on: true,
  ready: true,
  summary: null,
};
const DOWN = "down";

function shelf() {
  const files = new Map<string, Map<string, string>>();
  return model.summaryShelf((name) => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      getItemSync: (key) => data.get(key) ?? null,
      setItemSync: (key, value) => void data.set(key, value),
      clearSync: () => data.clear(),
    };
  });
}
const SCOPE = {
  server: SERVER,
  personId: "reader",
  siteId: "site",
  access: "false/Technician",
};

const land = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const words = (d: Drawn) =>
  d.parts
    .filter((p) => p.type === "HumText")
    .flatMap((p) => p.props.children)
    .join(" ");
const file = "work-orders/SimilarFixes.tsx";

/** The phone's own screen, over a Hum that answers when a test says so. */
function phone(kept = shelf()) {
  const asked: {
    call: string;
    signal: AbortSignal;
    answer: (with_: SimilarFixSummary | "down") => Promise<void>;
  }[] = [];
  const ask = (call: string) => (_: string, signal: AbortSignal) =>
    new Promise((done) =>
      asked.push({
        call,
        signal,
        answer: (value) => {
          done(
            value === DOWN ? { kind: "unreachable" } : { kind: "ok", value },
          );
          return land();
        },
      }),
    );
  const api = {
    read: ask("read"),
    write: ask("write"),
  } as unknown as model.Summaries["api"];
  const summariesFor = (scope: Partial<model.SummaryScope> = {}) => ({
    api,
    open: () => kept.open({ ...SCOPE, ...scope }),
  });
  let list = FIXES;
  let arrival = Promise.resolve();
  const reader = async () => {
    await arrival;
    return { kind: "ok", value: structuredClone(list) };
  };
  const notes = new Map<string, typeof NOTES>(jobs.map((w) => [w.id, NOTES]));
  const opened: string[] = [];
  const data = {
    orders: [open, ...jobs],
    personId: "reader",
    roles: ["Technician"],
    may: () => true,
    guest: false,
    assets: [{ id: open.asset_id, asset_type_id: "belt", code: "C-14" }],
    assetTypes: [{ id: "belt", name: "Conveyor" }],
    places: [],
    timeZone: "UTC",
    timeSheetOf: () => ({ ...timeSheet([], [], finished), worked_ms: WORKED }),
    closeOut: {
      shown: (id: string) => {
        const own = notes.get(id);
        return own
          ? { cause: { text: own.cause }, remedy: { text: own.remedy } }
          : null;
      },
    },
    similar: {
      reader,
      completions: () => new Map<string, string>(),
      summaries: summariesFor(),
    },
  };
  const props = {
    data,
    order: open,
    reader,
    online: true,
    onRecordOpen: () => {},
    record: (id: string) => {
      opened.push(id);
      return h("View", { testID: "record" });
    },
  };
  const world = {
    platform: "ios",
    fontScale: 1,
    width: 320,
    sync: { kind: "synced", ago: "just-now" },
  } as const;
  const start = () => {
    const view = mount(
      world,
      file,
      "SimilarFixes",
      {
        ...fixesModel,
        ...model,
        codeOf,
        t,
        requestsCopy,
        FactBox: "Press",
        Lane: "Icon",
        FullScreenTask: "View",
        Screen: "View",
        SheetScrollView: "View",
        SheetHeader: "View",
        StepButton: "Press",
        StepBones: "View",
        useBottomInset: () => 0,
      },
      [file, "requests/AiMark.tsx", "pms/drafts/ui.tsx"],
    );
    return {
      // The app builds `data` again on every render.
      draw: () =>
        view.show(() => ({ ...props, data: { ...data } })).at(-1) as Drawn,
      unmount: view.unmount,
    };
  };
  let screen = start();
  const tap = (label: string) => {
    const part = screen
      .draw()
      .parts.find((p) => p.props.label === label || p.props.spoken === label);
    assert.ok(part, label);
    (part.props.onPress as () => void)();
  };
  return {
    asked,
    data,
    props,
    kept,
    notes,
    opened,
    summariesFor,
    tap,
    lists: (fixes: SimilarFix[]) => {
      list = fixes;
    },
    /** Hum's next lists wait for the returned call. */
    holdLists: () => {
      let release = () => {};
      arrival = new Promise((done) => {
        release = done;
      });
      return release;
    },
    draw: () => screen.draw(),
    text: () => words(screen.draw()),
    bars: () =>
      screen.draw().parts.filter((p) => p.props.accessibilityElementsHidden)
        .length,
    unmount: () => {
      screen.unmount();
      screen.unmount();
    },
    /** Opens the screen of the list, as tapping the record's row does. */
    async show() {
      screen.draw();
      await land();
      const row = screen
        .draw()
        .parts.find((p) =>
          String(p.props.spoken).startsWith("Similar past fixes, "),
        );
      assert.ok(row);
      (row.props.onPress as () => void)();
      screen.draw();
      await land();
      return screen.draw();
    },
    /** The app closed and opened again: only what is on disk is left. */
    restart() {
      screen.unmount();
      screen.unmount();
      screen = start();
    },
  };
}

/** Fetches the lines, then loses the signal. */
async function fetched() {
  const p = phone();
  await p.show();
  await p.asked[0]?.answer(written());
  assert.match(p.text(), /The same cause/);
  p.props.online = false;
  return p;
}

/** Another work order over the same earlier work. */
const later = job(8, { status: "in_progress" });
/** One on another asset, and the earlier work there. */
const elsewhere = job(9, { status: "in_progress", asset_id: "other" });
const before = [
  job(5, { asset_id: "other" }),
  job(4, { asset_id: "other" }),
] as const;
const NOTED = before.map((w) => fix(w));
/** One work order is no pattern. */
const LONE = [fix(before[0])];
const BARE = before.map((w) =>
  fix(w, { cause: null, remedy: null, worked_ms: 0 }),
);

/** Opens a work order's list online while Hum gives these answers, then loses the signal. */
async function visit(
  p: ReturnType<typeof phone>,
  order: WorkOrderNode,
  list: SimilarFix[],
  answers: readonly (SimilarFixSummary | "down")[],
  after = 0,
) {
  p.data.orders = [open, later, elsewhere, ...jobs, ...before];
  p.props.order = order;
  p.props.online = true;
  p.lists(list);
  p.restart();
  const asked = p.asked.length;
  await p.show();
  for (const answer of answers) {
    mock.timers.tick(after);
    await p.asked.at(-1)?.answer(answer);
    p.draw();
  }
  assert.equal(p.asked.length - asked, answers.length);
  p.props.online = false;
}

/** What a work order's list says with no signal, after the app restarts. */
async function offline(p: ReturnType<typeof phone>, order = open) {
  p.props.order = order;
  p.restart();
  const text = words(await p.show());
  assert.match(text, /No signal .* Replaced roller/);
  return text;
}
const KEPT = /AI The same cause/;

beforeEach(() =>
  mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: Date.parse(WRITTEN),
  }),
);
afterEach(() => mock.timers.reset());

describe("online", () => {
  it("reads AI, then the words, then each listed code as a link and when, above the list", async () => {
    const p = phone();
    await p.show();
    assert.match(p.text(), /Replaced roller/, "the list doesn't wait");
    assert.equal(p.bars(), 0);
    await p.asked[0]?.answer(written());
    assert.equal(p.asked.length, 1, "nothing is asked of the AI");
    const shown = p.draw();
    assert.match(
      words(shown),
      /AI The same cause was recorded on 2 of 2 work orders\. Work usually took about 6 min\. From WO-2 WO-1 Written today, 07:58 Belt slipping/,
    );
    assert.ok(
      shown.parts.some(
        (part) =>
          part.props.accessible &&
          part.props.accessibilityLabel === `AI. ${TEXT}`,
      ),
    );
    const links = shown.parts.filter(
      (part) => part.type === "Press" && part.props.role === "link",
    );
    assert.deepEqual(
      links.map((part) => part.props.label),
      ["WO-2", "WO-1"],
    );
    assert.ok(links.every(({ node }) => node.getComputedHeight() >= 44));
    p.tap("WO-1");
    p.draw();
    assert.equal(p.opened.at(-1), jobs[1]?.id);
  });

  it("asks nothing until the list is opened, or when nothing similar was found", async () => {
    const p = phone();
    p.draw();
    await land();
    p.draw();
    assert.equal(p.asked.length, 0);
    const none = phone();
    none.lists([]);
    assert.match(words(await none.show()), /No similar work finished yet/);
    assert.equal(none.asked.length, 0);
  });

  it("holds the place with two bars for three seconds at most, and drops a late answer", async () => {
    const p = phone();
    await p.show();
    mock.timers.tick(1000);
    await p.asked[0]?.answer(UNWRITTEN);
    assert.equal(p.bars(), 1);
    const bars = p
      .draw()
      .parts.find((part) => part.props.accessibilityElementsHidden);
    assert.equal(bars?.kids.length, 2);
    assert.deepEqual(
      p.asked.map(({ call }) => call),
      ["read", "write"],
    );
    mock.timers.tick(model.SUMMARY_WAIT_MS - 1001);
    assert.equal(p.bars(), 1);
    mock.timers.tick(1);
    assert.equal(p.bars(), 0);
    assert.ok(p.asked[1]?.signal.aborted);
    await p.asked[1]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
    p.props.online = false;
    assert.doesNotMatch(p.text(), /same cause/, "nor is it kept");
  });

  for (const [why, answers] of [
    ["AI is off", [OFF]],
    ["Hum can't be reached, or refuses", [DOWN]],
    ["the AI gives nothing", [UNWRITTEN, UNWRITTEN]],
    ["AI is switched off meanwhile", [UNWRITTEN, OFF]],
    ["the provider or signal drops meanwhile", [UNWRITTEN, DOWN]],
    ["they are of a list with other work", [written(FIXES.slice(1))]],
    [
      "they are of the same work as it read before",
      [written([fix(job(2)), fix(job(1), { cause: "Pulley out of line" })])],
    ],
  ] as const)
    it(`leaves the list as it is without AI when ${why}`, async () => {
      const plain = phone();
      plain.data.similar.summaries = undefined as never;
      const without = words(await plain.show());
      const p = phone();
      await p.show();
      for (const [at, answer] of answers.entries()) {
        p.draw();
        await p.asked[at]?.answer(answer);
      }
      assert.equal(p.text(), without);
      assert.equal(p.bars(), 0);
      assert.equal(p.asked.length, answers.length);
    });

  it("shows no words over a list the person can no longer see whole", async () => {
    const p = phone();
    await p.show();
    await p.asked[0]?.answer(written());
    p.data.orders = [open, ...jobs.slice(1)];
    assert.doesNotMatch(p.text(), /same cause/);
    await p.asked[1]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
  });

  for (const [what, change] of [
    [
      "sign-in",
      (p) => {
        p.data.similar.summaries = p.summariesFor();
      },
    ],
    [
      "connection",
      (p) => {
        p.props.online = false;
      },
    ],
    [
      "role",
      (p) => {
        p.data.roles = ["Viewer"];
        p.data.similar.summaries = p.summariesFor({ access: "false/Viewer" });
      },
    ],
    [
      "work order",
      (p) => {
        p.props.order = job(8, { status: "in_progress", asset_id: "other" });
        p.data.orders = [p.props.order, open, ...jobs];
      },
    ],
    ["screen", (p) => p.unmount()],
  ] as [string, (p: ReturnType<typeof phone>) => void][])
    it(`drops an answer to the ${what} before`, async () => {
      const p = phone();
      await p.show();
      const before = p.asked[0];
      change(p);
      if (what !== "screen") p.draw();
      assert.ok(before?.signal.aborted);
      await before?.answer(written());
      if (what === "screen") p.restart();
      assert.doesNotMatch(p.text(), /same cause/);
      const scope = what === "role" ? { access: "false/Viewer" } : {};
      const held = fixesModel.heldFixes(p.data as never, open, finished);
      assert.equal(
        p.kept
          .open({ ...SCOPE, ...scope })
          .read(open.id, model.heldCopy(held, p.data.orders)),
        null,
      );
    });
});

describe("when the signal drops and comes back", () => {
  it("asks again over the same list, and ignores the answer from before", async () => {
    const p = phone();
    await p.show();
    p.props.online = false;
    assert.match(p.text(), /No signal/);
    p.props.online = true;
    const release = p.holdLists();
    assert.match(p.text(), /Replaced roller/, "the list stays");
    assert.ok(p.asked[0]?.signal.aborted);
    await p.asked[0]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
    release();
    await land();
    await p.asked[1]?.answer(written());
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);
    assert.equal(p.asked.length, 2);
  });

  it("shows no lines over a list they weren't written from, when it changed meanwhile", async () => {
    const p = phone();
    await p.show();
    await p.asked[0]?.answer(written());
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);
    p.props.online = false;
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);

    const newer = job(3);
    const changed = [fix(newer), ...FIXES];
    const fresh = written(
      changed,
      "The same cause was recorded on 3 of 3 work orders.",
    );
    p.notes.set(newer.id, NOTES);
    p.data.orders = [open, newer, ...jobs];
    p.lists(changed);
    p.props.online = true;
    const release = p.holdLists();
    p.draw();
    // Hum already answers for the new list; the old one is still on screen.
    await p.asked[1]?.answer(fresh);
    assert.match(p.text(), /Replaced roller/);
    assert.doesNotMatch(p.text(), /WO-3|same cause/);
    release();
    await land();
    assert.match(p.text(), /WO-3/);
    assert.doesNotMatch(p.text(), /same cause/);
    await p.asked[2]?.answer(fresh);
    assert.match(
      p.text(),
      /AI The same cause was recorded on 3 of 3 work orders\. From WO-3 WO-2 WO-1/,
    );
    p.props.online = false;
    assert.match(p.text(), /AI The same cause was recorded on 3 of 3/);
  });
});

describe("with no signal", () => {
  it("shows the lines it fetched, with when, also after the app restarts", async () => {
    const p = await fetched();
    assert.match(
      p.text(),
      /No signal .* AI The same cause.* From WO-2 WO-1 Written and fetched today, 07:58 /,
    );
    p.restart();
    mock.timers.tick(26 * 3600_000);
    assert.match(
      words(await p.show()),
      /From WO-2 WO-1 Written and fetched 20 Aug 2026, 07:58 /,
    );
    assert.equal(p.asked.length, 1);
  });

  it("shows none that it never fetched, and mentions no AI", async () => {
    const p = phone();
    p.props.online = false;
    const text = words(await p.show());
    assert.match(text, /Replaced roller/);
    assert.doesNotMatch(text, /AI|Written/);
    assert.equal(p.asked.length, 0);
  });

  for (const [why, change] of [
    [
      "a listed work order left the phone",
      (p) => {
        p.data.orders = [open, ...jobs.slice(1)];
      },
    ],
    [
      "newer work was finished",
      (p) => {
        p.data.orders = [open, job(3), ...jobs];
      },
    ],
    [
      "a listed close-out changed",
      (p) => {
        p.notes.set(jobs[0]?.id ?? "", { ...NOTES, remedy: "New belt" });
      },
    ],
    [
      "a listed work order has a change still to sync",
      (p) => {
        p.data.orders = [
          open,
          job(2, { sync: "saved_on_device" as WorkOrderNode["sync"] }),
          job(1),
        ];
      },
    ],
    [
      "the work order moved to another asset",
      (p) => {
        p.props.order = { ...open, asset_id: "other" };
        p.data.orders = [p.props.order, ...jobs, job(5, { asset_id: "other" })];
      },
    ],
    [
      "the person's roles changed",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ access: "false/Viewer" });
      },
    ],
    [
      "another person signed in",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ personId: "second" });
      },
    ],
    [
      "it is another site",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ siteId: "second" });
      },
    ],
    [
      "it is another server",
      (p) => {
        p.data.similar.summaries = p.summariesFor({
          server: "https://other.example.test",
        });
      },
    ],
    ["the person signed out", (p) => p.kept.clear(SERVER, "reader")],
  ] as [string, (p: ReturnType<typeof phone>) => void][])
    it(`keeps the list and hides the lines once ${why}`, async () => {
      const p = await fetched();
      change(p);
      p.restart();
      const text = words(await p.show());
      assert.match(text, /No signal/);
      assert.match(text, /Belt slipping/);
      assert.doesNotMatch(text, /same cause|AI/);
    });

  it("keeps none whose sources its own list doesn't hold", async () => {
    const other = { code: "C-09", name: "Sorter" };
    const p = phone();
    const mixed = [fix(job(2)), fix(job(1), { other_asset: other })];
    p.data.orders = [open, job(2), job(1, { asset_id: "other" })];
    p.lists(mixed);
    await p.show();
    await p.asked[0]?.answer(written(mixed));
    assert.match(p.text(), /same cause/);
    p.props.online = false;
    assert.doesNotMatch(p.text(), /same cause/);
  });

  for (const [why, list, answers, after] of [
    ["has no lines written", NOTED, [UNWRITTEN, UNWRITTEN]],
    ["gets no answer from the provider", NOTED, [UNWRITTEN, DOWN]],
    ["gets an answer the phone can't read", NOTED, [DOWN]],
    ["hears too late that AI is off", NOTED, [OFF], model.SUMMARY_WAIT_MS],
    ["has nothing similar", [], []],
    ["has too little to go on", LONE, [NOTHING_TO_SEND]],
    ["lists work without notes", BARE, [NOTHING_TO_SEND]],
  ] as [string, SimilarFix[], (SimilarFixSummary | "down")[], number?][])
    it(`still shows them after another work order ${why}`, async () => {
      const p = await fetched();
      await visit(p, elsewhere, list, answers, after);
      assert.match(await offline(p), KEPT);
    });

  it("forgets a work order's own lines once Hum has nothing to send for it", async () => {
    const p = await fetched();
    assert.match(await offline(p), KEPT);
    await visit(p, open, FIXES, [NOTHING_TO_SEND]);
    assert.doesNotMatch(await offline(p), KEPT);
  });

  for (const [why, list, answers] of [
    ["with notes", NOTED, [OFF]],
    ["without a cause, remedy or part", BARE, [OFF]],
    ["it was about to sum up", NOTED, [UNWRITTEN, OFF]],
  ] as const)
    it(`forgets every kept line of the site, and no other site's, once Hum says AI is off over work ${why}`, async () => {
      const p = await fetched();
      await visit(p, later, FIXES, [written()]);
      const [here, there] = [
        p.data.similar.summaries,
        p.summariesFor({ siteId: "second" }),
      ];
      p.data.similar.summaries = there;
      await visit(p, open, FIXES, [written()]);
      p.data.similar.summaries = here;
      assert.match(await offline(p), KEPT);
      assert.match(await offline(p, later), KEPT);
      await visit(p, elsewhere, list, answers);
      assert.doesNotMatch(await offline(p), KEPT);
      assert.doesNotMatch(await offline(p, later), KEPT);
      p.data.similar.summaries = there;
      assert.match(await offline(p), KEPT);
    });
});

describe("the kept lines", () => {
  const entry = (id: string) => ({
    id,
    text: TEXT,
    written_at: WRITTEN,
    fetched_at: WRITTEN,
    copy: "[1]",
  });

  it("stay out of reach of an answer that lands after sign-out", () => {
    const kept = shelf();
    const before = kept.open(SCOPE);
    before.save(entry("a"));
    kept.clear(SERVER, "reader");
    before.save(entry("a"));
    assert.equal(kept.open(SCOPE).read("a", "[1]"), null);
    kept.open(SCOPE).save(entry("a"));
    assert.ok(kept.open(SCOPE).read("a", "[1]"));
  });

  it("are the last fifty, and a file that can't be read is no lines", () => {
    const kept = shelf().open(SCOPE);
    for (let n = 0; n <= 50; n++) kept.save(entry(String(n)));
    assert.equal(kept.read("0", "[1]"), null);
    assert.ok(kept.read("1", "[1]"));
    const logged = mock.method(console, "error", () => {});
    const broken = model
      .summaryShelf(() => {
        throw new Error("disk full");
      })
      .open(SCOPE);
    broken.save(entry("a"));
    assert.equal(broken.read("a", "[1]"), null);
    assert.ok(logged.mock.callCount() > 0);
    logged.mock.restore();
  });

  it("go when Hum refuses a cursor, as after a restore, and not on a lost connection", async () => {
    let failure = new TransportError("no answer");
    let forgot = 0;
    const transport = model.onCursorRefused(
      {
        push: async () => assert.fail(),
        pull: async () => {
          throw failure;
        },
      } as Transport,
      () => forgot++,
    );
    await assert.rejects(transport.pull({ cursors: {} }), failure);
    assert.equal(forgot, 0);
    failure = new TransportError("refused", 400, "cursor_refused", ["site"]);
    await assert.rejects(transport.pull({ cursors: {} }), failure);
    assert.equal(forgot, 1);
  });

  it("say when they were written and fetched, at the site", () => {
    const now = new Date("2026-08-21T12:00:00.000Z");
    const times = (fetched: string | null, zone = "UTC") =>
      model.summaryTimes(WRITTEN, fetched, zone, now);
    assert.deepEqual(times(null, "America/Chicago"), [
      "Written 20 Aug 2026, 02:58",
    ]);
    assert.deepEqual(times("2026-08-21T09:10:00.000Z"), [
      "Written 20 Aug 2026, 07:58",
      "Fetched today, 09:10",
    ]);
  });
});

it("wraps whole and grows at the largest text on both phones", () => {
  for (const platform of ["ios", "android"] as const) {
    const heights = [1, 2.5].map((fontScale) => {
      const lines = mount(
        {
          platform,
          fontScale,
          width: 320,
          sync: { kind: "synced", ago: "just-now" },
        },
        file,
        "SummaryLines",
        { t, requestsCopy },
        [file, "requests/AiMark.tsx", "pms/drafts/ui.tsx"],
      ).show(() => ({
        text: TEXT,
        times: ["Written today, 07:58"],
        fixes: FIXES,
        select: () => {},
      }))[0];
      assert.ok(lines);
      assert.ok(lines.parts.every((p) => !p.props.lines));
      return lines.root.getComputedHeight();
    });
    assert.ok(Number(heights[1]) > Number(heights[0]));
  }
});

it("reads and writes at the list's own address, as this person", async () => {
  const seen: unknown[] = [];
  const api = (body: unknown, status = 200) =>
    model.summaryApi(SERVER, "test-token", {
      fetch: async (url, init) => {
        const sent = new Headers(init.headers);
        seen.push([init.method, url, sent.get("authorization"), init.body]);
        return Response.json(body, { status });
      },
    });
  const { signal } = new AbortController();
  assert.deepEqual(await api(written()).read(open.id, signal), {
    kind: "ok",
    value: written(),
  });
  await api(OFF).write(open.id, signal);
  const url = `${SERVER}/api/work-orders/${open.id}/similar-fixes/summary`;
  assert.deepEqual(seen, [
    ["GET", url, "Bearer test-token", undefined],
    ["POST", url, "Bearer test-token", "{}"],
  ]);
  for (const odd of [
    { ai_on: true, ready: true, summary: { text: 1 } },
    { ready: false, summary: null },
  ])
    assert.equal((await api(odd).read(open.id, signal)).kind, "unreachable");
  const refused = api({ error: "not_found" }, 404);
  for (const ask of [refused.read, refused.write])
    assert.equal((await ask(open.id, signal)).kind, "unreachable");
});
