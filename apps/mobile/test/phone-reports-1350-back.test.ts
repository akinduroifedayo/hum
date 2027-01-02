import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Look, platforms } from "./draw-part.ts";
import { all, said, texts } from "./inbox-screen.ts";
import { complianceProps } from "./phone-reports-1350-compliance.ts";
import {
  cover,
  jobsOf,
  many,
  openCustom,
  type Net as RecordsNet,
  uncover,
} from "./phone-reports-1350-custom.ts";
import { scrolls } from "./phone-reports-1350-draw.ts";
import {
  backlog,
  choosesPeriod,
  crewView,
  goOffline,
  type Net,
  never,
  ok,
  overviewProps,
  type Page,
  pmCycle,
  pmSite,
  type Step,
  uuid,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The way back from a record to Reports (#1350): the period, the filters, the
// sort and the place in the list are as they were left, from every way in.
// - Reports: its page stays drawn under the record.
// - Home's Open report and a pinned chart, or a saved view: the report opens as
//   a page of its own over that tab, and stays drawn under the record as well.
// - The records behind one figure of a report close under the record and are
//   read again after it, so they go back to where they were.

const open: Step = ({ props }) => {
  props.covered = true;
};
const back: Step = ({ props }) => {
  props.covered = false;
};
/** Where React finds each scroll view: one that stays there keeps its place. */
const scrollers = (drawn: Drawn) =>
  drawn.parts
    .filter(
      ({ type }) => typeof type === "function" && type.name === "ScrollView",
    )
    .map(({ path }) => path);
/** Every sample job is on this phone, so each one opens. */
const openable = new Set(many.map(({ id }) => id));
const scrolledTo = (y: number): Step => {
  return ({ drawn }) => {
    const scrolling = drawn.parts.filter((p) => p.props.onScroll).at(-1);
    assert.ok(scrolling, "a sheet says how far down it was read");
    (scrolling.props.onScroll as (event: object) => void)({
      nativeEvent: { contentOffset: { y } },
    });
  };
};
/** The phone lays the rows out again once they are drawn again. */
const laidOut: Step = ({ drawn }) => {
  for (const { props } of drawn.parts)
    if (props.onLayout) (props.onLayout as (event: object) => void)(layout);
};
/** Whether Hum gives the pages after the first. */
const laterPages =
  (how: "fail" | "answer"): Step =>
  ({ props }) => {
    const net = props.net as RecordsNet;
    Object.defineProperty(net, "evidenceDown", {
      configurable: true,
      get: () => how === "fail" && (net.asked.at(-1)?.from ?? 0) > 0,
    });
  };
const layout = {
  nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } },
};

describe("back from a record", () => {
  for (const platform of platforms) {
    const look: Look = { platform };

    it(`${platform}: Reports keeps its period, measure, filter and sort`, async () => {
      const opened: string[] = [];
      const props = overviewProps({
        props: { onOpenOrder: (id: string) => opened.push(id) },
      });
      const left: string[][] = [];
      const note: Step = ({ drawn }) => void left.push(heard(drawn));
      const from = scrolls.length;
      const page = await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        props,
        [
          choosesPeriod,
          "Last 12 weeks",
          "Labour hours",
          "All priorities",
          ({ drawn }) => tap(drawn, "P2"),
          "Sort",
          "Asset",
          note,
          "Swap the photo eye",
          open,
          back,
        ],
        look,
      );
      const now = heard(page.drawn);
      assert.deepEqual(opened, [uuid(106)]);
      assert.deepEqual(now, left[0]);
      for (const line of [
        "[Range: Last 12 weeks, 30 Sept to 22 Dec 2026, today so far]",
        "[Labour hours] chosen",
        "[Priority: P2] chosen",
        "[Sort: Asset, ascending]",
      ])
        assert.ok(now.includes(line), `${line} in:\n${now.join("\n")}`);
      assert.equal(scrolls.length, from, "the page is sent nowhere");
    });

    it(`${platform}: Reports stays on the page while its figures are read again`, async () => {
      const props = overviewProps();
      const before: string[][] = [];
      const page = await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        props,
        [
          choosesPeriod,
          "Last 12 weeks",
          "Labour hours",
          ({ drawn }) => void before.push(heard(drawn)),
          open,

          goOffline,
          back,
        ],
        look,
      );
      const now = heard(page.drawn);
      for (const line of [
        "[Range: Last 12 weeks, 30 Sept to 22 Dec 2026, today so far]",
        "[Labour hours] chosen",
      ])
        assert.ok(now.includes(line), line);
      const rows = (lines: readonly string[]) =>
        lines.filter((line) => /WO-26\d\d/.test(line));
      assert.ok(rows(now).length > 5);
      assert.deepEqual(rows(now), rows(before[0] ?? []));
    });

    it(`${platform}: PM compliance keeps its period, filter, first section and the PMs behind a figure`, async () => {
      const opened: unknown[][] = [];
      const seen: Record<string, Page["drawn"]> = {};
      const note =
        (name: string): Step =>
        ({ drawn }) => {
          seen[name] = drawn;
        };
      const from = scrolls.length;
      const page = await walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        {
          ...complianceProps(),
          onOpenPm: (...asked: unknown[]) => opened.push(asked),
        },
        [
          "Range: Last 30 days",
          "Last 7 days",
          "Crew and PM",
          "Crew, All",
          "Packaging crew",
          note("the page"),
          "Cycles in range",
          "Timeline",
          note("the figures"),
          "Due cycles, 3",
          note("the PMs"),
          "Inspect the seals",
          open,
          note("under the PM"),
          back,
          note("the PMs again"),
          "Back to Cycles in range",
          note("the figures again"),
          "Back to PM compliance",
        ],
        look,
      );
      assert.equal(opened.length, 1);
      const list = seen["the PMs"] as Drawn;
      const again = seen["the PMs again"] as Drawn;
      assert.deepEqual(heard(again), heard(list));
      // Neither page goes away under the PM, so each keeps its place.
      for (const drawn of [seen["under the PM"] as Drawn, again])
        assert.deepEqual(scrollers(drawn), scrollers(list));
      assert.equal(scrollers(list).length, 3);
      const figures = heard(seen["the figures again"] as Drawn);
      assert.deepEqual(figures, heard(seen["the figures"] as Drawn));
      assert.ok(figures.includes("[Timeline] chosen"));
      const now = heard(page.drawn);
      assert.deepEqual(now, heard(seen["the page"] as Drawn));
      for (const line of [
        "[Crew and PM, Crew: Packaging crew]",
        "[Range: Last 7 days, 16 Dec to 22 Dec]",
      ])
        assert.ok(now.includes(line), `${line} in:\n${now.join("\n")}`);
      assert.equal(scrolls.length, from, "no page is sent anywhere");
    });

    it(`${platform}: a saved PM view opens with its settings and keeps them`, async () => {
      const lines: string[][] = [];
      const note: Step = ({ drawn }) => void lines.push(heard(drawn));
      await walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        { ...complianceProps(), opening: crewView.settings },
        [note, open, back, note],
        look,
      );
      assert.deepEqual(lines[1], lines[0]);
      assert.ok(
        lines[0]?.some((line) => line.startsWith("[Range: Last 90 days")),
      );
      assert.ok(
        lines[0]?.includes("[Crew and PM, Crew: Packaging crew]"),
        lines[0]?.join("\n"),
      );
    });

    it(`${platform}: a report keeps its page, its period and its filter`, async () => {
      const lines: string[][] = [];
      const note: Step = ({ drawn }) => void lines.push(heard(drawn));
      await openCustom(
        {},
        [
          "Period",
          "Last 7 days",
          "Priority",
          "P1",
          "Every chart",
          note,
          cover,
          uncover,
          note,
        ],
        look,
      );
      assert.deepEqual(lines[1], lines[0]);
      const now = lines[1] ?? [];
      for (const line of [
        "[Period, Last 7 days]",
        "[Priority, P1] chosen",
        "[Every chart] chosen",
      ])
        assert.ok(now.includes(line), `${line} in:\n${now.join("\n")}`);
    });

    it(`${platform}: the records behind a figure come back as many, and as far down`, async () => {
      const lines: string[][] = [];
      const note: Step = ({ drawn }) => void lines.push(heard(drawn));
      const from = scrolls.length;
      const page = await openCustom(
        { net: { orders: many }, props: { openable } },
        [
          "View records behind Work orders",
          "Show more",
          note,
          scrolledTo(4200),
          "Sample job 3,",
          cover,
          uncover,
          note,
        ],
        look,
      );
      assert.equal(jobsOf(lines[0] ?? []), jobsOf(lines[1] ?? []));
      assert.deepEqual(lines[1], lines[0]);
      assert.equal(scrolls.length, from, "not before the rows are laid out");
      laidOut(page);
      assert.deepEqual(scrolls.slice(from), [{ y: 4200, animated: false }]);
      laidOut(page);
      assert.equal(scrolls.length, from + 1, "once: the person scrolls on");
    });

    it(`${platform}: records whose later page fails go back as far as they were read, then on to the place (#1363)`, async () => {
      // Page 1 comes back, page 2 fails, and Try again reads the rest.
      const moves = async (y: number) => {
        const from = scrolls.length;
        const seen: unknown[] = [];
        const note: Step = () => {
          seen.push(scrolls.slice(from + seen.flat().length).map((to) => to.y));
        };
        await openCustom(
          { net: { orders: many }, props: { openable } },
          [
            "View records behind Work orders",
            "Show more",
            scrolledTo(y),
            "Sample job 3,",
            cover,
            laterPages("fail"),
            uncover,
            note,
            laterPages("answer"),
            "Try again",
            note,
          ],
          look,
        );
        return seen;
      };
      assert.deepEqual(
        await moves(8000),
        [[8000], [8000]],
        "as far as the rows go, then on to the place, once",
      );
      assert.deepEqual(
        await moves(300),
        [[300], []],
        "a place that was reached is left for good",
      );
    });

    it(`${platform}: records go back once a slow later page fails, the rows long laid out (#1363)`, async () => {
      const from = scrolls.length;
      let fail = () => {};
      const waits: Step = ({ props }) => {
        const net = props.net as RecordsNet;
        net.evidenceWaits = () =>
          net.asked.length > 3
            ? new Promise((done) => {
                fail = done;
              })
            : Promise.resolve();
      };
      const seen: number[] = [];
      const note: Step = () => void seen.push(scrolls.length - from);
      await openCustom(
        { net: { orders: many }, props: { openable } },
        [
          "View records behind Work orders",
          "Show more",
          scrolledTo(300),
          "Sample job 3,",
          cover,
          laterPages("fail"),
          waits,
          uncover,
          note,
          () => fail(),
          note,
        ],
        look,
      );
      assert.deepEqual(seen, [0, 1]);
      assert.deepEqual(scrolls.at(-1), { y: 300, animated: false });
    });

    it(`${platform}: another figure's records start at their top`, async () => {
      const from = scrolls.length;
      const page = await openCustom(
        { net: { orders: many }, props: { openable } },
        [
          "View records behind Work orders",
          scrolledTo(300),
          "Sample job 3,",
          cover,
          uncover,
          // Closed before its rows were back on the phone.
          "Close",
          "View records behind The records",
        ],
        look,
      );
      laidOut(page);
      assert.equal(scrolls.length, from);
    });

    it(`${platform}: the records behind a combined figure come back as far down`, async () => {
      const lines: string[][] = [];
      const note: Step = ({ drawn }) => void lines.push(heard(drawn));
      const page = await openCustom(
        { combined: true },
        ["To plan", scrolledTo(260), note, cover, uncover, note],
        look,
      );
      assert.deepEqual(lines[1], lines[0]);
      const start = page.drawn.parts
        .filter(({ type }) => typeof type !== "function")
        .map((p) => p.props.contentOffset)
        .filter(Boolean);
      assert.deepEqual(start, [{ x: 0, y: 260 }]);
      const other = await openCustom(
        { combined: true },
        ["To plan", scrolledTo(260), "Close", "In progress"],
        look,
      );
      assert.ok(other.drawn.parts.every((p) => !p.props.contentOffset));
    });
  }
});

// A page that gets shorter loses its place, so it may not go back to loading
// while Hum is asked again.
describe("the way back, before Hum answers", () => {
  const pages: Record<string, (look: Look, steps: Step[]) => Promise<unknown>> =
    {};
  pages["Reports, Open work"] = (look, steps) => {
    const net: Net = {};
    return walk(
      "reports/ReportsOverview.tsx",
      "ReportsOverview",
      overviewProps({
        live: async () => {
          await net.held;
          return ok(backlog());
        },
        compliance: pmSite(undefined, net),
      }),
      [
        "Open work",
        () => {
          net.held = never();
        },
        ...steps,
      ],
      look,
    );
  };
  for (const [name, way] of Object.entries({
    "PM compliance": [],
    "PM compliance, the PMs behind a figure": [
      "Cycles in range",
      "Due cycles, ",
    ],
    "PM recovery": ["More", "PM work needing attention"],
  }))
    pages[name] = (look, steps) =>
      walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        complianceProps(),
        [
          ...way,
          ({ props }) =>
            void Object.assign(props.net as object, {
              summary: "never",
              behind: "never",
              recovery: "never",
            }),
          ...steps,
        ],
        look,
      );
  pages["A report people built"] = (look, steps) =>
    openCustom(
      {},
      [
        ({ props }) => void Object.assign(props.net as object, { open: never }),
        ...steps,
      ],
      look,
    );

  for (const platform of platforms)
    for (const [name, show] of Object.entries(pages))
      it(`${platform}: ${name} is as long as it was`, async () => {
        const lines: string[][] = [];
        // What is drawn: under a record it is there, but not read aloud.
        const note: Step = ({ drawn }) =>
          void lines.push(texts(drawn).map(said));
        await show({ platform }, [note, open, note, back, note]);
        const [left = [], under, now] = lines;
        assert.ok(left.length > 10, left.join("\n"));
        assert.deepEqual(under, left);
        assert.deepEqual(now, left);
      });
});

// What a person may see of PMs can change, so these rows wait for Hum's answer.
describe("the way back to the PMs due", () => {
  const due = Array.from({ length: 9 }, (_, i) =>
    pmCycle(i + 1, {
      pm: {
        id: `pm-${i}`,
        number: `PM-${i}`,
        name: `Service ${i + 1}`,
        kind: "asset",
        mode: "fixed",
      },
    }),
  );
  for (const platform of platforms)
    it(`${platform}: keeps their room while Hum is asked, then lists them`, async () => {
      const net: Net = {};
      let answer = () => {};
      const hold: Step = () => {
        net.held = new Promise<void>((done) => {
          answer = done;
        });
      };
      const seen: { rows: string[]; bones: unknown[]; tall: number }[] = [];
      const look: Step = ({ drawn }) =>
        void seen.push({
          rows: texts(drawn)
            .map(said)
            .filter((line) => line.startsWith("Service ")),
          bones: all(drawn, "SkeletonRows").map(({ props }) => props.rows),
          tall: frame(drawn.root).height,
        });
      await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        overviewProps({ compliance: pmSite(due, net) }),
        ["PMs due", look, hold, open, look, back, look, () => answer(), look],
        { platform },
      );
      const [left, under, waiting, now] = seen;
      assert.equal(left?.rows.length, 9);
      assert.deepEqual(left?.bones, []);
      for (const page of [under, waiting]) {
        assert.deepEqual(page?.rows, []);
        assert.deepEqual(page?.bones, [9]);
        assert.ok((page?.tall ?? 0) >= (left?.tall ?? 0), JSON.stringify(seen));
      }
      assert.deepEqual(now, left);
    });
});

describe("the pages under a record", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");

  it("stay drawn: what opens each says nothing of the record", () => {
    for (const opens of [
      ') : tab === "reports" ? ( backlogView && reportsOverview ? (',
      "{backlogView && backlogOpen ? ( <BacklogScreen",
      "{compliance && complianceOpen ? ( <PmComplianceReport",
      "{costOpen && reportsOverview ? ( <CostScreen",
      "{customOpen ? ( <CustomReportScreen",
    ])
      assert.equal(shell.split(opens).length, 2, opens);
    for (const [name, when] of [
      ["backlogOpen", "readsBacklog && backlogSite === site.id"],
      ["complianceOpen", "readsCompliance && complianceSite === site.id"],
      ["costOpen", "costReport !== null && costIn === costReport"],
      ["customOpen", "reader !== null && customIn === reader"],
    ])
      assert.ok(shell.includes(`const ${name} = ${when};`), name);
  });

  it("are told a record is over them, so they are neither read nor pressed", () => {
    const covered = shell.split(
      "covered={pmTrail.length > 0 || workOrderOpen !== null}",
    );
    // PM compliance, its suggested plan and Cost; a report, while its job goes too.
    assert.equal(covered.length, 4);
    assert.ok(
      shell.includes(
        "covered={pmTrail.length > 0 || workOrderOpen !== null || jobClosing}",
      ),
    );
    assert.ok(
      shell.includes(
        "covered: complianceOpen || customOpen || costOpen || pmTrail.length > 0 || workOrderOpen !== null,",
      ),
    );
  });

  it("name the tab they came from on the way back, Home as well as Reports", () => {
    // Backlog, PM compliance, Cost and a report, then the first week (#1517).
    assert.equal(shell.split("backLabel={tabLabels[tab]}").length, 6);
  });
});
