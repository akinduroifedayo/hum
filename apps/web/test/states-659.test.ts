import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { reconnectWatch } from "../src/shell/reconnect.ts";
import { workOrdersCopy } from "../src/work-orders-copy.ts";

// DESIGN.md Empty, Loading, Error and Offline (with Plate illustrations), on
// the web pages #659, #661, #662, #664, #668 and #677 name. The blocks live in
// shell/States.tsx; these checks read the pages' source, since tests can't
// import .tsx.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/** Every `Try again` button on these pages goes through the shared block. */
const retryButton =
  /<button[^>]*>\s*(?:<Icon[^>]*\/>\s*)?\{[^}]*\.(?:tryAgain|retry)\}\s*<\/button>/;

describe("Error: pill, title, body and Try again with the sync icon (#662, #664, #677)", () => {
  const states = read("shell/States.tsx");

  it("draws the pill, the sync icon and the offline glyph in one place", () => {
    assert.match(states, /export function LoadFailed\(/);
    assert.match(states, /export function TryAgain\(/);
    assert.match(states, /<Badge color="redline"/);
    assert.match(states, /<Icon id="refresh" size=\{14\} \/>/);
    // The no-connection glyph only when offline (#677).
    assert.match(states, /offline \? \(?\s*<Icon id="wifi-off"/);
  });

  for (const page of [
    "ai/AiSettingsPage.tsx",
    "priority/PrioritySettingsPage.tsx",
    "conflicts/ConflictInboxPage.tsx",
    "notifications/NotificationList.tsx",
    "shell/WorkSheet.tsx",
    "work-orders/WorkOrdersPage.tsx",
    "asset-types/AssetTypesPage.tsx",
    "labour/LabourSettingsPage.tsx",
    "people/PeoplePage.tsx",
    "audit/AuditTrailPage.tsx",
  ]) {
    it(`${page} shows its load error through LoadFailed`, () => {
      const source = read(page);
      assert.match(source, /<LoadFailed\b/);
      assert.doesNotMatch(source, retryButton);
    });
  }

  for (const page of [
    "close-out/CloseOutSettingsPage.tsx",
    "hold-reasons/HoldReasonsPage.tsx",
    "guest/GuestShell.tsx",
    "notifications/NotificationSettingsPage.tsx",
  ]) {
    it(`${page} uses the shared Try again`, () => {
      const source = read(page);
      assert.match(source, /<(?:TryAgain|LoadFailed)\b/);
      assert.doesNotMatch(source, retryButton);
    });
  }

  it("asset details, a section of the open asset, fail through SectionLoadFailed (#664)", () => {
    const source = read("locations/AssetPage.tsx");
    assert.match(source, /<SectionLoadFailed\b/);
    assert.match(source, /offline=\{!assets\.online\}/);
    assert.match(source, /onRetry=\{assets\.reloadDetail\}/);
    // A record that's gone isn't a load failure: it keeps its own words,
    // with the shared Try again rather than a hand-rolled button.
    assert.match(
      source,
      /words\.assetGone\}<\/p>\s*<TryAgain onClick=\{assets\.reloadDetail\}/,
    );
  });

  it("People and Audit pick the body by connection, online meaning the server (#664)", () => {
    assert.match(read("people/PeoplePage.tsx"), /statesCopy\.serverBody/);
    // The failure is the People body's one heading: the page has no other h1.
    assert.match(
      read("people/PeoplePage.tsx"),
      /<LoadFailed\s+className="sites-failed"\s+level=\{1\}/,
    );
    assert.match(read("audit/AuditTrailPage.tsx"), /offline=\{!online\}/);
    // Audit's centred empty-state class would centre the block around the
    // shared state's left-aligned pill, title and Try again (Ink, #815).
    assert.doesNotMatch(
      read("audit/AuditTrailPage.tsx"),
      /<LoadFailed\s+className="audit-state"/,
    );
  });

  it("AI and Priority no longer say a save failed, or show the offline icon online", () => {
    for (const page of [
      "ai/AiSettingsPage.tsx",
      "priority/PrioritySettingsPage.tsx",
    ]) {
      const source = read(page);
      assert.doesNotMatch(
        source,
        /icon="wifi-off"\s+title=\{\w+\.loadFailed\}/,
      );
      assert.match(source, /loadFailureBody\(online\)/);
    }
  });
});

describe("Loading: static skeleton on the first online load (#661)", () => {
  for (const page of [
    "close-out/CloseOutSettingsPage.tsx",
    "hold-reasons/HoldReasonsPage.tsx",
    "labour/LabourSettingsPage.tsx",
    "notifications/NotificationSettingsPage.tsx",
  ]) {
    it(`${page} shows a skeleton, not Loading… text`, () => {
      const source = read(page);
      assert.match(source, /<SkeletonLines\b/);
      assert.doesNotMatch(
        source,
        /web\.labour\.loading"\)|words\.loading\}|CloseOutSettingsPage\.CloseOutSettingsPage"\)|HoldReasonsPage\.HoldReasonsPage"\)/,
      );
    });
  }

  it("draws 12px bars on the tray colour, radius 6", () => {
    const css = read("states.css");
    const rule = css.slice(css.indexOf(".hum-skeleton {"));
    assert.match(rule, /height: 12px;/);
    assert.match(rule, /border-radius: var\(--radius-status\);/);
    assert.match(rule, /background: var\(--bg-tray\);/);
    assert.match(read("main.tsx"), /import "\.\/states\.css";/);
  });
});

describe("Offline: the neutral note with the glyph and No connection (#668)", () => {
  for (const page of [
    "notifications/NotificationSettingsPage.tsx",
    "labour/LabourSettingsPage.tsx",
    "guest/GuestShell.tsx",
  ]) {
    it(`${page} uses OfflineNote`, () => {
      assert.match(read(page), /<OfflineNote\b/);
    });
  }

  it("the glyph is amber in light and secondary in dark", () => {
    const css = read("states.css");
    assert.match(
      css,
      /\.state-offline > \.shell-icon \{[^}]*color: var\(--signal-amber\);/,
    );
    assert.match(
      css,
      /\[data-theme="dark"\] \.state-offline > \.shell-icon \{[^}]*color: var\(--text-secondary\);/,
    );
    assert.match(
      css,
      /:root:not\(\[data-theme="light"\]\) \.state-offline > \.shell-icon \{[^}]*color: var\(--text-secondary\);/,
    );
  });

  it("titles say No connection, with no full stop", () => {
    assert.equal(t("web.states.noConnection"), "No connection");
  });
});

describe("Empty (whole view) (#659)", () => {
  it("a new site's Assets view shows the Plate scene, light only", () => {
    const sheet = read("shell/WorkSheet.tsx");
    assert.match(sheet, /<EmptyView\s+art="plate"/);
    const css = read("states.css");
    assert.match(
      css,
      /\[data-theme="dark"\] \.state-plate \{\s*display: none;/,
    );
    assert.match(
      css,
      /:root:not\(\[data-theme="light"\]\) \.state-plate \{\s*display: none;/,
    );
    assert.match(read("shell/States.tsx"), /plateScenes\.emptyLight/);
  });

  it("the Conflict Inbox empty is the flat quiet line, with no tile or 0 chip (#822)", () => {
    const inbox = read("conflicts/ConflictInboxPage.tsx");
    assert.doesNotMatch(inbox, /inbox-zero|<EmptyView/);
    assert.match(inbox, /<QuietLine text=\{copy\.emptyTitle\} \/>/);
    assert.match(inbox, /<QuietLine text=\{copy\.reviewEmptyTitle\} \/>/);
  });

  it("the quiet line is the 20px check and the sentence in Section title type, nothing around it (#822)", () => {
    const states = read("shell/States.tsx");
    const quiet = states.slice(
      states.indexOf("export function QuietLine"),
      states.indexOf("export function LoadFailedPill"),
    );
    assert.match(
      quiet,
      /<p className="hum-type-title-section state-quiet">\s*<Icon id="check" size=\{20\} \/>/,
    );
    assert.doesNotMatch(quiet, /hum-btn|state-tile|state-plate|next/);
    assert.doesNotMatch(states, /NextPlaceRow|state-next-row/);
    const css = read("states.css");
    const rule = (selector: string) =>
      css.slice(css.indexOf(`${selector} {`)).split("}")[0] ?? "";
    assert.match(rule(".state-quiet"), /align-items: flex-start;/);
    assert.match(rule(".state-quiet"), /gap: 10px;/);
    assert.match(rule(".state-quiet"), /margin: 18px 0 0;/);
    assert.match(rule(".state-quiet"), /color: var\(--text-primary\)/);
    assert.doesNotMatch(rule(".state-quiet"), /border|background|center/);
    assert.match(
      rule(".state-quiet .shell-icon"),
      /color: var\(--signal-clear-text\)/,
    );
    assert.match(
      rule(".state-quiet .shell-icon"),
      /margin-block: calc\(\(1lh - 20px\) \/ 2\)/,
    );
  });

  it("the quiet line reads as plain text: the check hidden, no status role or heading (#822)", () => {
    const states = read("shell/States.tsx");
    const quiet = states.slice(
      states.indexOf("export function QuietLine"),
      states.indexOf("export function LoadFailedPill"),
    );
    assert.doesNotMatch(quiet, /role=|aria-live|<h[1-6]/);
    assert.match(
      read("shell/Icon.tsx"),
      /className="shell-icon"[\s\S]{0,400}aria-hidden="true"/,
    );
  });

  it("a work order search with no match is text only, with Clear search as the secondary (#822)", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    const pane = read("work-orders/QueuePane.tsx");
    const beside = pane.slice(pane.indexOf("{narrowed || searching ? ("));
    assert.match(
      beside.slice(0, 400),
      /<p>\{t\("web\.orderPage\.noMatch"\)\}<\/p>\s*<button\s+type="button"\s+className="hum-btn hum-btn--secondary"\s+onClick=\{clearAll\}/,
    );
    assert.doesNotMatch(beside.slice(0, 400), /art=|onNew/);
    const list = page.slice(page.indexOf("const noMatches ="));
    assert.match(
      list.slice(0, 140),
      /<EmptyView\s+className="wo-empty"\s+title=/,
    );
    assert.match(list.slice(0, 600), /\{words\[empty\.reset\]\}/);
    assert.doesNotMatch(list.slice(0, 600), /art=|onNew/);
  });

  it("a work order search with no match names the view and site searched, in the full list", () => {
    assert.equal(workOrdersCopy.noResults("pump 4"), "No results for “pump 4”");
    assert.equal(
      workOrdersCopy.searchScope("open", "North Works"),
      "Searching open work orders at North Works.",
    );
    assert.equal(
      workOrdersCopy.searchScope("closed", "North Works"),
      "Searching closed and cancelled work orders at North Works.",
    );
    assert.ok(!("noMatches" in workOrdersCopy));
    const page = read("work-orders/WorkOrdersPage.tsx");
    const at = page.indexOf("const noMatches =");
    const list = page.slice(at, at + 1200);
    assert.match(list, /words\.noResults\(query\.trim\(\)\)/);
    assert.match(
      list,
      /body=\{\s*empty\.kind === "search"\s*\? words\.searchScope\(shown, siteName\)\s*: undefined\s*\}/,
    );
  });

  it("closed and cancelled with nothing in it is text only (DESIGN.md, quiet and empty)", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    const at = page.indexOf('empty?.kind === "closed"');
    const closed = page.slice(at, at + 400);
    assert.match(
      closed,
      /<EmptyView\s+className="wo-empty"\s+title=\{words\.emptyClosedTitle\}\s+body=\{words\.emptyClosedBody\}\s+\/>/,
    );
  });

  it("the open list with nothing filtered is the quiet line; the header keeps New work order (#822)", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    assert.match(
      page,
      /empty\?\.kind === "allDone" \? \(\s*<QuietLine text=\{words\.emptyOpenTitle\} \/>/,
    );
    assert.doesNotMatch(page, /words\.emptyOpenBody/);
  });

  it("People filtered to nothing: one line and Clear filters, no scope hint (#822, #1353)", () => {
    const page = read("people/PeoplePage.tsx");
    assert.match(
      page,
      /<p className="hum-type-title-section people-empty-title">\s*\{peopleCopy\.noMatches\(filter\.query\.trim\(\)\)\}\s*<\/p>\s*<button\s+type="button"\s+className="hum-btn hum-btn--secondary"\s+onClick=\{\(\) => onFilter\(NO_FILTER\)\}\s*>\s*\{peopleCopy\.clearFilters\}/,
    );
    assert.doesNotMatch(page, /peopleCopy\.searchScope/);
    const css = read("people.css");
    assert.match(
      css.slice(css.indexOf(".people-empty {")).split("}")[0] ?? "",
      /color: var\(--text-secondary\)/,
    );
  });
});

describe("copy (#664, #677, #668)", () => {
  it("names what didn’t load as Couldn’t load …, with no full stop", () => {
    assert.equal(t("web.cost.loadFailedTitle"), "Couldn’t load cost");
    assert.equal(
      t("web.notifications.loadFailedTitle"),
      "Couldn’t load notifications",
    );
    assert.equal(
      t("web.assets-copy.assetsCopy.listFailedTitle"),
      "Couldn’t load assets",
    );
    assert.equal(
      t("web.locations-copy.locationsCopy.loadFailedTitleV2"),
      "Couldn’t load locations",
    );
    assert.equal(
      t("web.triage-copy.triageCopy.loadFailedTitleV2"),
      "Couldn’t load requests",
    );
    assert.equal(
      t("web.labour.loadFailedTitle"),
      "Couldn’t load labour and cost",
    );
    assert.equal(
      t("web.people-copy.peopleCopy.loadFailedTitle"),
      "Couldn’t load people",
    );
    assert.equal(
      t("web.assets-copy.assetsCopy.detailFailedTitle"),
      "Couldn’t load asset details",
    );
    assert.equal(
      t("web.audit-copy.auditCopy.failedLoadTitle"),
      "Couldn’t load the audit trail",
    );
    assert.equal(t("web.states.loadFailed"), "Load failed");
  });

  it("an online settings load error says the server failed, not a save", () => {
    const server = "Hum couldn’t reach the server. Nothing was changed.";
    assert.equal(t("web.states.serverBody"), server);
    assert.equal(
      t("web.ai-copy.aiCopy.loadOfflineBody"),
      "Connect to Hum to load AI settings.",
    );
    assert.equal(
      t("web.priority-copy.priorityCopy.loadOfflineBody"),
      "Connect to Hum to load priority settings.",
    );
  });

  it("offline notes don't repeat No connection in the body", () => {
    assert.equal(
      t("web.labour.offlineBody"),
      "Connect to Hum to load settings, save changes or export.",
    );
    assert.equal(
      t("web.states.connectWorkOrders"),
      "Connect to Hum to load work orders.",
    );
    assert.equal(
      t("web.states.connectGuestWork"),
      "Connect to Hum to load your work.",
    );
  });

  it("notifications: Connect to Hum offline, the list body online", () => {
    assert.equal(
      t("web.notifications.loadOfflineBody"),
      "Connect to Hum to load notifications.",
    );
    assert.match(
      read("notifications/NotificationList.tsx"),
      /online \? words\.loadFailedBody : words\.loadOfflineBody/,
    );
  });

  it("work orders: the server body online, Connect to Hum offline", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    assert.match(
      page,
      /=== "server"\s*\?\s*statesCopy\.serverBody\s*:\s*statesCopy\.connectWorkOrders/,
    );
    const guest = read("guest/GuestShell.tsx");
    assert.match(
      guest,
      /offline\s*\?\s*statesCopy\.connectGuestWork\s*:\s*statesCopy\.serverBody/,
    );
  });
});

describe("offline with nothing loaded: no Try again, reload on reconnect (#662)", () => {
  const states = read("shell/States.tsx");

  it("Try again only shows online", () => {
    assert.match(states, /\{onRetry && !offline \? \(/);
  });

  it("an offline load error reloads when its offline flag turns false, not on a window listener", () => {
    assert.match(
      states,
      /const reconnected = useRef\(reconnectWatch\(offline\)\);/,
    );
    assert.match(
      states,
      /useEffect\(\(\) => \{\s*if \(reconnected\.current\(offline\)\) retry\.current\?\.\(\);\s*\}, \[offline\]\);/,
    );
    assert.doesNotMatch(states, /addEventListener\("online"|onReconnect\(/);
  });

  it("reconnectWatch fires once per offline-to-online change, never on mount", () => {
    const online = reconnectWatch(false);
    assert.equal(online(false), false);
    const watch = reconnectWatch(true);
    assert.equal(watch(true), false);
    assert.equal(watch(false), true);
    assert.equal(watch(false), false);
    assert.equal(watch(true), false);
    assert.equal(watch(false), true);
  });

  it("reloads on reconnect even when the app's connection store hears `online` first", () => {
    // The real order: the store subscribes at start-up, so its listener runs
    // first, and React re-renders (and runs effects) before the next listener.
    // A listener the view adds would be removed in that re-render and skipped.
    const target = new EventTarget();
    let offline = true;
    let reloads = 0;
    const watch = reconnectWatch(offline);
    const render = () => {
      if (watch(offline)) reloads += 1;
    };
    target.addEventListener("online", () => {
      offline = false;
      render();
    });
    target.dispatchEvent(new Event("online"));
    assert.equal(reloads, 1);
  });

  it("notifications: the feed hands its load error the offline flag and retry", () => {
    const source = read("notifications/NotificationList.tsx");
    assert.match(
      source,
      /<LoadError online=\{n\.online\} onRetry=\{n\.retry\}/,
    );
    assert.match(
      source,
      /<LoadFailed\b[^>]*offline=\{!online\}[^>]*onRetry=\{onRetry\}/,
    );
  });

  it("upgrade orders reload on reconnect and offer retry only on online failure", () => {
    const source = read("notifications/NotificationList.tsx");
    const details = source.match(
      /!options\.online && !page \? \((.*?)\) : options\.online && status === "failed" \? \((.*?)\) :/s,
    );
    assert.ok(details?.[1] && details[2]);
    assert.match(
      details[1],
      /<LoadFailed\s+offline\s+[^>]*body=\{statesCopy\.connectWorkOrders\}/,
    );
    assert.doesNotMatch(details[1], /onRetry|<TryAgain/);
    assert.match(details[2], /<TryAgain onClick=\{more\}/);

    const hook = read("notifications/useUpgradeOrders.ts");
    assert.match(
      hook,
      /if \(online\) void read\(\);[\s\S]*?\}, \[[^\]]*\bonline\b/,
    );
  });

  for (const page of [
    "ai/AiSettingsPage.tsx",
    "priority/PrioritySettingsPage.tsx",
    "close-out/CloseOutSettingsPage.tsx",
    "hold-reasons/HoldReasonsPage.tsx",
    "shell/WorkSheet.tsx",
    "work-orders/WorkOrdersPage.tsx",
    "guest/GuestShell.tsx",
  ]) {
    it(`${page} hands its load error the offline flag and its reload`, () => {
      const source = read(page);
      for (const block of source.match(/<LoadFailed\b[\s\S]*?\/>/g) ?? []) {
        assert.match(block, /\boffline=/, `${page}: ${block}`);
        assert.match(block, /\bonRetry=/, `${page}: ${block}`);
      }
      assert.match(source, /<LoadFailed\b/);
    });
  }

  for (const page of [
    "guest/GuestShell.tsx",
    "work-orders/WorkOrdersPage.tsx",
    "asset-types/AssetTypesPage.tsx",
    "shell/WorkSheet.tsx",
    "labour/LabourSettingsPage.tsx",
  ]) {
    it(`${page} decides offline from the connection, not the last failure`, () => {
      const source = read(page);
      assert.doesNotMatch(source, /loadFailureBody\([^)]*,/);
      assert.doesNotMatch(
        source,
        /offline: got\.error\.error === "no_connection"/,
      );
      for (const block of source.match(/<(?:LoadFailed|Retry)\b[\s\S]*?\/>/g) ??
        []) {
        if (/\boffline=/.test(block))
          assert.match(
            block,
            /\boffline=\{(?:!(?:\w+\.)?online|offline)\}/,
            `${page}: ${block}`,
          );
      }
    });
  }

  it("Meters with no cache offline: the inset note, no Try again (a section of the open asset, Ink on #761)", () => {
    const meters = read("meters/MeterScreens.tsx");
    assert.match(
      meters,
      /if \(!loaded && !savedAt && \(!online \|\| failed\)\)\s*return \(\s*<SectionLoadFailed\b[\s\S]*?offlineBody=\{t\("web\.meters\.offlineBody"\)\}\s+offline=\{!online\}\s+onRetry=\{retry\}/,
    );
    assert.equal(
      t("web.meters.offlineBody"),
      "Connect to Hum to load readings.",
    );
    assert.doesNotMatch(meters, /web\.meters\.offlineNoCache/);
  });

  it("Labour keeps its own reload on reconnect and no Try again offline", () => {
    const labour = read("labour/LabourSettingsPage.tsx");
    assert.match(labour, /onRetry=\{online \? /);
    assert.match(labour, /if \(online && canRead\) void reload\(\);/);
  });
});

describe("layout found in the before/after shots (#662, #677)", () => {
  it("a centred load error centres the Load failed pill too", () => {
    assert.match(
      read("states.css"),
      /\.state-failed\.is-centred > \.state-failed-pill \{\s*justify-self: center;/,
    );
  });

  it("AI and Priority load errors sit in a panel of their page", () => {
    for (const page of [
      "ai/AiSettingsPage.tsx",
      "priority/PrioritySettingsPage.tsx",
    ])
      assert.match(
        read(page),
        /className="settings-page">[\s\S]*?<div className="form-panel">\s*<LoadFailed/,
        page,
      );
  });
});
