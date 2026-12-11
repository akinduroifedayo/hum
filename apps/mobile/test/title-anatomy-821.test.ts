import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Drawn, mount, type World } from "./render-bar.ts";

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
    useShell: () => ({ colors, platform, fontScale: 1, scheme: "light" }),
    RowPill: "View",
    locations: {
      codeLater: "Code given when it uploads",
      hidePath: "Hide path",
      showPath: "Show path",
    },
    assetCopy: {},
  })
    .show(() => ({
      title: "Packaging Hall",
      back: "Dunmore Works",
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

describe("a level's title block: ID line, title, then the path (#821)", () => {
  for (const platform of ["ios", "android"] as const)
    it(`${platform}: the code line sits above the title, the path under it`, () => {
      const d = levelTitle(platform, {});
      const all = lines(d).map((l) => l.text);
      const id = all.findIndex((t) => t.endsWith(" · 12 assets"));
      const title = all.indexOf("Packaging Hall");
      const path = all.lastIndexOf("Dunmore Works");
      assert.ok(id >= 0 && title > id, `${all.join(" | ")}`);
      assert.ok(path > title, `${all.join(" | ")}`);
      if (platform === "android")
        assert.equal(all[0], "Dunmore Works", "the parent's name eyebrow");
      const headers = d.parts.filter(
        (p) => p.props.accessibilityRole === "header",
      );
      assert.equal(headers.length, 1, "one heading");
      assert.equal(headers[0]?.props.type, "title-page");
    });

  it("draws a code not given yet in secondary on the wash, muted off it", () => {
    // The code is a run nested in the ID line's text.
    const placeholder = (onWash: boolean) =>
      levelTitle("ios", { code: null, onWash })
        .parts.filter((p) => p.type === "HumText")
        .flatMap((p) => [p.props.children].flat(3))
        .find(
          (c): c is { props: { color: string; children: unknown } } =>
            typeof c === "object" &&
            c !== null &&
            "props" in c &&
            (c as { props: { children: unknown } }).props.children ===
              "Code given when it uploads",
        );
    assert.equal(placeholder(true)?.props.color, "secondary");
    assert.equal(placeholder(false)?.props.color, "muted");
    // Only the location level, which tabRootWashed washes, passes onWash.
    assert.equal(
      [...source("locations/AssetsTab.tsx").matchAll(/onWash\n/g)].length,
      1,
    );
  });
});

describe("Today: My requests under the title and its facts (#821)", () => {
  it("passes the entry into TodayScreen, which draws it after the title block", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /\{tab === "today" && !todaySource \? myRequests : null\}/,
    );
    assert.match(shell, /<TodayScreen\s+underTitle=\{myRequests\}/);
    const today = source("work-orders/TodayScreen.tsx");
    assert.match(
      today,
      /<MetaLine parts=\{summary\}[^>]*\/>\s*<\/View>\s*\{underTitle\}/,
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
    assert.match(guest, /type="title-section"/);
  });
});
