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
    "work-orders/ChecklistSection.tsx",
    "comments/Thread.tsx",
    "flags/FlagsUI.tsx",
    "cost/AssetCostSection.tsx",
    "planner/PlannerWeekPage.tsx",
    "meters/MeterScreens.tsx",
  ];
  for (const page of sites) {
    it(`${page} uses LoadFailed with the live offline flag and its reload`, () => {
      const source = read(page);
      const blocks = loadFailedBlocks(source);
      assert.ok(blocks.length > 0, `${page} has no LoadFailed`);
      for (const block of blocks) {
        assert.match(block, /\bonRetry=/, `${page}: ${block}`);
        // The meters' cached-nothing branch is offline by construction.
        if (/^<LoadFailed\s+offline\s/.test(block)) continue;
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
    assert.equal(loadFailedBlocks(page).length, 2);
    assert.match(page, /<OfflineNote\s+body=\{words\.offlineBody\}/);
    // Offline with nothing loaded says Connect to Hum, not the saved-copy note.
    assert.doesNotMatch(page, /: words\.offlineBody\}/);
    assert.doesNotMatch(page, /words\.tryAgain/);
    assert.doesNotMatch(page, /<p className="ai-muted" role="status">/);
    assert.match(page, /<SkeletonLines\b/);
  });

  it("Triage: the error only when nothing loaded, the shared Try again on a refresh, the check tile empty", () => {
    const page = read("requests/TriagePage.tsx");
    assert.match(page, /title=\{words\.loadFailedTitle\}/);
    assert.match(page, /<TryAgain onClick=\{reload\} \/>/);
    assert.doesNotMatch(page, /words\.tryAgain/);
    assert.match(
      page,
      /<EmptyView\s+art=\{\{ icon: "check-circle", tone: "clear" \}\}/,
    );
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

  it("Flags: LoadFailed and the whole-view empty", () => {
    const page = read("flags/FlagsUI.tsx");
    assert.match(page, /offline=\{!site\.online\}/);
    assert.doesNotMatch(page, /loc-failed|flg-empty-title/);
    assert.match(
      page,
      /<EmptyView\s+art="plate"\s+title=\{words\.emptyTitle\}/,
    );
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

  it("Meters: the online first-load failure is LoadFailed, the refresh note keeps the shared Try again (#743)", () => {
    const meters = fn(read("meters/MeterScreens.tsx"), "function LoadingState");
    assert.match(
      meters,
      /if \(failed && !loaded\)\s*return \(\s*<LoadFailed\s+title=\{t\("web\.meters\.loadFailedTitle"\)\}/,
    );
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
    const at = page.indexOf('<div className="wo-table-wrap">');
    const note = page.slice(at, page.indexOf("<table", at));
    assert.match(
      note,
      /list\.kind === "failed" && !online \? \(\s*<OfflineNote body=\{words\.listOfflineBody\} \/>/,
    );
    assert.equal(note.match(/<TryAgain\b/g)?.length, 1);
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
    ["flags.css", ["flg-empty-title"]],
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
      [
        "web.planner-week-copy.plannerWeekCopy.loadOfflineBody",
        "Connect to Hum to load the planner’s week.",
      ],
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
