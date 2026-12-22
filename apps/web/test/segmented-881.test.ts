import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { onChoice } from "../src/segments.ts";

// #881 (P3, "Keep Hum's"): every segmented control on a shipped screen is the
// copied SegmentedControl part. The old `.hum-segmented` markup and CSS are
// gone, and no screen rule is left that restyles a part.

const src = fileURLToPath(new URL("../src", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ["ui", "ui-proof"].includes(entry.name) && dir === src
        ? []
        : walk(path);
    return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
  });
}

const files = walk(src).map((path) => ({
  name: relative(src, path),
  text: readFileSync(path, "utf8"),
}));

const SCREENS = [
  "work-orders/WorkOrdersPage.tsx",
  "planner/PlannerWeekPage.tsx",
  "work-orders/WorkOrderDialogs.tsx",
  "work-orders/TimeCategoryControl.tsx",
  "schedule/CrewsShiftsPage.tsx",
  "auth/FirstRunSheet.tsx",
  "asset-types/TypeRail.tsx",
  "notifications/NotificationList.tsx",
  "shell/Tray.tsx",
  "asset-types/AssetTypesPage.tsx",
  "people/PeoplePage.tsx",
  "labels/PrintLabels.tsx",
  "locations/AssetActivity.tsx",
  "cost/AssetCostSection.tsx",
  "close-out/CloseOutSettingsPage.tsx",
  "TokensSample.tsx",
  "meters/MeterDialogs.tsx",
  "meters/MeterScreens.tsx",
  "requests/TriagePage.tsx",
  "conflicts/ConflictInboxPage.tsx",
  "reports/ReportViews.tsx",
  "reports/BacklogReport.tsx",
  "reports/PmComplianceControls.tsx",
  "reports/overview/OverviewInspector.tsx",
  "reports/overview/ReportsOverview.tsx",
];

describe("segmented controls are the copied part (#881)", () => {
  it("leaves no .hum-segmented markup or CSS outside the parts", () => {
    const left = files
      .filter(({ text }) => text.includes("hum-segmented"))
      .map(({ name }) => name);
    assert.deepEqual(left, []);
  });

  it("renders each segmented screen through SegmentedControl", () => {
    for (const screen of SCREENS) {
      const file = files.find(({ name }) => name === screen);
      assert.ok(file, screen);
      assert.match(file.text, /from "@\/segmented-control\.tsx"/, screen);
      assert.match(file.text, /<SegmentedControl\b/, screen);
    }
  });

  it("leaves no screen rule restyling a segment", () => {
    // Screen CSS is not in a cascade layer, so a rule that sets a segment's
    // type, colour, fill or padding beats the part. Layout is still fine.
    const classes =
      /\.(?:rail-tabs|wo-views|triage-board|asset-view-switch|lst-segments|notif-filters|people-tabs|at-filter|auth-units|wo-priority-pick|wo-time-segments|cos-types|asset-cost-periods|meter-tabs|meter-segments|inbox-segment|inbox-segments|pw-backlog-tabs)\b/;
    const look =
      /(?:^|[;\s])(?:font(?:-size|-weight|-family)?|color|background|border(?:-color)?|padding(?:-[a-z]+)?|line-height|transition(?:-property)?)\s*:/;
    const found = files
      .filter(({ name }) => name.endsWith(".css"))
      .flatMap(({ name, text }) =>
        [
          ...text
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .matchAll(/([^{}]+)\{([^{}]*)\}/g),
        ]
          .filter(
            ([, selector = "", body = ""]) =>
              classes.test(selector) &&
              !/wo-view-count/.test(selector) &&
              (look.test(body) || /\blabel\b|aria-pressed/.test(selector)),
          )
          .map(([, selector = ""]) => `${name}: ${selector.trim()}`),
      );
    assert.deepEqual(found, []);
  });
});

describe("onChoice", () => {
  it("passes the chosen key on", () => {
    const seen: string[] = [];
    onChoice<"a" | "b">((key) => seen.push(key))(new Set(["b"]));
    assert.deepEqual(seen, ["b"]);
  });

  it("ignores an emptied selection", () => {
    const seen: string[] = [];
    onChoice((key) => seen.push(key))(new Set());
    assert.deepEqual(seen, []);
  });
});

describe("screen CSS leaves the parts' type alone (#881)", () => {
  it("keeps element-level button resets out of the unlayered cascade", () => {
    // An unlayered bare `button { font: inherit }` (no class of its own) beats the parts' Tailwind
    // utilities (they sit in a layer), so segments lost Geist 600 and
    // tabular figures. Element resets go in `@layer base`.
    const unlayered = files
      .filter(({ name }) => name.endsWith(".css"))
      .flatMap(({ name, text }) => {
        const outside = text
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/@layer base \{(?:[^{}]|\{[^{}]*\})*\}/g, "");
        return [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
          .filter(
            ([, selector = "", body = ""]) =>
              selector.replace(/:where\([^)]*\)/g, "").trim() === "button" &&
              /font:/.test(body),
          )
          .map(() => name);
      });
    assert.deepEqual(unlayered, []);
  });
});
