import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pinnedBarSurface } from "../src/shell/pinned-bar-surface.ts";

const src = new URL("../src/", import.meta.url);

/** Every `.ts` and `.tsx` file under `src/`, relative to it. */
function sources(): string[] {
  return readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path))
    .sort();
}

/** The `[start, end)` spans of each `contentContainerStyle={…}` in a file. */
function contentStyleSpans(code: string): [number, number][] {
  const spans: [number, number][] = [];
  const open = "contentContainerStyle={";
  for (let at = code.indexOf(open); at !== -1; at = code.indexOf(open, at)) {
    let depth = 1;
    let end = at + open.length;
    while (depth > 0 && end < code.length) {
      if (code[end] === "{") depth++;
      else if (code[end] === "}") depth--;
      end++;
    }
    spans.push([at, end]);
    at = end;
  }
  return spans;
}

/**
 * How many times a file pads a view (not a scroll view's content) with the
 * home indicator's inset: the mark of a bar or sheet pinned to the bottom.
 */
function bottomInsetPads(code: string): number {
  const names = [...code.matchAll(/const (\w+) = useBottomInset\(\)/g)].map(
    (m) => m[1],
  );
  if (names.length === 0) return 0;
  const pad = new RegExp(
    `paddingBottom:[^,\\n}]*\\b(${names.join("|")})\\b`,
    "g",
  );
  const spans = contentStyleSpans(code);
  return [...code.matchAll(pad)].filter(
    (m) =>
      !spans.some(
        ([from, to]) => (m.index ?? 0) >= from && (m.index ?? 0) < to,
      ),
  ).length;
}

/**
 * Bottom padding by the inset that isn't a pinned action bar, and why. A new
 * entry needs the same reason: anything pinned under scrolling content that
 * holds a screen's actions is a PinnedActionBar.
 */
const NOT_A_PINNED_BAR: Record<string, { count: number; why: string }> = {
  "shell/PhoneShell.tsx": { count: 1, why: "the Android tab bar" },
  "shell/pinned-bar.tsx": { count: 1, why: "PinnedActionBar itself" },
  "work-orders/WorkOrdersScreen.tsx": {
    count: 1,
    why: "the Change status bottom sheet's own end",
  },
  "work-orders/DraftWeekSheet.tsx": {
    count: 2,
    why: "the Draft week sheet and its placement editor's own ends",
  },
  "work-orders/WeekParts.tsx": {
    count: 2,
    why: "the week confirmation and Android options bottom sheets' own ends",
  },
  "work-orders/HoldSection.tsx": {
    count: 2,
    why: "the Put on hold and Add time bottom sheets' own ends",
  },
  "people/PersonScreen.tsx": {
    count: 1,
    why: "the End access bottom sheet's own end",
  },
  "locations/RowMenu.tsx": { count: 1, why: "the row menu sheet's own end" },
  "labels/ScanScreen.tsx": {
    count: 2,
    why: "camera tools over the live preview, not over scrolling content",
  },
  "flags/FlagsScreen.tsx": {
    count: 1,
    why: "the flag photo camera's controls over the live preview",
  },
  "work-orders/Attachments.tsx": {
    count: 1,
    why: "the work photo camera's controls over the live preview",
  },
  "assets/NameplatePanel.tsx": {
    count: 1,
    why: "the nameplate camera's controls over the live preview",
  },
};

describe("pinned action bar (#382)", () => {
  it("blurs unless Reduced Transparency is on or Android has no target", () => {
    const cases = [
      ["ios", false, true, "blur"],
      ["ios", false, false, "blur"],
      ["ios", true, true, "opaque"],
      ["android", false, true, "blur"],
      ["android", false, false, "opaque"],
      ["android", true, true, "opaque"],
    ] as const;
    for (const [platform, reduceTransparency, hasTarget, want] of cases)
      assert.equal(
        pinnedBarSurface({ platform, reduceTransparency, hasTarget }),
        want,
        `${platform}, reduce transparency ${reduceTransparency}, target ${hasTarget}`,
      );
  });

  it("finds a bar padded by the inset, and not a scroll view's end", () => {
    const bar = `const bottomInset = useBottomInset();
      <View style={[styles.footer, { paddingBottom: bottomInset + spacing.md }]}>`;
    assert.equal(bottomInsetPads(bar), 1);
    const sheet = `const inset = useBottomInset();
      <View style={{ paddingBottom: Math.max(inset, spacing.md) }} />`;
    assert.equal(bottomInsetPads(sheet), 1);
    const scroll = `const bottomInset = useBottomInset();
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottomInset + spacing.lg }]}>`;
    assert.equal(bottomInsetPads(scroll), 0);
  });

  it("draws every bottom action bar with PinnedActionBar", () => {
    const found: Record<string, number> = {};
    for (const path of sources()) {
      const n = bottomInsetPads(readFileSync(new URL(path, src), "utf8"));
      if (n > 0) found[path] = n;
    }
    const allowed = Object.fromEntries(
      Object.entries(NOT_A_PINNED_BAR).map(([path, { count }]) => [
        path,
        count,
      ]),
    );
    assert.deepEqual(
      found,
      allowed,
      "A view pads the home indicator's inset outside a scroll view's content. A bar pinned under scrolling content that holds the screen's actions is a PinnedActionBar inside a PinnedBarScope (src/shell/pinned-bar.tsx, DESIGN.md *Phone pinned action bar*). If it truly isn't one (a sheet's own end, camera tools), add it to NOT_A_PINNED_BAR with why.",
    );
  });

  it("keeps expo-blur in the pinned bar module", () => {
    const users = sources().filter((path) =>
      /from "expo-blur"/.test(readFileSync(new URL(path, src), "utf8")),
    );
    assert.deepEqual(users, ["shell/pinned-bar.tsx"]);
  });
});
