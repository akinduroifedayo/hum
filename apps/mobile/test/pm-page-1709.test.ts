import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import type { Answer } from "../src/auth/api.ts";
import { coverageApi } from "../src/pm-compliance/coverage-api.ts";
import { coverageStore } from "../src/pm-compliance/coverage-store.ts";
import * as pages from "../src/pm-compliance/page-model.ts";
import { type Look, type Part, platforms, styleOf } from "./draw-part.ts";
import {
  complianceProps,
  coverageOf,
  cycles,
  machines,
  type PmSite,
} from "./phone-reports-1350-compliance.ts";
import { at as reportAt, scrolls } from "./phone-reports-1350-draw.ts";
import {
  goOffline,
  NOW,
  pmCycle,
  type Step,
  type,
  uuid,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard, holds, saidBy, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// The PM compliance page on a phone (#1709): due work in a range and machines
// with no active PM now, side by side and never one score. Today is Tue 22 Dec
// 2026 at the invented Dallas Plant 02.

const view = coverageOf(machines);
type Said = Answer<session.PmCoverageAnswer, { error: string }>;
const ok = (value = view): Said => ({ kind: "ok", value });
const lost: Said = { kind: "unreachable" };
const no = (error: string, more = {}): Said => ({
  kind: "refused",
  error: { error, ...more },
});
const create: session.PmExceptionRequest = {
  method: "POST",
  path: "",
  body: { id: uuid(90), asset_id: uuid(71), reason: "Run to failure." },
};

describe("coverage is only ever about now", () => {
  const held = () => {
    const replies: ((answer: Said) => void)[] = [];
    const out: string[] = [];
    const ask = () => new Promise<Said>((done) => replies.push(done));
    const store = coverageStore({
      api: { read: ask, write: ask } as never,
      onLost: (why) => out.push(why),
    });
    const answer = async (said: Said) => {
      const reply = replies.shift();
      assert.ok(reply, "nothing was asked");
      reply(said);
      await new Promise(setImmediate);
    };
    return { store, out, replies, answer, waiting: () => replies.length };
  };

  it("shows nothing once the connection goes, or a read fails", async () => {
    const { store, answer } = held();
    void store.load();
    assert.equal(store.status(), "loading");
    await answer(ok());
    assert.equal(store.view(), view);
    store.forget();
    assert.equal(store.view(), null);
    void store.load();
    await answer(ok());
    void store.load();
    assert.equal(store.view(), view, "a new read keeps the one on show");
    await answer(lost);
    assert.equal(store.view(), null);
    assert.equal(store.status(), "failed");
  });

  it("drops an answer that comes after the connection went", async () => {
    const { store, answer } = held();
    void store.load();
    store.forget();
    await answer(ok());
    assert.equal(store.view(), null);
  });

  it("shows the whole new view a write answers with, over an older read", async () => {
    const { store, answer } = held();
    const next = coverageOf(machines.slice(1));
    void store.load();
    const saved = store.write(create);
    await answer(ok());
    assert.equal(store.view(), view, "nothing is saved yet");
    await answer(ok(next));
    assert.deepEqual(await saved, { ok: true });
    assert.equal(store.view(), next);
  });

  it("reads again after a refusal that changed the view, and only then", async () => {
    for (const [said, reads] of [
      [no("asset_covered"), 1],
      [no("pm_exception_changed", { by_name: "A", at: view.as_of.at }), 1],
      [no("role_refused"), 1],
      [no("invalid", { field: "reason", problem: "blank" }), 0],
      [lost, 0],
    ] as const) {
      const { store, answer, waiting } = held();
      const saved = store.write(create);
      await answer(said);
      assert.equal(waiting(), reads, JSON.stringify(said));
      if (reads) await answer(ok());
      const result = await saved;
      assert.ok(!result.ok);
      assert.equal(result.now, reads ? view : null);
    }
  });

  /** The view once `create` is saved. */
  const landed = coverageOf(
    machines.map((machine) =>
      machine.asset.id === uuid(71)
        ? {
            ...machine,
            cover: "excepted" as const,
            exception: {
              id: uuid(90),
              version: 1,
              reason: "Run to failure.",
              by_name: "Site supervisor",
              at: view.as_of.at,
            },
          }
        : machine,
    ),
  );
  const conflict = no("pm_exception_changed", {
    by_name: "Robin Vale",
    at: view.as_of.at,
  });
  const outcomes: [string, Said, boolean][] = [
    ["a late save", ok(landed), true],
    ["a late refusal", no("asset_covered"), false],
    ["a late lost role", no("role_refused"), false],
    ["a late conflict", conflict, false],
    ["no answer", lost, false],
  ];
  /** A store with a view on show and a save that Hum hasn't answered. */
  const saving = async () => {
    const page = held();
    void page.store.load();
    await page.answer(ok());
    return { ...page, saved: page.store.write(create) };
  };
  for (const [name, said, good] of outcomes) {
    it(`stays gone after ${name} from before the connection went`, async () => {
      const { store, answer, waiting, saved } = await saving();
      store.forget();
      await answer(said);
      assert.equal(waiting(), 0, "it starts no read");
      assert.equal(store.view(), null);
      assert.equal(store.status(), "idle");
      const result = await saved;
      assert.equal(result.ok, good, "the form hears what happened");
      if (said.kind === "refused" && !result.ok)
        assert.deepEqual(result, { ok: false, error: said.error, now: null });
    });

    it(`leaves the load after a reconnect to win over ${name}`, async () => {
      const { store, replies, answer, waiting, saved } = await saving();
      store.forget();
      const load = store.load();
      await answer(said);
      assert.equal(store.view(), null);
      assert.equal(waiting(), 1, "only the new load is out");
      assert.equal((await saved).ok, good);
      const now = coverageOf(landed.machines);
      await answer(ok(now));
      assert.equal(await load, "ok");
      assert.equal(store.view(), now);
      assert.equal(replies.length, 0);
    });

    it(`is not touched by ${name} once closed`, async () => {
      const { store, out, answer, waiting, saved } = await saving();
      const before = store.version();
      store.close();
      await answer(said);
      assert.equal((await saved).ok, good);
      assert.equal(waiting(), 0);
      assert.equal(store.version(), before);
      assert.deepEqual(out, []);
    });
  }

  it("drops the read after a refusal when the connection goes under it", async () => {
    for (const leave of ["forget", "close"] as const) {
      const { store, answer, waiting, saved } = await saving();
      await answer(conflict);
      assert.equal(waiting(), 1);
      store[leave]();
      const before = store.version();
      await answer(ok());
      assert.deepEqual(await saved, {
        ok: false,
        error: {
          error: "pm_exception_changed",
          by_name: "Robin Vale",
          at: view.as_of.at,
        },
        now: null,
      });
      assert.equal(store.version(), before);
      assert.equal(waiting(), 0);
    }
  });

  it("starts nothing once closed, and says nothing of that session", async () => {
    const { store, out, answer, waiting, saved } = await saving();
    store.close();
    void store.load();
    assert.equal(waiting(), 1);
    await answer(no("session_ended"));
    assert.equal((await saved).ok, false);
    assert.deepEqual(out, []);
  });

  it("never shows a newer load from before a save that landed meanwhile", async () => {
    for (const gone of [false, true]) {
      const { store, answer, waiting, saved } = await saving();
      if (gone) store.forget();
      const load = store.load();
      await answer(ok(landed));
      assert.deepEqual(await saved, { ok: true });
      assert.equal(store.view(), gone ? null : landed);
      await answer(ok());
      assert.notEqual(store.view(), view, "from before the save");
      assert.equal(waiting(), 1, "it asks again");
      await answer(ok(landed));
      assert.equal(await load, "ok");
      assert.equal(store.view(), landed);
    }
  });

  it("drops a newer view from before a save that lands after it", async () => {
    for (const gone of [false, true]) {
      const { store, replies, answer, waiting, saved } = await saving();
      if (gone) store.forget();
      void store.load();
      replies.reverse();
      await answer(ok());
      assert.equal(store.view(), view);
      await answer(ok(landed));
      assert.deepEqual(await saved, { ok: true });
      assert.equal(store.view(), null);
      assert.equal(waiting(), 1);
      await answer(ok(landed));
      assert.equal(store.view(), landed);
    }
  });

  it("is not left loading by a save that failed over its load", async () => {
    const { store, answer } = held();
    const load = store.load();
    const saved = store.write(create);
    await answer(ok());
    await answer(lost);
    assert.equal((await saved).ok, false);
    assert.equal(await load, "ok");
    assert.equal(store.view(), view);
  });

  it("says the session ended", async () => {
    const { store, out, answer } = held();
    void store.load();
    await answer(no("session_ended"));
    assert.deepEqual(out, ["session_ended"]);
  });

  it("asks the site's own routes, with the token and nothing else", async () => {
    const asked: [string, string | undefined, unknown][] = [];
    const api = coverageApi("https://hum.example.test", "a-token", "s 1", {
      fetch: async (url, init) => {
        asked.push([
          `${init.method} ${url}`,
          new Headers(init.headers).get("authorization") ?? undefined,
          init.body && JSON.parse(String(init.body)),
        ]);
        return Response.json(view);
      },
    });
    const read = await api.read();
    assert.ok(read.kind === "ok");
    assert.deepEqual(read.value.counts, view.counts);
    await api.write(create);
    const at = "https://hum.example.test/api/sites/s%201/pm-coverage";
    assert.deepEqual(asked, [
      [`GET ${at}`, "Bearer a-token", undefined],
      [`POST ${at}/exceptions`, "Bearer a-token", create.body],
    ]);
  });
});

describe("what the phone's page keeps", () => {
  const gaps = machines.filter(({ cover }) => cover === "gap");
  const first = pages.openingPhonePmPage;
  const opens = (page: pages.PhonePmPage, rows = gaps) =>
    pages
      .pmMachineGroups(rows, page)
      .map(({ level, count, open, rows }) => [level, count, open, rows.length]);

  it("opens the first criticality there is, and keeps D and Not scored", () => {
    assert.deepEqual(opens(first), [
      ["A", 2, true, 2],
      ["B", 1, false, 0],
      ["D", 1, false, 0],
      [null, 1, false, 0],
    ]);
    const noA = gaps.filter(({ criticality }) => criticality !== "A");
    assert.deepEqual(opens(first, noA)[0], ["B", 1, true, 1]);
  });

  it("opens every group for a search and for Show the N", () => {
    for (const page of [
      { ...first, query: "1" },
      pages.pmPageShowing({ ...first, query: "zz" }, "gaps"),
    ])
      assert.ok(opens(page).every(([, count, open, n]) => open && n === count));
  });

  it("shows every row behind a number, whatever was open before", () => {
    const left: pages.PhonePmPage = {
      query: "pump",
      machines: { tab: "all", all: false, open: [] },
      due: { tab: "on_time", view: "week", all: false, back: 2 },
    };
    assert.deepEqual(pages.pmPageShowing(left, "missed"), {
      query: "",
      machines: left.machines,
      due: { tab: "missed", view: "date", all: true, back: 0 },
    });
    assert.deepEqual(pages.pmPageShowing(left, "gaps").due, left.due);
  });

  it("has an icon of its own for each outcome and each reason", () => {
    for (const icons of [pages.pmMarkIcons, pages.pmGapIcons]) {
      const names = Object.values(icons);
      // Switched off and switched off for the whole type are one fact.
      const same = icons === pages.pmGapIcons ? 1 : 0;
      assert.equal(new Set(names).size, names.length - same);
    }
  });

  it("gives the summary's figures offline when only that was saved, with no rows", async () => {
    const { store } = complianceProps();
    const range = { kind: "days", days: 30 } as const;
    await store.loadSummary(range);
    const slots = [
      store.summary(range),
      store.cycles(range, pages.ALL_CYCLES),
    ] as const;
    assert.equal(pages.pmPageFacts(...slots, true), null);
    const saved = pages.pmPageFacts(...slots, false);
    assert.ok(saved);
    assert.equal(saved.rows, false);
    assert.equal(saved.savedAt, NOW);
    assert.deepEqual([saved.facts.missed, saved.facts.split], [4, []]);
  });
});

/** The page after the steps, as a screen reader hears it, with what it did. */
async function page(
  over: Partial<PmSite>,
  steps: readonly Step[],
  {
    props = {},
    reduceMotion = false,
    ...look
  }: Look & { props?: Record<string, unknown>; reduceMotion?: boolean } = {},
) {
  const focused: string[] = [];
  const messages: string[] = [];
  const at = scrolls.length;
  const given = {
    ...complianceProps(over),
    onMessage: (text: string) => messages.push(text),
    ...props,
  };
  const drawn = await walk(
    "pm-compliance/PmComplianceScreens.tsx",
    "PmComplianceReport",
    given,
    steps,
    look,
    {
      useShell: () => ({
        platform: "ios",
        scheme: "light",
        ...look,
        fontScale: look.live?.fontScale ?? look.fontScale ?? 1,
        reduceMotion,
        motion: { pressScale: 0.97 },
        colors: humTheme.light,
        type: phoneType[look.platform ?? "ios"],
      }),
      AccessibilityInfo: {
        announceForAccessibility: () => {},
        setAccessibilityFocus: () => {},
        sendAccessibilityEvent: ({ host }: { host: string }) =>
          focused.push(host),
      },
    },
  );
  return {
    ...drawn,
    lines: heard(drawn.drawn),
    focused,
    messages,
    moved: scrolls.slice(at),
  };
}
/** The lines under one heading, to the next. */
const under = (lines: readonly string[], heading: string) => {
  const from = lines.indexOf(`# ${heading}`);
  assert.ok(from >= 0, `${heading} in:\n${lines.join("\n")}`);
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((line) => line.startsWith("# "));
  return rest.slice(0, to < 0 ? undefined : to);
};
const DUE = "Due work done on time";
const COVER = "Machines with no active PM";
const has = (lines: readonly string[], line: string) =>
  assert.ok(lines.includes(line), `${line} in:\n${lines.join("\n")}`);
const starting = (lines: readonly string[], with_: string) =>
  lines.filter((line) => line.startsWith(`[${with_}`));
/** Rows of due work: a PM cycle says when it was due. */
const workRows = (lines: readonly string[]) =>
  under(lines, "Due work").filter((line) => /, due \d+ \w+\]$/.test(line));
const machineRows = (lines: readonly string[]) =>
  under(lines, "Machines now").filter((line) => /, M-\d+, /.test(line));
/** Presses what a sheet offers, not its namesake on the page under it. */
const last =
  (label: string): Step =>
  ({ drawn }) =>
    tap(drawn, starting(heard(drawn), label).at(-1)?.slice(1, -1) ?? label);
const said =
  (into: string[][]): Step =>
  ({ drawn }) =>
    void into.push(heard(drawn));

const many = Array.from({ length: 30 }, (_, n) =>
  session.pmIsoDay(session.pmDay("2026-12-22") - n),
).map((on, n) =>
  pmCycle(200 + n, {
    outcome: "overdue",
    cycle: n + 1,
    due_on: on,
    on,
    done_on: null,
    still_open: true,
  } as never),
);
const fleet = Array.from({ length: 60 }, (_, n) => ({
  ...(machines[0] as session.PmCoverageMachine),
  asset: {
    ...(machines[0] as session.PmCoverageMachine).asset,
    id: uuid(600 + n),
    name: `Conveyor ${n + 1}`,
    code: `M-${600 + n}`,
  },
  criticality: n < 40 ? ("B" as const) : null,
}));

for (const platform of platforms)
  describe(`the PM compliance page (${platform})`, () => {
    it("scopes both sections by asset", async () => {
      const { lines } = await page(
        {},
        ["Scope", "Assets", last("Palletizer PZ-2")],
        {
          platform,
        },
      );
      has(under(lines, DUE), "No PM cycles fell due");
      assert.deepEqual(under(lines, COVER).slice(1, 3), [
        "1",
        "of 1 in service",
      ]);
      has(under(lines, "Machines now"), "[Machines now, No active PM, 1]");
      assert.equal(machineRows(lines).length, 1);
      assert.ok(!lines.some((line) => line.startsWith("Not counted")));
      assert.ok(!under(lines, DUE).some((line) => line.includes("%.")));
    });

    it("narrows due work alone by crew, PM and dates", async () => {
      const seen: string[][] = [];
      const { lines } = await page(
        {},
        [
          said(seen),
          "Crew and PM",
          "Crew, All",
          "Packaging crew",
          "Range: ",
          "Last 7 days",
        ],
        { platform },
      );
      const [before = []] = seen;
      assert.notDeepEqual(under(lines, DUE), under(before, DUE));
      for (const part of [COVER, "Machines now"])
        assert.deepEqual(under(lines, part), under(before, part));
      // The controls sit in that card, and say nothing of coverage.
      for (const control of ["Crew and PM", "Range: "]) {
        assert.equal(starting(lines, control).length, 1);
        assert.equal(starting(under(lines, DUE), control).length, 1);
      }
    });

    it("counts what it lists, in every tab", async () => {
      for (const tab of ["Missed", "On time", "Left out", "All"]) {
        const { lines } = await page(
          {},
          tab === "Missed" ? [] : ["Due work, ", tab],
          { platform },
        );
        const [picker = ""] = starting(under(lines, "Due work"), "Due work, ");
        const n = Number(/, (\d+)\]$/.exec(picker)?.[1]);
        assert.ok(n > 0, picker);
        assert.equal(workRows(lines).length, n, picker);
      }
      for (const [tab, n] of [
        ["No active PM", 5],
        ["Exceptions", 1],
        ["Covered", 1],
        ["All", 7],
      ] as const) {
        const { lines } = await page(
          {},
          [
            ...(tab === "No active PM" ? [] : ["Machines now, ", tab]),
            type("Search machines", "M-7"),
          ],
          { platform },
        );
        has(lines, `[Machines now, ${tab}, ${n}]`);
        assert.equal(machineRows(lines).length, n, tab);
      }
    });

    it("finds machines in both lists and leaves the figures alone", async () => {
      const seen: string[][] = [];
      const { lines } = await page(
        {},
        [said(seen), type("Search machines", "  pl-1 ")],
        { platform },
      );
      for (const part of [DUE, COVER])
        assert.deepEqual(under(lines, part), under(seen[0] ?? [], part));
      assert.ok(workRows(lines).length > 0);
      assert.ok(workRows(lines).every((row) => row.includes("Palletizer 1")));
      assert.equal(machineRows(lines).length, 0);
    });

    it("has plain group headings in a search, and keeps what was open", async () => {
      const groups = ({ drawn }: { drawn: Drawn }) =>
        drawn.parts.filter((part) =>
          /^(Criticality [A-D]|Not scored), \d+$/.test(
            String(part.props.label ?? part.props.accessibilityLabel ?? ""),
          ),
        );
      const seen: string[][] = [];
      const steps: Step[] = ["Criticality A, ", "Criticality D, ", said(seen)];
      const search = [...steps, type("Search machines", "M-7")];
      const found = await page({}, search, { platform });
      assert.equal(machineRows(found.lines).length, 5);
      assert.deepEqual(
        groups(found).map(({ type, props }) => [
          type,
          props.accessibilityRole,
          props.accessibilityLabel,
          props.onPress ?? props.state ?? props.accessibilityState,
        ]),
        [
          "Criticality A, 2",
          "Criticality B, 1",
          "Criticality D, 1",
          "Not scored, 1",
        ].map((label) => ["View", "header", label, undefined]),
      );
      const cleared = await page({}, [...search, type("Search machines", "")], {
        platform,
      });
      assert.deepEqual(cleared.lines, seen[0]);
      assert.deepEqual(
        groups(cleared).map(({ props }) => props.state),
        [false, false, true, false].map((expanded) => ({ expanded })),
      );
    });

    for (const reduceMotion of [false, true])
      it(`goes to the rows behind a number, past the first 25${reduceMotion ? ", without moving" : ""}`, async () => {
        const over = { cycles: many, cover: coverageOf(fleet) };
        const first = await page(over, [], { platform });
        assert.equal(workRows(first.lines).length, 25);
        const look = { platform, reduceMotion };

        const work = await page(
          over,
          ["By week", type("Search machines", "nothing"), "Show the 30 missed"],
          look,
        );
        assert.equal(workRows(work.lines).length, 30);
        has(work.lines, "[By date] chosen");
        has(work.lines, "Search machines = (Search machines)");

        const gaps = await page(
          over,
          ["Machines now, ", "Covered", "Show the 60"],
          look,
        );
        has(gaps.lines, "[Machines now, No active PM, 60]");
        assert.equal(machineRows(gaps.lines).length, 60);

        for (const { drawn, focused, moved } of [work, gaps]) {
          assert.equal(focused.length, 1);
          assert.ok(drawn.parts.some((part) => part.path === focused[0]));
          assert.equal(moved.length, 1);
          const [to] = moved as { y: number; animated: boolean }[];
          assert.ok(to && to.y > 0);
          assert.equal(to.animated, !reduceMotion);
        }
      });

    it("says in words why each machine has no PM", async () => {
      const { lines } = await page({}, ["Show the 5"], { platform });
      for (const [machine, why] of [
        ["Palletizer PZ-2", "No PM, not on a route"],
        ["Pump Skid PS-1", "Imported PM not switched on"],
        ["Labeller LB-4", "PM switched off"],
        ["Cooling Tower CT-1", "PM ended"],
        ["Case Erector CE-2", "PM paused"],
      ])
        assert.ok(
          machineRows(lines).some(
            (row) => row.startsWith(`[${machine}`) && row.endsWith(`${why}]`),
          ),
          `${machine}: ${why} in:\n${machineRows(lines).join("\n")}`,
        );
      assert.ok(!lines.some((line) => /switch(ed)? on PM|Turn on/.test(line)));
    });

    it("offers exceptions only to a person who may make them", async () => {
      const reader = coverageOf(machines, { may_except: false });
      for (const tab of [[], ["Machines now, ", "Exceptions"]] as Step[][]) {
        const { lines } = await page({ cover: reader }, tab, { platform });
        assert.ok(machineRows(lines).length > 0);
        assert.ok(
          !lines.some((line) =>
            /^\[(Document exception|Edit|Withdraw)/.test(line),
          ),
        );
      }
    });

    it("hides coverage offline, keeps due work and says when it was saved", async () => {
      const { lines } = await page({}, [goOffline], { platform });
      assert.deepEqual(under(lines, COVER), [
        "Coverage is live, so it needs a connection.",
      ]);
      assert.ok(!lines.includes("# Machines now"));
      assert.ok(!lines.some((line) => line.includes("xception")));
      has(under(lines, DUE), "Loaded 22 Dec 2026, 09:00");
      assert.equal(workRows(lines).length, 4);
      for (const control of ["Scope", "Crew and PM", "Range: "])
        assert.equal(starting(lines, control).length, 0, control);
    });

    it("shows no coverage at all after a read that failed", async () => {
      const { lines } = await page(
        {},
        [
          ({ props }) => {
            (props.net as PmSite).coverage = "down";
            props.covered = true;
          },
          ({ props }) => {
            props.covered = false;
          },
        ],
        { platform },
      );
      has(lines, "# Couldn’t load coverage");
      assert.ok(!lines.includes("# Machines now"));
      assert.equal(workRows(lines).length, 4);
    });

    it("keeps the words of an exception when the connection goes", async () => {
      const { lines } = await page(
        {},
        [
          "Document exception for Palletizer PZ-2",
          type("Reason (required)", "Run to failure."),
          goOffline,
        ],
        { platform },
      );
      assert.ok(
        lines.some((line) => /^Reason.* = Run to failure\.$/.test(line)),
        lines.join("\n"),
      );
      assert.equal(
        starting(lines, "Save exception").filter(
          (line) => !line.endsWith("dimmed"),
        ).length,
        0,
      );
    });

    it("lists by date at the largest text, with no weeks", async () => {
      const { lines } = await page({}, ["Show the 4 missed"], {
        platform,
        fontScale: 3,
      });
      assert.equal(starting(lines, "By week").length, 0);
      assert.equal(workRows(lines).length, 4);
    });

    it("keeps every mark of a week, and steps back through a long range", async () => {
      const two = [
        cycles[1],
        { ...cycles[1], work_order: null, cycle: 77, outcome: "overdue" },
      ] as session.PmComplianceCycle[];
      const { lines } = await page({ cycles: two }, ["By week"], { platform });
      const [row = ""] = starting(under(lines, "Due work"), "Case Sealer CS-3");
      assert.match(row, /Late, done/);
      assert.match(row, /Overdue/);
      const opened = await page(
        { cycles: two },
        ["By week", "Case Sealer CS-3"],
        {
          platform,
        },
      );
      assert.ok(opened.lines.some((line) => line.includes("Late")));
      assert.ok(opened.lines.some((line) => line.includes("Overdue")));
    });

    it("opens a machine, and comes back to it where it was", async () => {
      const opens: unknown[][] = [];
      const props = {
        machines: {
          holds: (id: string) => id === uuid(71),
          open: (...asked: unknown[]) => opens.push(asked),
        },
      };
      const { lines } = await page({}, ["Palletizer PZ-2"], {
        platform,
        props,
      });
      const [id, place] = (opens[0] ?? []) as [string, pages.PmPagePlace];
      assert.equal(id, uuid(71));
      // A machine this phone doesn't hold has nothing to open.
      assert.equal(starting(lines, "Pump Skid PS-1").length, 0);
      const back = await page({}, [], {
        platform,
        props: { ...props, place: { ...place, y: 640 } },
      });
      assert.deepEqual(back.moved, [{ y: 640, animated: false }]);
      assert.equal(back.focused.length, 1);
      assert.deepEqual(back.lines, lines);
    });
  });

describe("documenting an exception on a phone", () => {
  const asks = (answers: Said[]) => {
    const sent: session.PmExceptionRequest[] = [];
    return {
      sent,
      except: ((request: session.PmExceptionRequest) => {
        sent.push(request);
        return answers.shift() ?? assert.fail("one save too many");
      }) as PmSite["except"],
    };
  };
  const writing: Step[] = [
    "Document exception for Palletizer PZ-2",
    type("Reason (required)", "  Run to failure.  "),
    "Save exception",
  ];
  const made = {
    id: uuid(95),
    version: 1,
    reason: "Run to failure.",
    by_name: "Site supervisor",
    at: view.as_of.at,
  };
  const after = coverageOf(
    machines.map((machine) =>
      machine.asset.id === uuid(71)
        ? { ...machine, cover: "excepted" as const, exception: made }
        : machine,
    ),
  );

  it("saves the trimmed reason and shows the view Hum answers with", async () => {
    const { sent, except } = asks([ok(after)]);
    const { lines, messages } = await page({ except }, writing);
    assert.equal(sent.length, 1);
    assert.partialDeepStrictEqual(sent[0], {
      method: "POST",
      path: "",
      body: { asset_id: uuid(71), reason: "Run to failure." },
    });
    has(lines, "[Machines now, No active PM, 4]");
    assert.deepEqual(messages, ["Exception saved for Palletizer PZ-2"]);
  });

  it("asks for a reason before it sends anything", async () => {
    const { sent, except } = asks([]);
    await page({ except }, [
      "Document exception for Palletizer PZ-2",
      type("Reason (required)", "   "),
      "Save exception",
    ]);
    await page({ except }, [
      "Document exception for Palletizer PZ-2",
      type("Reason (required)", "x".repeat(501)),
      "Save exception",
    ]);
    assert.equal(sent.length, 0);
  });

  it("tries again with the same id and the words as typed", async () => {
    const { sent, except } = asks([lost, ok(after)]);
    const seen: string[][] = [];
    await page({ except }, [...writing, said(seen), "Save exception"]);
    assert.ok(
      seen[0]?.some((line) => / = {3}Run to failure\. {2}$/.test(line)),
    );
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
  });

  for (const [name, late, ends] of [
    ["a save", ok(after), true],
    [
      "a conflict",
      no("pm_exception_changed", { by_name: "Robin Vale", at: view.as_of.at }),
      false,
    ],
    ["no answer", lost, false],
  ] as const)
    it(`keeps coverage gone and due work in place when ${name} comes after the connection went`, async () => {
      let reply: (answer: Said) => void = () => {};
      const sent: session.PmExceptionRequest[] = [];
      const over = {
        except: (request: session.PmExceptionRequest) => {
          sent.push(request);
          return new Promise<Said>((done) => {
            reply = done;
          });
        },
      } as unknown as Partial<PmSite>;
      const seen: string[][] = [];
      const { lines, messages } = await page(over, [
        ...writing,
        goOffline,
        said(seen),
        () => reply(late),
        said(seen),
        ({ props }) => {
          props.online = true;
        },
        ...(ends ? [] : ["Save exception"]),
      ]);
      for (const offline of seen) {
        assert.ok(!offline.includes("# Machines now"));
        has(offline, "Coverage is live, so it needs a connection.");
        has(under(offline, DUE), "Loaded 22 Dec 2026, 09:00");
        assert.equal(workRows(offline).length, 4);
      }
      assert.equal(workRows(lines).length, 4);
      has(lines, "# Machines now");
      if (ends) {
        assert.deepEqual(messages, ["Exception saved for Palletizer PZ-2"]);
        return;
      }
      assert.ok(
        seen[1]?.some((line) => / = {3}Run to failure\. {2}$/.test(line)),
        seen[1]?.join("\n"),
      );
      assert.equal(sent.length, 2);
      assert.deepEqual(sent[1], sent[0], "the same save, with the same id");
    });

  it("says each refusal in plain words and keeps what was typed", async () => {
    for (const [said, words, ends] of [
      [no("asset_covered"), "An active PM covers this machine now", true],
      [no("asset_not_in_service"), "in service", true],
      [no("not_found"), "Nothing was saved", true],
      [no("role_refused"), "Supervisor", true],
      [
        no("pm_exception_changed", {
          by_name: "Robin Vale",
          at: "2026-12-22T15:01:00.000Z",
        }),
        "Robin Vale changed this at 22 Dec",
        false,
      ],
      [no("server_error"), "", false],
    ] as const) {
      const { except } = asks([said]);
      const { lines } = await page({ except }, writing);
      const all = lines.join("\n");
      assert.ok(all.includes(words), `${words} in:\n${all}`);
      assert.ok(all.includes("Run to failure."), all);
      const save = starting(lines, "Save exception").some(
        (line) => !line.endsWith("dimmed"),
      );
      assert.equal(save, !ends, all);
    }
  });

  it("edits and withdraws with the version it read", async () => {
    const standing = machines[5]?.exception;
    assert.ok(standing);
    const { sent, except } = asks([ok(), ok()]);
    const edited = await page({ except }, [
      "Machines now, ",
      "Exceptions",
      "Edit",
      type("Reason (required)", "Kept as a spare."),
      "Save exception",
    ]);
    const gone = await page({ except }, [
      "Machines now, ",
      "Exceptions",
      "Withdraw",
      last("Withdraw"),
    ]);
    assert.deepEqual(sent, [
      {
        method: "PUT",
        path: `/${standing.id}`,
        body: { version: 2, reason: "Kept as a spare." },
      },
      {
        method: "POST",
        path: `/${standing.id}/withdraw`,
        body: { version: 2 },
      },
    ]);
    assert.deepEqual(edited.messages, ["Exception saved for Backup Fan BF-9"]);
    assert.deepEqual(gone.messages, [
      "Exception withdrawn for Backup Fan BF-9",
    ]);
  });
});

/** The phone's text sizes: as made, where large text starts, and AX5. */
const SIZES = [1, 1.5, 3.1] as const;
const LARGE = 1.5;

const pressOf = ({ parts }: Drawn, starts: string) =>
  parts.find(
    ({ type, props }) =>
      type === "Press" && String(props.label ?? "").startsWith(starts),
  ) ?? assert.fail(`no button ${starts}`);
const textOf = ({ parts }: Drawn, words: string | RegExp, inside?: Part) =>
  parts.find(
    (part) =>
      part.type === "HumText" &&
      (typeof words === "string"
        ? saidBy(part) === words
        : words.test(saidBy(part))) &&
      (!inside || holds(inside.path, part.path)),
  ) ?? assert.fail(`no words ${words}`);
/** Where a part is on its page, each edge rounded to a pixel. */
const box = ({ node }: Part) => {
  let [x, y] = [0, 0];
  for (let at: Part["node"] | null = node; at; at = at.getParent()) {
    x += at.getComputedLeft();
    y += at.getComputedTop();
  }
  const [width, height] = [node.getComputedWidth(), node.getComputedHeight()];
  return { x, y, width, height, right: x + width, bottom: y + height };
};
/** The scroll right around a part: inner parts come first. */
const scrollerOf = ({ parts }: Drawn, part: Part) =>
  parts.find(
    (at) =>
      typeof at.type === "function" &&
      at.type.name === "ScrollView" &&
      holds(at.path, part.path),
  );

for (const platform of platforms)
  describe(`the PM compliance page in every text size (${platform})`, () => {
    const big = machines[0];
    assert.ok(big);
    /** Each criticality, with a count as long as a plant's gets. */
    const wide = coverageOf(
      Array.from({ length: 520 }, (_, n) => ({
        ...big,
        cover: "gap" as const,
        exception: null,
        plans: [],
        criticality:
          n < 123
            ? ("A" as const)
            : n < 246
              ? ("B" as const)
              : n < 369
                ? ("D" as const)
                : null,
        asset: {
          ...big.asset,
          id: uuid(3000 + n),
          name: `Spare Pump ${n}`,
          code: `SP-${n}`,
        },
      })),
    );

    for (const fontScale of SIZES) {
      const look = { platform, fontScale, width: 402, height: 874 };
      const large = fontScale >= LARGE;

      it(`gives the search its own row from large text up, at ${fontScale}`, async () => {
        const { drawn } = await page({}, [], look);
        const search = drawn.parts.find(
          ({ type, props }) =>
            typeof type === "function" &&
            type.name === "TextInput" &&
            props.accessibilityLabel === "Search machines",
        );
        assert.ok(search);
        const field = box(search);
        const scope = box(pressOf(drawn, "Scope"));
        if (large) {
          assert.ok(scope.y >= field.bottom, "Scope is under it");
          assert.ok(field.width > 300, `${field.width}`);
        } else {
          assert.ok(scope.x >= field.right, "Scope is beside it");
          assert.ok(scope.y < field.bottom);
        }
      });

      it(`never splits or cuts a count at ${fontScale}`, async () => {
        const counted = async (steps: Step[]) => {
          const { drawn } = await page({ cover: wide }, steps, look);
          const pickers = ["Machines now, ", "Due work, "].map((name) => {
            const of = pressOf(drawn, name);
            return { of, count: String(of.props.label).split(", ").at(-1) };
          });
          const heads = drawn.parts.flatMap((of) => {
            const name = String(
              of.props.label ?? of.props.accessibilityLabel ?? "",
            );
            const count = /^(?:Criticality [A-D]|Not scored), (\d+)$/.exec(
              name,
            )?.[1];
            return count && /^(Press|View)$/.test(String(of.type))
              ? [{ of, count }]
              : [];
          });
          assert.equal(heads.length, 4);
          for (const { of, count } of [...pickers, ...heads]) {
            assert.ok(count);
            const digits = textOf(drawn, count, of);
            const label = textOf(drawn, /^[A-Z]/, of);
            const [room, n, words] = [of, digits, label].map(box) as [
              ReturnType<typeof box>,
              ReturnType<typeof box>,
              ReturnType<typeof box>,
            ];
            const name = `${saidBy(label)} ${count}`;
            assert.ok(n.right <= room.right, `${name} is whole`);
            assert.ok(n.width >= 0.5 * 13 * fontScale * count.length, name);
            assert.equal(styleOf(digits).flexShrink, 0, name);
            // Beside its label, or under it: never in between.
            assert.ok(
              n.x >= words.right || n.y >= words.bottom - 1,
              `${name} beside or under`,
            );
            if (!large) assert.ok(n.x >= words.right, name);
          }
          return heads.map(({ of }) => of.type);
        };
        assert.deepEqual(await counted([]), Array(4).fill("Press"));
        assert.deepEqual(
          await counted([type("Search machines", "Spare")]),
          Array(4).fill("View"),
        );
      });

      it(`puts a bar under its whole label from large text up, at ${fontScale}`, async () => {
        const { drawn } = await page({ cover: wide }, [], look);
        for (const [name, count] of [
          ["Criticality A", "123"],
          ["Criticality D", "123"],
          ["Not scored", "151"],
        ] as const) {
          const bar = drawn.parts.find(
            ({ type, props }) =>
              type === "View" &&
              String(props.accessibilityLabel).startsWith(`${name}: `),
          );
          assert.ok(bar, name);
          const label = box(textOf(drawn, name, bar));
          const digits = box(textOf(drawn, count, bar));
          assert.ok(digits.right <= box(bar).right, `${name} ${count}`);
          if (large) {
            assert.ok(digits.y >= label.bottom - 1, name);
            assert.ok(label.width >= box(bar).width - 1, name);
          } else {
            assert.ok(digits.x >= label.right, name);
            assert.equal(label.width, 94);
          }
        }
      });
    }

    it("goes to the first new row after Show all, for a screen reader", async () => {
      const over = { cycles: many, cover: coverageOf(fleet) };
      for (const [list, steps, nth] of [
        ["machines", ["Show all 40 machines"], machineRows],
        ["due work", ["Show all 30 PM cycles"], workRows],
      ] as const) {
        const { lines, drawn, focused, moved } = await page(over, [...steps], {
          platform,
        });
        assert.equal(focused.length, 1, list);
        const at = drawn.parts.find((part) => part.path === focused[0]);
        assert.ok(at, list);
        const said = String(at.props.label ?? at.props.accessibilityLabel);
        assert.equal(`[${said}]`, nth(lines)[25], list);
        assert.deepEqual(moved, [], "the page stays where it is");
      }
      const weeks = await page(
        {
          cycles: many.map((cycle, n) => ({
            ...cycle,
            asset: { ...cycle.asset, id: uuid(4000 + n), name: `Fan ${n}` },
          })),
        },
        ["By week", "Show all 30 machines"],
        { platform },
      );
      assert.equal(weeks.focused.length, 1);
      const rows = weeks.drawn.parts.filter(
        ({ type, props }) =>
          type === "Press" && /^Fan \d+/.test(String(props.label)),
      );
      assert.equal(rows.length, 30);
      assert.equal(rows[25]?.path, weeks.focused[0]);
    });

    it("is amber for Below target and criticality A alone", async () => {
      const theme = humTheme.light;
      const { drawn } = await page(
        { cover: wide },
        ["Criticality B, ", "Criticality D, ", "Not scored, "],
        { platform },
      );
      const amber = drawn.parts
        .filter(
          ({ type, props }) =>
            type === "HumText" && props.color === theme.amberText,
        )
        .map(saidBy);
      assert.deepEqual(amber, [
        "Below target",
        "123 at criticality A",
        "Criticality A",
      ]);
      for (const words of ["Criticality B", "Criticality D", "Not scored"])
        for (const part of drawn.parts)
          if (part.type === "HumText" && saidBy(part) === words)
            assert.notEqual(part.props.color, theme.amberText);
      // Reasons and outcomes draw their icon in their words' colour.
      const icons = drawn.parts
        .filter(
          ({ type, props }) =>
            type === "Icon" && props.color === theme.amberText,
        )
        .map(({ props }) => props.name);
      assert.deepEqual(icons, ["warning", "warning"]);
    });
  });

for (const platform of platforms)
  describe(`the exception sheet in every text size (${platform})`, () => {
    const open: Step = "Document exception for Palletizer PZ-2";
    const changed = no("pm_exception_changed", {
      by_name: "Robin Vale",
      at: "2026-12-22T15:01:00.000Z",
    });
    const field = ({ parts }: Drawn) =>
      parts.find(
        ({ type, props }) =>
          typeof type === "function" &&
          type.name === "TextInput" &&
          props.accessibilityLabel === "Reason (required)",
      ) ?? assert.fail("no reason field");

    for (const fontScale of SIZES) {
      const look = { platform, fontScale, width: 402, height: 874 };
      const large = fontScale >= LARGE;

      it(`${large ? "scrolls its buttons after the reason" : "keeps its buttons under the scroll"} at ${fontScale}`, async () => {
        for (const steps of [
          [open],
          ["Machines now, ", "Exceptions", "Withdraw"],
        ] as Step[][]) {
          const { drawn } = await page({}, steps, look);
          const sheet = drawn.parts.find(
            ({ type }) =>
              typeof type === "function" && type.name === "PmControlSheet",
          );
          assert.ok(sheet);
          // The last one: an iPhone sheet has its own Cancel in its bar.
          const button = (label: string) =>
            drawn.parts.findLast(
              (part) =>
                part.type === "Press" &&
                part.props.label === label &&
                holds(sheet.path, part.path),
            );
          const last = button(String(sheet.props.action));
          const shut = button("Cancel");
          assert.ok(shut && last);
          const words = textOf(
            drawn,
            /^(Document exception for|Withdraw this)/,
          );
          const body = scrollerOf(drawn, words);
          assert.ok(body);
          for (const part of [last, shut])
            assert.equal(holds(body.path, part.path), large);
        }
      });

      it(`holds the reason to what fits over the keyboard from large text up, at ${fontScale}`, async () => {
        const { drawn } = await page({}, [open], look);
        const input = field(drawn);
        assert.equal(
          typeof input.props.onSelectionChange,
          large ? "function" : "undefined",
        );
        const tall = Number(styleOf(input as Part).maxHeight);
        // Two lines at the least, so the one being typed is always whole.
        const line = phoneType[platform].fact.lineHeight * fontScale;
        if (large) assert.ok(tall >= 2 * line && tall < 4 * line, `${tall}`);
        else assert.ok(tall > 8 * line, `${tall}`);
      });

      it(`brings a refusal into view and keeps the words at ${fontScale}`, async () => {
        const typed = await page(
          {},
          [
            open,
            type("Reason (required)", "Standby"),
            type("Reason (required)", "Stand"),
          ],
          look,
        );
        assert.deepEqual(typed.moved, [], "typing and deleting move nothing");
        const { drawn, moved, lines } = await page(
          { except: () => changed },
          [
            open,
            type("Reason (required)", "Standby boiler only"),
            "Save exception",
            type("Reason (required)", "Standby boiler only, still"),
          ],
          look,
        );
        const note = textOf(drawn, /^Robin Vale changed this/);
        assert.ok(scrollerOf(drawn, note));
        assert.ok(
          lines.some((line) => line.endsWith(" = Standby boiler only, still")),
        );
        assert.equal(moved.length, 1);
        const [to] = moved as { y: number }[];
        assert.ok(to && to.y > 0);
        // Right over the button it is about.
        const save = pressOf(drawn, "Save exception");
        assert.ok(box(save).y >= box(note).bottom);
      });
    }

    it("quotes their reason without a second full stop", async () => {
      for (const [reason, quoted] of [
        ["Leased", "“Leased”. Save"],
        ["Leased from the dock.", "“Leased from the dock.” Save"],
      ] as const) {
        const now = coverageOf(
          machines.map((one) =>
            one.asset.name === "Palletizer PZ-2"
              ? {
                  ...one,
                  cover: "excepted" as const,
                  exception: {
                    id: uuid(4900),
                    version: 2,
                    reason,
                    by_name: "Robin Vale",
                    at: "2026-12-22T15:01:00.000Z",
                  },
                }
              : one,
          ),
        );
        const { lines } = await page(
          { except: () => changed },
          [
            open,
            type("Reason (required)", "Standby"),
            ({ props }) => {
              (props.net as PmSite).cover = now;
            },
            "Save exception",
          ],
          { platform },
        );
        assert.ok(
          lines.some((line) => line.includes(quoted)),
          lines.join("\n"),
        );
      }
    });

    it("leaves the PM switch-off sheet as it was, at every size", async () => {
      for (const fontScale of SIZES)
        for (const props of [{}, { scrolls: true }]) {
          const sheet = reportAt(
            "pms/PmSwitchSheet.tsx",
            "PmControlSheet",
            { platform, fontScale },
            { useSheetMotion: () => ({ leave: (then: () => void) => then() }) },
          )({
            title: "Switch off",
            heading: "Switch off this PM?",
            named: "Belt check",
            body: [],
            footer: true,
            busy: false,
            notice: { text: "Not saved.", order: null, closeOnly: false },
            offline: null,
            onConfirm: () => {},
            onOpenWorkOrder: () => {},
            onClose: () => {},
            ...props,
          });
          const inside = scrollerOf(sheet, pressOf(sheet, "Switch off"));
          assert.equal(
            inside !== undefined,
            "scrolls" in props && fontScale >= LARGE,
          );
        }
    });

    it("goes for good when access is lost, and stays through anything else", async () => {
      const again: Step = ({ props }) => {
        props.covered = true;
      };
      const back: Step = ({ props }) => {
        props.covered = false;
      };
      const answer =
        (coverage: PmSite["coverage"]): Step =>
        ({ props }) => {
          (props.net as PmSite).coverage = coverage;
          props.covered = true;
        };
      const words = type("Reason (required)", "Standby boiler only");
      const lostRole = await page(
        {},
        [open, words, answer("gone"), back, answer(null), back],
        { platform },
      );
      assert.ok(!lostRole.lines.some((line) => /^Reason/.test(line)));
      has(lostRole.lines, "# Machines now");
      const other = await page(
        {},
        [
          open,
          words,
          ({ props }) => {
            props.coverage = null;
          },
          again,
          ({ props }) => {
            props.coverage = complianceProps({}).coverage;
          },
          back,
        ],
        { platform },
      );
      assert.ok(!other.lines.some((line) => /^Reason/.test(line)));
      const failed = await page({}, [open, words, answer("down"), back], {
        platform,
      });
      assert.ok(
        failed.lines.some((line) => line.endsWith(" = Standby boiler only")),
      );
    });
  });

type Style = Record<string, unknown>;
/** The size a style starts from before it grows, where it names one itself. */
const basisOf = ({ flexBasis, flex }: Style) =>
  flexBasis !== undefined && flexBasis !== "auto"
    ? flexBasis
    : Number(flex) > 0
      ? 0
      : null;
/**
 * The views a change of text size reuses though their own basis changed. Yoga
 * keeps the basis it worked out until the view is marked dirty from inside, and
 * React Native's new style doesn't (Node::setDirty, computeFlexBasisForChild),
 * so on a phone the view would keep its old width. This harness lays every draw
 * out afresh and can't show that, so it names the views instead.
 */
function stale(was: Drawn, now: Drawn): string[] {
  const hosts = ({ parts }: Drawn) => {
    const views = parts.filter(({ type }) => typeof type === "string");
    const holder = new Map(
      views.flatMap((part) => part.kids.map((kid) => [kid, part] as const)),
    );
    return new Map(
      views.map((part) => {
        const basis = basisOf(styleOf(part));
        const along = styleOf(holder.get(part.node)).flexDirection ?? "column";
        return [part.path, basis === null ? "none" : `${basis} in a ${along}`];
      }),
    );
  };
  const before = hosts(was);
  return [...hosts(now)].flatMap(([path, basis]) => {
    const old = before.get(path);
    return old === undefined || old === basis
      ? []
      : [`${path.split(">").at(-1)}: ${old}, then ${basis}`];
  });
}
/** Every host drawn, with its place and size. */
const layoutOf = ({ parts }: Drawn) =>
  parts
    .filter(({ type }) => typeof type === "string")
    .map((part) => {
      const { left, top, width, height } = part.node.getComputedLayout();
      return [part.type, left, top, width, height].join(" ");
    });

for (const platform of platforms)
  describe(`text size changed with the report open (${platform})`, () => {
    const [NORMAL, LARGEST] = [1, 3.1];
    const states: [string, Partial<PmSite>, Step[], number[]][] = [
      ["by date", {}, [], [NORMAL, LARGEST]],
      [
        "a search and every row shown",
        { cycles: many, cover: coverageOf(fleet) },
        ["Show all 40 machines", "Show all 30", type("Search machines", "1")],
        [NORMAL, LARGEST],
      ],
      ["another tab", {}, ["Due work, ", "On time"], [NORMAL, LARGEST]],
      ["an opened group", {}, ["Criticality D, "], [NORMAL, LARGEST]],
      ["by week", {}, ["By week"], [NORMAL]],
      [
        "a draft",
        {},
        [
          "Document exception for Palletizer PZ-2",
          type("Reason (required)", "Standby boiler only"),
        ],
        [NORMAL, LARGEST],
      ],
      ["a jump", {}, ["Show the 4 missed"], [NORMAL, LARGEST]],
    ];
    for (const [name, over, steps, froms] of states)
      for (const from of froms)
        it(`draws ${name} as if opened at each size, from ${from}`, async () => {
          const other = from === NORMAL ? LARGEST : NORMAL;
          const live = { fontScale: from };
          const shown = await page(over, steps, { platform, live });
          const { focused } = shown;
          const still = focused.length;
          let was = shown.drawn;
          const first = layoutOf(was);
          for (const fontScale of [other, from]) {
            live.fontScale = fontScale;
            const at = scrolls.length;
            const now = await shown.show();
            assert.equal(scrolls.length, at, "the page moves nothing itself");
            assert.equal(focused.length, still, "nor the focus");
            assert.deepEqual(stale(was, now), [], `to ${fontScale}`);
            if (fontScale === from) assert.deepEqual(layoutOf(now), first);
            else if (name !== "by week") {
              const fresh = await page(over, steps, { platform, fontScale });
              assert.deepEqual(layoutOf(now), layoutOf(fresh.drawn));
              assert.deepEqual(heard(now), fresh.lines);
            }
            was = now;
          }
          assert.deepEqual(heard(was), shown.lines, "everything is as it was");
        });

    it("shows the due date and its heading again at normal size", async () => {
      const live = { fontScale: LARGEST };
      const shown = await page({}, [], { platform, live });
      live.fontScale = NORMAL;
      const now = await shown.show();
      const card = now.parts.find(
        ({ type }) =>
          typeof type === "function" && type.name === "PmDueWorkCard",
      );
      assert.ok(card);
      const heading = textOf(now, "Due", card);
      const date = textOf(now, /^\d+ (Nov|Dec)$/, card);
      for (const part of [heading, date]) {
        const { x, right } = box(part);
        assert.ok(x > 0 && right <= 390, `${x} to ${right}`);
      }
    });

    it("keeps the typed reason's own field through both changes", async () => {
      const live = { fontScale: NORMAL };
      const shown = await page(
        {},
        [
          type("Search machines", "P"),
          "Document exception for Palletizer PZ-2",
          type("Reason (required)", "Standby boiler only"),
        ],
        { platform, live },
      );
      const fields = ({ parts }: Drawn) =>
        parts
          .filter((part) => typeof part.props.onChangeText === "function")
          .map(({ path, props }) => [path, props.value]);
      const before = fields(shown.drawn);
      assert.deepEqual([...new Set(before.map(([, value]) => value))].sort(), [
        "P",
        "Standby boiler only",
      ]);
      for (const fontScale of [LARGEST, NORMAL]) {
        live.fontScale = fontScale;
        assert.deepEqual(fields(await shown.show()), before);
      }
    });
  });
