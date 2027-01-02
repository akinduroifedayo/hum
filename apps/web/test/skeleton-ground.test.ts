import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import {
  type ColorTokenName,
  resolveColor,
  type Scheme,
} from "../../../packages/tokens/src/tokens.ts";

// #796 (#661 follow-up): web skeletons were drawn in --bg-tray, which is the
// page ground in dark (1.00:1) and ~1.00:1 on the light ground. Every
// placeholder fill reads --bg-skeleton, and every ground it sits on must keep
// at least 1.10:1 against it, unrounded, in both themes. The current DESIGN.md
// palette also supports skeletons on dark --bg-elevated.

const src = new URL("../src/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, src), "utf8");

const schemes: Scheme[] = ["light", "dark"];

function listFiles(dir: URL, ext: string, at = ""): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const rel = at ? join(at, entry) : entry;
    const isDir = statSync(new URL(entry, dir)).isDirectory();
    const url = new URL(`${entry}${isDir ? "/" : ""}`, dir);
    return isDir ? listFiles(url, ext, rel) : rel.endsWith(ext) ? [rel] : [];
  });
}

type Rule = { selectors: string[]; body: string };

function rulesOf(css: string): Rule[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules.push({
      selectors: (m[1] ?? "")
        .split(",")
        .map((s) => s.trim().replace(/\s+/g, " ")),
      body: m[2] ?? "",
    });
  }
  return rules;
}

const fillOf = (body: string) =>
  body.match(/(?:^|[;\s])background(?:-color)?:\s*([^;]+?)\s*(?:;|$)/)?.[1];

/** The token a placeholder rule paints, read from the CSS rule itself. */
function fillToken(file: string, selector: string): ColorTokenName {
  const rule = rulesOf(read(file)).find(
    (r) => r.selectors.includes(selector) && fillOf(r.body),
  );
  assert.ok(rule, `${file}: a rule for ${selector} sets a background`);
  const token = fillOf(rule.body)?.match(/^var\(--([a-z0-9-]+)\)$/)?.[1];
  assert.ok(token, `${file}: ${selector} paints a single var(--token)`);
  return token as ColorTokenName;
}

type FillRef = { css: string; selector: string; scheme?: Scheme };
const HUM: FillRef = { css: "states.css", selector: ".hum-skeleton" };
const fill = (css: string, selector: string, scheme?: Scheme): FillRef => ({
  css,
  selector,
  scheme,
});

type Ground = ColorTokenName;
type Host = {
  name: string;
  fills?: FillRef[];
  /** Each proof is a source file and the pattern that must match in it. */
  proofs: [file: string, pattern: RegExp][];
  grounds: Ground[] | ((scheme: Scheme) => Ground[]);
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A 4px --bg-sheet halo under a placeholder, on both dark paths only. */
const HALOED = [
  ["flags.css", ".flg-entry.is-selected .flg-count.is-skeleton"],
  [
    "comments/comments.css",
    ".comment-row.is-landed .comment-photo-placeholder",
  ],
] as const;
const HALO = "box-shadow:\\s*0 0 0 var\\(--space-unit\\) var\\(--bg-sheet\\)";
function darkHalo(file: string, selector: string): [string, RegExp][] {
  const sel = escapeRe(selector).replace(/ /g, "\\s+");
  return [
    [
      file,
      new RegExp(`\\[data-theme="dark"\\]\\s+${sel}[^{]*\\{[^}]*?${HALO}`),
    ],
    [
      file,
      new RegExp(
        `@media \\(prefers-color-scheme: dark\\) \\{\\s*:root:not\\(\\[data-theme="light"\\]\\)\\s+${sel}[^{]*\\{[^}]*?${HALO}`,
      ),
    ],
  ];
}

const paint = (selector: string, token: string): [string, RegExp] => [
  "shell.css",
  new RegExp(
    `${selector.replace(/\./g, "\\.")}\\s*\\{[^}]*?background:\\s*var\\(--${token}\\)`,
  ),
];
const SHEET_PAINT = paint(".shell-sheet", "bg-sheet");
const TRAY_PAINT = paint(".shell-tray", "bg-tray");
const RAIL_PAINT = paint(".shell-rail", "bg-sheet");
const COMPACT_RAIL_PAINT = paint(".is-compact .shell-rail", "bg-tray");

const sheet = (name: string, tsx: [string, RegExp]): Host => ({
  name,
  proofs: [SHEET_PAINT, tsx],
  grounds: ["bg-sheet"],
});
/** The white panel of a settings page (#1361), with its first load in it. */
const settingsPanel = (name: string, file: string): Host =>
  own(
    name,
    [
      cssPaint("primitives.css", ".form-panel", "bg-sheet"),
      [file, /className="[^"]*\bsettings-page\b/],
      [file, /className="form-panel/],
    ],
    ["bg-sheet"],
  );
const tray = (name: string, tsx: [string, RegExp]): Host => ({
  name,
  proofs: [TRAY_PAINT, tsx],
  grounds: ["bg-tray"],
});
const rails = (name: string, tsx: [string, RegExp]): Host => ({
  name,
  proofs: [RAIL_PAINT, COMPACT_RAIL_PAINT, tsx],
  grounds: ["bg-sheet", "bg-tray"],
});
const own = (
  name: string,
  proofs: [string, RegExp][],
  grounds: Host["grounds"],
  fills?: FillRef[],
): Host => ({ name, proofs, grounds, fills });

const cssPaint = (
  css: string,
  selector: string,
  token: string,
): [string, RegExp] => [
  css,
  new RegExp(
    `${escapeRe(selector)}\\s*\\{[^}]*?background:\\s*var\\(--${token}\\)`,
  ),
];

/** A page on the grey ground (#1352), whose selector heads a grouped rule. */
const pageGround = (css: string, selector: string): [string, RegExp] => [
  css,
  new RegExp(
    `(?:^|\\n)${escapeRe(selector)}(?:,[^{}]*)?\\s*\\{\\s*background:\\s*var\\(--bg-ground\\)`,
  ),
];

const RECORD_PAGE_PAINT = cssPaint(
  "work-orders.css",
  ".shell-sheet.wo-record-sheet",
  "bg-ground",
);
const RECORD_PANEL_PAINT = cssPaint(
  "work-orders.css",
  ":where(.wo-job)\n  :is(.wo-record-left, .wo-job-main)\n  > :is(section, .wo-cancelled)",
  "bg-sheet",
);
/** A panel on the record page's ground. */
const recordPanel = (name: string): Host =>
  own(name, [RECORD_PAGE_PAINT, RECORD_PANEL_PAINT], ["bg-sheet"]);
/** Details and activity: on the ground beside the panels. */
const recordPage = (name: string): Host =>
  own(name, [RECORD_PAGE_PAINT], ["bg-ground"]);
/** The week's panels on its ground (#1359): the grid and a narrow day's crews. */
const WEEK_PANEL_PAINT: [string, RegExp] = [
  "planner-week.css",
  /\n\.pw-grid-wrap,\n\.pw-agenda-crew \{[^}]*?background:\s*var\(--bg-sheet\)/,
];
const ASSET_RECORD_PAINT = cssPaint(
  "assets.css",
  ".shell-sheet.asset-record-sheet",
  "bg-ground",
);
/** The white panels an asset's parts and side column sit in (#1354). */
const ASSET_PANEL_PAINT: [string, RegExp] = [
  "asset-record.css",
  /\.asset-pane > \.asset-section,\s*\.asset-pane > \.doc-section,[^{}]*\.wo-record-right > \.asset-section,[^{}]*\.side-panel\s*\)\s*\{[^}]*?background:\s*var\(--bg-sheet\)/,
];
const assetRecordPage = (name: string): Host =>
  own(name, [ASSET_PANEL_PAINT], ["bg-sheet"]);

const WASHED_PAINT = [
  "shell.css",
  /\.shell-sheet\.is-washed,\s*\.is-washed \.wash-ground\s*\{[^}]*background:\s*var\(--bg-ground\)/,
] satisfies Host["proofs"][number];
const HOME_FRAME = [
  "home/HomePage.tsx",
  /className="shell-sheet is-washed home-sheet"/,
] satisfies Host["proofs"][number];
const HOME_CARD = [
  "home/HomeParts.tsx",
  /className="home-card"\s+data-span=\{span\}\s+data-lifted=\{lifted \|\| undefined\}/,
] satisfies Host["proofs"][number];
const homeCard = (name: string, ...proofs: Host["proofs"]) =>
  own(
    name,
    [HOME_CARD, cssPaint("home/home.css", ".home-card", "bg-sheet"), ...proofs],
    ["bg-sheet"],
  );
const homeGround = (name: string, ...proofs: Host["proofs"]) =>
  own(name, [WASHED_PAINT, HOME_FRAME, ...proofs], ["bg-ground"]);

const purchasePanel = (name: string, file: string) =>
  own(
    name,
    [
      [file, /"purchase-panel purchase-loading">\s*<SkeletonLines/],
      [
        "purchases.css",
        /\n\.purchase-panel,[^{]*\{[^}]*background: var\(--bg-sheet\)/,
      ],
    ],
    ["bg-sheet"],
  );

/**
 * Every web file that draws a placeholder, with each host it sits on and the
 * ground token that host paints (`proofs` are the lines that paint it, so a
 * changed ground goes red).
 */
const hosts: Record<string, Host[]> = {
  "LivePurchaseAllocations.tsx": [
    purchasePanel("Offers for a split order", "LivePurchaseAllocations.tsx"),
  ],
  "PurchaseApprovalSettingsPage.tsx": [
    settingsPanel("Purchasing", "PurchaseApprovalSettingsPage.tsx"),
  ],
  "PurchaseOrderPage.tsx": [
    own(
      "The activity beside a purchase order",
      [
        [
          "PurchaseOrderPage.tsx",
          /className="purchase-activity"[\s\S]*?<h2>\{w\.activity\}<\/h2>\s*\{read\.loading && \(\s*<div aria-hidden="true">\s*<SkeletonLines/,
        ],
        [
          "purchases.css",
          /\n\.purchase-activity \{[^}]*background: var\(--bg-sheet\)/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "PurchaseRecordParts.tsx": [
    purchasePanel("A purchase order", "PurchaseRecordParts.tsx"),
  ],
  "ai/AiAcceptance.tsx": [
    sheet("AI settings, a Manager's Features list", [
      "ai/AiSettingsPage.tsx",
      /shell-sheet sites-sheet ai-sheet/,
    ]),
  ],
  "ai/AiSettingsPage.tsx": [
    settingsPanel("AI settings", "ai/AiSettingsPage.tsx"),
  ],
  "asset-types/AssetTypesPage.tsx": [
    tray("Asset types tray", [
      "asset-types/AssetTypesPage.tsx",
      /shell-tray at-tray/,
    ]),
    sheet("Asset type sheet", [
      "asset-types/AssetTypesPage.tsx",
      /shell-sheet at-sheet/,
    ]),
  ],
  "asset-types/DefaultPms.tsx": [
    sheet("Default PMs on the asset type sheet", [
      "asset-types/AssetTypesPage.tsx",
      /shell-sheet at-sheet/,
    ]),
  ],
  "asset-types/TypeRail.tsx": [
    rails("Type rail", [
      "asset-types/TypeRail.tsx",
      /shell-rail|at-rail-inner/,
    ]),
  ],
  "audit/AuditTrailPage.tsx": [
    sheet("Audit trail", [
      "audit/AuditTrailPage.tsx",
      /shell-sheet audit-sheet/,
    ]),
  ],
  "audit/RecordActivity.tsx": [
    rails("Record activity", ["audit/RecordActivity.tsx", /RecordActivity/]),
    recordPage("Record activity in the record page's right column"),
    assetRecordPage("Record activity on the asset's record page"),
  ],
  "automation-rules/AutomationRulesPage.tsx": [
    settingsPanel(
      "Automation rules",
      "automation-rules/AutomationRulesPage.tsx",
    ),
  ],
  "automation-rules/RuleDid.tsx": [
    own(
      "What a rule did",
      [
        cssPaint("asset-types.css", ".at-dialog", "bg-sheet"),
        ["asset-types/TypeDialogs.tsx", /`at-dialog is-/],
        ["automation-rules/RuleDid.tsx", /<Modal\s+width=\{560\}/],
      ],
      ["bg-sheet"],
    ),
  ],
  "close-out/CloseOutSettingsPage.tsx": [
    settingsPanel("Close-out settings", "close-out/CloseOutSettingsPage.tsx"),
  ],
  "comments/Thread.tsx": [
    {
      name: "Comment thread (sheet, tray or record page)",
      fills: [
        HUM,
        fill("comments/comments.css", ".comment-skeleton .comment-avatar"),
        fill("comments/comments.css", ".comment-photo-placeholder"),
      ],
      proofs: [SHEET_PAINT, TRAY_PAINT, RECORD_PAGE_PAINT],
      grounds: ["bg-sheet", "bg-tray", "bg-ground"],
    },
    {
      name: "Photo placeholder on a landed mention (elevated in dark)",
      fills: [fill("comments/comments.css", ".comment-photo-placeholder")],
      proofs: [
        [
          "request-view.css",
          /\[data-theme="dark"\] \{\s*--rv-landed-bg: var\(--bg-elevated\)/,
        ],
        ...darkHalo(
          "comments/comments.css",
          ".comment-row.is-landed .comment-photo-placeholder",
        ),
      ],
      grounds: ["bg-sheet"],
    },
  ],
  "conflicts/ConflictInboxPage.tsx": [
    {
      name: "Inbox rows on the tray",
      fills: [fill("conflicts.css", ".inbox-row.is-skeleton")],
      proofs: [
        TRAY_PAINT,
        ["conflicts/ConflictInboxPage.tsx", /shell-tray inbox-tray-plane/],
      ],
      grounds: ["bg-tray"],
    },
    {
      name: "Inbox sheet",
      fills: [
        fill("conflicts.css", ".inbox-skel"),
        fill("conflicts.css", ".inbox-card.is-skeleton"),
      ],
      proofs: [
        SHEET_PAINT,
        ["conflicts/ConflictInboxPage.tsx", /shell-sheet inbox-sheet/],
      ],
      grounds: ["bg-sheet"],
    },
  ],
  "conflicts/AgentProposalsInbox.tsx": [
    {
      name: "Agent proposal rows on the tray",
      fills: [fill("conflicts.css", ".inbox-row.is-skeleton")],
      proofs: [
        TRAY_PAINT,
        ["conflicts/AgentProposalsInbox.tsx", /shell-tray inbox-tray-plane/],
      ],
      grounds: ["bg-tray"],
    },
    {
      name: "Agent proposal sheet",
      fills: [
        fill("conflicts.css", ".inbox-skel"),
        fill("agent-proposals.css", ".ap-block.is-skeleton"),
      ],
      proofs: [
        SHEET_PAINT,
        ["conflicts/AgentProposalsInbox.tsx", /shell-sheet inbox-sheet/],
      ],
      grounds: ["bg-sheet"],
    },
  ],
  "conflicts/ApprovalPastWork.tsx": [
    own(
      "Brief and Similar past fixes on an approval",
      [
        ["approvals.css", /\.apv-panel \{[^}]*background: var\(--bg-sheet\)/],
        ["conflicts/ApprovalPastWork.tsx", /apv-panel apv-brief/],
      ],
      ["bg-sheet"],
    ),
  ],
  "conflicts/ApprovalsInbox.tsx": [
    {
      name: "Approval sheet",
      fills: [fill("conflicts.css", ".inbox-skel")],
      proofs: [
        SHEET_PAINT,
        ["conflicts/ApprovalsInbox.tsx", /shell-sheet inbox-sheet/],
      ],
      grounds: ["bg-sheet"],
    },
  ],
  "cost/CostLedger.tsx": [
    sheet("Cost ledger", ["cost/CostLedger.tsx", /CostLedgerSkeleton/]),
    recordPanel("Cost ledger on the record page"),
    assetRecordPage("Cost ledger on the asset's record page"),
  ],
  "cost/CostReadout.tsx": [
    own(
      "Cost strip",
      [
        SHEET_PAINT,
        ["cost.css", /\.cost-tile\s*\{[^}]*?background:\s*none/],
        ["cost/CostReadout.tsx", /className="cost-readout"/],
      ],
      ["bg-sheet", "bg-ground"],
    ),
  ],
  "delivery-log/DeliveryLogPage.tsx": [
    own(
      "Delivery log",
      [
        pageGround("delivery-log.css", ".dlog-page"),
        ["delivery-log/DeliveryLogPage.tsx", /dlog-page/],
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "documents/DocumentDialog.tsx": [
    own(
      "Document reading area",
      [
        ["documents/DocumentDialog.tsx", /className="doc-viewer-lane"/],
        cssPaint("documents.css", ".doc-viewer-lane", "bg-ground"),
      ],
      ["bg-ground"],
      [fill("documents.css", ".doc-viewer-skeleton")],
    ),
  ],
  "documents/DocumentsSection.tsx": [
    own(
      "Documents rows",
      [cssPaint("documents.css", ".doc-dialog", "bg-sheet"), SHEET_PAINT],
      ["bg-sheet"],
      [
        fill("documents.css", ".doc-bar"),
        fill("documents.css", ".doc-row--skeleton .doc-icon"),
      ],
    ),
    own(
      "Documents rows on the asset's record page",
      [ASSET_PANEL_PAINT],
      ["bg-sheet"],
      [
        fill("documents.css", ".doc-bar"),
        fill("documents.css", ".doc-row--skeleton .doc-icon"),
      ],
    ),
  ],
  "flags/FlagsUI.tsx": [
    own(
      "Flags sheet",
      [SHEET_PAINT, ["flags/FlagsUI.tsx", /shell-sheet flg-sheet/]],
      ["bg-sheet"],
      [fill("flags.css", ".flg-skeleton")],
    ),
    own(
      "Flags count in the tray",
      [TRAY_PAINT],
      ["bg-tray"],
      [fill("flags.css", ".flg-count.is-skeleton")],
    ),
    own(
      "Flags count in the selected entry (elevated in dark)",
      darkHalo("flags.css", ".flg-entry.is-selected .flg-count.is-skeleton"),
      ["bg-sheet"],
      [fill("flags.css", ".flg-count.is-skeleton")],
    ),
  ],
  "guest/GuestShell.tsx": [
    own(
      "Guest list",
      [
        [
          "guest.css",
          /\.guest-list,[^{}]*\{[^}]*?background:\s*var\(--bg-sheet\)/,
        ],
        [
          "guest/GuestShell.tsx",
          /className="guest-list"[\s\S]*?className="guest-row is-skeleton">\s*<span className="hum-skeleton" \/>/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "full-export/FullExportPage.tsx": [
    settingsPanel("Full export", "full-export/FullExportPage.tsx"),
  ],
  "hold-reasons/HoldReasonsPage.tsx": [
    settingsPanel("Hold reasons", "hold-reasons/HoldReasonsPage.tsx"),
  ],
  "home/FirstWeek.tsx": [
    own(
      "The first week list before its counts arrive",
      [
        cssPaint("home/first-week.css", ".fw-panel", "bg-sheet"),
        [
          "home/FirstWeek.tsx",
          /<Panel>\s*<div role="status" aria-busy="true">[\s\S]*?className="hum-skeleton fw-mark"/,
        ],
      ],
      ["bg-sheet"],
    ),
    own(
      "The next step while its suggestion is written",
      [
        cssPaint(
          "home/first-week.css",
          ".fw-step[data-next]",
          "signal-focus-bg",
        ),
        [
          "home/FirstWeek.tsx",
          /suggestion === "waiting" \? \(\s*<div className="fw-suggestion" aria-hidden="true">\s*<span className="hum-skeleton"/,
        ],
      ],
      ["signal-focus-bg"],
      [fill("home/first-week.css", ".fw-suggestion > .hum-skeleton")],
    ),
  ],
  "home/HomeBar.tsx": [
    homeGround("Published layout opening on Home", [
      "home/HomePage.tsx",
      /shown\?\.kind === "default" \? \(\s*<PublishedHome/,
    ]),
    homeCard("Published layout preview inside the layout chooser", [
      "home/HomeBar.tsx",
      /<HomeCard title=\{t\("web.home.choose.title"\)\}[\s\S]*?<PublishedHome\s+key=\{preview\}/,
    ]),
  ],
  "home/HomeDuties.tsx": [
    homeCard(
      "Site measures, breakdown, approvals and duty loading cards",
      [
        "home/HomeDuties.tsx",
        /<HomeCard title=\{name\} span=\{approvals \? "wide" : "full"\}>[\s\S]*?<SkeletonLines[\s\S]*?<Breakdown/,
      ],
      [
        "home/HomeDuties.tsx",
        /approvals\.status === "loading" && approvals\.rows\.length === 0 \? \(\s*<SkeletonLines/,
      ],
      [
        "home/HomeDuties.tsx",
        /<HomeCard title=\{name\} span="full">[\s\S]*?<SkeletonLines/,
      ],
    ),
  ],
  "home/HomePage.tsx": [
    homeGround("Home role sections before their data arrives", [
      "home/HomePage.tsx",
      /<div className="home-grid" inert=\{isEditing\}>[\s\S]*?\) : \(\s*<SkeletonLines\s+label=\{t\("web.home.loading", \{ name: t\("web.home.title"\) \}\)\}/,
    ]),
  ],
  "home/HomeParts.tsx": [
    homeCard(
      "Loading rows shared by Home cards",
      [
        "home/HomeParts.tsx",
        /<WidgetFailed[\s\S]*?\) : \(\s*<SkeletonLines label=\{t\("web.home.loading", \{ name \}\)\} \/>/,
      ],
      [
        "home/HomePage.tsx",
        /<HomeCard\s+title=\{t\("web.home.backlog.title"\)\}[\s\S]*?<SlotBody/,
      ],
      ["home/HomeBacklog.tsx", /<HomeCard[\s\S]*?<SlotBody/],
      ["home/HomePins.tsx", /<HomeCard[\s\S]*?<SlotBody/],
    ),
  ],
  "home/HomePins.tsx": [
    homeCard("Published Home widget loading", [
      "home/HomePins.tsx",
      /<HomeCard title=\{name\} span="full">\s*\{widget\.kind === "pm_compliance"[\s\S]*?<SkeletonLines/,
    ]),
  ],
  "home/HomeRequests.tsx": [
    homeGround(
      "Requests waiting for the Home controller",
      ["home/HomePage.tsx", /first === "requests" \? \(\s*<RequestsHome/],
      [
        "home/HomeRequests.tsx",
        /if \(!store \|\| !state\)\s*return <SkeletonLines/,
      ],
    ),
    homeCard("My requests list loading", [
      "home/HomeRequests.tsx",
      /!state\.loaded \? \([\s\S]*?<SkeletonLines/,
    ]),
    homeCard(
      "Report a problem, loading places or a form",
      [
        "home/HomeRequests.tsx",
        /<HomeCard\s+title=\{t\("web.home.requests.report"\)\}\s+span="full"\s+actions=[\s\S]*?<PlaceReport[\s\S]*?places\.kind === "loading" \? \(\s*<SkeletonLines/,
      ],
      [
        "home/HomeRequests.tsx",
        /if \(label\.kind === "loading"\)\s*return <SkeletonLines/,
      ],
    ),
  ],
  "home/HomeWork.tsx": [
    homeCard(
      "Crew, shift and guest loading cards",
      [
        "home/HomeWork.tsx",
        /<HomeCard title=\{name\} span=\{beside \? "wide" : "full"\}>[\s\S]*?<SkeletonLines/,
      ],
      [
        "home/HomeWork.tsx",
        /<HomeCard title=\{name\} span="full">[\s\S]*?<SkeletonLines/,
      ],
      [
        "home/HomeWork.tsx",
        /count=\{today \? orders\.length : undefined\}[\s\S]*?<SkeletonLines/,
      ],
    ),
    // The dark card needs a running timer, which a loading detail can't show yet.
    homeCard(
      "Selected shift job detail before loading",
      [
        "home/HomeWork.tsx",
        /lifted=\{\s*selected\.detail\.state === "ready" &&\s*selected\.detail\.time\.myTimer\.running\s*\}\s*>\s*<JobDetail/,
      ],
      [
        "home/HomeWork.tsx",
        /detail\.state === "loading" \? \(\s*<SkeletonLines/,
      ],
    ),
  ],
  "import/ImportAskPanel.tsx": [
    own(
      "Ask Hum answers about an import in the panel",
      [
        ["ask/ask.css", /\.ask-panel\s*\{[^}]*background: var\(--bg-sheet\)/],
        ["import/ImportAskPanel.tsx", /<SkeletonLines\s+rows=\{3\}/],
      ],
      ["bg-sheet"],
    ),
  ],
  "import/ImportPage.tsx": [
    own(
      "A past import opening on the page",
      [
        [
          "sites.css",
          /\n\.shell-sheet\.sites-sheet,[^{}]*\{\s*background:\s*var\(--bg-ground\)/,
        ],
        [
          "import/ImportPage.tsx",
          /shell-sheet sites-sheet[\s\S]*?className="sites-body import-ask" aria-busy="true">\s*<SkeletonLines/,
        ],
      ],
      ["bg-ground"],
    ),
  ],
  "import/ImportReportView.tsx": [
    own(
      "Import summary",
      [
        cssPaint("primitives.css", ".form-panel", "bg-sheet"),
        [
          "import/ImportReportView.tsx",
          /className="form-panel import-summary"[\s\S]*?<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "import/ImportStart.tsx": [
    settingsPanel("Past imports", "import/ImportStart.tsx"),
  ],
  "labour/LabourSettingsPage.tsx": [
    settingsPanel("Labour settings", "labour/LabourSettingsPage.tsx"),
  ],
  "labour/TimeSheetExportDialog.tsx": [
    own(
      "Time sheet export",
      [cssPaint("labour/labour-settings.css", ".tsp-view", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "locations/AssetActivity.tsx": [
    rails("Asset activity", [
      "locations/AssetActivity.tsx",
      /loc-rail-skeleton/,
    ]),
    assetRecordPage("Asset activity on the asset's record page"),
  ],
  "locations/AssetPage.tsx": [
    own(
      "Asset page",
      [
        ASSET_PANEL_PAINT,
        ["locations/AssetPage.tsx", /asset-section asset-detail-skeleton/],
      ],
      ["bg-sheet"],
    ),
  ],
  "locations/LocationTree.tsx": [
    tray("Location tree", [
      "locations/LocationTree.tsx",
      /shell-tray|loc-tree/,
    ]),
  ],
  "machine-feeds/EventsPanel.tsx": [
    settingsPanel("Machine feed events", "machine-feeds/MachineFeedsPage.tsx"),
  ],
  "machine-feeds/MachineFeedsPage.tsx": [
    settingsPanel("Machine feeds", "machine-feeds/MachineFeedsPage.tsx"),
  ],
  "mail-service/MailServicePage.tsx": [
    settingsPanel("Mail service", "mail-service/MailServicePage.tsx"),
  ],
  "meters/MeterScreens.tsx": [
    own(
      "Meter page",
      [ASSET_PANEL_PAINT, ["meters/MeterScreens.tsx", /meter-skeleton/]],
      ["bg-sheet"],
    ),
    assetRecordPage("Meters N on the asset's record page"),
  ],
  "notifications/NotificationList.tsx": [
    own(
      "Notifications page",
      [pageGround("notifications.css", ".notif-page")],
      ["bg-ground", "bg-sheet"],
    ),
    own(
      "Notifications panel (elevated in dark, so the skeleton has an inset sheet)",
      [
        cssPaint(
          "notifications.css",
          ".notif-panel .notif-loading",
          "bg-sheet",
        ),
      ],
      ["bg-sheet"],
    ),
  ],
  "notifications/NotificationSettingsPage.tsx": [
    own(
      "Notification settings",
      [pageGround("notifications.css", ".notif-page")],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "parts/PartStock.tsx": [
    own(
      "Part record on its way",
      [
        [
          "parts/PartsPage.tsx",
          /parts-detail-pane part-record"[\s\S]*<PartRecordSkeleton \/>/,
        ],
        pageGround("parts-catalogue.css", ".parts-detail-pane"),
        [
          "part-record.css",
          /\.part-record\s+:is\(\s*\.part-panel,[^{}]*\{[^}]*background: var\(--bg-sheet\)/,
        ],
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "people/PeoplePage.tsx": [
    tray("People tray", [
      "people/PeoplePage.tsx",
      /shell-tray settings-tray people-tray/,
    ]),
  ],
  "people/PersonPage.tsx": [
    sheet("Person", ["people/PersonPage.tsx", /PersonSkeleton/]),
  ],
  "planner/PlannerWeekPage.tsx": [
    own(
      "Planner week",
      [
        WEEK_PANEL_PAINT,
        [
          "planner/PlannerWeekPage.tsx",
          /className="pw-agenda-crew">\s*<span className="pw-skeleton"/,
        ],
        [
          "planner/PlannerWeekPage.tsx",
          /className="pw-grid-wrap">\s*<div className="pw-loading">/,
        ],
      ],
      ["bg-sheet"],
      [fill("planner-week.css", ".pw-skeleton")],
    ),
  ],
  "planner/ScheduleChangesSheet.tsx": [
    own(
      "Schedule changes sheet",
      [cssPaint("week.css", ".wk-sheet", "bg-sheet")],
      ["bg-sheet"],
      [fill("week.css", ".wk-skeleton")],
    ),
  ],
  "planner/WeekBand.tsx": [
    own(
      "Week band",
      [cssPaint("planner-week.css", ".pw-sheet", "bg-ground")],
      ["bg-ground"],
      [fill("week.css", ".wk-skeleton")],
    ),
  ],
  "priority/PrioritySettingsPage.tsx": [
    settingsPanel("Priority settings", "priority/PrioritySettingsPage.tsx"),
  ],
  "reports/BacklogChangePanel.tsx": [
    own(
      "Backlog change, in its card on the wash",
      [
        paint(".wash-card", "bg-sheet"),
        [
          "reports/BacklogChangePanel.tsx",
          /pmc-card wash-card">\s*<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/CyclesSheet.tsx": [
    own(
      "PM compliance cycles sheet",
      [cssPaint("week.css", ".wk-sheet", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "reports/PmComplianceLoading.tsx": [
    own(
      "PM compliance and Backlog reports, in their panels on the ground",
      [
        paint(".wash-card", "bg-sheet"),
        ["reports/PmComplianceLoading.tsx", /pmc-skeleton wash-card/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/RecoveryPlan.tsx": [
    own(
      "PM recovery change sheet",
      [cssPaint("week.css", ".wk-sheet", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "approval-rules/ApprovalRulesPage.tsx": [
    settingsPanel("Approval rules", "approval-rules/ApprovalRulesPage.tsx"),
  ],
  "ask/AskHum.tsx": [
    own(
      "Ask Hum checks access in the panel",
      [
        ["ask/ask.css", /\.ask-panel\s*\{[^}]*background: var\(--bg-sheet\)/],
        ["ask/AskHum.tsx", /<SkeletonLines rows=\{3\}/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/library/ReportList.tsx": [
    own(
      "Reports table loads in the library's dialog",
      [
        [
          "reports/library/report-library.css",
          /\.rl-dialog\s*\{[^}]*background: var\(--bg-sheet\)/,
        ],
        [
          "reports/library/ReportList.tsx",
          /<td>\s*<span className="hum-skeleton"/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/library/pieces.tsx": [
    own(
      "Report library loads in its dialog",
      [
        [
          "reports/library/report-library.css",
          /\.rl-dialog\s*\{[^}]*background: var\(--bg-sheet\)/,
        ],
        ["reports/library/pieces.tsx", /<SkeletonLines label=/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/overview/ReportsOverview.tsx": [
    own(
      "Reports overview, in its panels on the wash",
      [
        paint(".wash-card", "bg-sheet"),
        [
          "reports/overview/ReportsOverview.tsx",
          /rov-stats wash-card">[\s\S]*?<Bars[\s\S]*?rov-card wash-card">\s*<Bars[\s\S]*?rov-card wash-card is-records" aria-hidden="true">\s*<Bars/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/RecoveryPlanPlate.tsx": [
    own(
      "Suggested PM recovery plan, in its card on the wash",
      [
        paint(".wash-card", "bg-sheet"),
        ["reports/RecoveryPlanPlate.tsx", /pmc-plate wash-card/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/RecoveryPlate.tsx": [
    own(
      "PM work needing attention, in its card on the wash",
      [
        paint(".wash-card", "bg-sheet"),
        ["reports/RecoveryPlate.tsx", /pmc-plate wash-card/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/builder/ReportBuilder.tsx": [
    own(
      "Report builder opening on the washed page",
      [
        WASHED_PAINT,
        [
          "reports/viewer/ReportAuthoringPage.tsx",
          /className="shell-sheet pmc-sheet is-washed rvw-builder"[^>]*>\s*\{view \? \(\s*<ReportBuilderView/,
        ],
        [
          "reports/builder/ReportBuilder.tsx",
          /view\.state === "opening"\)\s*return <SkeletonLines/,
        ],
      ],
      ["bg-ground"],
    ),
  ],
  "reports/cost/CostReport.tsx": [
    own(
      "Cost page, in its card at its final size",
      [cssPaint("reports/cost/cost-report.css", ".crp-card", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "reports/delivery/ReportDelivery.tsx": [
    own(
      "Report file sheet",
      [cssPaint("week.css", ".wk-sheet", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "reports/delivery/SchedulePanel.tsx": [
    own(
      "Report schedules and their delivery log, in the export sheet",
      [cssPaint("week.css", ".wk-sheet", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "reports/viewer/RecordsSheet.tsx": [
    own(
      "Report records in the side sheet",
      [
        cssPaint("week.css", ".wk-sheet", "bg-sheet"),
        [
          "planner/WeekSheet.tsx",
          /className="wk-sheet"[\s\S]*?className="wk-sheet-body"[\s\S]*?\{children\}/,
        ],
        [
          "reports/viewer/RecordsSheet.tsx",
          /<WeekSheet[\s\S]*?state\.loading \? \(\s*<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/viewer/ReportBody.tsx": [
    own(
      "Report chart waiting in its card",
      [
        paint(".wash-card", "bg-sheet"),
        [
          "reports/viewer/ReportBody.tsx",
          /rvw-block is-chart wash-card[^>]*>[\s\S]*?\{chartBlock\(id\)\}/,
        ],
        ["reports/viewer/ReportBody.tsx", /className="hum-skeleton rvw-wait"/],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/viewer/ReportPage.tsx": [
    own(
      "Report opening in its card",
      [
        paint(".wash-card", "bg-sheet"),
        [
          "reports/viewer/ReportPage.tsx",
          /className="pmc-card wash-card">\s*<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
    own(
      "Report draft opening on the washed page",
      [
        WASHED_PAINT,
        [
          "reports/viewer/ReportPage.tsx",
          /className="shell-sheet pmc-sheet is-washed rvw"[\s\S]*?className="rvw-main"[\s\S]*?author\?\.state === "opening" \? \(\s*<SkeletonLines/,
        ],
      ],
      ["bg-ground"],
    ),
  ],
  "reports/viewer/ReportSnapshotPage.tsx": [
    own(
      "Report snapshot opening in its card",
      [
        paint(".wash-card", "bg-sheet"),
        [
          "reports/viewer/ReportSnapshotPage.tsx",
          /className="pmc-card wash-card">\s*<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/work/WorkJobs.tsx": [
    own(
      "The Work report's jobs, in its panel or a drawer (#1707)",
      [
        cssPaint("reports/work/work-report.css", ".wkr-panel", "bg-sheet"),
        [
          "reports/work/WorkJobs.tsx",
          /className="wkr-jobs-wait">\s*<SkeletonLines/,
        ],
      ],
      ["bg-sheet"],
    ),
  ],
  "reports/work/WorkReportPage.tsx": [
    own(
      "The Work report opening in its panel (#1707)",
      [
        cssPaint("reports/work/work-report.css", ".wkr-panel", "bg-sheet"),
        ["reports/work/WorkReportPage.tsx", /className="wkr-panel is-waiting"/],
      ],
      ["bg-sheet"],
    ),
  ],
  "requests/AssetReport.tsx": [
    own(
      "Report a problem on an asset page (#905)",
      [
        ASSET_RECORD_PAINT,
        ["requests.css", /\.req-page\.req-in-sheet \{[^}]*background: none/],
      ],
      ["bg-ground"],
    ),
  ],
  "requests/PublicApp.tsx": [
    own(
      "Public request page",
      [cssPaint("requests.css", ".req-page", "bg-ground")],
      ["bg-ground"],
    ),
  ],
  "requests/StatusPage.tsx": [
    own(
      "Request status page",
      [cssPaint("requests.css", ".req-page", "bg-ground")],
      ["bg-ground"],
    ),
  ],
  "requests/RequestLinksPage.tsx": [
    sheet("Request links", ["requests/RequestLinksPage.tsx", /shell-sheet/]),
  ],
  "requests/RequestViewPage.tsx": [
    own(
      "Request view",
      [
        pageGround("request-view.css", ".rv-page"),
        ["requests/RequestViewPage.tsx", /<div className="rv-page">/],
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "requests/SimilarRequests.tsx": [
    own(
      "Requests like a staff report",
      [
        cssPaint("asset-types.css", ".at-dialog", "bg-sheet"),
        ["requests/SimilarRequests.tsx", /className="at-dialog req-similar"/],
      ],
      ["bg-sheet"],
    ),
  ],
  "requests/RequestRecord.tsx": [
    own(
      "Request record",
      [
        cssPaint("request-view.css", ".rq-panel", "bg-sheet"),
        ["requests/RequestRecord.tsx", /className="rq-panel rq-skeleton"/],
      ],
      ["bg-sheet"],
    ),
    tray("Request list rows", [
      "requests/TriagePage.tsx",
      /shell-tray wo-tray triage-tray/,
    ]),
  ],
  "schedule/CrewsShiftsPage.tsx": [
    settingsPanel("Crews and shifts", "schedule/CrewsShiftsPage.tsx"),
  ],
  "shell/Rail.tsx": [
    rails("Location rail", ["shell/Rail.tsx", /loc-rail-skeleton/]),
  ],
  "shell/States.tsx": [
    {
      name: "Loading state (any ground)",
      proofs: [
        SHEET_PAINT,
        TRAY_PAINT,
        ["shell/States.tsx", /export function SkeletonLines/],
      ],
      grounds: ["bg-sheet", "bg-tray", "bg-ground"],
    },
  ],
  "shell/WorkSheet.tsx": [
    sheet("Work sheet", ["shell/WorkSheet.tsx", /shell-sheet|loc-sheet/]),
  ],
  "pms/AssetPms.tsx": [assetRecordPage("PMs on the asset's record page")],
  "pms/PmListStates.tsx": [
    own(
      "PM list, in its card on the wash",
      [
        paint(".wash-card", "bg-sheet"),
        ["pms/PmListStates.tsx", /pm-table-wrap wash-card pm-skeleton/],
      ],
      ["bg-sheet"],
    ),
  ],
  "pms/PmScreens.tsx": [
    sheet("PM page and setup", ["pms/PmScreens.tsx", /shell-sheet pm-sheet/]),
  ],
  "pms/PmVersions.tsx": [
    sheet("PM versions", ["pms/PmVersions.tsx", /shell-sheet pm-sheet/]),
  ],
  "pms/PmTriggerFields.tsx": [
    own(
      "PM meter block, in its setup card",
      [
        cssPaint("pms.css", ".pm-card", "bg-sheet"),
        ["pms/PmTriggerFields.tsx", /pm-trigger-block pm-meter-loading/],
      ],
      ["bg-sheet"],
    ),
  ],
  "pms/RouteDialogs.tsx": [
    own(
      "Add assets to a route",
      [
        cssPaint("asset-types.css", ".at-dialog", "bg-sheet"),
        ["asset-types/TypeDialogs.tsx", /`at-dialog is-/],
        ["pms/RouteDialogs.tsx", /className="route-add"/],
      ],
      ["bg-sheet"],
    ),
  ],
  "pms/pm-drafts/PmDraftPanel.tsx": [
    own(
      "Draft with Hum panel, beside New PM or over it",
      [
        cssPaint("pms.css", ".pm-card", "bg-sheet"),
        ["pms/pm-drafts/PmDraftPanel.tsx", /pm-card pmd-panel/],
      ],
      ["bg-sheet"],
    ),
  ],
  "pms/PmTriggerPreview.tsx": [
    own(
      "PM trigger preview, in the preview card",
      [
        cssPaint("pms.css", ".pm-preview", "bg-elevated"),
        ["pms/PmScreens.tsx", /pm-card pm-preview/],
        ["pms/PmTriggerPreview.tsx", /pm-meter-loading/],
      ],
      ["bg-elevated"],
    ),
  ],
  "pms/pm-drafts/PmDraftSafety.tsx": [
    own(
      "Draft review's safety procedure file",
      [
        cssPaint("pms/pm-drafts/pm-drafts.css", ".pmd-safety-file", "bg-sheet"),
        ["pms/pm-drafts/PmDraftSafety.tsx", /className="pmd-safety-file"/],
      ],
      ["bg-sheet"],
    ),
  ],
  "sites/SitesPage.tsx": [
    own("Sites", [RAIL_PAINT, SHEET_PAINT], ["bg-sheet"]),
  ],
  // #881: the copied Skeleton paints `bg-skeleton`, which theme.css maps to
  // --bg-skeleton (the `.hum-skeleton` fill). It shows only on the proof page,
  // bare on the page ground and inside a sheet.
  "ui/skeleton.tsx": [
    own(
      "Skeleton part on the proof page",
      [
        ["ui/theme.css", /--color-skeleton:\s*var\(--bg-skeleton\)/],
        ["ui/skeleton.tsx", /"block bg-skeleton"/],
        cssPaint("ui-proof/proof.css", ".proof", "bg-ground"),
        cssPaint("ui-proof/proof.css", ".proof-part", "bg-sheet"),
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "ui-proof/choices.tsx": [
    own(
      "Record header loading, bare on the proof page",
      [
        cssPaint("ui-proof/proof.css", ".proof-ground", "bg-ground"),
        cssPaint("ui-proof/proof.css", ".proof-sheet", "bg-sheet"),
        [
          "ui-proof/choices.tsx",
          /<Grounds>[\s\S]*<TitleBlockLoading\b[^>]*\/>/,
        ],
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "ui-proof/rebuilds/AddPersonRebuild.tsx": [
    own(
      "Rebuilt Add person, loading, on a proof stage",
      [
        cssPaint("ui-proof/proof.css", ".proof-stage", "bg-ground"),
        [
          "ui-proof/sections.tsx",
          /"proof-stage">\s*<AddPersonRebuild\s+loading/,
        ],
      ],
      ["bg-ground"],
    ),
  ],
  "ui-proof/wrappers.tsx": [
    own(
      "Work orders list card in the proof's screen frame",
      [
        cssPaint("shell.css", ".wash-card", "bg-sheet"),
        ["ui-proof/wrappers.tsx", /wo-table-skeleton wash-card/],
      ],
      ["bg-sheet"],
    ),
  ],
  "ui-proof/gallery/status.tsx": [
    own(
      "Proof gallery cell",
      [cssPaint("ui-proof/proof.css", ".proof-part", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "webhooks/delivery/WebhookDeliveryLogPage.tsx": [
    own(
      "Webhook delivery log",
      [
        pageGround("delivery-log.css", ".dlog-page"),
        ["webhooks/delivery/WebhookDeliveryLogPage.tsx", /dlog-page/],
      ],
      ["bg-ground", "bg-sheet"],
    ),
  ],
  "work-orders/AssetStops.tsx": [
    assetRecordPage("Stops on the asset's record page"),
    own(
      "One stop loads in its dialog",
      [
        cssPaint("asset-types.css", ".at-dialog", "bg-sheet"),
        ["asset-types/TypeDialogs.tsx", /`at-dialog is-/],
        ["work-orders/AssetStops.tsx", /<Modal\s+width=\{520\}/],
      ],
      ["bg-sheet"],
    ),
  ],
  "work-orders/AssetWork.tsx": [
    sheet("Asset work", ["work-orders/AssetWork.tsx", /wo-skel-row/]),
    assetRecordPage("Asset work on the asset's record page"),
  ],
  "work-orders/ChecklistSection.tsx": [
    sheet("Checklist", ["work-orders/ChecklistSection.tsx", /cl-skeleton/]),
    recordPanel("Checklist on the record page"),
  ],
  "work-orders/CloseOutProposal.tsx": [
    own(
      "Close-out proposal (elevated card, so the rows have an inset sheet)",
      [
        cssPaint("close-out.css", ".co-proposal", "bg-elevated"),
        cssPaint("close-out.css", ".co-proposal-row.is-skeleton", "bg-sheet"),
      ],
      ["bg-sheet"],
    ),
  ],
  "work-orders/CloseOutSection.tsx": [
    sheet("Close-out section", [
      "work-orders/CloseOutSection.tsx",
      /co-skeleton/,
    ]),
    recordPanel("Close-out section on the record page"),
  ],
  "webhooks/WebhooksPage.tsx": [
    settingsPanel("Webhooks", "webhooks/WebhooksPage.tsx"),
  ],
  "work-orders/HoldPanel.tsx": [
    own(
      "Time entry dialog",
      [cssPaint("asset-types.css", ".at-dialog", "bg-sheet")],
      ["bg-sheet"],
    ),
  ],
  "work-orders/PartsRequired.tsx": [
    recordPanel("Parts required on the work order record page"),
  ],
  "work-orders/RecordSkeleton.tsx": [
    own(
      "Record page",
      [
        RECORD_PAGE_PAINT,
        cssPaint("work-orders.css", ".nq-skeleton-panel", "bg-sheet"),
        [
          "work-orders/WorkOrdersPage.tsx",
          /shell-sheet wo-sheet wo-record-sheet/,
        ],
      ],
      ["bg-sheet", "bg-ground"],
    ),
  ],
  "work-orders/SimilarFixes.tsx": [
    recordPanel("Similar past fixes on the work order record page"),
  ],
  "work-orders/WorkOrdersPage.tsx": [
    sheet("Work orders", ["work-orders/WorkOrdersPage.tsx", /shell-sheet/]),
    own(
      "Next step slot on the record page",
      [
        RECORD_PANEL_PAINT,
        ["work-orders/WorkOrdersPage.tsx", /hum-skeleton wo-skel-lead/],
      ],
      ["bg-sheet"],
    ),
    // The washed list (#858) loads in its white card, never on the wash.
    own(
      "Work orders list card",
      [
        cssPaint("shell.css", ".wash-card", "bg-sheet"),
        ["work-orders/WorkOrdersPage.tsx", /wo-table-skeleton wash-card/],
      ],
      ["bg-sheet"],
    ),
  ],
};

const scheme_ = (scheme: Scheme, ref: FillRef) => ref.scheme ?? scheme;

describe("Web skeleton fills read --bg-skeleton (#796)", () => {
  it("states.css .hum-skeleton reads --bg-skeleton", () => {
    assert.equal(fillToken("states.css", ".hum-skeleton"), "bg-skeleton");
  });

  it("no placeholder or skeleton rule reads --bg-tray", () => {
    const bad: string[] = [];
    for (const file of listFiles(src, ".css")) {
      for (const rule of rulesOf(read(file))) {
        const placeholder = rule.selectors.filter((s) =>
          /skel|placeholder|\.doc-bar/i.test(s),
        );
        if (
          placeholder.length &&
          /background(?:-color)?:\s*var\(--bg-tray\)/.test(rule.body)
        )
          bad.push(`${file}: ${rule.selectors.join(", ")}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  it("the sheet halos are dark only (light needs none)", () => {
    for (const [file, selector] of HALOED) {
      const bare = rulesOf(read(file)).filter(
        (r) => r.selectors.includes(selector) && /box-shadow/.test(r.body),
      );
      assert.deepEqual(bare, [], `${file}: ${selector} has an unscoped halo`);
    }
  });

  it("the landed halo does not drop while the request view tint fades", () => {
    const css = read("comments/comments.css");
    for (const host of [".rv-page", ".rv-side"]) {
      const sel = escapeRe(`${host} .comment-photo-placeholder`);
      assert.match(css, new RegExp(`\\[data-theme="dark"\\]\\s+${sel}[\\s,]`));
      assert.match(
        css,
        new RegExp(`:root:not\\(\\[data-theme="light"\\]\\)\\s+${sel}[\\s,]`),
      );
    }
    assert.match(
      read("request-view.css"),
      /\.rv-side \.comment-row \{\s*transition: background-color/,
    );
  });

  it("the flag count halo outlasts the deselect fade of its entry", () => {
    const css = read("flags.css");
    const fade = css.match(
      /\.flg-entry,\s*\.flg-row-name\s*\{\s*transition:\s*background\s+(var\(--[a-z-]+\))/,
    )?.[1];
    assert.ok(fade, "flags.css: the entry background fade");
    const hold = rulesOf(css).find(
      (r) =>
        r.selectors.includes(".flg-count.is-skeleton") &&
        /transition:/.test(r.body),
    );
    assert.ok(hold, "flags.css: the count holds its halo");
    assert.match(
      hold.body,
      new RegExp(
        `transition:\\s*box-shadow\\s+0s\\s+linear\\s+${escapeRe(fade)}`,
      ),
    );
    assert.ok(
      rulesOf(css).some(
        (r) =>
          r.selectors.includes(
            ".flg-entry.is-selected .flg-count.is-skeleton",
          ) && /transition-delay:\s*0s/.test(r.body),
      ),
      "flags.css: selecting shows the halo at once",
    );
  });

  it("skeletons are static: no rule animates a placeholder", () => {
    // DESIGN.md: static skeletons, no shimmer loop. An opacity pulse also
    // drops the dark bar on the sheet below 1.10:1 (0.6 gives ~1.05:1).
    // The inbox reveal is a one-shot 300ms delay that ends at full opacity;
    // `none` only switches a row's arrival off.
    const bad: string[] = [];
    for (const file of listFiles(src, ".css")) {
      for (const rule of rulesOf(read(file))) {
        const anim = rule.body.match(/animation(?:-name)?:\s*([^;]+)/)?.[1];
        if (
          anim &&
          !/^(?:none|inbox-skeleton-in\b)/.test(anim) &&
          rule.selectors.some((s) => /skel|placeholder|\.doc-bar/i.test(s))
        )
          bad.push(`${file}: ${rule.selectors.join(", ")} → ${anim}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});

// `bg-skeleton` is the copied part's utility, `ui/skeleton.tsx` any file that
// places it (#881).
const DRAWS_PLACEHOLDER =
  /SkeletonLines|hum-skeleton|is-skeleton|doc-bar|flg-skeleton|wk-skeleton|pw-skeleton|inbox-skel|doc-viewer-skeleton|comment-photo-placeholder|doc-row--skeleton|bg-skeleton|ui\/skeleton\.tsx/;

describe("Every web skeleton host is in the table (#796)", () => {
  it("lists every file that draws a placeholder", () => {
    const used = listFiles(src, ".tsx")
      .filter((f) => DRAWS_PLACEHOLDER.test(read(f)))
      .sort();
    assert.deepEqual(used, Object.keys(hosts).sort());
  });

  // #858: a dark lift is --bg-elevated, so a lifted card holds no placeholder.
  it("no file that lifts a card draws a placeholder", () => {
    const lifted = listFiles(src, ".tsx").filter((f) =>
      /className=[{"`][^>]*\blift\b/.test(read(f)),
    );
    assert.ok(lifted.length > 0, "the lift is applied somewhere");
    assert.deepEqual(
      lifted.filter((f) => DRAWS_PLACEHOLDER.test(read(f))),
      [],
    );
  });
});

describe("Web skeletons stand out from their host ground (#796)", () => {
  for (const [file, list] of Object.entries(hosts)) {
    for (const host of list) {
      it(`${file}: ${host.name}: the ground in the test is the one drawn`, () => {
        for (const [proofFile, pattern] of host.proofs)
          assert.match(read(proofFile), pattern, `${host.name}: ${proofFile}`);
      });

      for (const scheme of schemes) {
        it(`${file}: ${host.name} (${scheme}): at least 1.10:1`, () => {
          for (const ref of host.fills ?? [HUM]) {
            const token = fillToken(ref.css, ref.selector);
            const bar = resolveColor(scheme_(scheme, ref), token);
            const grounds =
              typeof host.grounds === "function"
                ? host.grounds(scheme_(scheme, ref))
                : host.grounds;
            for (const ground of grounds) {
              const ratio = contrastRatio(
                bar,
                resolveColor(scheme_(scheme, ref), ground),
              );
              assert.ok(
                ratio >= 1.1,
                `${ref.selector} (${token} ${bar}) on ${ground} is ${ratio}:1`,
              );
            }
          }
        });
      }
    }
  }
});
