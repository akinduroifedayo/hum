import assert from "node:assert/strict";
import { test } from "node:test";
import type { RuleMatch, RulePreviewView } from "@hum/session";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  footAction,
  previewTexts,
  runText,
} from "../src/automation-rules-model.ts";
import "./drive-component.ts";

/** The preview's amber line about a rule that would have run too often (#1502). */

const { RulePreviewPanel } = (await import(
  "../src/automation-rules/RulePreview.tsx"
)) as unknown as {
  RulePreviewPanel: FunctionComponent<Record<string, unknown>>;
};

const view = (over: Partial<RulePreviewView> = {}): RulePreviewView => ({
  key: "k",
  from: "2026-11-25T06:00:00Z",
  days: 30,
  matches: [],
  unknown: 0,
  ...over,
});
const HOUR = 3_600_000;
const ZONE = "America/Chicago";
const at = (iso: string) => new Date(iso).getTime();
/** `n` times, `step` ms apart, the last at `end`. */
const upTo = (end: number, n: number, step = 1_000) =>
  Array.from({ length: n }, (_, i) => end - i * step);
const NOON = at("2026-12-12T18:00:00Z");
/** A preview with a match at each of `times`, newest first as Hum sends them. */
const matching = (times: number[]) =>
  view({
    matches: times
      .toSorted((a, b) => b - a)
      .map(
        (ms, i): RuleMatch => ({
          event_id: String(i),
          record_table: "work_order",
          record_id: String(i),
          code: null,
          title: "Belt slips",
          at: new Date(ms).toISOString(),
          planning: [],
        }),
      ),
  });
const warning = (times: number[]) =>
  previewTexts(matching(times), ZONE).tooOften;
const says = (count: number, day: string) =>
  `Would have run ${count} times in one hour on ${day}. Hum pauses a rule at 100.`;
const busy = matching(upTo(NOON, 130));

const drawn = (shown: RulePreviewView, over: object = {}) =>
  renderToStaticMarkup(
    createElement(RulePreviewPanel, {
      preview: {
        view: shown,
        key: shown.key,
        failed: false,
        working: false,
        again: () => {},
        ...over,
      },
      draft: {},
      missing: null,
      online: true,
      timeZone: ZONE,
    }),
  );
/** What the panel's one live region holds, read out when it changes. */
const announced = (html: string) => {
  const regions = html.split('role="status"').slice(1);
  assert.equal(regions.length, 1, html);
  return (regions[0] ?? "").split("</div>")[0] ?? "";
};

test("100 matches in an hour say nothing, and 101 warn in DESIGN's words", () => {
  assert.equal(warning([]), null);
  assert.equal(warning(upTo(NOON, 100)), null);
  assert.equal(warning(upTo(NOON, 101)), says(101, "12 Dec"));
});

test("two matches exactly an hour apart are in no one hour, and a millisecond less is", () => {
  const first = NOON - HOUR;
  assert.equal(warning([first, ...upTo(NOON, 100, 0)]), null);
  assert.equal(
    warning([first + 1, ...upTo(NOON, 100, 0)]),
    says(101, "12 Dec"),
  );
});

test("the hour rolls over the clock's, and counts the most in any", () => {
  // 60 before 12:00 and 70 after it, with a quieter spell long before.
  assert.equal(
    warning([
      ...upTo(NOON - 1, 60),
      ...upTo(NOON + 70_000, 70),
      ...upTo(NOON - 9 * HOUR, 105),
    ]),
    says(130, "12 Dec"),
  );
  // At one moment as much as apart.
  assert.equal(
    warning([...upTo(NOON, 60, 0), ...upTo(NOON - 60_000, 60, 7)]),
    says(120, "12 Dec"),
  );
});

test("an hour across midnight has the day of its last match, at the site", () => {
  // Midnight in Chicago, which is 06:00 the same day in UTC.
  const midnight = at("2026-12-12T06:00:00Z");
  assert.equal(warning(upTo(midnight + 30_000, 110)), says(110, "12 Dec"));
  assert.equal(
    warning(upTo(midnight - 1, 110)),
    says(110, "11 Dec"),
    "not the day in UTC",
  );
});

test("a clock change makes no hour longer or shorter", () => {
  // 01:30 comes twice on 1 Nov 2026 in Chicago, an hour apart.
  const once = at("2026-11-01T06:30:00Z");
  assert.equal(
    warning([...upTo(once, 60, 0), ...upTo(once + HOUR, 60, 0)]),
    null,
  );
  // 01:59 and 03:01 are two minutes apart on 8 Mar 2026.
  const jump = at("2026-03-08T08:00:00Z");
  assert.equal(
    warning([...upTo(jump - 60_000, 60, 0), ...upTo(jump + 60_000, 60, 0)]),
    says(120, "8 Mar"),
  );
});

test("of two hours as busy, the newest is named", () => {
  const older = upTo(at("2026-12-10T18:00:00Z"), 120);
  const newer = upTo(NOON, 120);
  assert.equal(warning([...older, ...newer]), says(120, "12 Dec"));
  assert.equal(
    warning([...upTo(older[0] ?? 0, 121), ...newer]),
    says(121, "10 Dec"),
    "a busier one wins",
  );
});

test("it is the amber warning, read out with the panel's answer from the region that was there before it", () => {
  assert.match(announced(drawn(busy)), /automation-warning.*130 times/);
  const quiet = drawn(view());
  assert.match(announced(quiet), /Would not have matched anything/);
  assert.doesNotMatch(quiet, /automation-warning/);
  assert.doesNotMatch(drawn(busy, { failed: true }), /automation-warning/);
});

test("it never keeps a rule from being switched on", () => {
  assert.deepEqual(
    footAction(
      { state: { kind: "new" }, needs_preview: true } as Parameters<
        typeof footAction
      >[0],
      { dirty: false, fresh: true, admin: false },
    ),
    { kind: "switch-on", waits: false },
  );
});

test("a run that did nothing ends with its time", () => {
  const run = {
    id: "r",
    at: "2026-12-21T14:05:00Z",
    record_table: "asset" as const,
    record_id: "a",
    code: "AST-0001",
    name: "Tunnel oven",
    did: "",
  };
  assert.equal(runText(run, ZONE), "AST-0001 · Mon 21 Dec, 08:05");
});
