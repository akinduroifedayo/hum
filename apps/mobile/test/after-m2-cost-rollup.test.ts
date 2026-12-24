import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as mobileWords from "@hum/i18n/mobile";
import * as session from "@hum/session";
import * as model from "../src/cost/model.ts";
import * as rollup from "../src/cost/rollup.ts";
import * as strip from "../src/cost/strip.ts";
import { segmentedLook } from "../src/primitives.ts";
import { skeletonBar } from "../src/shell/states-model.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// After-M2 design review, P1: on the asset record the roll-up's period tabs,
// total and cells ran edge to edge while the page around them keeps its 16pt
// margin. iOS groups sit on the margin; Android's sections run full width
// with their rows on it (AssetDetails.tsx), so neither may get it twice.
// P2: the scope line's days read in the app's style, and it counts children
// through the catalog's plural.

const width = 402;
const margin = 16;
const TZ = "America/Chicago";
const period = { from: "2026-11-13", to: "2026-12-12" };

const none = { amount: "0.00", lines: 0 };
const cost = {
  currency: "USD",
  ...period,
  total: "12.50",
  excludes_labour: false,
  labour: { ms: 0, ...none },
  parts: none,
  services: none,
  other: { amount: "12.50", lines: 1 },
  direct: none,
  work_orders: 1,
};
const ready = (key: string, count: number) => ({
  status: "ready",
  key,
  readout: model.costReadout(cost),
  direct: none,
  snap: {
    assetId: "pump",
    period,
    cost,
    lines: {
      scopes: [{ asset_id: "pump", total: "12.50" }],
      groups: [
        {
          key: "wo-a:other",
          kind: "other",
          at: "2026-12-04T15:00:00Z",
          scope: "pump",
          asset_id: "pump",
          work_order: { id: "wo-a", code: "WO-1" },
          amount: "12.50",
          hours_ms: null,
          lines: Array.from({ length: count }, (_, i) => ({
            id: `o${i}`,
            cost_id: `o${i}`,
            work_order_id: "wo-a",
            description: "Grease",
            amount: "12.50",
            category: { key: "consumables", name: "Consumables" },
            receipt_media_id: null,
            recorded_at: "2026-12-04T15:00:00Z",
            made_offline: false,
            added_by: "p2",
            added_by_name: "Sam Kim",
            corrections: [],
          })),
        },
      ],
      lines: 1,
      more: 0,
      next_cursor: null,
    },
    complete: true,
  },
});

const textOf = (c: unknown): string =>
  Array.isArray(c) ? c.map(textOf).join("") : typeof c === "string" ? c : "";
const said = (d: Drawn) =>
  d.parts
    .filter((p) => p.type === "HumText")
    .map((p) => textOf(p.props.children));

async function draw(
  platform: "ios" | "android",
  { children = 0, answers = true, lines = 1 } = {},
) {
  const extra = {
    ...session,
    ...mobileWords,
    ...model,
    ...strip,
    ...rollup,
    skeletonBar,
    segmentedLook,
    Fragment: "Fragment",
    SHARE_INK: [1],
    KIND_ICON: {},
    KIND_NAME: Object.fromEntries(
      model.COST_KINDS.map((kind) => [kind, () => kind]),
    ),
    HOUR_MS: 3_600_000,
    resolveCostPeriod: () => period,
    Children: { toArray: (c: unknown) => [c].flat(9).filter(Boolean) },
    isValidElement: (e: unknown) => typeof e === "object",
    useSegmentStack: () => ({
      stacked: false,
      onTrackLayout: () => {},
      measure: null,
    }),
    Chip: () => h("View", { style: { width: 80, height: 32 } }),
    RecordTag: () => h("View", { style: { width: 40, height: 20 } }),
    TextButton: () => h("View", { style: { height: 44 } }),
    LoadFailedNote: () => h("View", { style: { height: 44 } }),
    NoConnectionBanner: () => h("View", { style: { height: 44 } }),
  };
  const m = mount(
    { platform, fontScale: 1, width, sync: { kind: "synced" } as never },
    "cost/AssetCostRollup.tsx",
    "AssetCostRollup",
    extra,
    ["cost/CostReadout.tsx", "asset-types/ui.tsx"],
  );
  const tree = {
    children: () =>
      Array.from({ length: children }, (_, i) => ({
        id: `child-${i}`,
        name: `Motor ${i + 1}`,
      })),
    parents: () => [],
    name: () => "Pump",
    drawing: () => null,
  };
  const api = {
    readRollup: (_scope: unknown, key: string) =>
      answers ? Promise.resolve(ready(key, lines)) : new Promise(() => {}),
  };
  const show = () =>
    m
      .show(() => ({
        api,
        asset: { id: "pump", name: "Pump" },
        siteId: "site",
        personId: "person",
        timeZone: TZ,
        online: true,
        tree,
        onOpenWorkOrder: () => {},
        hasWorkOrder: () => false,
      }))
      .at(-1) as Drawn;
  const first = show();
  await Promise.resolve();
  await Promise.resolve();
  const expand = () => {
    const trigger = show().parts.find(
      (p) => (p.props.state as { expanded?: boolean })?.expanded === false,
    );
    assert.ok(trigger, "cost is collapsed until requested");
    (trigger.props.onPress as () => void)();
    const opened = show();
    assert.ok(
      opened.parts.some(
        (p) => (p.props.state as { expanded?: boolean })?.expanded === true,
      ),
    );
    return opened;
  };
  return { first, show, expand };
}

const edges = (part: Drawn["parts"][number] | undefined, what: string) => {
  assert.ok(part, what);
  const at = frame(part.node);
  return [at.x, at.x + at.width];
};
const inMargin = [margin, width - margin];

describe("the asset cost roll-up keeps the page's side margin (P1)", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`puts the tabs, scope line, total and cells on it, once: ${platform}`, async () => {
      const { expand } = await draw(platform);
      const drawn = expand();
      const find = (is: (p: Drawn["parts"][number]) => boolean) =>
        drawn.parts.find(is);
      assert.deepEqual(
        edges(
          find((p) => p.props.accessibilityRole === "tablist"),
          "period tabs",
        ),
        inMargin,
      );
      for (const words of [/ to /, /^USD 12\.50$/])
        assert.equal(
          edges(
            find(
              (p) =>
                p.type === "HumText" && words.test(textOf(p.props.children)),
            ),
            String(words),
          )[0],
          margin,
        );
      assert.deepEqual(
        edges(
          find((p) => (p.type as { name?: string }).name === "StripGroup"),
          "cells",
        ),
        inMargin,
      );
    });

    it(`keeps the ledger's section where the page's sections are: ${platform}`, async () => {
      const { expand } = await draw(platform);
      const drawn = expand();
      const named = (name: string) =>
        drawn.parts.find((p) => (p.type as { name?: string }).name === name);
      assert.deepEqual(edges(named("Section"), "section"), inMargin);
      const title = drawn.parts.find(
        (p) =>
          p.type === "HumText" &&
          /newest first/i.test(textOf(p.props.children)),
      );
      // Above the panel, on the page's own margin (#1345).
      assert.equal(edges(title, "section title")[0], margin);
    });

    it(`is a row of a card, with its money in the text font: ${platform}`, async () => {
      const { show, expand } = await draw(platform);
      const row = show().parts.find(
        (p) => (p.type as { name?: string }).name === "PanelRow",
      );
      assert.equal(row?.props.expanded, false);
      const money = (drawn: Drawn) =>
        drawn.parts.filter(
          (p) =>
            p.type === "HumText" &&
            /^USD [\d.]+$/.test(textOf(p.props.children)),
        );
      const closed = money(show());
      const open = money(expand());
      assert.ok(closed.length > 0 && open.length > closed.length);
      for (const amount of [...closed, ...open]) {
        assert.equal(amount.props.mono, undefined);
        assert.equal(amount.props.tabular, true);
      }
    });

    it(`writes each line of an entry in the text font: ${platform}`, async () => {
      const { show, expand } = await draw(platform, { lines: 2 });
      const [entry, ...others] = expand().parts.filter(
        (p) => (p.props.state as { expanded?: boolean })?.expanded === false,
      );
      assert.ok(entry);
      assert.equal(others.length, 0);
      const before = said(show()).filter((words) => words === "USD 12.50");
      (entry.props.onPress as () => void)();
      const amounts = show().parts.filter(
        (p) => p.type === "HumText" && textOf(p.props.children) === "USD 12.50",
      );
      assert.equal(amounts.length, before.length + 2);
      for (const amount of amounts) assert.equal(amount.props.mono, undefined);
    });

    it(`puts the loading skeleton on it too: ${platform}`, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const { show } = await draw(platform, { answers: false });
      t.mock.timers.tick(strip.STRIP_SKELETON_DELAY_MS);
      const drawn = show();
      const busy = drawn.parts.find(
        (p) =>
          (p.props.accessibilityState as { busy?: boolean } | undefined)?.busy,
      );
      assert.deepEqual(edges(busy, "skeleton"), inMargin);
    });
  }
});

describe("the roll-up's scope line (P2)", () => {
  const line = async (children: number) =>
    said((await draw("ios", { children })).first).find((s) => / to /.test(s));

  it("writes its days in the app's date style", async () => {
    assert.equal(await line(0), "Fri 13 Nov to Sat 12 Dec");
  });

  it("counts one child asset, or several", async () => {
    assert.equal(
      await line(1),
      "Fri 13 Nov to Sat 12 Dec · includes 1 child asset",
    );
    assert.equal(
      await line(2),
      "Fri 13 Nov to Sat 12 Dec · includes 2 child assets",
    );
  });
});
