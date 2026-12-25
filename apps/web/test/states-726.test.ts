import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/web";

// DESIGN.md Empty, Loading, Error and Offline, on the web sites #722 left
// behind: #726 #727 #728 #729 #732 #735 #743. The blocks live in
// shell/States.tsx; these checks read the pages' source, since tests can't
// import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

function filesUnder(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, ext);
    return name.endsWith(ext) ? [path] : [];
  });
}
const relative = (path: string) => path.slice(src.length);

/** A hand-made `Try again` button, not the shared block. */
const retryButton =
  /<button[^>]*>\s*(?:<Icon[^>]*\/>\s*)?\{[^}]*\.(?:tryAgain|retry)\}\s*<\/button>/;

const loadFailedBlocks = (source: string) =>
  source.match(/<LoadFailed\b[\s\S]*?\/>/g) ?? [];

/** The text from `start` up to the next top-level function. */
function fn(source: string, start: string): string {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const end = source.indexOf("\nfunction ", at + start.length);
  const endExport = source.indexOf("\nexport function ", at + start.length);
  const stops = [end, endExport].filter((n) => n > 0);
  return source.slice(at, stops.length ? Math.min(...stops) : undefined);
}

describe("Error: every listed site shows its load error through LoadFailed (#726 #727 #735 #743)", () => {
  const sites = [
    "requests/RequestLinksPage.tsx",
    "requests/TriagePage.tsx",
    "schedule/CrewsShiftsPage.tsx",
    "flags/FlagsUI.tsx",
    "planner/PlannerWeekPage.tsx",
  ];
  for (const page of sites) {
    it(`${page} uses LoadFailed with the live offline flag and its reload`, () => {
      const source = read(page);
      const blocks = loadFailedBlocks(source);
      assert.ok(blocks.length > 0, `${page} has no LoadFailed`);
      for (const block of blocks) {
        assert.match(block, /\bonRetry=/, `${page}: ${block}`);
        assert.match(
          block,
          /\boffline=\{!(?:\w+\.)?online\}/,
          `${page}: ${block}`,
        );
      }
    });

    it(`${page} decides offline from the connection, not the failure`, () => {
      const source = read(page);
      assert.doesNotMatch(source, /offline=\{[^}]*(?:error|failure)/);
      assert.doesNotMatch(source, /loadFailureBody\([^)]*,/);
      assert.doesNotMatch(source, retryButton);
    });
  }

  it("RequestLinks: links and QR codes, with the offline note when saved", () => {
    const page = read("requests/RequestLinksPage.tsx");
    // QR codes are all there is under their page title: the whole view (#767).
    assert.equal(loadFailedBlocks(page).length, 2);
    assert.match(
      page,
      /<LoadFailed\s+title=\{words\.codesFailedTitle\}\s+body=\{online \? statesCopy\.serverBody : words\.codesOfflineBody\}\s+offline=\{!online\}/,
    );
    assert.match(page, /<OfflineNote\s+body=\{words\.offlineBody\}/);
    // Offline with nothing loaded says Connect to Hum, not the saved-copy note.
    assert.doesNotMatch(page, /: words\.offlineBody\}/);
    assert.doesNotMatch(page, /words\.tryAgain/);
    assert.doesNotMatch(page, /<p className="ai-muted" role="status">/);
    assert.match(page, /<SkeletonLines\b/);
  });

  it("Triage: the error only when nothing loaded, the shared Try again on a refresh, the quiet line empty", () => {
    const page = read("requests/TriagePage.tsx");
    assert.match(page, /title=\{words\.loadFailedTitle\}/);
    assert.match(page, /<TryAgain onClick=\{reload\} \/>/);
    assert.doesNotMatch(page, /words\.tryAgain/);
    // All done (#822): the title alone, no tile, body or counts line.
    assert.match(page, /<QuietLine text=\{words\.emptyTitle\} \/>/);
    assert.doesNotMatch(page, /<EmptyView|words\.decidedLine/);
    assert.doesNotMatch(page, /<div className="wo-empty">/);
  });

  it("Crews & shifts: LoadFailed and the offline note", () => {
    const page = read("schedule/CrewsShiftsPage.tsx");
    assert.match(page, /<OfflineNote\s+body=\{words\.offlineBody\}/);
    assert.doesNotMatch(page, /<SheetNote\b/);
    assert.doesNotMatch(page, /words\.tryAgain/);
  });

  it("Checklist: offline with nothing loaded has no Try again (#735); refreshes use the shared one", () => {
    const page = read("work-orders/ChecklistSection.tsx");
    assert.match(page, /title=\{words\.loadFailedTitle\}/);
    assert.match(page, /onRetry=\{checklist\.reload\}/);
    assert.doesNotMatch(page, /words\.offlineNever/);
    assert.doesNotMatch(page, /words\.tryAgain/);
    assert.match(
      page,
      /online \? <TryAgain onClick=\{checklist\.reload\} \/> : null/,
    );
    assert.match(page, /<TryAgain onClick=\{read\} \/>/);
  });

  it("Thread: LoadFailed when nothing loaded, the shared Try again over kept comments", () => {
    const thread = fn(
      read("comments/Thread.tsx"),
      "export function CommentThreadState",
    );
    assert.match(thread, /title=\{t\("web\.comments\.loadFailedTitle"\)\}/);
    assert.match(thread, /offline=\{!thread\.online\}/);
    assert.match(thread, /onRetry=\{thread\.reload\}/);
    assert.match(thread, /<TryAgain onClick=\{thread\.reload\} \/>/);
    assert.doesNotMatch(thread, /audit-link|loadErrorTitle/);
  });

  it("Flags: LoadFailed, and all done is the quiet line with Show handled as a plain row (#822)", () => {
    const page = read("flags/FlagsUI.tsx");
    assert.match(page, /offline=\{!site\.online\}/);
    assert.doesNotMatch(page, /loc-failed|flg-empty-title/);
    assert.match(
      page,
      /flagsEmptyOf\(state\.filter\) === "allDone" \? \(\s*<>\s*<QuietLine text=\{words\.emptyTitle\} \/>/,
    );
    // The way onwards is the table's own row: Row title name, chevron, the
    // whole row one button.
    const next = page.slice(page.indexOf('className="flg-table flg-next"'));
    assert.match(
      next.slice(0, 900),
      /<button\s+type="button"\s+className="flg-row-name"[\s\S]*<span className="hum-type-row-title">\s*\{words\.showHandled\}\s*<\/span>\s*<Icon id="chevron-right"/,
    );
    assert.doesNotMatch(page, /NextPlaceRow/);
  });

  it("Flags: a changed filter with nothing shown is filtered to nothing, text only, with Clear filters (#822)", () => {
    const page = read("flags/FlagsUI.tsx");
    const blocks = page.match(/^( *)<EmptyView\b[\s\S]*?\n\1\/>/gm) ?? [];
    assert.equal(blocks.length, 2);
    const filtered = blocks.find((block) => /noFilterMatches/.test(block));
    assert.ok(filtered);
    // No scene or tile: the part's text-only form.
    assert.doesNotMatch(filtered, /\bart=/);
    assert.match(filtered, /title=\{words\.noFilterMatches\}/);
    assert.match(
      filtered,
      /body=\{words\.filterHint\(\s*state\.filter\.status,/,
    );
    assert.match(
      filtered,
      /className="hum-btn hum-btn--secondary"[\s\S]*filter: OPENING_FLAG_FILTER[\s\S]*\{words\.clearFilters\}/,
    );
  });

  it("Flags: Your flags with none yet is text only, in the same frame as filtered to nothing", () => {
    const page = read("flags/FlagsUI.tsx");
    assert.match(
      page,
      /<EmptyView\s+className="flg-quiet"\s+title=\{words\.emptyYours\}\s+body=\{words\.emptyYoursBody\}\s+\/>/,
    );
    assert.doesNotMatch(page, /flg-empty/);
  });

  it("Asset cost takes the connection from its caller (#727)", () => {
    const page = read("cost/AssetCostSection.tsx");
    assert.match(page, /\n\s+online,\n/);
    assert.match(page, /online: boolean;/);
    assert.match(page, /title=\{words\.loadFailedTitle\}/);
    assert.doesNotMatch(page, /cost-failed|words\.tryAgain/);
    const shell = read("shell/Shell.tsx");
    const call = shell.slice(shell.indexOf("<AssetCostSection"));
    assert.match(call.slice(0, call.indexOf("/>")), /online=\{sites\.online\}/);
  });

  it("Planner's week: the failed first load is LoadFailed (#735)", () => {
    const page = read("planner/PlannerWeekPage.tsx");
    const failed = page.slice(page.indexOf('list.kind === "failed" && !view'));
    const branch = failed.slice(0, failed.indexOf("</main>"));
    assert.match(branch, /<LoadFailed\b/);
    assert.match(branch, /onRetry=\{onReload\}/);
    assert.doesNotMatch(branch, /wo-empty|words\.tryAgain/);
  });

  it("Meters: nothing loaded is the section block, Error online and the inset note offline; the refresh note keeps the shared Try again (#743)", () => {
    const meters = fn(read("meters/MeterScreens.tsx"), "function LoadingState");
    assert.match(
      meters,
      /if \(!loaded && !savedAt && \(!online \|\| failed\)\)\s*return \(\s*<SectionLoadFailed\s+title=\{t\("web\.meters\.loadFailedTitle"\)\}\s+body=\{statesCopy\.serverBody\}\s+offlineBody=\{t\("web\.meters\.offlineBody"\)\}\s+offline=\{!online\}/,
    );
    assert.doesNotMatch(meters, /<LoadFailed\b/);
    assert.match(meters, /<TryAgain onClick=\{retry\} \/>/);
    assert.doesNotMatch(
      meters,
      /web\.meters\.loadFailed"|web\.meters\.tryAgain/,
    );
  });

  it("Work orders: a detail that didn't open is LoadFailed, offline from the connection (#735)", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    const open = fn(page, "function OpenFailed");
    assert.match(open, /<LoadFailed\b[\s\S]*?offline=\{offline\}[\s\S]*?\/>/);
    assert.doesNotMatch(open, /<LoadFailedPill\b|<TryAgain\b/);
    const call = page.slice(page.indexOf("<OpenFailed"));
    assert.match(call.slice(0, call.indexOf("/>")), /offline=\{!online\}/);
  });

  it("Work orders: a list refresh that failed offline keeps the rows under the offline note, no Try again", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    const at = page.indexOf('<div className="wo-table-wrap');
    const table = page.indexOf("<OrderTable", at);
    assert.ok(at >= 0 && table > at);
    const note = page.slice(at, table);
    assert.match(
      note,
      /list\.kind === "failed" && !online \? \(\s*<OfflineNote\s+body=\{\s*list\.at \? \(\s*<ListSentAt at=\{clockTime\(list\.at, timeZone\)\} \/>\s*\) : \(\s*words\.listOfflineBody\s*\)\s*\}/,
    );
    const sentAt = fn(page, "function ListSentAt");
    assert.match(sentAt, /<span className="wo-mono">\{at\}<\/span>/);
    assert.match(sentAt, /words\.listOfflineBodyAt\(at\)/);
    assert.equal(note.match(/<TryAgain\b/g)?.length, 1);
  });

  it("Work orders: the timed list note says when Hum last sent it", async () => {
    const { workOrdersCopy } = await import("../src/work-orders-copy.ts");
    assert.equal(
      t("web.work-orders-copy.workOrdersCopy.listOfflineBodyAt", {
        at: "13:20",
      }),
      "This is the list as Hum last sent it at 13:20. It updates when you reconnect.",
    );
    assert.equal(
      workOrdersCopy.listOfflineBodyAt("13:20"),
      "This is the list as Hum last sent it at 13:20. It updates when you reconnect.",
    );
  });

  it("Work orders: a detail kept after a failed refresh offers the shared Try again online only", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    const at = page.indexOf('state?.kind === "stale" && order');
    const note = page.slice(
      at,
      page.indexOf("</div>\n          ) : null}", at),
    );
    assert.match(
      note,
      /\{online \? \(\s*<TryAgain onClick=\{\(\) => loadDetail\(order\.id\)\} \/>\s*\) : null\}/,
    );
    assert.doesNotMatch(note, retryButton);
  });

  it("Planner's week: the band's failed load uses the shared Try again, online only", () => {
    const band = read("planner/WeekBand.tsx");
    assert.match(
      band,
      /\{online \? <TryAgain onClick=\{onRetry\} \/> : null\}/,
    );
    assert.doesNotMatch(band, retryButton);
  });
});

describe("Sections inside an open record: the inset offline note, not the whole-view block (Ink on #761, #752)", () => {
  const states = read("shell/States.tsx");
  const section = fn(states, "export function SectionLoadFailed");

  it("SectionLoadFailed is OfflineNote offline, LoadFailed with Try again online, and reloads on reconnect", () => {
    assert.match(
      section,
      /if \(offline\)\s*return \(?\s*<OfflineNote className="state-section-offline" body=\{offlineBody\} \/>\s*\)?;/,
    );
    assert.match(section, /<LoadFailed\b[\s\S]*?onRetry=\{onRetry\}/);
    assert.doesNotMatch(section, /<LoadFailed\b[^>]*\boffline\b/);
    assert.match(section, /reconnectWatch\(offline\)/);
    assert.match(
      section,
      /if \(reconnected\.current\(offline\)\) retry\.current\(\);/,
    );
  });

  it("the section offline note keeps --space-md from the content below it (Ink on #761)", () => {
    assert.match(
      read("states.css"),
      /\.state-section-offline \{\s*margin-bottom: var\(--space-md\);\s*\}/,
    );
    assert.match(
      fn(states, "export function OfflineNote"),
      /className=\{`auth-note tone-neutral state-offline\$\{className \? ` \$\{className\}` : ""\}`\}/,
    );
  });

  const sites: [string, string][] = [
    ["work-orders/ChecklistSection.tsx", "words.loadOfflineBody"],
    ["comments/Thread.tsx", 't("web.comments.loadOfflineBody")'],
    ["cost/AssetCostSection.tsx", "words.loadOfflineBody"],
    ["cost/CostSection.tsx", "words.loadOfflineBody"],
    ["meters/MeterScreens.tsx", 't("web.meters.offlineBody")'],
  ];
  for (const [page, offlineBody] of sites)
    it(`${page} uses SectionLoadFailed with its own offline body, never the whole-view block`, () => {
      const source = read(page);
      assert.doesNotMatch(source, /<LoadFailed\b/);
      const block = source.match(/<SectionLoadFailed\b[\s\S]*?\/>/)?.[0];
      assert.ok(block, `${page} has no SectionLoadFailed`);
      assert.match(block, /\boffline=\{!(?:\w+\.)?online\}/, block);
      assert.ok(block.includes(`offlineBody={${offlineBody}}`), block);
      assert.match(block, /\bonRetry=/, block);
      assert.doesNotMatch(block, /body=\{[^}]*\? /, block);
    });

  it("the section offline bodies say Connect to Hum to load …", () => {
    for (const [key, text] of [
      [
        "web.checklist-copy.checklistCopy.loadOfflineBody",
        "Connect to Hum to load the checklist.",
      ],
      ["web.comments.loadOfflineBody", "Connect to Hum to load comments."],
      ["web.cost.loadOfflineBody", "Connect to Hum to load cost."],
      ["web.meters.offlineBody", "Connect to Hum to load readings."],
      [
        "web.request-links-copy.requestLinksCopy.codesOfflineBody",
        "Connect to Hum to load QR codes.",
      ],
    ] as const)
      assert.equal(t(key), text, key);
  });
});

describe("Leftovers after #722, Ink's rulings (#738)", () => {
  it("Conflict Inbox offline with nothing loaded says Connect to Hum; the saved-choices body stays online", () => {
    const page = read("conflicts/ConflictInboxPage.tsx");
    assert.match(
      page,
      /body=\{online \? copy\.loadFailedBody : copy\.loadOfflineBody\}\s+offline=\{!online\}/,
    );
    assert.equal(
      t("web.conflicts-copy.conflictsCopy.loadOfflineBody"),
      "Connect to Hum to load the Conflict Inbox.",
    );
    assert.equal(
      t("web.conflicts-copy.conflictsCopy.loadFailedBody"),
      "Your choices so far are saved. Nothing was lost.",
    );
  });

  for (const page of [
    "hold-reasons/HoldReasonsPage.tsx",
    "close-out/CloseOutSettingsPage.tsx",
  ])
    it(`${page}: the online load error uses the shared server body`, () => {
      const source = read(page);
      assert.match(
        source,
        /body=\{online \? statesCopy\.serverBody : words\.loadOfflineBody\}/,
      );
      assert.doesNotMatch(source, /words\.loadFailedBody/);
    });

  it("the old Hum didn’t answer bodies are gone", () => {
    for (const key of [
      "web.hold-reasons-copy.holdReasonsCopy.loadFailedBody",
      "web.close-out-settings-copy.closeOutSettingsCopy.loadFailedBody",
    ])
      assert.equal(t(key as never), key);
  });

  it("Notification settings: offline after a failed load shows the offline note alone, no Try again", () => {
    const page = read("notifications/NotificationSettingsPage.tsx");
    // Its panel, with the reason and the way on, is only drawn while online.
    assert.match(
      page,
      /\{editor \|\| \(online && problem !== "noAccess"\) \? \(\s*<section className="form-panel/,
    );
    assert.match(page, /problem === "load" \? \(\s*<LoadFailed/);
    assert.match(page, /\{online && problem === "changed" \? \(\s*<TryAgain/);
    assert.doesNotMatch(page, /<TryAgain\s+disabled=\{!online\}/);
  });
});

describe("Other blocks (#726 #732)", () => {
  it("Close-out: the offline note has no Try again and reloads on reconnect", () => {
    const section = read("work-orders/CloseOutSection.tsx");
    assert.match(section, /<OfflineNote\s+body=\{words\.offlineBody\}/);
    assert.match(section, /reconnectWatch\(!online\)/);
    assert.doesNotMatch(
      section,
      /onTryAgain|words\.offlineTitle|words\.tryAgain/,
    );
    for (const caller of [
      "work-orders/WorkOrdersPage.tsx",
      "guest/GuestShell.tsx",
    ]) {
      assert.match(read(caller), /onReconnect=\{/, caller);
      assert.doesNotMatch(read(caller), /onTryAgain=\{/, caller);
    }
  });

  it("Other cost dialog: the shared Try again online only, reload on reconnect", () => {
    const dialog = read("cost/OtherCostDialog.tsx");
    assert.match(dialog, /<TryAgain onClick=\{onRefresh\} \/>/);
    assert.doesNotMatch(dialog, /words\.tryAgain|words\.loadFailed\b/);
    assert.match(
      dialog,
      /online \? words\.refreshFailed : words\.loadOfflineBody/,
    );
    assert.match(dialog, /reconnectWatch\(!online\)/);
  });

  it("Notifications: the empty list is EmptyView (#732)", () => {
    const list = read("notifications/NotificationList.tsx");
    assert.match(list, /<EmptyView\b/);
    assert.doesNotMatch(list, /notif-empty/);
  });
});

describe("Loading: one skeleton class (#728)", () => {
  it("no page draws the old .skeleton", () => {
    const offenders = [...filesUnder(src, ".tsx"), ...filesUnder(src, ".ts")]
      .filter((path) =>
        /className=\{?["`]skeleton[\s"`]/.test(readFileSync(path, "utf8")),
      )
      .map(relative);
    assert.deepEqual(offenders, []);
  });

  it("no stylesheet keeps a .skeleton rule", () => {
    const offenders = filesUnder(src, ".css")
      .filter((path) =>
        /(?:^|[^\w-])\.skeleton(?![\w-])/m.test(readFileSync(path, "utf8")),
      )
      .map(relative);
    assert.deepEqual(offenders, []);
  });

  it("sized bars still beat the 12px default from states.css", () => {
    const css = filesUnder(src, ".css")
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    for (const name of [
      "at-skeleton-block",
      "at-skeleton-chip",
      "at-skeleton-plate",
      "at-skeleton-tile",
      "cl-skeleton",
      "co-skeleton",
      "loc-skeleton-title",
      "notif-skeleton-icon",
    ])
      assert.match(css, new RegExp(`\\.hum-skeleton\\.${name} \\{`), name);
  });
});

describe("Dead CSS is gone (#729 #732)", () => {
  const gone: [string, string[]][] = [
    ["asset-types.css", ["at-failed"]],
    [
      "notifications.css",
      [
        "notif-error",
        "notif-error-title",
        "notif-link",
        "notif-empty",
        "notif-empty-title",
        "notif-empty-body",
      ],
    ],
    ["flags.css", ["flg-empty-title", "flg-empty"]],
  ];
  for (const [file, names] of gone)
    for (const name of names)
      it(`${file} drops .${name}`, () => {
        assert.doesNotMatch(read(file), new RegExp(`\\.${name}(?![\\w-])`));
      });
});

describe("copy (#726 #735 #743)", () => {
  it("names what didn’t load as Couldn’t load …, with no full stop", () => {
    for (const [key, text] of [
      [
        "web.request-links-copy.requestLinksCopy.codesFailedTitle",
        "Couldn’t load QR codes",
      ],
      [
        "web.checklist-copy.checklistCopy.loadFailedTitle",
        "Couldn’t load the checklist",
      ],
      ["web.comments.loadFailedTitle", "Couldn’t load comments"],
      ["web.flags-copy.flagsCopy.loadFailedTitle", "Couldn’t load flags"],
      ["web.meters.loadFailedTitle", "Couldn’t load readings"],
    ] as const)
      assert.equal(t(key), text, key);
  });

  it("offline with nothing loaded says Connect to Hum to load …", () => {
    for (const [key, text] of [
      [
        "web.request-links-copy.requestLinksCopy.loadOfflineBody",
        "Connect to Hum to load request links.",
      ],
      [
        "web.request-links-copy.requestLinksCopy.codesOfflineBody",
        "Connect to Hum to load QR codes.",
      ],
      [
        "web.triage-copy.triageCopy.loadOfflineBody",
        "Connect to Hum to load requests.",
      ],
      [
        "web.schedule-copy.scheduleCopy.loadOfflineBody",
        "Connect to Hum to load crews and shifts.",
      ],
      [
        "web.checklist-copy.checklistCopy.loadOfflineBody",
        "Connect to Hum to load the checklist.",
      ],
      ["web.comments.loadOfflineBody", "Connect to Hum to load comments."],
      [
        "web.flags-copy.flagsCopy.loadOfflineBody",
        "Connect to Hum to load flags.",
      ],
      ["web.week-pm.loadOfflineBody", "Connect to Hum to load the week."],
    ] as const)
      assert.equal(t(key), text, key);
    assert.equal(
      t("web.work-orders-copy.workOrdersCopy.openOfflineBody", {
        code: t("web.work-orders-copy.workOrdersCopy.thisWorkOrder"),
      }),
      "Connect to Hum to load this work order.",
    );
  });

  it("a sentence beside a button keeps its full stop", () => {
    assert.equal(t("web.cost.refreshFailed"), "Couldn’t load cost.");
  });
});
