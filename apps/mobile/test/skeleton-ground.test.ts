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
 * each scheme and platform. `proof` is the line that sets that ground, in
 * `groundAt` (the page that draws it; the host itself when unset). `chain`
 * shows how a section host reaches that page.
 */
// Declaration, then the paint that uses it: changing either goes red.
const pageGround =
  /const background =\s*ios \|\| scheme === "dark" \? colors\.canvas : colors\.surfaceElevated;[\s\S]*\{ backgroundColor: background \}/;
// The PM pages' ground: PushedPage paints what useBackground returns.
const sharedGround =
  /export function useBackground[\s\S]*?if \(scheme === "dark" \|\| platform === "ios"\) return colors\.canvas;\s*return colors\.surfaceElevated;/;
const pushedPage =
  /const background = useBackground\(\);[\s\S]*\{ backgroundColor: background \}/;
const androidLightElevated = (s: Scheme, p: World["platform"]): ThemeKey[] =>
  p === "ios" || s === "dark" ? ["canvas"] : ["surfaceElevated"];
const workOrderPage = /styles\.fill, \{ backgroundColor: colors\.canvas \}/;

const screens: {
  file: string;
  name: string;
  groundAt?: string;
  proof: RegExp;
  chain?: [file: string, uses: RegExp][];
  ground: (scheme: Scheme, platform: World["platform"]) => ThemeKey[];
}[] = [
  {
    // The first bars of the PM compliance report sit on its card (#523).
    file: "pm-compliance/PmComplianceScreens.tsx",
    name: "PM compliance",
    proof:
      /function ReportSkeleton\(\)[\s\S]*?backgroundColor: colors\.surface,[\s\S]*?<SkeletonBars\b/,
    ground: () => ["surface"],
  },
  {
    file: "labour/LabourSettingsScreen.tsx",
    name: "Labour and cost",
    proof: pageGround,
    ground: androidLightElevated,
  },
  {
    file: "ai/AiSettingsScreen.tsx",
    name: "AI settings",
    proof: pageGround,
    ground: androidLightElevated,
  },
  {
    file: "ai/AiFeaturesScreen.tsx",
    name: "AI settings for a Manager",
    proof: pageGround,
    ground: androidLightElevated,
  },
  {
    file: "inbox/NotificationSettingsScreen.tsx",
    name: "Notifications",
    // The file paints canvas twice (menu, then the settings page); the
    // last paint before the skeleton must be canvas.
    proof:
      /backgroundColor: colors\.canvas \}\]\}>(?:(?!backgroundColor:)[\s\S])*<SkeletonBars\b/,
    ground: () => ["canvas"],
  },
  {
    file: "ask/AskHum.tsx",
    name: "Ask Hum",
    proof:
      /backgroundColor: colors\.canvas \}\]\}>(?:(?!backgroundColor:)[\s\S])*<SkeletonBars\b/,
    ground: () => ["canvas"],
  },
  {
    file: "work-orders/PlannerWeekScreen.tsx",
    name: "Planner's week",
    proof: workOrderPage,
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
  {
    file: "cost/TimeEntries.tsx",
    name: "Time entries",
    groundAt: "work-orders/WorkOrdersScreen.tsx",
    proof: workOrderPage,
    chain: [["work-orders/WorkOrdersScreen.tsx", /<TimeEntries\b/]],
    ground: () => ["canvas"],
  },
  {
    file: "meters/MetersGroup.tsx",
    name: "Asset meters",
    groundAt: "shell/PhoneShell.tsx",
    proof:
      /const pageColor = ios \|\| dark \? colors\.canvas : colors\.surfaceElevated;[\s\S]*backgroundColor: pageColor/,
    chain: [
      ["locations/AssetsTab.tsx", /assetMeters/],
      ["shell/PhoneShell.tsx", /<AssetsTab\b/],
    ],
    ground: androidLightElevated,
  },
  {
    file: "pms/PmTriggerSetup.tsx",
    name: "PM setup meters",
    groundAt: "auth/ui.tsx",
    proof:
      /function useBackground\(\): string \{[\s\S]*if \(scheme === "dark" \|\| platform === "ios"\) return colors\.canvas;\s*return colors\.surfaceElevated;/,
    chain: [
      [
        "pms/PmForm.tsx",
        /const background = useBackground\(\);[\s\S]*\{ backgroundColor: background \}[\s\S]*<PmTriggerSetup\b/,
      ],
    ],
    ground: androidLightElevated,
  },
  {
    file: "agent-proposals/ProposalsList.tsx",
    name: "Agent proposals",
    groundAt: "shell/PhoneShell.tsx",
    proof:
      /const pageColor = ios \|\| dark \? colors\.canvas : colors\.surfaceElevated;[\s\S]*backgroundColor: pageColor/,
    chain: [
      ["inbox/InboxTab.tsx", /<ProposalsList\b/],
      ["shell/PhoneShell.tsx", /<InboxTab\b/],
    ],
    ground: androidLightElevated,
  },
  {
    file: "agent-proposals/CreatePreview.tsx",
    name: "New work order preview",
    groundAt: "shell/PhoneShell.tsx",
    proof:
      /const pageColor = ios \|\| dark \? colors\.canvas : colors\.surfaceElevated;[\s\S]*backgroundColor: pageColor/,
    chain: [
      ["inbox/InboxTab.tsx", /<CreatePreview\b/],
      ["shell/PhoneShell.tsx", /<InboxTab\b/],
    ],
    ground: androidLightElevated,
  },
  {
    file: "pms/drafts/DraftWithHum.tsx",
    name: "Draft with Hum documents",
    groundAt: "auth/ui.tsx",
    proof: sharedGround,
    chain: [
      ["pms/drafts/DraftWithHum.tsx", /<PushedPage\b/],
      ["pms/PmPages.tsx", pushedPage],
    ],
    ground: androidLightElevated,
  },
  {
    file: "pms/drafts/DraftReview.tsx",
    name: "PM draft source document",
    groundAt: "auth/ui.tsx",
    proof: sharedGround,
    chain: [
      ["pms/drafts/DraftReview.tsx", /<PushedPage\b/],
      ["pms/PmPages.tsx", pushedPage],
    ],
    ground: androidLightElevated,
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
    assert.deepEqual(users, [...new Set(screens.map((s) => s.file))].sort());
  });

  for (const screen of screens) {
    it(`${screen.name}: the ground in the test is the one the screen draws`, () => {
      assert.match(read(screen.groundAt ?? screen.file), screen.proof);
      for (const [file, uses] of screen.chain ?? [])
        assert.match(read(file), uses, `${screen.name}: ${file}`);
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

/**
 * Skeletons drawn by hand instead of SkeletonBars (Compass on #790). `fill`
 * captures the colour expression each one paints; `ground` lists every
 * surface it can sit on (the page, and any card in it). Translucent fills are
 * composited over the ground before the ratio is taken.
 */
const handDrawn: {
  file: string;
  name: string;
  fill: RegExp;
  ground: (scheme: Scheme, platform: World["platform"]) => ThemeKey[];
}[] = [
  {
    // Inside the documents page, painted canvas (DocumentsEntry.tsx:602).
    file: "documents/DocumentsEntry.tsx",
    name: "Record documents loading blocks",
    fill: /styles\.skeleton,\s*\{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas"],
  },
  {
    // Inside the work order documents modal, painted canvas (line 308).
    file: "documents/WorkOrderDocuments.tsx",
    name: "Work order documents loading blocks",
    fill: /styles\.skeleton,\s*\{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas"],
  },
  {
    // Today's first-sync groups, on the PhoneShell page ground.
    file: "work-orders/TodayScreen.tsx",
    name: "Today loading groups",
    fill: /height,\s*backgroundColor: ([^,]+),\s*borderColor/,
    ground: androidLightElevated,
  },
  {
    // Assets first download, on the PhoneShell page ground. Static (Ink, #790).
    file: "locations/AssetsTab.tsx",
    name: "Assets first-download rows",
    fill: /First download:[\s\S]*?const fill = ([^;]+);/,
    ground: androidLightElevated,
  },
  {
    // A comment photo still downloading: a placeholder tile in the thread,
    // on the work order page (canvas) or a sheet.
    file: "comments/Thread.tsx",
    name: "Pending comment photo tile",
    fill: /styles\.photo,\s*\{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas", "surface"],
  },
  {
    // Inbox feed, on the PhoneShell page ground.
    file: "inbox/NotificationFeed.tsx",
    name: "Notification feed skeleton",
    fill: /function FeedSkeleton[\s\S]*?const fill = ([^;]+);/,
    ground: androidLightElevated,
  },
  {
    // Checklist section on the work order page (canvas) or a card (sheet).
    file: "work-orders/ChecklistSection.tsx",
    name: "Checklist loading rows",
    fill: /styles\.skeleton, \{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas", "surface"],
  },
  {
    // One checkpoint of a route, on its own canvas page (#522).
    file: "work-orders/RouteRun.tsx",
    name: "Checkpoint loading blocks",
    fill: /styles\.skeleton,\s*\{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas"],
  },
  {
    // AI drafting lines sit in the elevated AI card (CloseOutSheet.tsx:2158).
    file: "work-orders/CloseOutSheet.tsx",
    name: "Close-out AI drafting lines",
    fill: /styles\.aiSkeleton, \{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["surfaceElevated"],
  },
  {
    // The cost strip's skeleton bars sit in its inset group (StripGroup),
    // painted colors.surface.
    file: "cost/CostReadout.tsx",
    name: "Cost strip loading cells",
    fill: /styles\.skeletonBar,\s*\{ width, backgroundColor: ([^}]+?) \}/,
    ground: () => ["surface"],
  },
  {
    // P6 field skeletons sit in their own box painted colors.surface.
    file: "work-orders/CloseOutSheet.tsx",
    name: "Close-out field skeletons",
    fill: /function Skeleton\(\)[\s\S]*?styles\.bar,\s*\{ width: [^,]+, backgroundColor: ([^}]+?) \}/,
    ground: () => ["surface"],
  },
];

describe("Hand-drawn skeletons show against their ground (#661, #790)", () => {
  for (const site of handDrawn)
    for (const scheme of ["light", "dark"] as const)
      for (const platform of ["ios", "android"] as const)
        it(`${site.name} (${platform}, ${scheme})`, () => {
          const expr = read(site.file).match(site.fill)?.[1];
          assert.ok(expr, `${site.name}: fill found in ${site.file}`);
          const colors = humTheme[scheme];
          const fill = new Function("colors", "scheme", `return (${expr});`)(
            colors,
            scheme,
          ) as string;
          assert.equal(typeof fill, "string", `${expr} resolves`);
          for (const key of site.ground(scheme, platform)) {
            const ratio = contrastRatio(fill, colors[key]);
            assert.ok(
              ratio >= 1.1,
              `${site.name}: ${expr} on ${key} is ${ratio}:1`,
            );
          }
        });
});

describe("Skeletons are static (DESIGN.md: never pulse; Ink on #790)", () => {
  it("the Assets first-download skeleton has no animated opacity", () => {
    const body = read("locations/AssetsTab.tsx").match(
      /First download:[\s\S]*?\nfunction Skeleton\(\)[\s\S]*?\n}\n/,
    )?.[0];
    assert.ok(body, "Skeleton is in locations/AssetsTab.tsx");
    assert.doesNotMatch(body, /Animated\.|opacity:/);
  });
});
