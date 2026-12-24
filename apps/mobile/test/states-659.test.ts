import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { mobile } from "../../../packages/i18n/src/messages/en/mobile.ts";
import { quietLine } from "../src/shell/layout.ts";

// The phone half of the states bundle (#659 #661 #663 #664 #667): static
// skeletons on a first online load, `Couldn’t load X` errors, the one
// `No connection` note with its amber glyph, and the Plate on whole-view
// empties (DESIGN.md "Empty, Loading, Error and Offline").

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

type States = {
  skeletonBar: { height: number; radius: number };
  skeletonRows: (shape: string) => readonly string[];
  loadFailedLook: (
    platform: "ios" | "android",
    snackbarBottom?: number,
  ) => "plate" | "snackbar";
  offlineGlyph: (scheme: "light" | "dark") => "amber" | "textSecondary";
};

async function states(): Promise<States> {
  const module = (await import("../src/shell/states-model.ts").catch(
    () => ({}),
  )) as Partial<States>;
  assert.ok(module.skeletonRows, "src/shell/states-model.ts exists");
  return module as States;
}

const words = mobile as unknown as Record<string, string>;

describe("phone states helpers (#659 #661 #664 #667)", () => {
  it("draws skeleton bars 12pt high with a 6pt radius", async () => {
    const { skeletonBar, skeletonRows } = await states();
    assert.deepEqual(skeletonBar, { height: 12, radius: 6 });
    for (const shape of ["document", "lines", "settings"]) {
      const rows = skeletonRows(shape);
      assert.ok(rows.length >= 3, shape);
      for (const width of rows) assert.match(width, /^\d{1,3}%$/, shape);
    }
  });

  it("shows a load error as an inset plate on iOS and a Snackbar on Android", async () => {
    const { loadFailedLook } = await states();
    assert.equal(loadFailedLook("ios", 40), "plate");
    assert.equal(loadFailedLook("ios"), "plate");
    assert.equal(loadFailedLook("android", 40), "snackbar");
    // A section inside a page has no screen edge for a Snackbar to sit on.
    assert.equal(loadFailedLook("android"), "plate");
  });

  it("colours the offline glyph amber in light and secondary in dark", async () => {
    const { offlineGlyph } = await states();
    assert.equal(offlineGlyph("light"), "amber");
    assert.equal(offlineGlyph("dark"), "textSecondary");
  });
});

describe("states copy (#664 #667)", () => {
  it("adds the titles with no full stop and the labour body", () => {
    assert.equal(words["mobile.states.noConnection"], "No connection");
    assert.equal(
      words["mobile.cost.CostReadout.loadFailedTitle"],
      "Couldn’t load cost",
    );
    assert.equal(
      words["mobile.cost.time.loadFailedTitle"],
      "Couldn’t load time entries",
    );
    assert.equal(
      words["mobile.inbox.notifications.loadFailedTitle"],
      "Couldn’t load notifications",
    );
    assert.equal(
      words["mobile.labour.offlineBody"],
      "Connect to Hum to load settings, save changes or export.",
    );
    assert.equal(
      words["mobile.work-orders.WorkOrdersScreen.clearSearch"],
      "Clear search",
    );
  });

  it("retires the keys these titles replace", () => {
    for (const key of [
      "mobile.sites.copy.noConnection.title",
      "mobile.cost.CostReadout.failed",
      "mobile.cost.time.failed",
      "mobile.inbox.notifications.errorTitle",
    ])
      assert.equal(words[key], undefined, key);
  });
});

describe("phone states at their call sites", () => {
  it("builds SkeletonBars and LoadFailedNote in shell/states.tsx", () => {
    const source = read("../src/shell/states.tsx");
    assert.match(source, /export function SkeletonBars/);
    assert.match(source, /export function LoadFailedNote/);
    assert.match(source, /busy: true/);
    // `--bg-skeleton`, not `--bg-tray`: the tray is the ground in dark (#661).
    assert.match(source, /colors\.skeleton/);
    assert.match(source, /<Snackbar/);
    assert.match(source, /icon="alert"/);
  });

  it("puts No connection above its body with the amber glyph (#667)", () => {
    const source = read("../src/sites/ui.tsx");
    const banner = source.slice(
      source.indexOf("export function NoConnectionBanner"),
    );
    assert.match(banner, /stacked = true/);
    assert.match(banner, /mobile\.states\.noConnection|noConnection\.title/);
    assert.match(source, /offlineGlyph\(/);
    assert.equal(
      words["mobile.sites.copy.noConnection.title"],
      undefined,
      "the old title with a full stop is gone",
    );
  });

  it("drops the spinner on a blank document page (#663)", () => {
    for (const file of [
      "../src/documents/DocumentsEntry.tsx",
      "../src/documents/WorkOrderDocuments.tsx",
    ]) {
      const source = read(file);
      assert.doesNotMatch(source, /ActivityIndicator/, file);
      assert.match(source, /<SkeletonBars[\s\S]*?shape="document"/, file);
    }
  });

  it("shows skeletons on a first online load (#661)", () => {
    for (const file of [
      "../src/labour/LabourSettingsScreen.tsx",
      "../src/inbox/NotificationSettingsScreen.tsx",
    ])
      assert.match(read(file), /<SkeletonBars/, file);
    // Work order parts draw rows the shape of what arrives (#1345).
    assert.match(read("../src/cost/TimeEntries.tsx"), /<StepBones/);
    // Cost draws its own skeleton in the strip's cells, not SkeletonBars.
    const cost = read("../src/cost/CostReadout.tsx");
    assert.match(cost, /<SkeletonBar width=/);
    assert.match(cost, /accessibilityState=\{\{ busy: true \}\}/);
    assert.match(cost, /STRIP_SKELETON_DELAY_MS/);
    assert.doesNotMatch(
      read("../src/labour/LabourSettingsScreen.tsx"),
      />\s*\{t\("mobile\.labour\.loading"\)\}\s*</,
    );
    assert.doesNotMatch(
      read("../src/inbox/NotificationSettingsScreen.tsx"),
      />\s*\{words\.loading\}\s*</,
    );
  });

  it("uses the No connection note offline, with no Try again on Cost and Time (#667)", () => {
    const cost = read("../src/cost/CostReadout.tsx");
    const costNote = cost.match(/<NoConnectionBanner[\s\S]*?\/>/)?.[0] ?? "";
    assert.ok(costNote, "CostReadout uses NoConnectionBanner");
    assert.doesNotMatch(costNote, /action=/);
    const time = read("../src/cost/TimeEntries.tsx");
    const timeNote = time.match(/<NoConnectionBanner[\s\S]*?\/>/)?.[0] ?? "";
    assert.ok(timeNote, "TimeEntries uses NoConnectionBanner");
    assert.doesNotMatch(timeNote, /action=/);
    const correct = read("../src/cost/CorrectOtherCostSheet.tsx");
    assert.match(
      correct,
      /<NoConnectionBanner[\s\S]*?mobile\.cost\.correct\.offline/,
    );
    assert.match(correct, /disabled=\{!online/);
    const labour = read("../src/labour/LabourSettingsScreen.tsx");
    assert.match(
      labour,
      /<NoConnectionBanner[\s\S]*?mobile\.labour\.offlineBody/,
    );
    assert.match(
      read("../src/inbox/NotificationSettingsScreen.tsx"),
      /<NoConnectionBanner inset body=\{words\.offline\} \/>/,
    );
  });

  it("keeps Try again on Cost for a connected server failure (#667)", () => {
    const cost = read("../src/cost/CostReadout.tsx");
    // Offline comes from the connection, not from an `unreachable` answer.
    assert.match(
      cost,
      /state\.problem === "offline" && !online \? \(\s*<NoConnectionBanner/,
    );
    assert.match(cost, /online: boolean;/);
    for (const caller of ["CostPanel.tsx", "AssetCostRollup.tsx"]) {
      const block =
        read(`../src/cost/${caller}`).match(/<CostReadout[\s\S]*?\/>/)?.[0] ??
        "";
      assert.match(block, /\bonline=\{online\}/, `${caller} passes online`);
    }
  });

  it("names the Cost load error `Couldn’t load cost` (#664)", () => {
    const cost = read("../src/cost/CostReadout.tsx");
    assert.match(
      cost,
      /<LoadFailedNote[\s\S]*?mobile\.cost\.CostReadout\.loadFailedTitle/,
    );
    assert.match(
      read("../src/cost/TimeEntries.tsx"),
      /mobile\.cost\.time\.loadFailedTitle/,
    );
    assert.match(
      read("../src/inbox/copy.ts"),
      /mobile\.inbox\.notifications\.loadFailedTitle/,
    );
  });
});

describe("whole-view empties (#659)", () => {
  it("draws the shared Plate scene in light only", () => {
    const parts = read("../src/shell/parts.tsx");
    assert.match(parts, /art\?: "plate"/);
    assert.match(parts, /<SvgXml/);
    assert.match(parts, /plateScenes\.emptyLight/);
    assert.match(parts, /170/);
    assert.match(parts, /from "@hum\/session"/);
  });

  it("keeps no copy of the scene in the phone app", () => {
    const dir = new URL("../src/assets/", import.meta.url);
    for (const name of readdirSync(dir))
      assert.doesNotMatch(
        readFileSync(new URL(name, dir), "utf8"),
        /viewBox="0 0 360 240"/,
        name,
      );
    assert.equal(
      existsSync(new URL("../src/assets/plate-scene.ts", import.meta.url)),
      false,
    );
  });

  it("puts the Plate on the Audit trail; Flags all done is the quiet line (#822)", () => {
    const audit = read("../src/audit/AuditTrailScreen.tsx");
    assert.match(
      audit,
      /<EmptyState[\s\S]{0,80}art="plate"[\s\S]{0,120}words\.emptyTitle/,
    );
    const flags = read("../src/flags/FlagsScreen.tsx");
    assert.doesNotMatch(flags, /<EmptyState|art="plate"/);
    assert.match(
      flags,
      /<QuietLine text=\{words\.emptyTitle\} spaceAbove=\{screenMargin\} \/>/,
    );
    // The way onwards is the screen's own row in an inset group: Row title
    // name, chevron, the whole row one target.
    const next = flags.slice(
      flags.indexOf("<QuietLine text={words.emptyTitle}"),
    );
    assert.match(
      next.slice(0, 900),
      /<Group>\s*<Press\s+label=\{words\.showHandled\}\s+onPress=\{onToggleAll\}\s+style=\{styles\.row\}\s*>\s*<HumText\s+type="row-title"[\s\S]*name="chevron-right"/,
    );
    assert.doesNotMatch(flags, /NextPlaceRow/);
  });

  it("All caught up and the Inbox lists are the quiet line, the feed keeps its tray, search empties text only (#822)", () => {
    for (const file of [
      "../src/work-orders/WorkOrdersScreen.tsx",
      "../src/inbox/NotificationFeed.tsx",
      "../src/inbox/InboxTab.tsx",
      "../src/shell/PhoneShell.tsx",
    ])
      assert.doesNotMatch(read(file), /art="plate"/, file);
    const orders = read("../src/work-orders/WorkOrderList.tsx");
    assert.match(orders, /mobile\.work-orders\.WorkOrdersScreen\.clearSearch/);
    assert.match(
      orders,
      /const clearSearch = \(\) => setChoice\(\{ \.\.\.choice, query: "" \}\)/,
    );
    assert.match(
      orders,
      /<Notice title=\{workOrderCopy\.noOpenTitle\} action=\{add\} \/>/,
    );
    assert.doesNotMatch(orders, /noOpenBody/);
    const inbox = read("../src/inbox/InboxTab.tsx");
    assert.match(
      inbox,
      /<QuietLine text=\{copy\.listEmpty\[list\]\} spaceAbove=\{spacing\.lg\} \/>/,
    );
    assert.doesNotMatch(inbox, /<EmptyState/);
    const feed = read("../src/inbox/NotificationFeed.tsx");
    assert.match(feed, /art="inbox-tray"/);
    assert.match(feed, /look: "tonal"/);
  });

  it("the quiet line is the 20pt check and a Section title sentence; an empty's one action is the standard secondary (#822)", () => {
    const parts = read("../src/shell/parts.tsx");
    const quiet = parts.slice(
      parts.indexOf("export function QuietLine"),
      parts.indexOf("/** The standard secondary's fill"),
    );
    assert.deepEqual(quietLine, { icon: 20, gap: 10, space: 18 });
    assert.match(
      quiet,
      /<Icon name="check" size=\{quietLine\.icon\} color=\{colors\.clearText\}/,
    );
    assert.match(
      quiet,
      /<HumText\s+type="title-section"\s+color=\{colors\.textPrimary\}/,
    );
    assert.match(quiet, /marginTop: quietLine\.space - spaceAbove/);
    // Wraps at every size, the check centred on the first line's height.
    assert.doesNotMatch(quiet, /lines=|numberOfLines/);
    assert.match(quiet, /nativeEvent\.lines\[0\]\?\.height/);
    assert.match(
      parts,
      /quiet: \{\s*flexDirection: "row",\s*alignItems: "flex-start",\s*gap: quietLine\.gap,/,
    );
    assert.doesNotMatch(quiet, /<Press|surface|NextPlaceRow/);
    assert.doesNotMatch(parts, /NextPlaceRow|nextRow/);
    assert.match(parts, /<ActionButton\s+tone="secondary"\s+size="list"/);
  });

  it("the quiet line reads as plain text: the check hidden, no header role or live region (#822)", () => {
    const parts = read("../src/shell/parts.tsx");
    const quiet = parts.slice(
      parts.indexOf("export function QuietLine"),
      parts.indexOf("/** The standard secondary's fill"),
    );
    assert.doesNotMatch(
      quiet,
      /accessibilityRole|accessibilityLiveRegion|role=|aria-live/,
    );
    const icons = read("../src/shell/icons.tsx");
    assert.match(
      icons,
      /accessible=\{false\}\s+accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants"/,
    );
  });
});
