import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import { labelCopy } from "../src/labels/copy.ts";
import {
  barMaxScale,
  barShowsTitle,
  barText,
  chevronOnly,
  headerLayout,
  iconBarLayout,
  scanBarLayout,
  screenBarPillLayout,
  touchTarget,
} from "../src/shell/layout.ts";
import { type SyncState, syncPill } from "../src/shell/sync.ts";

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** React Native's iOS font scales: Large, XXXL, AX1 and AX5. */
const ios = { large: 1, xxxl: 1.353, ax1: 1.786, ax5: 3.571 };

const uploading = syncPill({ kind: "uploading", done: 0, total: 2 }).label;

describe("the sync pill at every text size (#263)", () => {
  it("drops only the suffix, keeping the state word, and never shortens Saved on device", () => {
    const cases: [SyncState, string][] = [
      [{ kind: "uploading", done: 0, total: 2 }, "Uploading"],
      [{ kind: "synced", ago: "just-now" }, "Synced"],
      [{ kind: "synced", ago: { seconds: 54 } }, "Synced"],
      [{ kind: "queued", count: 2 }, "Queued"],
      [{ kind: "needs-review", count: 1 }, "Needs review"],
      [{ kind: "needs-review", count: 3 }, "Needs review"],
      [{ kind: "saved-on-device" }, "Saved on device"],
    ];
    assert.deepEqual(
      cases.map(([state]) => syncPill(state).word),
      cases.map(([, word]) => word),
    );
    const saved = syncPill({ kind: "saved-on-device" });
    assert.equal(saved.word, saved.label);
  });

  it("always reads the full label to VoiceOver and TalkBack", () => {
    assert.equal(
      syncPill({ kind: "uploading", done: 0, total: 2 }).spokenLabel,
      "Sync: Uploading, 0 of 2 changes sent",
    );
    const parts = source("../src/shell/parts.tsx");
    assert.match(parts, /accessibilityLabel=\{p\.spokenLabel\}/);
  });

  it("grows its label to 15pt mono on iOS and 1.3× on Android, then holds", () => {
    assert.equal(barMaxScale("ios", "pill") * nativeType.ios.meta.size, 15);
    assert.equal(barMaxScale("android", "pill"), 1.3);
    const bar = (fontScale: number, windowWidth: number) =>
      iconBarLayout({
        platform: "ios",
        fontScale,
        windowWidth,
        actions: true,
        pillLabel: uploading,
      }).pill;
    assert.equal(bar(ios.ax1, 375), "full");
    assert.equal(bar(ios.ax5, 375), "full", "the label holds at 15pt");
    const parts = source("../src/shell/parts.tsx");
    assert.match(parts, /<BarText label="pill"/);
  });

  it("drops the suffix only where the full label doesn't fit", () => {
    const record = {
      platform: "ios",
      fontScale: ios.ax5,
      actions: true,
      pillLabel: uploading,
    } as const;
    assert.equal(iconBarLayout({ ...record, windowWidth: 375 }).pill, "full");
    assert.equal(iconBarLayout({ ...record, windowWidth: 320 }).pill, "word");
    assert.equal(
      iconBarLayout({ ...record, windowWidth: 320, actions: false }).pill,
      "full",
    );

    const shell = (
      fontScale: number,
      pillLabel = uploading,
      windowWidth = 375,
    ) =>
      headerLayout({
        platform: "ios",
        fontScale,
        windowWidth,
        siteCode: "D02",
        pillLabel,
      }).pill;
    assert.equal(shell(ios.large), "full");
    assert.equal(shell(ios.ax5), "word");
    assert.equal(shell(ios.ax1, "Queued · 2"), "full");
    assert.equal(
      shell(ios.ax5, uploading, 390),
      "full",
      "the site chip holds at its cap, leaving the pill room",
    );

    const screen = {
      platform: "android",
      fontScale: 2,
      windowWidth: 411,
      action: "",
      trailing: true,
      pillLabel: uploading,
    } as const;
    assert.equal(screenBarPillLayout(screen).pill, "full");
    assert.equal(
      screenBarPillLayout({ ...screen, windowWidth: 280 }).pill,
      "word",
    );
  });

  it("keeps the scanner title visible before fitting the sync suffix", () => {
    const fresh = syncPill({ kind: "synced", ago: "just-now" });
    const stale = syncPill({ kind: "synced", ago: { seconds: 8 } });
    const scanner = {
      platform: "android",
      windowWidth: 411,
      title: labelCopy.scan,
      pillLabel: fresh.label,
    } as const;
    for (const fontScale of [1.3, 2]) {
      assert.equal(scanBarLayout({ ...scanner, fontScale }).pill, "word");
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, windowWidth: 415 }).pill,
        "word",
        "the scanner's wider gaps also need room",
      );
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, pillLabel: stale.label }).pill,
        "full",
      );
      assert.equal(
        scanBarLayout({ ...scanner, fontScale, windowWidth: 440 }).pill,
        "full",
      );
    }
    assert.equal(scanBarLayout({ ...scanner, fontScale: 1 }).pill, "full");
    assert.equal(
      scanBarLayout({
        ...scanner,
        platform: "ios",
        fontScale: ios.ax5,
        windowWidth: 375,
        pillLabel: stale.label,
      }).pill,
      "full",
    );
  });

  it("shows the iOS back chevron alone from AX1, read as Back to the parent", () => {
    assert.equal(chevronOnly("ios", ios.xxxl), false);
    assert.equal(chevronOnly("ios", ios.ax1), true);
    assert.equal(chevronOnly("android", 3), false);

    const tab = source("../src/locations/AssetsTab.tsx");
    assert.match(tab, /label=\{bar\.backTo\(back\)\}/);
    const sites = source("../src/sites/ui.tsx");
    assert.match(sites, /label=\{back \? bar\.backTo\(label\) : label\}/);
  });

  it("hides a bar's title from AX1 on iOS and from 1.5× on Android", () => {
    assert.equal(barShowsTitle("ios", ios.xxxl), true);
    assert.equal(barShowsTitle("ios", ios.ax1), false);
    assert.equal(barShowsTitle("android", 1.3), true);
    assert.equal(barShowsTitle("android", 1.5), false);
    const at = (fontScale: number) =>
      screenBarPillLayout({
        platform: "android",
        fontScale,
        windowWidth: 411,
        action: "Export",
        trailing: false,
        pillLabel: uploading,
      }).title;
    assert.equal(at(1.3), true);
    assert.equal(at(1.5), false);
  });

  it("keeps the pill in the bar: no screen moves it under the title", () => {
    for (const file of [
      "../src/locations/AssetsTab.tsx",
      "../src/sites/ui.tsx",
      "../src/shell/PhoneShell.tsx",
    ]) {
      assert.doesNotMatch(
        source(file),
        /ownRow|statusRow|pill === "(own|top)-row"/,
        file,
      );
    }
    const title = source("../src/locations/AssetsTab.tsx");
    const levelTitle = title.slice(
      title.indexOf("function LevelTitle("),
      title.indexOf("function SearchBox("),
    );
    assert.doesNotMatch(levelTitle, /SyncPill/);
  });

  it("scrolls Today's and Inbox's large title and site line away, and pins only the bar with the pill", () => {
    const shell = source("../src/shell/PhoneShell.tsx");
    const scroll = shell.slice(
      shell.indexOf("<ScrollView"),
      shell.indexOf("</ScrollView>"),
    );
    const pinned = shell.slice(0, shell.indexOf("<ScrollView"));
    assert.match(scroll, /<HeaderTitle \{\.\.\.headerProps\} \/>/);
    assert.doesNotMatch(scroll, /<HeaderBar/);
    assert.match(pinned, /<HeaderBar \{\.\.\.headerProps\} \/>/);
    const bar = shell.slice(
      shell.indexOf("function HeaderBar("),
      shell.indexOf("function HeaderTitle("),
    );
    assert.match(bar, /<SyncPill /);
    const title = shell.slice(
      shell.indexOf("function HeaderTitle("),
      shell.indexOf("function TabItems("),
    );
    assert.match(title, /type="large-title"/);
    assert.match(title, /subtitle/);
    assert.doesNotMatch(title, /SyncPill/);
  });

  it("keeps a bar's Edit whole beside the pill at every phone width and text size, iOS and Android", () => {
    const states: SyncState[] = [
      { kind: "synced", ago: "just-now" },
      { kind: "synced", ago: { seconds: 3599 } },
      { kind: "saved-on-device" },
      { kind: "queued", count: 12 },
      { kind: "uploading", done: 10, total: 12 },
      { kind: "needs-review", count: 3 },
    ];
    const phones = {
      ios: {
        widths: [375, 390, 402, 430, 440],
        scales: Object.values(ios),
      },
      android: { widths: [360, 393, 412], scales: [1, 1.3, 1.5, 2] },
    } as const;
    for (const platform of ["ios", "android"] as const)
      for (const windowWidth of phones[platform].widths)
        for (const fontScale of phones[platform].scales)
          for (const state of states) {
            const p = syncPill(state);
            const bar = screenBarPillLayout({
              platform,
              fontScale,
              windowWidth,
              action: "Edit",
              trailing: false,
              pillLabel: p.label,
              pillWord: p.word,
            });
            const at = `${platform} ${windowWidth} at ${fontScale}× with ${p.label}`;
            assert.ok(bar.titleRoom >= 0, `Edit crowded: ${at}`);
            assert.ok(bar.action >= touchTarget[platform].size, at);
            assert.equal(bar.title, barShowsTitle(platform, fontScale), at);
          }
  });

  it("lets a bar's text button grow to 1.3× on Android and hold, like the pill", () => {
    assert.equal(barText.maxScale.android, barMaxScale("android", "pill"));
    const edit = (fontScale: number) =>
      screenBarPillLayout({
        platform: "android",
        fontScale,
        windowWidth: 393,
        action: "Save changes",
        trailing: false,
        pillLabel: "Saved on device",
      }).action;
    assert.ok(edit(1.3) > edit(1));
    assert.equal(edit(2), edit(1.3));
    const sites = source("../src/sites/ui.tsx");
    assert.match(sites, /maxScale=\{barText\.maxScale\[platform\]\}/);
    assert.match(sites, /minWidth: layout\.action/);
  });
});
