import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { platforms } from "./draw-part.ts";
import { complianceShows } from "./phone-reports-1350-compliance.ts";
import { customShows } from "./phone-reports-1350-custom.ts";
import { overviewShows } from "./phone-reports-1350-samples.ts";
import { parts, today } from "./phone-reports-1350-today.ts";

// A report offers dates up to today, and it was recorded on this day.
mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-24T18:00:00Z") });

const shows = { ...overviewShows, ...customShows, ...complianceShows };

/** The recording with its named parts written out. */
const recorded = (name: string): string[] =>
  (today[name] ?? "")
    .trim()
    .split("\n")
    .flatMap((line) =>
      line.startsWith("(")
        ? (parts[line.slice(1, -1)]?.trim().split("\n") ?? [line])
        : [line],
    );

type Lines = readonly string[];

/** These lines say something else now. */
const said =
  (changes: Record<string, string[]>) =>
  (lines: Lines): string[] => {
    for (const line of Object.keys(changes))
      assert.ok(lines.includes(line), `${line} was recorded`);
    return lines.flatMap((line) => changes[line] ?? [line]);
  };
/** A filter that narrows the page says so, as every chosen control does. */
const chosen = (...filters: string[]) =>
  said(Object.fromEntries(filters.map((each) => [each, [`${each} chosen`]])));
/** A section with nothing in it, or nothing yet, keeps its heading. */
const headed = (heading: string, nothing: string) =>
  said({ [nothing]: [heading, nothing] });
/** Columns over dates read newest first, as every other list of dates. */
const newestFirst = (oldest: string) => (lines: Lines) => {
  const at = lines.findIndex((line) => line.startsWith(oldest));
  const count = lines.slice(at).findIndex((line) => line.startsWith("["));
  assert.ok(at > 0 && count > 1);
  return [
    ...lines.slice(0, at),
    ...lines.slice(at, at + count).reverse(),
    ...lines.slice(at + count),
  ];
};
const both =
  (...changes: ((lines: Lines) => string[])[]) =>
  (lines: Lines) =>
    changes.reduce((now, change) => change(now), [...lines]);

const authorsColumns = both(
  newestFirst("Mon 23 Nov to Sun 29 Nov, On time"),
  // A chart lists 12 before `Show all`, as every other chart does.
  said({
    "[Show all 14]": [
      "CV-06 Conveyor 6, 1 work order",
      "CV-07 Conveyor 7, 1 work order",
      "[Show all 14]",
    ],
  }),
);

/** `line` stands after `after` now, or at the end. */
const after = (line: string, after?: string) => (lines: Lines) => {
  assert.ok(lines.includes(line), `${line} was recorded`);
  const rest = lines.filter((each) => each !== line);
  const at = after === undefined ? rest.length : rest.indexOf(after) + 1;
  assert.ok(at > 0, `${after} was recorded`);
  return [...rest.slice(0, at), line, ...rest.slice(at)];
};
/** What a card says about its plan is in the card; its note is under it. */
const noteLast = after(
  "Open PM work by priority. Nothing changes until a Planner confirms.",
);
/** Ten dates that all say the same are one sentence. */
const oneSentence = (lines: Lines) => {
  const from = lines.indexOf("# This period by date") + 1;
  const to = lines.indexOf("# Previous period by date");
  const dates = lines.slice(from, to);
  assert.equal(dates.length, 10);
  for (const line of dates) assert.match(line, /, No cycles due$/);
  return [...lines.slice(0, from), "No PM cycles fell due", ...lines.slice(to)];
};
const fourPeriods = [
  "[Open 16 Dec, 1 of 1 on time · 100%]",
  "[Open 18 Dec, 1 of 1 on time · 100%]",
  "[Open 20 Dec, 0 of 1 on time · 0%]",
  "[Open 22 Dec so far, 1 of 1 on time · 100%]",
];

/** All that is not as it was, and why. Every other screen says the same. */
const moved: Record<string, (lines: Lines) => string[]> = {
  "Reports, nothing open": headed("# Open work", "Backlog is clear"),
  "Reports, one priority": chosen("[Remove filter, P2]"),
  "Reports, PMs due, loading": headed("# PMs due", "Loading…"),
  "Reports, PMs due, not loaded": headed("# PMs due", "Load failed"),
  "Reports, a view with nothing in it": both(
    chosen("[Priority: Not in Backlog now]", "[Location: Not in Backlog now]"),
    headed("# Open work", "No work orders match these filters"),
    // `Clear filters` right under it says what to do.
    said({ "Clear the filters to see the whole Backlog.": [] }),
  ),
  "Views, one opened": chosen(
    "[Priority: P1]",
    "[Location: LOC-0001 · Line 3]",
  ),
  "A report, its second page": authorsColumns,
  "A report, a crossed group opened": authorsColumns,
  "A report, one priority filtered": chosen("[Priority, P1]"),
  "PM compliance, nothing due": oneSentence,
  // Dates read newest first here too.
  "PM compliance, four periods": said(
    Object.fromEntries(
      fourPeriods.map((line, i) => [line, [fourPeriods.at(-1 - i) ?? ""]]),
    ),
  ),
  // The app's own date field says the weekday.
  "PM compliance, its own dates": said({
    "[First day, 23 Nov 2026]": ["[First day, Mon 23 Nov 2026]"],
    "[Last day, 22 Dec 2026]": ["[Last day, Tue 22 Dec 2026]"],
  }),
  // What clears the filters stands at their end.
  "PM compliance, one crew": both(
    after("[Clear filters]", "[PM, All PMs]"),
    chosen("[Crew, Packaging crew]"),
  ),
  "PM compliance, one crew, no signal": after(
    "[Clear filters]",
    "Crew, Packaging crew",
  ),
  "Suggested plan": noteLast,
  "Suggested plan, reader": noteLast,
  "Suggested plan, nothing to plan": noteLast,
  "Suggested plan, not loaded": noteLast,
  "Suggested plan, no signal": noteLast,
};

/** A sheet of choices has Cancel on an iPhone; Android closes it with Back. */
const noCancel = (lines: Lines) =>
  lines.filter((line) => !/^\[(Cancel|Close)?\]$/.test(line));

describe("Reports and PM compliance keep their words, order and actions", () => {
  it("has every screen it had", () => {
    assert.deepEqual(Object.keys(shows), Object.keys(today));
  });
  it("changes no other screen", () => {
    for (const name of Object.keys(moved)) assert.ok(name in today, name);
  });
  for (const platform of platforms)
    for (const [name, show] of Object.entries(shows))
      it(`${name}, ${platform}`, async () => {
        const says = await show({ platform });
        const before = (moved[name] ?? ((lines) => lines))(recorded(name));
        if (platform === "ios") return assert.deepEqual(says, before);
        // Android says a failed change of range as one line in its Snackbar.
        if (name === "PM compliance, a range that didn’t load") {
          const at = before.indexOf("# Couldn’t load PM compliance");
          const [title = "", why, again] = before.slice(at, at + 3);
          return assert.deepEqual(says, [
            "(over the page)",
            `${title.slice(2)}. ${why}`,
            again,
          ]);
        }
        assert.deepEqual(noCancel(says), noCancel(before));
      });
});
