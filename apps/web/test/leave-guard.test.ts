import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  asksBeforeLeaving,
  type DirtyPages,
  LEAVE_GUARDED_PAGES,
  leaveIntro,
  markDirty,
} from "../src/leave-guard.ts";

describe("leaving a settings page with unsaved edits (#669)", () => {
  it("guards every settings page that saves an edit", () => {
    assert.deepEqual([...LEAVE_GUARDED_PAGES].sort(), [
      "ai",
      "automation-rules",
      "close-out",
      "hold-reasons",
      "import",
      "labour",
      "mail-service",
      "notification-defaults",
      "notification-settings",
      "pms",
      "priority",
      "purchase-approval-settings",
      "reports",
      "webhooks",
      "machine-feeds",
    ]);
  });

  it("asks only on the open page, and only when it reported edits", () => {
    for (const page of LEAVE_GUARDED_PAGES) {
      assert.equal(asksBeforeLeaving(page, {}), false, `${page} clean`);
      assert.equal(asksBeforeLeaving(page, { [page]: false }), false);
      assert.equal(asksBeforeLeaving(page, { [page]: true }), true, page);
    }
    assert.equal(asksBeforeLeaving("ai", { labour: true }), false);
    assert.equal(asksBeforeLeaving("assets", { ai: true }), false);
  });

  it("is clean again once the page reports saved, discarded or reloaded", () => {
    let dirty: DirtyPages = {};
    dirty = markDirty(dirty, "notification-settings", true);
    assert.equal(asksBeforeLeaving("notification-settings", dirty), true);
    dirty = markDirty(dirty, "notification-settings", false);
    assert.equal(asksBeforeLeaving("notification-settings", dirty), false);
  });

  it("keeps the same object when nothing changes, so a report never loops", () => {
    const dirty = markDirty({}, "ai", true);
    assert.equal(markDirty(dirty, "ai", true), dirty);
    const clean: DirtyPages = {};
    assert.equal(markDirty(clean, "labour", false), clean);
  });
});

describe("the leave dialog names the page being left (#669)", () => {
  it("says which settings hold the unsaved changes, at which site", () => {
    const said = Object.fromEntries(
      LEAVE_GUARDED_PAGES.map((p) => [p, leaveIntro(p, "Dallas Plant 02")]),
    );
    assert.deepEqual(said, {
      priority:
        "Your changes to priority at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "hold-reasons":
        "Your changes to hold reasons at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "close-out":
        "Your changes to close-out at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "notification-settings":
        "Your changes to your notifications at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "notification-defaults":
        "Your changes to notification defaults at Dallas Plant 02 aren’t saved. Leaving discards them.",
      ai: "Your changes to AI settings at Dallas Plant 02 aren’t saved. Leaving discards them.",
      labour:
        "Your changes to labour and cost at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "mail-service":
        "Your changes to mail service at Dallas Plant 02 aren’t saved. Leaving discards them.",
      import:
        "This file isn’t imported yet. Leaving drops it and the choices you made for Dallas Plant 02.",
      pms: "Your changes to this PM at Dallas Plant 02 aren’t saved. Leaving discards them.",
      reports:
        "Your changes to the report layout at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "automation-rules":
        "Your changes to this automation rule at Dallas Plant 02 aren’t saved. Leaving discards them.",
      "purchase-approval-settings":
        "You have unsaved purchasing settings for Dallas Plant 02.",
      "machine-feeds":
        "Leaving discards what you typed for machine feeds at Dallas Plant 02.",
      webhooks:
        "Leaving discards what you typed for webhooks at Dallas Plant 02, and any signing secret you haven’t copied.",
    });
  });

  it("the Shell gives the dialog the open page's words", () => {
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(shell, /<LeaveDialog\s+intro=\{leaveIntro\(/);
  });

  it("every way out of a page goes through the guard", () => {
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    // A bare `() => leavePage(` handler skips the dialog (the status-bar
    // Review pill did). Each one must be wrapped: `guard(() => leavePage(`.
    const unguarded = shell.match(/(?<!guard\()\(\) => leavePage\(/g) ?? [];
    assert.deepEqual(unguarded, []);
  });

  it("Mail service reports its edits, and its ways out ask first", () => {
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    const start = shell.indexOf("<MailServicePage");
    assert.ok(start >= 0);
    const block = shell.slice(start, shell.indexOf("/>", start));
    assert.match(block, /onDirty=\{dirtyFor\["mail-service"\]\}/);
    assert.match(block, /nav=\{settingsLinks\}/);
    const links = shell.indexOf("const settingsLinks = {");
    assert.ok(links >= 0);
    const guarded = block + shell.slice(links, shell.indexOf("\n  };", links));
    const bare =
      guarded.match(
        /(?<!guard\()\(\) =>\s*(setPage|openTrail|openDeliveryLog)\(/g,
      ) ?? [];
    assert.deepEqual(bare, []);
    assert.doesNotMatch(guarded, /onRequestLinks,/);
    assert.match(guarded, /guard\(onRequestLinks\)/);
  });

  it("Mail service's tray offers every settings page the Sites tray does", () => {
    const read = (path: string) =>
      readFileSync(new URL(path, import.meta.url), "utf8");
    const sites = read("../src/sites/SitesPage.tsx");
    const sitesStart = sites.indexOf('<SettingsTray\n      current="sites"');
    assert.ok(sitesStart >= 0);
    const sitesTray = sites.slice(
      sitesStart,
      sites.indexOf("onClose=", sitesStart),
    );
    const offered = [...sitesTray.matchAll(/\b(on[A-Z]\w+)=/g)].map(
      (m) => m[1],
    );
    const shell = read("../src/shell/Shell.tsx");
    const start = shell.indexOf("<MailServicePage");
    assert.match(
      shell.slice(start, shell.indexOf("onStatus=", start)),
      /nav=\{settingsLinks\}/,
    );
    const links = shell.indexOf("const settingsLinks = {");
    assert.ok(links >= 0);
    const nav = shell.slice(links, shell.indexOf("\n  };", links));
    // Sites is a row in the Mail service tray, not in its own.
    for (const row of [...offered, "onSites"]) {
      assert.match(
        nav,
        new RegExp(`\\b${row}:`),
        `Mail service tray lacks ${row}`,
      );
    }
  });
});
