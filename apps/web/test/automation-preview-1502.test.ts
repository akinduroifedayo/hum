import assert from "node:assert/strict";
import { test } from "node:test";
import type { RulePreviewView } from "@hum/session";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { footAction, previewTexts } from "../src/automation-rules-model.ts";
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
const busy = view({ too_often: { matches: 130, day: "2026-12-12" } });
const WORDS =
  "Would have run 130 times in one hour on 12 Dec. Hum pauses a rule at 100.";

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
      timeZone: "America/Chicago",
    }),
  );
/** What the panel's one live region holds, read out when it changes. */
const announced = (html: string) => {
  const regions = html.split('role="status"').slice(1);
  assert.equal(regions.length, 1, html);
  return (regions[0] ?? "").split("</div>")[0] ?? "";
};

test("it says so in DESIGN's words, and nothing when the rule keeps within the limit", () => {
  assert.equal(previewTexts(busy).tooOften, WORDS);
  assert.equal(previewTexts(view()).tooOften, null);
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
