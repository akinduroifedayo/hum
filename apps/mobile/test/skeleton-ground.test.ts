import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import { humTheme, type ThemeKey } from "../../../packages/tokens/src/theme.ts";
import type { Scheme } from "../../../packages/tokens/src/tokens.ts";

type World = { platform: "ios" | "android" };

// iPhone Batch 10 (#661, #730): the first-load skeleton must be seen. In dark
// the bars were drawn in `--bg-tray`, the same #0B0D11 as the page ground, so
// Labour and cost and AI settings showed a blank body while loading.

const src = new URL("../src/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, src), "utf8");

/**
 * The colour SkeletonBars draws its bars in, resolved from the token it names
 * in shell/states.tsx (light or dark, per platform where the code splits).
 */
function barColour(scheme: Scheme, platform: World["platform"]): string {
  const body = read("shell/states.tsx").match(
    /export function SkeletonBars[\s\S]*?\n}\n/,
  )?.[0];
  assert.ok(body, "SkeletonBars is in shell/states.tsx");
  const fill = body.match(/backgroundColor:\s*([^,}\n]+)/)?.[1]?.trim();
  assert.ok(fill, "SkeletonBars sets the bar's backgroundColor");
  const colors = humTheme[scheme];
  const value = new Function(
    "colors",
    "scheme",
    "platform",
    `return (${fill});`,
  )(colors, scheme, platform);
  assert.equal(typeof value, "string", `bar fill ${fill} resolves`);
  return value as string;
}

/**
 * Every screen that draws SkeletonBars, with the ground the bars sit on in
 * each scheme and platform, and the source line that sets that ground.
 */
const screens: {
  file: string;
  name: string;
  proof: RegExp;
  ground: (scheme: Scheme, platform: World["platform"]) => ThemeKey[];
}[] = [
  {
    file: "labour/LabourSettingsScreen.tsx",
    name: "Labour and cost",
    proof:
      /ios \|\| scheme === "dark" \? colors\.canvas : colors\.surfaceElevated/,
    ground: (s, p) =>
      p === "ios" || s === "dark" ? ["canvas"] : ["surfaceElevated"],
  },
  {
    file: "ai/AiSettingsScreen.tsx",
    name: "AI settings",
    proof:
      /ios \|\| scheme === "dark" \? colors\.canvas : colors\.surfaceElevated/,
    ground: (s, p) =>
      p === "ios" || s === "dark" ? ["canvas"] : ["surfaceElevated"],
  },
  {
    file: "inbox/NotificationSettingsScreen.tsx",
    name: "Notifications",
    proof: /backgroundColor: colors\.canvas/,
    ground: () => ["canvas"],
  },
  {
    file: "documents/DocumentsEntry.tsx",
    name: "Documents",
    proof: /backgroundColor: colors\.canvas/,
    ground: () => ["canvas"],
  },
  {
    file: "documents/WorkOrderDocuments.tsx",
    name: "Work order documents",
    proof: /backgroundColor: colors\.canvas/,
    ground: () => ["canvas"],
  },
  // Cost and Time entries draw inside the work order and asset pages, on the
  // page ground or on a sheet: both must show the bars.
  {
    file: "cost/CostReadout.tsx",
    name: "Cost",
    proof: /<SkeletonBars/,
    ground: () => ["canvas", "surface"],
  },
  {
    file: "cost/TimeEntries.tsx",
    name: "Time entries",
    proof: /<SkeletonBars/,
    ground: () => ["canvas", "surface"],
  },
];

function sources(dir: URL, at = ""): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const rel = at ? join(at, entry) : entry;
    const url = new URL(
      `${entry}${statSync(new URL(entry, dir)).isDirectory() ? "/" : ""}`,
      dir,
    );
    return statSync(url).isDirectory()
      ? sources(url, rel)
      : rel.endsWith(".tsx")
        ? [rel]
        : [];
  });
}

describe("Skeleton bars show against the ground (#661, #730)", () => {
  it("lists every screen that draws SkeletonBars", () => {
    const users = sources(src)
      .filter((f) => f !== "shell/states.tsx")
      .filter((f) => /<SkeletonBars\b/.test(read(f)))
      .sort();
    assert.deepEqual(users, screens.map((s) => s.file).sort());
  });

  for (const screen of screens) {
    it(`${screen.name}: the ground in the test is the one the screen draws`, () => {
      assert.match(read(screen.file), screen.proof);
    });

    for (const scheme of ["light", "dark"] as const)
      for (const platform of ["ios", "android"] as const)
        it(`${screen.name} (${platform}, ${scheme}): bars stand out from the ground`, () => {
          const bar = barColour(scheme, platform);
          const colors = humTheme[scheme];
          for (const key of screen.ground(scheme, platform)) {
            const ground = colors[key];
            const ratio = contrastRatio(bar, ground);
            assert.notEqual(bar.toLowerCase(), ground.toLowerCase());
            // Ink's bar on #661: at least 1.10:1, unrounded.
            assert.ok(
              ratio >= 1.1,
              `${screen.name}: bars ${bar} on ${key} ${ground} are ${ratio.toFixed(3)}:1`,
            );
          }
        });
  }
});
