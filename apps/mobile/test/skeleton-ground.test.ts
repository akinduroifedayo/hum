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
  /const background = colors\.canvas;[\s\S]*\{ backgroundColor: background \}/;
// The PM pages' ground: PushedPage paints what useBackground returns.
const sharedGround =
  /export function useBackground\(\): string \{\s*return useShell\(\)\.colors\.canvas;/;
const pushedPage =
  /const background = useBackground\(\);[\s\S]*\{ backgroundColor: background \}/;
// The tabs sit on one ground on both phones (#1345).
const shellGround = /styles\.fill,\s*\{\s*backgroundColor: colors\.canvas,?/;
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
      /<PmCard title=\{pmPageText\.dueTitle\(\)\}>\s*<PmWaiting\b[\s\S]*?function PmWaiting\([\s\S]*?<SkeletonBars\b/,
    chain: [
      [
        "pm-compliance/PmPageParts.tsx",
        /export function PmCard\([\s\S]*?backgroundColor: colors\.surface, borderColor/,
      ],
    ],
    ground: () => ["surface"],
  },
  {
    file: "labour/LabourSettingsScreen.tsx",
    name: "Labour and cost",
    proof: pageGround,
    ground: () => ["canvas"],
  },
  {
    file: "ai/AiSettingsScreen.tsx",
    name: "AI settings",
    proof: pageGround,
    ground: () => ["canvas"],
  },
  {
    file: "ai/AiFeaturesScreen.tsx",
    name: "AI settings for a Manager",
    proof: pageGround,
    ground: () => ["canvas"],
  },
  {
    file: "inbox/NotificationSettingsScreen.tsx",
    name: "Notifications",
    // The file paints canvas twice (menu, then the settings page); the
    // last paint before the skeleton must be canvas.
    proof:
      /backgroundColor: colors\.canvas \}\]\}\s*>(?:(?!backgroundColor:)[\s\S])*<SkeletonBars\b/,
    ground: () => ["canvas"],
  },
  {
    file: "ask/AskHum.tsx",
    name: "Ask Hum",
    proof:
      /backgroundColor: colors\.surface \}\]\}>(?:(?!backgroundColor:)[\s\S])*<SkeletonBars\b/,
    ground: () => ["surface"],
  },
  {
    file: "work-orders/PlannerWeekScreen.tsx",
    name: "Planner's week",
    proof: workOrderPage,
    ground: () => ["canvas"],
  },
  {
    // Its bars hold the place of the baselines, on their panel (#1359).
    file: "work-orders/ScheduleChangesScreen.tsx",
    name: "Schedule changes",
    groundAt: "work-orders/blocks.tsx",
    proof:
      /fill = "surface",[\s\S]*backgroundColor: fill === "focus" \? colors\.focusBg : colors\.surface/,
    chain: [
      [
        "work-orders/ScheduleChangesScreen.tsx",
        /<Panel kind="lead">\s*<SkeletonBars\b/,
      ],
    ],
    ground: () => ["surface"],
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
    file: "meters/MetersGroup.tsx",
    name: "Asset meters",
    groundAt: "shell/PhoneShell.tsx",
    proof: shellGround,
    chain: [
      ["locations/AssetsTab.tsx", /assetMeters/],
      ["shell/PhoneShell.tsx", /<AssetsTab\b/],
    ],
    ground: () => ["canvas"],
  },
  {
    file: "pms/PmTriggerSetup.tsx",
    name: "PM setup meters",
    groundAt: "auth/ui.tsx",
    proof:
      /export function useBackground\(\): string \{\s*return useShell\(\)\.colors\.canvas;/,
    chain: [
      [
        "pms/PmForm.tsx",
        /const background = useBackground\(\);[\s\S]*\{ backgroundColor: background \}[\s\S]*<PmTriggerSetup\b/,
      ],
    ],
    ground: () => ["canvas"],
  },
  {
    file: "approvals/ApprovalScreen.tsx",
    name: "Work order approvals",
    groundAt: "shell/PhoneShell.tsx",
    proof: shellGround,
    chain: [["shell/PhoneShell.tsx", /<ApprovalScreen\b/]],
    ground: () => ["canvas"],
  },
  {
    // The brief's bars sit on the page, before there is a panel (#1524).
    file: "approvals/ApprovalEvidence.tsx",
    name: "Approval brief",
    groundAt: "shell/PhoneShell.tsx",
    proof: shellGround,
    chain: [
      [
        "approvals/ApprovalEvidence.tsx",
        /if \(brief === "awaited"\)\s*return \(\s*<View\b[^>]*>\s*<SkeletonBars\b/,
      ],
      ["approvals/ApprovalScreen.tsx", /<ApprovalBrief\b/],
      ["shell/PhoneShell.tsx", /<ApprovalScreen\b/],
    ],
    ground: () => ["canvas"],
  },
  {
    file: "approvals/ApprovalEvidence.tsx",
    name: "Similar work on an approval",
    groundAt: "work-orders/blocks.tsx",
    proof:
      /fill = "surface",[\s\S]*backgroundColor: fill === "focus" \? colors\.focusBg : colors\.surface/,
    chain: [
      [
        "approvals/ApprovalEvidence.tsx",
        /export function ApprovalSimilar[\s\S]*<Panel style=\{styles\.card\}>[\s\S]*<SkeletonBars\b/,
      ],
    ],
    ground: () => ["surface"],
  },
  {
    file: "agent-proposals/ProposalsList.tsx",
    name: "Agent proposals",
    groundAt: "shell/PhoneShell.tsx",
    proof: shellGround,
    chain: [
      ["inbox/InboxTab.tsx", /<ProposalsList\b/],
      ["shell/PhoneShell.tsx", /<InboxTab\b/],
    ],
    ground: () => ["canvas"],
  },
  {
    file: "agent-proposals/CreatePreview.tsx",
    name: "New work order preview",
    groundAt: "shell/PhoneShell.tsx",
    proof: shellGround,
    chain: [
      ["inbox/InboxTab.tsx", /<CreatePreview\b/],
      ["shell/PhoneShell.tsx", /<InboxTab\b/],
    ],
    ground: () => ["canvas"],
  },
  {
    file: "requests/SimilarRequests.tsx",
    name: "Requests like a staff report",
    proof: workOrderPage,
    ground: () => ["canvas"],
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
    ground: () => ["canvas"],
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
    ground: () => ["canvas"],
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
    // The shared loading rows, in a card: people, types, assets, both documents
    // lists and the notifications.
    file: "asset-types/ui.tsx",
    name: "Loading rows",
    fill: /function SkeletonRows[\s\S]*?const fill = \{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["surface"],
  },
  {
    // Today's first-sync groups, on the PhoneShell page ground.
    file: "work-orders/TodayScreen.tsx",
    name: "Today loading groups",
    fill: /height,\s*backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas"],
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
    // The rows a work order's checklist, route, parts, time and activity
    // draw while they load, on the page (canvas), a panel or a sheet.
    file: "work-orders/step-blocks.tsx",
    name: "Work order loading rows",
    fill: /function StepBones[\s\S]*?const bone = \{ backgroundColor: ([^}]+?) \}/,
    ground: () => ["canvas", "surface"],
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

describe("Work order screens that load with those rows (#1345)", () => {
  for (const file of [
    "audit/ui.tsx",
    "cost/TimeEntries.tsx",
    "parts/PartIssues.tsx",
    "work-orders/ChecklistSection.tsx",
    "work-orders/PartsRequired.tsx",
    "work-orders/RouteRun.tsx",
  ])
    it(file, () => assert.match(read(file), /<StepBones\b/));
});

describe("Skeletons are static (DESIGN.md: never pulse; Ink on #790)", () => {
  it("the Assets first download draws the shared rows, which don't move", () => {
    assert.match(read("locations/AssetsTab.tsx"), /<SkeletonRows flush \/>/);
    const body = read("asset-types/ui.tsx").match(
      /\nexport function SkeletonRows\([\s\S]*?\n}\n/,
    )?.[0];
    assert.ok(body, "SkeletonRows is in asset-types/ui.tsx");
    assert.doesNotMatch(body, /Animated\.|opacity:/);
  });
});
