import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Look, platforms } from "./draw-part.ts";
import { complianceProps } from "./phone-reports-1350-compliance.ts";
import {
  cover,
  jobsOf,
  many,
  openCustom,
  uncover,
} from "./phone-reports-1350-custom.ts";
import { scrolls } from "./phone-reports-1350-draw.ts";
import {
  crewView,
  goOffline,
  overviewProps,
  type Page,
  type Step,
  uuid,
  walk,
} from "./phone-reports-1350-samples.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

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
          "8 weeks",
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
        "[8 weeks] chosen",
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
          "8 weeks",
          "Labour hours",
          ({ drawn }) => void before.push(heard(drawn)),
          open,

          goOffline,
          back,
        ],
        look,
      );
      const now = heard(page.drawn);
      for (const line of ["[8 weeks] chosen", "[Labour hours] chosen"])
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
          "Crew",
          "Packaging crew",
          "Timeline",
          note("the figures"),
          "Due cycles, 3",
          note("the PMs"),
          "Inspect the seals",
          open,
          note("under the PM"),
          back,
          note("the PMs again"),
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
      assert.equal(scrollers(list).length, 2);
      const figures = heard(page.drawn);
      assert.deepEqual(figures, heard(seen["the figures"] as Drawn));
      for (const line of [
        "[Range: Last 7 days, 16 Dec to 22 Dec 2026]",
        "[Crew, Packaging crew] chosen",
        "[Timeline] chosen",
      ])
        assert.ok(figures.includes(line), `${line} in:\n${figures.join("\n")}`);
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
      assert.ok(lines[0]?.includes("[Crew, Packaging crew] chosen"));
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
        ["Approved", scrolledTo(260), note, cover, uncover, note],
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
        ["Approved", scrolledTo(260), "Close", "In progress"],
        look,
      );
      assert.ok(other.drawn.parts.every((p) => !p.props.contentOffset));
    });
  }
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
      "{customOpen ? ( <CustomReportScreen",
    ])
      assert.equal(shell.split(opens).length, 2, opens);
    for (const [name, when] of [
      ["backlogOpen", "readsBacklog && backlogSite === site.id"],
      ["complianceOpen", "readsCompliance && complianceSite === site.id"],
      ["customOpen", "reader !== null && customIn === reader"],
    ])
      assert.ok(shell.includes(`const ${name} = ${when};`), name);
  });

  it("are told a record is over them, so they are neither read nor pressed", () => {
    const covered = shell.split(
      "covered={pmTrail.length > 0 || workOrderOpen !== null}",
    );
    // PM compliance, its suggested plan and a report.
    assert.equal(covered.length, 4);
    assert.ok(
      shell.includes(
        "covered: complianceOpen || customOpen || pmTrail.length > 0 || workOrderOpen !== null,",
      ),
    );
  });

  it("name the tab they came from on the way back, Home as well as Reports", () => {
    assert.equal(shell.split("backLabel={tabLabels[tab]}").length, 4);
  });
});
