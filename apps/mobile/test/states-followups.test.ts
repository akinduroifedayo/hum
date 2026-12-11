import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { mobile } from "../../../packages/i18n/src/messages/en/mobile.ts";

// Follow-ups to the states bundle (#722): the phone callers it left on their
// own states. DESIGN.md "Empty, Loading, Error and Offline": a static
// skeleton on first online load, `Couldn’t load <thing>` as the shared load
// error, and the Plate scene only on a whole-view empty (a search empty is
// text only).

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const words = mobile as unknown as Record<string, string>;

describe("Phone AI settings skeleton (#730)", () => {
  const source = read("../src/ai/AiSettingsScreen.tsx");

  it("uses the shared SkeletonBars in the settings shape", () => {
    assert.match(source, /<SkeletonBars[\s\S]*?shape="settings"/);
    assert.match(source, /from "\.\.\/shell\/states"/);
  });

  it("keeps no skeleton of its own", () => {
    assert.doesNotMatch(source, /function SettingsSkeleton/);
    assert.doesNotMatch(source, /skeletonBar:/);
  });
});

describe("Phone comments load error (#731)", () => {
  // Phone comments are read from the device's synced store
  // (`usePhoneComments` in comments/Thread.tsx), never fetched, so there is
  // no load to fail. The unused `Comments didn’t load.` key goes.
  it("reads comments from the synced store, with no fetch", () => {
    const thread = read("../src/comments/Thread.tsx");
    assert.match(thread, /store\s*\.confirmedRecords\(table\)/);
    assert.doesNotMatch(thread, /\bfetch\(/);
  });

  it("drops the unused load-failed key", () => {
    assert.equal(words["mobile.comments.loadFailed"], undefined);
  });
});

describe("Phone empties: Plate on whole views only (#733)", () => {
  const assets = read("../src/locations/AssetsTab.tsx");

  it("puts the Plate on the site's whole-view empty", () => {
    assert.match(
      assets,
      /<EmptyState[\s\S]{0,80}art="plate"[\s\S]{0,80}title=\{emptySite\.title\}/,
    );
  });

  it("gives the site empty no icon, so dark stays text only (DESIGN.md L821)", () => {
    const site =
      assets.match(
        /<EmptyState[^>]*?title=\{emptySite\.title\}[\s\S]*?\/>/,
      )?.[0] ?? "";
    assert.ok(site, "AssetsTab has a site empty");
    assert.doesNotMatch(site, /\bicon=/);
  });

  it("draws the Plate in light only: the 170pt light scene, none in dark", () => {
    const parts = read("../src/shell/parts.tsx");
    assert.match(parts, /art === "plate" && !dark/);
    assert.match(parts, /xml=\{plateScenes\.emptyLight\}/);
    assert.match(parts, /const plateWidth = 170;/);
    assert.doesNotMatch(parts, /plateScenes\.emptyDark/);
  });

  it("keeps the asset search empty text only, with no panel or tile (#822)", () => {
    const search =
      assets.match(
        /<SearchEmpty[^>]*?title=\{searchCopy\.noResults[\s\S]*?<\/SearchEmpty>/,
      )?.[0] ?? "";
    assert.ok(search, "AssetsTab has a search empty");
    assert.doesNotMatch(search, /<EmptyState|\bicon=|art="plate"/);
    assert.match(search, /<SecondaryAction[\s\S]*?flagCopy\.flagQuery/);
  });

  it("titles a search with no hits in the first-use title type, the scope hint in secondary body (#822)", () => {
    const ui = read("../src/asset-types/ui.tsx");
    const empty = ui.slice(
      ui.indexOf("export function SearchEmpty"),
      ui.indexOf("export function InfoRow"),
    );
    assert.match(
      empty,
      /<HumText type="title-section" color=\{colors\.textPrimary\}>\s*\{title\}/,
    );
    assert.match(
      empty,
      /<HumText type="body" color=\{colors\.textSecondary\}>\s*\{body\}/,
    );
  });
});

describe("Phone Time entries load error (#734)", () => {
  const time = read("../src/cost/TimeEntries.tsx");

  it("shows the shared LoadFailedNote with Try again", () => {
    assert.match(
      time,
      /<LoadFailedNote[\s\S]*?title=\{t\("mobile\.cost\.time\.loadFailedTitle"\)\}[\s\S]*?onPress: reload/,
    );
    assert.match(time, /from "\.\.\/shell\/states"/);
  });

  it("keeps no meta-text error with a loose TextButton", () => {
    assert.doesNotMatch(
      time,
      /<HumText[^>]*>\s*\{t\("mobile\.cost\.time\.loadFailedTitle"\)\}/,
    );
  });
});

describe("Phone checklist load states (#734)", () => {
  const section = read("../src/work-orders/ChecklistSection.tsx");

  it("shows an online failure as the shared LoadFailedNote with Try again", () => {
    assert.match(
      section,
      /load === "error"[\s\S]{0,40}<LoadFailedNote[\s\S]*?title=\{words\.errorTitle\}[\s\S]*?label: words\.tryAgain,[\s\S]*?onPress: data\.retry/,
    );
    assert.match(section, /from "\.\.\/shell\/states"/);
  });

  it("shows offline with nothing saved as the one No connection note, with no Try again", () => {
    assert.match(
      section,
      /load === "unavailable"[\s\S]{0,40}<NoConnectionBanner[\s\S]*?body=\{words\.unavailableBody\}[\s\S]*?\/>/,
    );
    const offline = section.match(/<NoConnectionBanner[\s\S]*?\/>/)?.[0] ?? "";
    assert.doesNotMatch(offline, /action=/);
  });

  it("keeps no loose TextButton for Try again", () => {
    assert.doesNotMatch(section, /label=\{words\.tryAgain\}/);
  });

  it("titles the failure Couldn’t load checklist", () => {
    assert.equal(
      words["mobile.work-orders.copy.checklistCopy.errorTitle"],
      "Couldn’t load checklist",
    );
  });
});
