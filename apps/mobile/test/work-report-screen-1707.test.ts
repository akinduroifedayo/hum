import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as after } from "node:timers/promises";
import { t as sessionText } from "@hum/i18n/session";
import * as movement from "@hum/session/work-movement";
import * as report from "@hum/session/work-report";
import { NO_WORK_FILTERS } from "@hum/session/work-report";
import * as reportWords from "@hum/session/work-report-words";
import { contrastRatio, contrastThreshold, disabledOpacity } from "@hum/tokens";
import * as model from "../src/reports/work-report-model.ts";
import * as plot from "../src/reports/work-report-plot.ts";
import * as storeOf from "../src/reports/work-report-store.ts";
import { type Look, platforms, schemes } from "./draw-part.ts";
import {
  goOffline,
  overviewProps,
  press,
  type Step,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import {
  asked,
  cacheFor,
  down,
  jobId,
  later,
  movesOf,
  ok,
  phoneWork,
  refused,
  reportOf,
  sent,
  TODAY,
  unknownMoves,
  ZONE,
} from "./work-report-1707-samples.ts";

const look = (over: Look = {}): Look => ({
  ...over,
  more: [
    "reports/WorkReportSheets.tsx",
    "pm-compliance/PmPageParts.tsx",
    ...(over.more ?? []),
  ],
});
/** Where a screen reader was sent, newest last. */
const focused: unknown[] = [];
/** What it was told to say. */
const said: string[] = [];
const words = {
  ...movement,
  ...report,
  ...reportWords,
  ...model,
  ...plot,
  ...storeOf,
  sessionText,
  DetentSheet: ({ children }: { children?: unknown }) => children ?? null,
  AccessibilityInfo: {
    sendAccessibilityEvent: (node: unknown) => focused.push(node),
    announceForAccessibility: (words: string) => said.push(words),
    setAccessibilityFocus: () => {},
  },
};
const page = async (
  phone: ReturnType<typeof phoneWork>,
  steps: Step[] = [],
  props: Record<string, unknown> = {},
  drawn: Look = {},
  extra: Record<string, unknown> = {},
) =>
  walk(
    "reports/WorkReportScreen.tsx",
    "WorkReportBody",
    {
      store: phone.store,
      timeZone: ZONE,
      online: true,
      covered: false,
      openable: new Set([jobId(0), jobId(1)]),
      onOpenOrder: () => {},
      nowOpener: () => () => {},
      nameOf: (_field: string, id: string) => named[id] ?? null,
      choices: offered,
      ...props,
    },
    steps,
    look(drawn),
    { ...words, ...extra },
  );
const text = async (...asks: Parameters<typeof page>) =>
  heard((await page(...asks)).drawn).join("\n");

/** The kind in the open list, which has the name of a total behind it. */
const pressKind = (drawn: Parameters<typeof press>[0], name: string) => {
  const kind = drawn.parts.find(
    ({ props }) => props.radio === true && props.name === name,
  );
  assert.ok(kind, name);
  (kind.props.onPress as () => void)();
};

/** A scroll as the phone reports it, in a list far longer than the screen. */
const scrollEvent = (y: number, content = 1_000_000, screen = 600) => ({
  nativeEvent: {
    contentOffset: { x: 0, y },
    contentSize: { width: 400, height: content },
    layoutMeasurement: { width: 400, height: screen },
  },
});

/** Names this phone has, as the shell hands them. */
const named: Record<string, string> = {
  [jobId(1)]: "Filler 2",
  [jobId(2)]: "Line 3",
  "1": "Priority 1",
  "2": "Priority 2",
  [jobId(4)]: "Dana Reyes",
};
const offered = {
  asset: [{ id: jobId(1), code: "F-02", name: "Filler 2" }],
  location: [
    { id: jobId(2), code: "L-3", name: "Line 3", detail: "Hall 1 › Line 3" },
  ],
  priority: ["1", "2"].map((id) => ({ id, name: `Priority ${id}` })),
  assignee: [{ id: jobId(4), name: "Dana Reyes" }],
};
const ASSET = { ...NO_WORK_FILTERS, asset: jobId(1) };

describe("the Work report on a phone", () => {
  for (const platform of platforms)
    for (const scheme of schemes)
      for (const fontScale of [1, 3.1])
        it(`says every figure, ${platform} ${scheme} ×${fontScale}`, async () => {
          const said = await text(
            phoneWork(),
            [],
            {},
            {
              platform,
              scheme,
              fontScale,
            },
          );
          for (const line of [
            "28 unfinished, up 10",
            "21 to 27 Dec, 12 new, 6 finished, 1 cancelled, 27 unfinished at the end",
            "This week’s plan · opens the whole week, 1 of 14 finished",
            "Later",
          ])
            assert.ok(said.includes(line), `${line}\n${said}`);
        });

  it("draws each word once after the dates change on the open page", async () => {
    /** Every text drawn, the chart's own too, and siblings with one key. */
    const read = ({ parts }: Awaited<ReturnType<typeof page>>["drawn"]) => {
      const said: string[] = [];
      const twice: unknown[] = [];
      for (const { props } of parts) {
        const inside = [props.children].flat();
        if (inside.length && inside.every((one) => typeof one !== "object"))
          said.push(inside.join(""));
        for (const list of [props.children, ...inside])
          if (Array.isArray(list)) {
            const keys = list.flatMap((each) => each?.props?.key ?? []);
            twice.push(...keys.filter((key, n) => keys.indexOf(key) !== n));
          }
      }
      return { said, twice };
    };
    const phone = phoneWork();
    const open = await page(phone, ["Earlier", "Earlier", "Later"]);
    const fresh = await page(phoneWork(), ["Earlier"]);
    const changed = read(open.drawn);
    assert.ok(changed.said.length > 40, "the walk reads the page");
    assert.deepEqual(changed.said, read(fresh.drawn).said);
    assert.deepEqual(changed.twice, []);
  });

  it("waits, then says it didn’t load and tries again", async () => {
    const waiting = await text(
      phoneWork({ report: () => new Promise(() => {}) }),
    );
    assert.doesNotMatch(waiting, /unfinished/);
    const phone = phoneWork({
      report: (query, ask) =>
        ask === 1 ? down : ok(sent(reportOf(asked(query)))),
    });
    assert.match(await text(phone), /This report didn’t load/);
    assert.match(await text(phone, ["Try again"]), /28 unfinished, up 10/);
  });

  it("keeps Try again, busy, until its answer, and then goes to Work", async () => {
    for (const again of [down, null]) {
      const held = later<void>();
      const phone = phoneWork({
        report: async (query, ask) => {
          if (ask === 1) return down;
          await held.answer;
          return again ?? ok(sent(reportOf(asked(query))));
        },
      });
      const heading = { current: { heading: true } };
      const { drawn, show } = await page(phone, [], { heading });
      const button = (of: typeof drawn) =>
        of.parts.find(({ props }) => props.label === "Try again" && props.state)
          ?.props.state as { busy?: boolean; disabled?: boolean } | undefined;
      assert.equal(button(drawn)?.busy, false);
      press(drawn, "Try again");
      const reading = await show();
      assert.equal(button(reading)?.busy, true, "it stays, and says so");
      assert.match(heard(reading).join("\n"), /This report didn’t load/);
      focused.length = 0;
      said.length = 0;
      held.come();
      const after = await show();
      if (again) {
        assert.equal(button(after)?.busy, false);
        assert.deepEqual(focused, [], "focus stays on it");
        assert.match(said.join(), /This report didn’t load/, "said again");
      } else {
        assert.match(heard(after).join("\n"), /28 unfinished, up 10/);
        assert.deepEqual(focused, [heading.current]);
      }
    }
  });

  it("offline, shows the report it holds, or says to connect", async () => {
    assert.match(
      await text(phoneWork(), [], { online: false }),
      /Connect to see this report\./,
    );
    const held = await text(phoneWork(), [goOffline]);
    assert.match(held, /28 unfinished, up 10/);
    assert.match(held, /offline|connection/i);
    const other = await text(phoneWork(), [goOffline, "Earlier"]);
    assert.match(other, /Connect to see this report\./);
    assert.doesNotMatch(other, /28 unfinished/, "never another's figures");
  });

  it("shows nothing to someone Hum refuses", async () => {
    const said = await text(phoneWork({ report: () => refused("not_found") }));
    assert.match(said, /can’t see Work/);
    assert.doesNotMatch(said, /unfinished/);
  });

  it("never says 0 or No moves before the records start", async () => {
    const phone = phoneWork({
      report: (query) =>
        ok(sent(reportOf(asked(query), { recorded: "2026-12-20" }))),
      moves: () => ok(unknownMoves()),
    });
    const said = await text(phone);
    assert.match(said, /Not known/);
    assert.match(said, /No record/);
    assert.doesNotMatch(said, /No moves/);
    const sheet = await text(phone, ["30 Nov to 6 Dec"]);
    assert.match(sheet, /New, Not known/);
    assert.doesNotMatch(sheet, /No moves|, 0\b|No work/);
  });
});

describe("the jobs sheet", () => {
  it("opens from a row or a figure, and its kinds narrow it", async () => {
    const phone = phoneWork();
    const all = await text(phone, ["21 to 27 Dec"]);
    assert.match(all, /All, 3/);
    assert.match(all, /Replace the infeed belt/);
    const finished = await text(phone, ["Finished, 1"]);
    assert.match(finished, /Align the outfeed rollers/);
    assert.doesNotMatch(finished, /Replace the infeed belt/);
    assert.match(phone.lists.at(-1)?.query ?? "", /kind=finished/);
  });

  it("opens a job, and focus goes back to what opened the sheet", async () => {
    const went: string[] = [];
    const phone = phoneWork();
    await page(phone, ["21 to 27 Dec", "Replace the infeed belt"], {
      onOpenOrder: (id: string) => went.push(id),
    });
    assert.deepEqual(went, [jobId(0)]);
    // The pages drawn before this one still have theirs on the way.
    await after(500);
    focused.length = 0;
    const { drawn, show } = await page(phoneWork(), ["21 to 27 Dec"]);
    await after(500);
    const [title, ...more] = focused.splice(0);
    assert.ok(title, "into the sheet");
    assert.deepEqual(more, [], "once");
    press(drawn, "Close");
    await show();
    await after(200);
    assert.equal(focused.length, 1, "and out of it");
    assert.notEqual(focused[0], title);
    assert.ok(focused[0], "to the row that opened it");
  });

  it("comes back from a job to its row, as far down as it was", async () => {
    const phone = phoneWork({ moves: (query) => ok(movesOf(query, 120)) });
    const lists: Record<string, unknown>[] = [];
    const seen = {
      // The list of jobs is the only one in a sheet here.
      SheetScrollView: ({
        children,
        ...props
      }: Record<string, unknown> & { children?: unknown }) => {
        lists.push(props);
        return children ?? null;
      },
    };
    const place = () => lists.at(-1)?.contentOffset;
    const { drawn, props, show } = await page(
      phone,
      [
        "21 to 27 Dec",
        "Show 20 more",
        () => {
          assert.equal(place(), undefined, "a new list starts at its top");
          const scrolled = lists.at(-1)?.onScroll as (event: unknown) => void;
          scrolled(scrollEvent(6400));
        },
      ],
      {},
      {},
      seen,
    );
    press(drawn, "Replace the infeed belt");
    props.covered = true;
    lists.length = 0;
    await show();
    assert.deepEqual(lists, [], "closed under the job");
    props.covered = false;
    await show();
    assert.deepEqual(place(), { x: 0, y: 6400 });
    assert.equal(phone.store.jobs()?.list?.rows.length, 120);
  });

  it("puts the row back where it stood, each time, under newer work", async () => {
    let newer = 0;
    const phone = phoneWork({
      report: (query) =>
        ok(
          sent(
            reportOf(
              asked(query),
              newer ? { asOf: "2026-12-29T13:20:00.000Z" } : undefined,
            ),
          ),
        ),
      moves: (query) => ok(movesOf(query, 150 + newer, newer)),
    });
    const HIGH = 90;
    const lists: Record<string, unknown>[] = [];
    let y: number | undefined;
    const seen = {
      SheetScrollView: ({
        children,
        ...props
      }: Record<string, unknown> & { children?: unknown }) => {
        lists.push(props);
        const ref = props.ref as { current: unknown };
        ref.current = {
          scrollTo: (to: { y: number }) => {
            y = to.y;
          },
        };
        return children ?? null;
      },
    };
    const openable = new Set([jobId(99), jobId(42)]);
    const { props, show } = await page(
      phone,
      ["21 to 27 Dec"],
      { openable },
      {},
      seen,
    );
    /** Lays the rows out as a phone would, one under the other. */
    const layOut = async () => {
      const drawn = await show();
      const rows = phone.store.jobs()?.list?.rows ?? [];
      for (const { props: row } of drawn.parts) {
        const at = rows.findIndex((each) => `${each.id}:0` === row.key);
        const onLayout = row.onLayout as ((event: unknown) => void) | undefined;
        if (at >= 0) onLayout?.({ nativeEvent: { layout: { y: at * HIGH } } });
      }
      return drawn;
    };
    for (const row of [99, 99, 42, 99]) {
      const drawn = await layOut();
      const at = (row + newer) * HIGH;
      const scrolled = lists.at(-1)?.onScroll as (event: unknown) => void;
      scrolled(scrollEvent(at - 200));
      const part = drawn.parts.find(
        ({ props }) => props.key === `${jobId(row)}:0`,
      );
      const inside = [part?.props.children].flat() as {
        props: { onPress: () => void };
      }[];
      inside[0]?.props.onPress();
      props.covered = true;
      await show();
      newer += 60;
      y = undefined;
      props.covered = false;
      await layOut();
      assert.equal(y, (row + newer) * HIGH - 200, `row ${row}, ${newer} newer`);
    }
  });

  for (const newer of [3, 110])
    for (const [how, scrolledTo, expected] of [
      ["stays undisturbed", null, (99 + newer) * 90 - 200],
      ["scrolls to the top", 0, null],
      // Row 141 is below row 100, so its page is one more to read.
      ["scrolls part way", 140 * 90 + 30, (140 + newer) * 90 + 30],
      ["scrolls up part way", 60 * 90 + 30, (60 + newer) * 90 + 30],
    ] as const)
      it(`lands ${newer} newer rows as the person ${how}`, async () => {
        const [HIGH, HEAD] = [90, 104];
        const held = later<void>();
        let away = false;
        const phone = phoneWork({
          report: (query) =>
            ok(
              sent(
                reportOf(
                  asked(query),
                  away ? { asOf: "2026-12-29T13:20:00.000Z" } : undefined,
                ),
              ),
            ),
          moves: async (query) => {
            if (away) await held.answer;
            return ok(
              movesOf(query, away ? 150 + newer : 150, away ? newer : 0),
            );
          },
        });
        const lists: Record<string, unknown>[] = [];
        let y: number | null = null;
        const seen = {
          SheetScrollView: ({
            children,
            ...props
          }: Record<string, unknown> & { children?: unknown }) => {
            lists.push(props);
            (props.ref as { current: unknown }).current = {
              scrollTo: (to: { y: number }) => {
                y = to.y;
              },
            };
            return children ?? null;
          },
        };
        const { props, show } = await page(
          phone,
          ["21 to 27 Dec", "Show 50 more"],
          { openable: new Set([jobId(99)]) },
          {},
          seen,
        );
        const layOut = async () => {
          const drawn = await show();
          const rows = phone.store.jobs()?.list?.rows ?? [];
          // The rows' own box, laid out again each time the sheet opens.
          const box = drawn.parts.find(
            ({ props }) =>
              props.onLayout &&
              (props.style as { borderTopWidth?: number })?.borderTopWidth,
          )?.props.onLayout as (event: unknown) => void;
          box({ nativeEvent: { layout: { y: HEAD } } });
          for (const { props: row } of drawn.parts) {
            const at = rows.findIndex((each) => `${each.id}:0` === row.key);
            const onLayout = row.onLayout as
              | ((event: unknown) => void)
              | undefined;
            if (at >= 0)
              onLayout?.({ nativeEvent: { layout: { y: at * HIGH } } });
          }
          return drawn;
        };
        /** With no drag first: a screen reader scrolls so. */
        const scroll = (to: number) => {
          const onScroll = lists.at(-1)?.onScroll as (event: unknown) => void;
          onScroll(scrollEvent(to));
        };
        const drawn = await layOut();
        scroll(99 * HIGH - 200);
        const part = drawn.parts.find(
          ({ props }) => props.key === `${jobId(99)}:0`,
        );
        const [job] = [part?.props.children].flat() as {
          props: { onPress: () => void };
        }[];
        job?.props.onPress();
        props.covered = true;
        await show();
        away = true;
        props.covered = false;
        await layOut();
        await after(450);
        if (scrolledTo !== null) scroll(scrolledTo);
        const moved = focused.length;
        y = null;
        held.come();
        await layOut();
        await layOut();
        assert.equal(y, expected);
        assert.equal(focused.length, moved, "focus stays where it was put");
      });

  for (const [how, left, scrollsTo, early, expected] of [
    ["the row after it, once", 149, null, false, 100],
    ["the title when none is left", 0, null, false, "title"],
    ["nothing once the person scrolled", 149, 5000, false, null],
    ["the row after it, when it is there first", 149, null, true, 100],
    ["nothing more when a kind is pressed", 149, "kind", false, null],
  ] as const)
    it(`moves focus from a row that has gone to ${how}`, async () => {
      const held = later<void>();
      let away = false;
      const phone = phoneWork({
        report: (query) =>
          ok(
            sent(
              reportOf(
                asked(query),
                away ? { asOf: "2026-12-29T13:20:00.000Z" } : undefined,
              ),
            ),
          ),
        moves: async (query) => {
          const read = movesOf(query, away && !left ? 0 : 150);
          if (!away) return ok(read);
          await held.answer;
          const moves = read.moves.filter(({ id }) => id !== jobId(99));
          return ok({ ...read, moves });
        },
      });
      const lists: Record<string, unknown>[] = [];
      const { props, show } = await page(
        phone,
        ["21 to 27 Dec"],
        { openable: new Set([jobId(99), jobId(100)]) },
        {},
        {
          SheetScrollView: ({
            children,
            ...props
          }: Record<string, unknown> & { children?: unknown }) => {
            lists.push(props);
            return children ?? null;
          },
        },
      );
      const rowAt = (drawn: Awaited<ReturnType<typeof show>>, n: number) =>
        drawn.parts.find(({ props }) => props.key === `${jobId(n)}:0`);
      const inside = [rowAt(await show(), 99)?.props.children].flat() as {
        props: { onPress: () => void };
      }[];
      inside[0]?.props.onPress();
      props.covered = true;
      await show();
      away = true;
      focused.length = 0;
      props.covered = false;
      const back = await show();
      if (early) held.come();
      else {
        await after(450);
        assert.equal(focused.length, 1, "the row, as the list opens");
        focused.length = 0;
      }
      if (scrollsTo === "kind") pressKind(back, "New");
      else if (scrollsTo !== null) {
        const onScroll = lists.at(-1)?.onScroll as (event: unknown) => void;
        onScroll(scrollEvent(scrollsTo));
      }
      held.come();
      await show();
      const last = await show();
      await after(early ? 450 : 0);
      const went = focused.map((node) => {
        const { host } = node as { host: string };
        const row = last.parts.find(
          ({ path, props }) =>
            /^[0-9a-f-]{36}:0$/.test(String(props.key)) &&
            host.startsWith(path),
        );
        return row ? row.props.key : "title";
      });
      const wanted =
        typeof expected === "number" ? `${jobId(expected)}:0` : expected;
      assert.deepEqual(went, wanted === null ? [] : [wanted]);
    });

  it("offers Refresh list when work changed while loading", async () => {
    const phone = phoneWork({
      moves: (query, ask) =>
        ask === 2 ? refused("records_changed") : ok(movesOf(query, 120)),
    });
    const said = await text(phone, ["21 to 27 Dec", "Show 20 more"]);
    assert.match(said, /Work changed while loading/);
    assert.match(said, /Replace the infeed belt/, "the rows stay");
    assert.ok(
      said.indexOf("Work changed while loading") >
        said.lastIndexOf("Replace the infeed belt"),
      "under the last row, where Show more was pressed",
    );
    assert.doesNotMatch(
      await text(phone, ["Refresh list"]),
      /Work changed while loading/,
    );
  });

  it("says over the rows that work changed, when Show more didn’t find it", async () => {
    let changed = false;
    const phone = phoneWork({
      moves: (query, ask) =>
        changed && ask > 1
          ? refused("records_changed")
          : ok(movesOf(query, 120)),
    });
    const { show, props } = await page(phone, ["21 to 27 Dec"]);
    changed = true;
    props.covered = true;
    await show();
    props.covered = false;
    const words = heard(await show()).join("\n");
    assert.match(words, /Work changed while loading/);
    assert.ok(
      words.indexOf("Work changed while loading") <
        words.indexOf("Replace the infeed belt"),
    );
    assert.equal(words.split("Refresh list").length, 2, "one of them");
  });

  it("moves focus on from a button that has gone, unless the person has", async () => {
    for (const [ends, press1, press2] of [
      ["more", "Show 20 more", null],
      ["failed", "Show 20 more", null],
      ["retried", "Show 20 more", "Try again"],
      ["refreshed", "Show 20 more", "Refresh list"],
      ["scrolled", "Show 20 more", null],
    ] as const) {
      const lists: Record<string, unknown>[] = [];
      const held = later<void>();
      const phone = phoneWork({
        moves: async (query, ask) => {
          if (ask === 2) await held.answer;
          return ask !== 2 || ends === "more" || ends === "scrolled"
            ? ok(movesOf(query, 120))
            : ends === "refreshed"
              ? refused("records_changed")
              : down;
        },
      });
      const { drawn, show } = await page(
        phone,
        ["21 to 27 Dec"],
        {},
        {},
        {
          SheetScrollView: ({
            children,
            ...props
          }: Record<string, unknown> & { children?: unknown }) => {
            lists.push(props);
            return children ?? null;
          },
        },
      );
      await after(450);
      focused.length = 0;
      press(drawn, press1);
      await show();
      if (ends === "scrolled") {
        const onScroll = lists.at(-1)?.onScroll as (event: unknown) => void;
        onScroll(scrollEvent(900));
      }
      held.come();
      const then = await show();
      if (press2) {
        press(then, press2);
        await show();
      }
      const last = await show();
      const at = focused.map((node) => {
        const part = last.parts.find(
          ({ path }) => path === (node as { host: string }).host,
        )?.props;
        const label = part?.label ?? part?.accessibilityLabel;
        return typeof label === "string" ? label : "the title";
      });
      const [first] = at;
      if (ends === "more")
        assert.match(first ?? "", /^Replace the infeed belt/, "the 101st");
      else if (ends === "failed") assert.deepEqual(at, ["Try again"]);
      else if (ends === "scrolled") assert.deepEqual(at, []);
      else assert.equal(at.at(-1), "the title", ends);
    }
  });

  it("starts the list again from its top on Refresh list", async () => {
    const phone = phoneWork({
      moves: (query, ask) =>
        ask === 2 ? refused("records_changed") : ok(movesOf(query, 120)),
    });
    const went: unknown[] = [];
    const { drawn, show } = await page(
      phone,
      ["21 to 27 Dec", "Show 20 more"],
      {},
      {},
      {
        SheetScrollView: ({
          children,
          ref,
        }: {
          children?: unknown;
          ref?: { current: unknown };
        }) => {
          if (ref) ref.current = { scrollTo: (to: unknown) => went.push(to) };
          return children ?? null;
        },
      },
    );
    went.length = 0;
    press(drawn, "Refresh list");
    await show();
    assert.deepEqual(went, [{ y: 0, animated: false }]);
  });

  it("says to connect where a page can’t come", async () => {
    const phone = phoneWork({ moves: (query) => ok(movesOf(query, 120)) });
    const said = await text(phone, ["21 to 27 Dec", goOffline]);
    assert.match(said, /Connect to see these jobs\./);
    assert.match(said, /Replace the infeed belt/);
  });
});

describe("the dates sheet", () => {
  it("changes nothing until Show is pressed", async () => {
    const phone = phoneWork();
    await page(phone, ["Dates, 30 Nov to 29 Dec", "This month"]);
    assert.equal(phone.store.choice().dates, "days30");
    await page(phone, [
      "Dates, 30 Nov to 29 Dec",
      "This month",
      "Show 29 days",
    ]);
    assert.equal(phone.store.choice().dates, "month");
    assert.equal(phone.reports.length > 1, true);
  });

  for (const scheme of schemes)
    it(`keeps the chosen day’s number readable, ${scheme}`, async () => {
      const { drawn } = await page(
        phoneWork(),
        ["Dates, 30 Nov to 29 Dec"],
        {},
        { scheme },
      );
      const day = drawn.parts.find(
        ({ props }) => props.label === "Mon 30 Nov, start" && props.style,
      );
      assert.ok(day, "the chosen day");
      const number = drawn.parts.find(
        ({ path, props }) =>
          path.startsWith(day.path) && props.children === "30" && props.color,
      );
      const { backgroundColor } = Object.assign(
        {},
        ...[day.props.style].flat(),
      );
      const ratio = contrastRatio(String(number?.props.color), backgroundColor);
      assert.ok(ratio >= contrastThreshold.AA, `${ratio}`);
    });

  it("takes both ends from the calendar", async () => {
    const phone = phoneWork();
    await page(phone, [
      "Dates, 30 Nov to 29 Dec",
      "Next month",
      "Mon 7 Dec",
      "Fri 11 Dec",
      "Show 5 days",
    ]);
    assert.deepEqual(phone.store.choice().dates, {
      from: "2026-12-07",
      to: "2026-12-11",
    });
  });
});

describe("a running row, once midnight has moved its end", () => {
  for (const when of ["during a job", "with its list open"] as const)
    it(`keeps its list and the job’s row: ${when}`, async () => {
      const [HIGH, HEAD] = [90, 104];
      const held = later<void>();
      let night = false;
      const phone = phoneWork({
        report: () =>
          ok(
            sent(
              reportOf(
                { from: "2026-12-01", to: night ? "2026-12-30" : TODAY },
                night ? { asOf: "2026-12-30T13:20:00.000Z" } : undefined,
              ),
            ),
          ),
        moves: async (query) => {
          if (night) await held.answer;
          return ok(movesOf(query, night ? 153 : 150, night ? 3 : 0));
        },
      });
      phone.store.choose({ dates: "month" });
      const lists: Record<string, unknown>[] = [];
      let y: number | null = null;
      const { drawn, props, show } = await page(
        phone,
        [],
        { openable: new Set([jobId(120)]) },
        {},
        {
          SheetScrollView: ({
            children,
            ...props
          }: Record<string, unknown> & { children?: unknown }) => {
            lists.push(props);
            (props.ref as { current: unknown }).current = {
              scrollTo: (to: { y: number }) => {
                y = to.y;
              },
            };
            return children ?? null;
          },
        },
      );
      const scroll = (to: number) => {
        const onScroll = lists.at(-1)?.onScroll as (event: unknown) => void;
        onScroll(scrollEvent(to));
      };
      const layOut = async () => {
        const drawn = await show();
        const rows = phone.store.jobs()?.list?.rows ?? [];
        for (const { props } of drawn.parts) {
          const at = rows.findIndex((each) => `${each.id}:0` === props.key);
          const onLayout = props.onLayout as
            | ((event: unknown) => void)
            | undefined;
          const box = (props.style as { borderTopWidth?: number })
            ?.borderTopWidth;
          if (at >= 0)
            onLayout?.({ nativeEvent: { layout: { y: at * HIGH } } });
          else if (box) onLayout?.({ nativeEvent: { layout: { y: HEAD } } });
        }
        return drawn;
      };
      const jobRow = (drawn: Awaited<ReturnType<typeof show>>) =>
        drawn.parts.find(({ props }) => props.key === `${jobId(120)}:0`);
      press(drawn, "28 to 29 Dec");
      press(await show(), "Show 50 more");
      const open = await layOut();
      scroll(120 * HIGH - 200);
      const [job] = [jobRow(open)?.props.children].flat() as {
        props: { onPress: () => void };
      }[];
      job?.props.onPress();
      props.covered = true;
      await show();
      if (when === "during a job") night = true;
      props.covered = false;
      await layOut();
      await after(450);
      if (when === "with its list open") {
        night = true;
        phone.store.reload();
      }
      await layOut();
      assert.ok(phone.store.jobs(), "the list stays open");
      // With its rows gone the list is short, so the phone scrolls it up.
      scroll(0);
      await layOut();
      assert.match(
        phone.lists.at(-1)?.query ?? "",
        /from=2026-12-28&to=2026-12-30/,
      );
      focused.length = 0;
      y = null;
      held.come();
      await layOut();
      const last = await layOut();
      assert.equal(phone.store.jobs()?.back, `${jobId(120)}:0`);
      assert.equal(y, 123 * HIGH - 200);
      assert.equal(focused.length, 1);
      const { host } = focused[0] as { host: string };
      const row = jobRow(last);
      assert.ok(row && host.startsWith(row.path), "focus is on the job’s row");
    });

  it("keeps every row shown, so its list can close onto one", async () => {
    let to = "2026-12-13";
    const phone = phoneWork({
      report: () => ok(sent(reportOf({ from: "2026-12-01", to }))),
    });
    const { show } = await page(phone, ["Show all"]);
    to = "2026-12-14";
    phone.store.reload();
    const drawn = await show();
    assert.ok(heard(drawn).some((line) => line.startsWith("[Tue 1 Dec")));
  });
});

describe("a press on figures that are no longer the chosen dates’", () => {
  const closed = (phone: ReturnType<typeof phoneWork>) => {
    assert.equal(phone.store.jobs(), null, "no list opens");
    assert.deepEqual(
      phone.lists.map(({ query }) => query),
      [],
      "and none is asked for",
    );
  };
  for (const pressed of ["21 to 27 Dec", "New"])
    for (const when of ["still load", "have come"])
      it(`opens nothing from ${pressed} while new dates ${when}`, async () => {
        const held = later<void>();
        const phone = phoneWork({
          report: async (query, ask) => {
            if (ask > 1) await held.answer;
            return ok(sent(reportOf(asked(query))));
          },
        });
        const heading = { current: { heading: true } };
        const { drawn, show } = await page(phone, [], { heading });
        press(drawn, "Earlier");
        await show();
        if (when === "have come") {
          held.come();
          await show();
        }
        // Drawn before the dates changed: the press was on its way.
        press(drawn, pressed);
        await show();
        closed(phone);
        focused.length = 0;
        held.come();
        await show();
        closed(phone);
        await after(150);
        assert.deepEqual(focused, [], "nor does focus move");
      });

  /** The report as the site's day moves on: one choice, other dates. */
  const moving = (
    before: { from: string; to: string },
    after: { from: string; to: string },
    size = 3,
  ) => {
    let now = before;
    const phone = phoneWork({
      report: () => ok(sent(reportOf(now))),
      moves: (query) => ok(movesOf(query, size)),
    });
    return { phone, move: () => (now = after) };
  };
  const MONTH = { from: "2026-11-30", to: "2026-12-29" };

  it("never shows the whole dates for a row that has gone", async () => {
    const { phone, move } = moving(MONTH, { ...MONTH, from: "2026-12-01" });
    const heading = { current: { heading: true } };
    const { show } = await page(phone, ["30 Nov to 6 Dec"], { heading });
    assert.equal(phone.store.jobs()?.list?.rows.length, 3);
    phone.lists.length = 0;
    move();
    phone.store.reload();
    await show();
    closed(phone);
    focused.length = 0;
    await after(150);
    assert.deepEqual(focused, [heading.current], "what opened it has gone too");
  });

  it("doesn’t take a week for the day it starts on", async () => {
    const from = "2026-12-07";
    const { phone, move } = moving(
      { from, to: "2026-12-20" },
      { from, to: "2026-12-21" },
    );
    const { show } = await page(phone, ["Show all", "Mon 7 Dec"]);
    assert.match(phone.lists[0]?.query ?? "", /from=2026-12-07&to=2026-12-07/);
    phone.lists.length = 0;
    move();
    phone.store.reload();
    await show();
    closed(phone);
  });

  for (const [pressed, steps, kind] of [
    ["Finished", ["New"], "new"],
    ["Show 50 more", ["New", "All"], null],
  ] as const)
    it(`does nothing from ${pressed} of other dates`, async () => {
      const { phone, move } = moving(
        MONTH,
        { ...MONTH, from: "2026-12-01" },
        150,
      );
      const { drawn, show } = await page(phone, [...steps]);
      move();
      phone.store.reload();
      await show();
      const { length } = phone.lists;
      if (kind) pressKind(drawn, pressed);
      else press(drawn, pressed);
      await show();
      assert.equal(phone.lists.length, length, "it asks nothing");
      assert.equal(phone.store.jobs()?.kind, kind);
    });
});

describe("what the device review found", () => {
  const DATES = "Dates, 30 Nov to 29 Dec";
  const styleOf = (style: unknown): Record<string, unknown> =>
    Object.assign({}, ...[style].flat(9).filter(Boolean));

  for (const fontScale of [1.5, 2, 3.1])
    it(`gives From and To the sheet’s whole width, ×${fontScale}`, async () => {
      const { drawn } = await page(phoneWork(), [DATES], {}, { fontScale });
      for (const end of ["From", "To"]) {
        const field = drawn.parts.find(({ props }) =>
          String(props.label).startsWith(`${end}, `),
        );
        assert.ok(field, end);
        const column = drawn.parts
          .filter(({ path }) => field.path.startsWith(path))
          .map(({ props }) => styleOf(props.style))
          .findLast((style) => style.flexDirection === "column");
        assert.equal(column?.alignItems, "stretch", end);
      }
    });

  for (const [words, steps, recorded] of [
    ["Next month", [DATES, "Next month"], null],
    ["Previous month", [DATES], "2026-12-05"],
  ] as const)
    it(`says ${words} alone when there is none to go to`, async () => {
      const phone = phoneWork({
        report: (query) => ok(sent(reportOf(asked(query), { recorded }))),
      });
      const { drawn } = await page(phone, [...steps]);
      const arrow = drawn.parts.find(({ props }) =>
        String(props.label).startsWith(words),
      );
      assert.equal(arrow?.props.label, words);
    });

  it("names the jobs sheet’s heights on its grabber", async () => {
    const sheets: Record<string, unknown>[] = [];
    await page(
      phoneWork(),
      ["21 to 27 Dec"],
      {},
      {},
      {
        DetentSheet: (props: Record<string, unknown>) => {
          sheets.push(props);
          return props.children ?? null;
        },
      },
    );
    assert.deepEqual(sheets.at(-1)?.words, {
      showAll: "Full height",
      showFewer: "Half height",
    });
  });

  it("opens with the chosen kind in view, and moves no focus for it", async () => {
    const scrolls: unknown[] = [];
    const rows: Record<string, unknown>[] = [];
    const { drawn } = await page(
      phoneWork(),
      ["Cancelled"],
      {},
      {},
      {
        ScrollView: (props: Record<string, unknown>) => {
          if (props.horizontal) {
            rows.push(props);
            if (props.ref)
              (props.ref as { current: unknown }).current = {
                scrollTo: (to: unknown) => scrolls.push(to),
              };
          }
          return props.children ?? null;
        },
      },
    );
    const chip = drawn.parts.find(
      ({ props }) => props.radio === true && props.chosen === true,
    );
    assert.equal(chip?.props.name, "Cancelled");
    const spot = drawn.parts.findLast(
      ({ path, props }) =>
        props.onLayout &&
        chip?.path.startsWith(path) &&
        path !== chip.path &&
        !props.horizontal,
    );
    assert.ok(spot, "the kinds say where they are");
    const layOut = (x: number) =>
      (spot.props.onLayout as (event: unknown) => void)({
        nativeEvent: { layout: { x } },
      });
    focused.length = 0;
    layOut(420);
    assert.deepEqual(scrolls.at(-1), { x: 404, animated: false });
    // Its figure comes with the answer, and makes those before it wider.
    layOut(470);
    assert.deepEqual(scrolls.at(-1), { x: 454, animated: false });
    const row = rows.at(-1);
    assert.ok(row);
    (row.onScrollBeginDrag as () => void)();
    scrolls.length = 0;
    layOut(480);
    assert.deepEqual(scrolls, [], "they have moved it since");
    assert.deepEqual(focused, []);
  });

  it("caps the calendar’s month as its days are, so no word breaks", async () => {
    const { drawn } = await page(phoneWork(), [DATES], {}, { fontScale: 3.1 });
    const words = (text: string) =>
      drawn.parts.find(
        ({ type, props }) => type === "HumText" && props.children === text,
      );
    assert.equal(words("November 2026")?.props.maxScale, 2);
    assert.equal(words("Mo")?.props.maxScale, 2);
    assert.equal(words("November 2026")?.props.lines, undefined, "it may wrap");
  });

  // Android runs a scroll before it has drawn the rows the scroll is for, so
  // the list stops at its old end.
  // The device's own: 127 jobs, 3 more while away, rows of 72dp at 2.625.
  for (const [how, last, scrollsUp, above, low] of [
    ["by 438 px, once the list has grown", "grown", false, 129, 438],
    ["by 128 px, once the list has grown", "grown", false, 439, 128],
    ["by 438 px, when the stop itself is told last", "stop", false, 129, 438],
    ["unless the person scrolls", "grown", true, 129, 438],
  ] as const)
    it(`puts back a row near the end, stopped short ${how}`, async () => {
      const [HIGH, HEAD, SCREEN] = [189, 290, 1600];
      const [WAS, NOW] = [127, 130];
      const held = later<void>();
      let away = false;
      const phone = phoneWork({
        report: (query) =>
          ok(
            sent(
              reportOf(
                asked(query),
                away ? { asOf: "2026-12-29T13:20:00.000Z" } : undefined,
              ),
            ),
          ),
        moves: async (query) => {
          if (!away) return ok(movesOf(query, WAS));
          await held.answer;
          return ok(movesOf(query, NOW, NOW - WAS));
        },
      });
      const lists: Record<string, unknown>[] = [];
      const heightOf = (rows: number) => HEAD + rows * HIGH;
      /** The phone's own list: how long it is drawn, and where it stands. */
      const native = { height: heightOf(WAS), y: 0 };
      const events: ReturnType<typeof scrollEvent>[] = [];
      const go = (to: number) => {
        const y = Math.max(0, Math.min(to, native.height - SCREEN));
        if (y === native.y) return;
        native.y = y;
        events.push(scrollEvent(y, native.height, SCREEN));
      };
      const tell = () => {
        for (let event = events.shift(); event; event = events.shift()) {
          const onScroll = lists.at(-1)?.onScroll as (event: unknown) => void;
          onScroll(event);
        }
      };
      const { props, show } = await page(
        phone,
        ["21 to 27 Dec", "Show 27 more"],
        { openable: new Set([jobId(120)]) },
        {},
        {
          SheetScrollView: ({
            children,
            ...props
          }: Record<string, unknown> & { children?: unknown }) => {
            lists.push(props);
            (props.ref as { current: unknown }).current = {
              scrollTo: ({ y }: { y: number }) => go(y),
            };
            return children ?? null;
          },
        },
      );
      const layOut = async () => {
        const drawn = await show();
        const rows = phone.store.jobs()?.list?.rows ?? [];
        for (const { props } of drawn.parts) {
          const at = rows.findIndex((each) => `${each.id}:0` === props.key);
          const onLayout = props.onLayout as
            | ((event: unknown) => void)
            | undefined;
          const box = (props.style as { borderTopWidth?: number })
            ?.borderTopWidth;
          if (at >= 0)
            onLayout?.({ nativeEvent: { layout: { y: at * HIGH } } });
          else if (box) onLayout?.({ nativeEvent: { layout: { y: HEAD } } });
        }
        return drawn;
      };
      const grown = () =>
        (
          lists.at(-1)?.onContentSizeChange as
            | ((width: number, height: number) => void)
            | undefined
        )?.(400, heightOf(NOW));
      const open = await layOut();
      const from = heightOf(WAS) - SCREEN - above;
      go(from);
      tell();
      const part = open.parts.find(
        ({ props }) => props.key === `${jobId(120)}:0`,
      );
      const [job] = [part?.props.children].flat() as {
        props: { onPress: () => void };
      }[];
      job?.props.onPress();
      props.covered = true;
      await show();
      away = true;
      props.covered = false;
      await layOut();
      await after(450);
      tell();
      focused.length = 0;
      held.come();
      await layOut();
      const wanted = from + (NOW - WAS) * HIGH;
      assert.equal(wanted - native.y, low, "stopped at the old end");
      if (last === "stop") grown();
      else tell();
      native.height = heightOf(NOW);
      if (scrollsUp) {
        go(native.y - 500);
        tell();
      }
      if (last === "stop") tell();
      else grown();
      tell();
      await show();
      assert.equal(native.y, scrollsUp ? wanted - low - 500 : wanted);
      assert.equal(phone.store.jobs()?.back, `${jobId(120)}:0`);
      assert.deepEqual(focused, [], "focus is on it already");
    });
});

describe("old figures while others are chosen", () => {
  /** A report whose second answer waits, then what it was asked for. */
  const second = (then: "fails" | "comes" = "comes") => {
    const held = later<void>();
    const phone = phoneWork({
      report: async (query, ask) => {
        if (ask === 2) {
          await held.answer;
          if (then === "fails") return down;
        }
        return ok(sent(reportOf(asked(query))));
      },
    });
    return { phone, held };
  };
  const WAS = "Figures for 30 Nov to 29 Dec";
  const spoken = (drawn: Parameters<typeof heard>[0]) =>
    drawn.parts.flatMap(({ props }) =>
      typeof props.label === "string"
        ? [props.label]
        : typeof props.accessibilityLabel === "string"
          ? [props.accessibilityLabel]
          : [],
    );

  for (const [what, change, who] of [
    ["dates", { dates: "week" }, WAS],
    ["a filter", { filters: ASSET }, `${WAS}, All assets`],
    ["both", { dates: "week", filters: ASSET }, `${WAS}, All assets`],
  ] as const)
    it(`say whose they are once ${what} changed, then go`, async () => {
      const { phone, held } = second();
      const { drawn, show } = await page(phone);
      assert.doesNotMatch(heard(drawn).join("\n"), /Figures for/);
      said.length = 0;
      focused.length = 0;
      phone.store.choose(change);
      const old = await show();
      await show();
      const lines = heard(old);
      assert.ok(
        lines.includes(`${who}, Loading report`),
        `${who}\n${lines.join("\n")}`,
      );
      assert.ok(heard(old).join("\n").includes("28 unfinished, up 10"));
      const headline = spoken(old).find((line) => /^28 unfinished/.test(line));
      assert.equal(headline, `28 unfinished, up 10, ${who}`);
      for (const row of ["21 to 27 Dec, 12 new", "New, ", "Unfinished work"]) {
        const line = spoken(old).find((each) => each.startsWith(row));
        assert.ok(line?.endsWith(who), `${row}: ${line}`);
      }
      const late = spoken(old).find((line) => line.startsWith("Late, "));
      // Right now never follows the dates.
      assert.equal(
        late,
        what === "dates" ? "Late, 13" : "Late, 13, Figures for All assets",
      );
      assert.deepEqual(said, [`${who}, Loading report`], "said once");
      assert.deepEqual(focused, []);
      held.come();
      const now = heard(await show()).join("\n");
      assert.doesNotMatch(now, /Figures for|Loading report/);
      assert.equal(said.length, 1);
    });

  // An iPhone copies a Text's label once for the words it draws, so a label
  // that changes alone has to be a View's.
  for (const platform of platforms)
    it(`keep one heading whose label follows them, ${platform}`, async () => {
      const held = later<void>();
      const phone = phoneWork({
        report: async (query, ask) => {
          if (ask > 1) await held.answer;
          return ok(sent(reportOf(asked(query))));
        },
      });
      const { drawn, show } = await page(phone, [], {}, { platform });
      const WORDS = "28 unfinished, up 10";
      const around = { dates: "days30", filters: NO_WORK_FILTERS } as const;
      const seen = new Set<string>();
      const check = (now: typeof drawn, old: string | null) => {
        const label = old ? `${WORDS}, ${old}` : WORDS;
        const headings = now.parts.filter(
          ({ props }) =>
            props.accessibilityRole === "header" &&
            [props.accessibilityLabel, props.children].some((words) =>
              String(words).startsWith(WORDS),
            ),
        );
        assert.equal(headings.length, 1, "one heading");
        const [heading] = headings;
        assert.ok(heading);
        seen.add(heading.path);
        assert.equal(heading.props.accessibilityLabel, label);
        const words = now.parts.filter(
          ({ type, props }) => type === "HumText" && props.children === WORDS,
        );
        assert.equal(words.length, 1, "the words once");
        const [text] = words;
        assert.ok(text);
        assert.equal(text.props.type, "title-page");
        if (platform === "android") {
          assert.equal(heading, text, "the Text itself");
          assert.equal(
            text.props.accessibilityLiveRegion,
            old ? "none" : "polite",
          );
          assert.equal(text.props.accessible, undefined);
          return;
        }
        assert.equal(heading.type, "View", "a View has the label");
        assert.equal(heading.props.accessible, true);
        assert.equal(heading.props.style, undefined, "nothing drawn by it");
        assert.ok(text.path.startsWith(`${heading.path}/`), "round its words");
        assert.equal(text.props.accessible, false, "the Text is no element");
        assert.equal(text.props.accessibilityRole, undefined);
        assert.equal(text.props.accessibilityLabel, undefined);
      };
      check(drawn, null);
      focused.length = 0;
      for (const [change, old] of [
        [{ filters: ASSET }, `${WAS}, All assets`],
        [{ dates: "week", filters: NO_WORK_FILTERS }, WAS],
        [{ dates: "week", filters: ASSET }, `${WAS}, All assets`],
        [around, null],
      ] as const) {
        phone.store.choose(change);
        check(await show(), old);
      }
      held.come();
      check(await show(), null);
      assert.equal(seen.size, 1, "the same one throughout");
      assert.deepEqual(focused, []);
    });

  it("say so after a failure too, with Try again, until it works", async () => {
    for (const change of [{ dates: "week" }, { filters: ASSET }] as const) {
      const { phone, held } = second("fails");
      const { show } = await page(phone);
      phone.store.choose(change);
      await show();
      held.come();
      const failed = await show();
      const lines = heard(failed);
      const at = lines.findIndex((line) => line.startsWith(WAS));
      assert.ok(at >= 0);
      assert.doesNotMatch(lines[at] ?? "", /Loading/);
      assert.ok(
        lines.findIndex((line) => /This report didn’t load/.test(line)) > at,
        "the dates first, then the status",
      );
      press(failed, "Try again");
      assert.doesNotMatch(heard(await show()).join("\n"), /Figures for/);
    }
  });

  it("name the filter they were for, when the new choice has none", async () => {
    const { phone, held } = second();
    phone.store.choose({ filters: { ...ASSET, priority: "2" } });
    const { drawn, show } = await page(phone);
    assert.doesNotMatch(heard(drawn).join("\n"), /Figures for/);
    phone.store.choose({ filters: NO_WORK_FILTERS });
    const old = await show();
    const who = `${WAS}, Asset: Filler 2, Priority 2`;
    assert.ok(heard(old).includes(`${who}, Loading report`));
    held.come();
    await show();
  });

  it("offline shows none of them", async () => {
    const { phone } = second();
    const { drawn, props, show } = await page(phone);
    assert.ok(drawn);
    phone.store.choose({ filters: ASSET });
    props.online = false;
    const lines = heard(await show()).join("\n");
    assert.match(lines, /Connect to see this report/);
    assert.doesNotMatch(lines, /Figures for|28 unfinished/);
  });
});

describe("Filter on the Work report", () => {
  const open = async (
    phone = phoneWork(),
    props: Record<string, unknown> = {},
    drawn: Look = {},
  ) => page(phone, ["Filter"], props, drawn);
  const labels = (drawn: Parameters<typeof heard>[0]) =>
    drawn.parts.flatMap(({ props }) =>
      typeof props.label === "string" ? [props.label] : [],
    );
  const query = (phone: ReturnType<typeof phoneWork>) =>
    new URLSearchParams(phone.reports.at(-1)?.query);

  for (const [field, all, pick, key, id] of [
    ["Asset", "All assets", "F-02 · Filler 2", "asset", jobId(1)],
    [
      "Location",
      "All locations",
      "L-3 · Line 3, Hall 1 › Line 3",
      "location",
      jobId(2),
    ],
    ["Priority", "All priorities", "Priority 2", "priority", "2"],
    ["Assigned to", "Anyone or no one", "Dana Reyes", "assignee", jobId(4)],
  ] as const)
    it(`narrows by ${field}, and leaves the dates`, async () => {
      const phone = phoneWork();
      const { drawn, show } = await open(phone);
      press(drawn, `${field}, ${all}`);
      press(await show(), pick);
      const now = await show();
      assert.deepEqual(phone.store.choice(), {
        dates: "days30",
        filters: { ...NO_WORK_FILTERS, [key]: id },
      });
      assert.equal(query(phone).get(key), id);
      assert.equal(query(phone).get("days"), "30");
      const shown = labels(now);
      assert.ok(shown.includes("Filter, 1 on"));
      assert.ok(now.parts.some(({ props }) => props.children === "Filter · 1"));
      assert.ok(shown.includes("Clear filters"), "the sheet is still up");
    });

  it("takes two together, one off by itself, then all", async () => {
    const phone = phoneWork();
    const { drawn, show } = await open(phone);
    press(drawn, "Asset, All assets");
    press(await show(), "F-02 · Filler 2");
    press(await show(), "Priority, All priorities");
    press(await show(), "Priority 2");
    let now = await show();
    assert.equal(query(phone).get("asset"), jobId(1));
    assert.equal(query(phone).get("priority"), "2");
    assert.ok(labels(now).includes("Filter, 2 on"));
    await after(700);
    focused.length = 0;
    press(now, "Close");
    now = await show();
    await after(150);
    assert.equal(focused.length, 1, "back to Filter");
    focused.length = 0;
    press(now, "Remove filter, Asset: Filler 2");
    now = await show();
    await after(150);
    assert.equal(focused.length, 1, "to Filter from a chip");
    assert.equal(phone.store.choice().filters.asset, null);
    assert.equal(phone.store.choice().filters.priority, "2");
    press(now, "Filter, 1 on");
    await show();
    await after(450);
    focused.length = 0;
    press(await show(), "Clear filters");
    now = await show();
    await after(150);
    assert.equal(focused.length, 1, "to Filter from Clear filters");
    assert.deepEqual(phone.store.choice().filters, NO_WORK_FILTERS);
    assert.ok(labels(now).includes("Filter"));
    assert.ok(!labels(now).some((each) => /^Remove/.test(each)));
  });

  it("is apart from the Overview’s filters, both ways", async () => {
    const phone = phoneWork();
    phone.store.choose({ filters: ASSET });
    const overview = overviewProps();
    await walk("reports/ReportsOverview.tsx", "ReportsOverview", overview, [
      "All priorities",
      // The sheet's own, over the page's row of that name.
      ({ drawn }) => {
        const row = drawn.parts.findLast(({ props }) => props.label === "P2");
        assert.ok(row);
        (row.props.onPress as () => void)();
      },
    ]);
    assert.equal(overview.backlog.view().filters.priority, "2");
    assert.equal(overview.backlog.view().filters.asset, null);
    assert.deepEqual(phone.store.choice().filters, ASSET);
    const { drawn, show } = await page(phone, ["Filter, 1 on"]);
    press(drawn, "Clear filters");
    await show();
    assert.equal(overview.backlog.view().filters.priority, "2");
  });

  it("puts focus on the sheet’s title as it opens", async () => {
    await after(450);
    focused.length = 0;
    await open();
    await after(450);
    assert.equal(focused.length, 1);
  });

  it("closes an open list of jobs, as dates do", async () => {
    const phone = phoneWork();
    const { show } = await page(phone, ["21 to 27 Dec"]);
    assert.ok(phone.store.jobs());
    phone.store.choose({ filters: ASSET });
    await show();
    assert.equal(phone.store.jobs(), null);
  });

  it("shows one this phone can’t name, to be taken off", async () => {
    const phone = phoneWork();
    phone.store.choose({ filters: { ...NO_WORK_FILTERS, asset: "gone" } });
    const { drawn, show } = await page(phone);
    press(drawn, "Remove filter, Asset: Not known");
    await show();
    assert.deepEqual(phone.store.choice().filters, NO_WORK_FILTERS);
  });

  it("offline shows its words, and only the report for them", async () => {
    const files = new Map<string, string>();
    const phone = phoneWork({}, cacheFor("s1", "p1", files));
    phone.store.choose({ filters: ASSET });
    const { drawn, props, show } = await page(phone);
    assert.ok(labels(drawn).includes("Filter, 1 on"));
    props.online = false;
    let now = await show();
    assert.ok(!labels(now).some((each) => /^(Filter|Remove)/.test(each)));
    assert.ok(heard(now).includes("Asset: Filler 2"));
    assert.match(heard(now).join("\n"), /28 unfinished, up 10/);
    phone.store.choose({ filters: NO_WORK_FILTERS });
    now = await show();
    assert.match(heard(now).join("\n"), /Connect to see this report/);
    // Opened again on this phone, by the same person, at the same site only.
    const again = (site: string, person: string) =>
      phoneWork({}, cacheFor(site, person, files)).store;
    assert.deepEqual(again("s1", "p1").choice().filters, ASSET);
    assert.ok(again("s1", "p1").answer());
    for (const other of [again("s2", "p1"), again("s1", "p2")]) {
      assert.deepEqual(other.choice().filters, NO_WORK_FILTERS);
      assert.equal(other.answer(), null);
    }
  });

  it("is gone with everything else once access is", async () => {
    const phone = phoneWork({
      report: (query, ask) =>
        ask === 1 ? ok(sent(reportOf(asked(query)))) : refused("not_found"),
    });
    const { show } = await page(phone);
    phone.store.choose({ filters: ASSET });
    const now = await show();
    assert.ok(!labels(now).some((each) => /^(Filter|Remove|New)/.test(each)));
  });

  it("opens Right now under the filters drawn, never the new ones", async () => {
    const held = later<void>();
    const phone = phoneWork({
      report: async (query, ask) => {
        if (ask > 1) await held.answer;
        return ok(sent(reportOf(asked(query))));
      },
    });
    const opened: unknown[] = [];
    const nowOpener = (what: string, _asOf: string, filters: unknown) => () =>
      opened.push([what, filters]);
    const { drawn, show } = await page(phone, [], { nowOpener });
    press(drawn, "Late");
    assert.deepEqual(opened, [["overdue", NO_WORK_FILTERS]]);
    // The dates aren't part of it, so these counts still stand.
    phone.store.choose({ dates: "week" });
    press(await show(), "Late");
    assert.equal(opened.length, 2);
    phone.store.choose({ filters: ASSET });
    const old = await show();
    assert.throws(() => press(old, "Late"), /no button/, "it is off");
    press(drawn, "Late");
    assert.equal(opened.length, 2, "nothing for another filter");
    held.come();
    press(await show(), "Late");
    assert.deepEqual(opened.at(-1), ["overdue", ASSET]);
  });

  for (const platform of platforms)
    it(`keeps its words at the largest text, ${platform}`, async () => {
      const phone = phoneWork();
      phone.store.choose({ filters: ASSET });
      const { drawn } = await page(phone, [], {}, { platform, fontScale: 3.1 });
      const words = drawn.parts.find(
        ({ type, props }) =>
          type === "HumText" && props.children === "Filter · 1",
      );
      assert.ok(words);
      assert.equal(words.props.lines, undefined, "it may wrap");
      assert.equal(words.props.maxScale, undefined);
    });
});

describe("the Work report’s sheets as the connection goes", () => {
  type Drawn = Parameters<typeof heard>[0];
  const has = (drawn: Drawn, name: RegExp) =>
    drawn.parts.some(({ props }) => name.test(String(props.label ?? "")));
  const act = (drawn: Drawn, name: string) => {
    const part = drawn.parts.findLast(
      ({ props }) => props.label === name && props.onPress,
    );
    assert.ok(part, name);
    return part.props.onPress as () => void;
  };
  const pathOf = (drawn: Drawn, name: RegExp) =>
    drawn.parts.find(({ props }) => name.test(String(props.label ?? "")))?.path;
  const landed = () =>
    focused.map((node) => (node as { host?: string } | null)?.host);
  const filtered = () => {
    const phone = phoneWork();
    phone.store.choose({ filters: ASSET });
    return phone;
  };
  const SHEET = /^(Close|Clear filters|Location, |Priority 1$)/;

  it("closes the filters and the list over them, and keeps both as they were", async () => {
    const phone = filtered();
    const { drawn, props, show } = await page(phone, [
      "Filter, 1 on",
      "Priority, All priorities",
    ]);
    const pick = act(drawn, "Priority 2");
    await after(450);
    focused.length = 0;
    props.online = false;
    let now = await show();
    assert.ok(!has(now, SHEET), "the sheets have closed");
    pick();
    now = await show();
    assert.deepEqual(phone.store.choice().filters, ASSET);
    assert.match(heard(now).join("\n"), /28 unfinished, up 10/);
    await after(150);
    assert.deepEqual(landed(), [pathOf(now, /^Dates, /)]);

    props.online = true;
    now = await show();
    assert.ok(!has(now, SHEET), "none opens by itself");
    pick();
    now = await show();
    assert.deepEqual(phone.store.choice().filters, ASSET);
    press(now, "Filter, 1 on");
    press(await show(), "Priority, All priorities");
    press(await show(), "Priority 2");
    await show();
    assert.deepEqual(phone.store.choice().filters, {
      ...ASSET,
      priority: "2",
    });
  });

  it("does nothing for a press the phone held from before", async () => {
    const phone = filtered();
    const { drawn, props, show } = await page(phone, ["Filter, 1 on"]);
    const clear = act(drawn, "Clear filters");
    const close = act(drawn, "Close");
    const chip = act(drawn, "Remove filter, Asset: Filler 2");
    const open = act(drawn, "Filter, 1 on");
    await after(450);
    props.online = false;
    await show();
    await after(150);
    focused.length = 0;
    for (const held of [clear, chip, open, close]) {
      held();
      await show();
      assert.deepEqual(phone.store.choice().filters, ASSET);
    }
    props.online = true;
    assert.ok(!has(await show(), SHEET), "none opens by itself");
    clear();
    close();
    const now = await show();
    assert.deepEqual(phone.store.choice().filters, ASSET);
    await after(150);
    assert.deepEqual(landed(), [], "focus stays where it is");
    press(now, "Filter, 1 on");
    await show();
    clear();
    close();
    assert.ok(has(await show(), SHEET), "the new sheet isn’t theirs");
    assert.deepEqual(phone.store.choice().filters, ASSET);
  });

  it("moves no focus to what has gone", async () => {
    const phone = phoneWork();
    const { drawn, props, show } = await page(phone, [
      "Filter",
      "Asset, All assets",
    ]);
    await after(450);
    focused.length = 0;
    act(drawn, "F-02 · Filler 2")();
    await after(150);
    let now = await show();
    assert.deepEqual(landed(), [pathOf(now, /^Asset, /)], "back to its field");
    press(now, "Asset, Filler 2");
    now = await show();
    await after(450);
    focused.length = 0;
    act(now, "All assets")();
    props.online = false;
    now = await show();
    await after(150);
    assert.deepEqual(landed(), [pathOf(now, /^Dates, /)]);
    props.online = true;
    press(await show(), "Filter");
    now = await show();
    await after(450);
    focused.length = 0;
    press(now, "Close");
    props.online = false;
    now = await show();
    await after(150);
    assert.deepEqual(landed(), [pathOf(now, /^Dates, /)]);
  });

  it("leaves focus alone with no sheet up", async () => {
    const { props, show } = await page(filtered());
    await after(450);
    focused.length = 0;
    props.online = false;
    await show();
    await after(150);
    assert.deepEqual(landed(), []);
  });

  it("keeps the dates sheet, and the saved report comes back with its dates", async () => {
    const phone = filtered();
    const { props, show } = await page(phone, ["Dates, "]);
    props.online = false;
    let now = await show();
    assert.ok(has(now, /^Show 30 days/), "dates can still be chosen");
    press(now, "This month");
    press(await show(), "Show ");
    now = await show();
    assert.equal(phone.store.choice().dates, "month");
    assert.match(heard(now).join("\n"), /Connect to see this report/);
    assert.doesNotMatch(heard(now).join("\n"), /28 unfinished/);
    press(now, "Dates, ");
    press(await show(), "Last 30 days");
    press(await show(), "Show 30 days");
    now = await show();
    assert.match(heard(now).join("\n"), /28 unfinished, up 10/);
    assert.ok(heard(now).includes("Asset: Filler 2"));
    assert.ok(has(now, /^Dates, 30 Nov to 29 Dec/));
    press(now, "Dates, ");
    press(await show(), "This month");
    press(await show(), "Show ");
    await show();
    const asked = phone.reports.length;
    props.online = true;
    await show();
    assert.equal(phone.reports.length, asked + 1);
    const query = new URLSearchParams(phone.reports.at(-1)?.query);
    assert.equal(query.get("days"), null);
    assert.equal(query.get("unit"), "month");
    assert.equal(query.get("asset"), jobId(1));
  });
});

describe("rows of old figures", () => {
  type Drawn = Parameters<typeof heard>[0];
  type Part = Drawn["parts"][number];
  const styleOf = (part: Part) =>
    Object.assign({}, ...[part.props.style].flat(9).filter(Boolean)) as {
      opacity?: number;
    };
  const pressable = ({ type }: Part) => type === "Press";
  const inside = (drawn: Drawn, card: string) =>
    drawn.parts.filter(
      ({ type, path, props }) =>
        path.includes(`${card}>`) &&
        path.includes("OpenRow") &&
        (type === "Press" || (type === "View" && props.accessible)),
    );
  const off = (part: Part) => {
    const state = part.props.state as { disabled?: boolean } | undefined;
    const faded = styleOf(part).opacity === disabledOpacity;
    assert.equal(state?.disabled === true, faded, "look and state agree");
    assert.equal(part.props.onPress === undefined, faded, "and the press");
    assert.equal(part.props.role, undefined, "still a button");
    return faded;
  };
  /** Each row that opens something, as it was drawn. */
  const rows = (drawn: Drawn) => ({
    periods: inside(drawn, "Periods").filter(pressable),
    sum: inside(drawn, "Sum").filter(pressable),
    now: inside(drawn, "RightNow").filter(pressable),
  });
  const paths = (parts: Part[]) => parts.map(({ path }) => path);
  const controls = (drawn: Drawn, also: RegExp[]) => {
    for (const name of [/^Earlier, /, /^Dates, /, /^Filter/, ...also]) {
      const part = drawn.parts.find(
        (each) => pressable(each) && name.test(String(each.props.label)),
      );
      assert.ok(part?.props.onPress, `${name} works`);
      assert.equal(styleOf(part).opacity, undefined);
    }
    for (const part of drawn.parts)
      if (styleOf(part).opacity === disabledOpacity)
        assert.match(part.path, /OpenRow/, "only rows are dimmed");
  };
  const nowOpener = (opened: string[]) => (what: string) =>
    what === "plan" ? null : () => opened.push(what);

  for (const platform of platforms)
    for (const [what, change] of [
      ["dates", { dates: "week" }],
      ["a filter", { filters: ASSET }],
      ["both", { dates: "week", filters: ASSET }],
    ] as const)
      it(`are off once ${what} changed, until they are current, ${platform}`, async () => {
        const first = later<void>();
        const again = later<void>();
        const phone = phoneWork({
          report: async (query, ask) => {
            if (ask === 2) {
              await first.answer;
              return down;
            }
            if (ask === 3) await again.answer;
            return ok(sent(reportOf(asked(query))));
          },
        });
        const opened: string[] = [];
        const { drawn, show } = await page(
          phone,
          [],
          { nowOpener: nowOpener(opened) },
          { platform },
        );
        const was = rows(drawn);
        assert.ok(was.periods.length > 1 && was.sum.length > 1);
        assert.equal(was.now.length, 5);
        const plain = (now: Drawn) => {
          const views = ["Sum", "RightNow"].map((card) =>
            inside(now, card).filter((part) => !pressable(part)),
          );
          assert.deepEqual(
            views.map(({ length }) => length),
            [2, 1],
          );
          for (const view of views.flat()) {
            assert.equal(styleOf(view).opacity, undefined);
            assert.equal(view.props.accessibilityState, undefined);
          }
        };
        const current = (now: Drawn) => {
          const { periods, sum, now: counts } = rows(now);
          for (const part of [...periods, ...sum, ...counts])
            assert.equal(off(part), false, String(part.props.label));
          plain(now);
          for (const part of [...periods, ...sum]) {
            (part.props.onPress as () => void)();
            assert.ok(phone.store.jobs(), String(part.props.label));
            phone.store.closeJobs();
          }
          opened.length = 0;
          for (const part of counts) (part.props.onPress as () => void)();
          assert.equal(opened.length, 5);
        };
        const old = (now: Drawn, also: RegExp[] = []) => {
          const { periods, sum, now: counts } = rows(now);
          assert.deepEqual(paths(periods), paths(was.periods));
          assert.deepEqual(paths(sum), paths(was.sum));
          assert.deepEqual(paths(counts), paths(was.now));
          for (const part of [...periods, ...sum]) {
            assert.equal(off(part), true, String(part.props.label));
            assert.match(String(part.props.label), /Figures for/);
          }
          for (const part of counts)
            assert.equal(off(part), what !== "dates", "filters alone");
          plain(now);
          controls(now, also);
          // A press that was on its way as they went.
          for (const part of [...was.periods, ...was.sum])
            (part.props.onPress as () => void)();
          assert.equal(phone.store.jobs(), null);
          opened.length = 0;
          for (const part of was.now) (part.props.onPress as () => void)();
          assert.equal(opened.length, what === "dates" ? 5 : 0);
        };

        current(drawn);
        await show();
        await after(150);
        focused.length = 0;
        phone.store.choose(change);
        old(await show());
        first.come();
        const failed = await show();
        old(failed, [/^Try again/]);
        press(failed, "Try again");
        old(await show());
        await after(150);
        assert.deepEqual(focused, [], "focus stays");
        again.come();
        const fresh = await show();
        assert.deepEqual(paths(rows(fresh).sum), paths(was.sum));
        assert.deepEqual(paths(rows(fresh).now), paths(was.now));
        current(fresh);
      });

  it("are on again once the first choice is back, and as it is read again", async () => {
    const held = later<void>();
    const phone = phoneWork({
      report: async (query, ask) => {
        if (ask > 1) await held.answer;
        return ok(sent(reportOf(asked(query))));
      },
    });
    const { drawn, props, show } = await page(phone);
    const was = rows(drawn);
    phone.store.choose({ dates: "week", filters: ASSET });
    for (const part of Object.values(rows(await show())).flat())
      assert.equal(off(part), true);
    phone.store.choose({ dates: "days30", filters: NO_WORK_FILTERS });
    const back = rows(await show());
    assert.equal(phone.store.status(), "loading");
    for (const card of ["periods", "sum", "now"] as const) {
      assert.deepEqual(paths(back[card]), paths(was[card]));
      for (const part of back[card]) assert.equal(off(part), false);
    }
    props.online = false;
    for (const part of Object.values(rows(await show())).flat())
      assert.equal(off(part), false, "offline too");
  });

  it("leave Show all working", async () => {
    const held = later<void>();
    const phone = phoneWork({
      report: async (query, ask) => {
        if (ask > 1) await held.answer;
        return ok(sent(reportOf(asked(query))));
      },
    });
    phone.store.choose({ dates: "days84" });
    const { show } = await page(phone);
    phone.store.choose({ filters: ASSET });
    const before = await show();
    const more = (now: Drawn) =>
      rows(now).periods.find(({ props }) =>
        /^Show all/.test(String(props.label)),
      );
    const all = more(before);
    assert.ok(all);
    assert.equal(off(all), false);
    (all.props.onPress as () => void)();
    const now = await show();
    assert.equal(more(now), undefined);
    assert.equal(rows(before).periods.filter(off).length, 12);
    assert.ok(rows(now).periods.length > 12);
    for (const part of rows(now).periods) assert.equal(off(part), true);
  });
});
