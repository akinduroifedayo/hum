import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { phoneType } from "@hum/tokens";
import { levelHeaderOf } from "../src/locations/record-page.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// #821 (X1): a title block is the eyebrow or ID line above, the one display
// title, then the facts under it. Roots use the large-title role over the
// wash; pushed pages and records use title-page on plain ground. Rendered as
// shipped where node can (render-bar.ts), else read from the source.

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const colors = {
  textPrimary: "primary",
  textSecondary: "secondary",
  textMuted: "muted",
};
const levelTitle = (
  platform: World["platform"],
  props: Record<string, unknown>,
) => {
  const world: World = {
    platform,
    fontScale: 1,
    width: 390,
    sync: { kind: "synced", ago: "just-now" },
  };
  return mount(world, "locations/AssetsTab.tsx", "LevelTitle", {
    useShell: () => ({
      colors,
      platform,
      fontScale: 1,
      scheme: "light",
      type: phoneType[platform],
    }),
    RowPill: "View",
    PlacePath: (p: { short: string }) =>
      h("HumText", { type: "meta", children: p.short }),
    locations: { codeLater: "Code given when it uploads" },
    assetCopy: {},
    levelHeaderOf,
  })
    .show(() => ({
      title: "Packaging Hall",
      parent: "Dunmore Works",
      code: "PKG",
      meta: "12 assets",
      path: { short: "Dunmore Works", full: "Dunmore Works" },
      pill: null,
      onMessage: () => {},
      ...props,
    }))
    .at(-1) as Drawn;
};
const said = (p: Drawn["parts"][number]) =>
  [p.props.children]
    .flat(3)
    .filter((c) => typeof c === "string")
    .join("");
/** The drawn text, top to bottom, as a reader meets it. */
const lines = (d: Drawn) =>
  d.parts
    .filter((p) => p.type === "HumText" && p.props.accessible !== false)
    .map((p) => ({ part: p, y: p.node.getComputedTop(), text: said(p) }));

describe("a level's title block: ID, title, then facts and path (#821)", () => {
  for (const platform of ["ios", "android"] as const)
    it(`${platform}: the code sits above the title, the facts and path below`, () => {
      const d = levelTitle(platform, {});
      const all = lines(d).map((l) => l.text);
      // Android starts a location's facts with its parent.
      const factsText =
        platform === "android" ? "Dunmore Works · 12 assets" : "12 assets";
      const id = all.indexOf("PKG");
      const title = all.indexOf("Packaging Hall");
      const facts = all.indexOf(factsText);
      const path = all.lastIndexOf("Dunmore Works");
      assert.ok(id >= 0 && title > id, all.join(" | "));
      assert.ok(facts > title && path > facts, all.join(" | "));
      assert.equal(lines(d)[facts]?.part.props.type, "meta");
      assert.equal(all[0], "PKG", "nothing above the ID line (#819)");
      const headers = d.parts.filter(
        (p) => p.props.accessibilityRole === "header",
      );
      assert.equal(headers.length, 1, "one heading");
      assert.equal(headers[0]?.props.type, "title-page");
    });

  it("draws a code not given yet in muted text on the plain record ground", () => {
    const placeholder = lines(levelTitle("ios", { code: null })).find(
      (line) => line.text === "Code given when it uploads",
    )?.part.props;
    assert.equal(placeholder?.color, "muted");
  });
});

describe("Home: My requests under the title and its facts (#821)", () => {
  it("passes the entry into TodayScreen, which draws it after the title block", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /\{tab === "home" && !todaySource && !roleFrame\s*\?\s*myRequests\s*:\s*null\}/,
    );
    assert.match(shell, /<TodayScreen\s+underTitle=\{myRequests\}/);
    // A duty's Today (#861) draws the same entry after its own title block.
    assert.match(shell, /<RoleTodayScreen[^>]*\sentry=\{myRequests\}/);
    assert.match(
      source("home/RoleTodayScreen.tsx"),
      /<MetaLine\s+parts=\{today\.facts\}[^>]*\/>\s*<\/View>\s*\{today\.entry \? entry : null\}/,
    );
    const today = source("work-orders/TodayScreen.tsx");
    assert.match(
      today,
      /<MetaLine parts=\{summary\} type="meta"[^>]*\/>\s*<\/View>\s*\{underTitle\}/,
    );
  });

  it("leaves homeOf alone", () => {
    assert.doesNotMatch(
      source("work-orders/TodayScreen.tsx"),
      /underTitle.*homeOf/,
    );
  });
});

describe("pushed pages use the title-page role, roots large-title (#821)", () => {
  const PUSHED = [
    "sites/SitesScreen.tsx",
    "asset-types/AssetTypesScreen.tsx",
    "asset-types/TypeScreen.tsx",
    "audit/AuditTrailScreen.tsx",
    "labour/LabourSettingsScreen.tsx",
    "inbox/NotificationSettingsScreen.tsx",
    "ai/AiSettingsScreen.tsx",
    "people/PeopleScreen.tsx",
    "locations/AssetsTab.tsx",
    "work-orders/WorkOrdersScreen.tsx",
  ];
  for (const file of PUSHED)
    it(`${file}: no large-title role and no root LargeTitle`, () => {
      const code = source(file);
      assert.doesNotMatch(code, /"large-title"/);
      assert.doesNotMatch(code, /kind="root"/);
    });

  it("the tab roots keep the large-title role", () => {
    for (const file of ["shell/PhoneShell.tsx", "work-orders/TodayScreen.tsx"])
      assert.match(source(file), /<LargeTitle[\s\S]*?kind="root"/);
  });

  it("Guest Account has one display title: the tab's own", () => {
    const guest = source("shell/GuestAccount.tsx");
    assert.doesNotMatch(guest, /"large-title"|"title-page"|LargeTitle/);
    // Its own title is the name above its card (#1361).
    assert.match(guest, /<Section\s+flush\s+title=\{guestAccount\.title\}/);
  });
});

describe("the navigation bar's label has a separate display heading (#821)", () => {
  for (const platform of ["ios", "android"] as const)
    it(`${platform}: keeps the bar label visible and skips its header role`, () => {
      const world: World = {
        platform,
        fontScale: 1,
        width: 390,
        sync: { kind: "synced", ago: "just-now" },
      };
      const barLabel = (titleIsLabel: boolean) =>
        mount(world, "sites/ui.tsx", "ScreenBar")
          .show(() => ({
            kind: "screen",
            title: "WO-2048",
            titleIsLabel,
            back: { label: "Work orders", onPress: () => {} },
          }))
          .at(-1)
          ?.parts.find(
            (part) => part.type === "HumText" && said(part) === "WO-2048",
          );
      const label = barLabel(true);
      assert.ok(label);
      assert.equal(label.props.accessibilityRole, undefined);
      assert.equal(barLabel(false)?.props.accessibilityRole, "header");
    });
});
