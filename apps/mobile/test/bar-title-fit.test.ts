import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { nativeType } from "@hum/tokens";
import { documentCopy } from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// #717 round 8: bar title by fit. The Android bar shows the inline title
// only when the whole title fits on one line beside Back, the widest sync
// label the bar can show at that scale, and More; otherwise, and always from
// 1.5×, the title stays in the content. Never both, never ellipsized in the
// bar, and it doesn't move when the sync label changes. Frame 0, before any
// width is measured, keeps it in the content.
//
// The bars render as shipped (render-bar.ts) beside a parent that keeps the
// placement the bar reports, as `useBarTitle` does on a screen.

const states: Record<string, SyncState> = {
  "Saved on device": { kind: "saved-on-device" },
  "No connection": { kind: "no-connection" },
  "Uploading · 0 of 2": { kind: "uploading", done: 0, total: 2 },
  Synced: { kind: "synced", ago: "just-now" },
};
const scales = [1, 1.3, 1.5];
const widths = [360, 412];
const noop = () => {};

/** The screens that place their title by fit, each with the titles it shows. */
const screens: {
  name: string;
  back: string;
  more: boolean;
  titles: string[];
}[] = [
  {
    name: "Planner week",
    back: t(
      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.back.label",
    ),
    more: true,
    titles: [t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.title")],
  },
  {
    name: "Documents",
    back: "Pump P-101",
    more: false,
    titles: [
      documentCopy.documents,
      documentCopy.technical,
      documentCopy.add,
      documentCopy.replace,
      "Pump manual",
    ],
  },
  {
    name: "Work order documents",
    back: "WO-1039",
    more: false,
    titles: [
      workOrderDocumentsCopy.entry,
      workOrderDocumentsCopy.add,
      documentCopy.replace,
    ],
  },
];

const named = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const measuring = (p: Drawn["parts"][number]) =>
  p.path.includes("/MeasureLayer");

/** The Android bar title's natural width: 26sp at the scale, 8dp a side. */
const natural = (said: string, scale: number) =>
  [...said].reduce((sum, g) => sum + advance(g), 0) *
    nativeType.android["title-page"].size *
    scale +
  16;

interface Case {
  screen: (typeof screens)[number];
  title: string;
  state: string;
  scale: number;
  width: number;
}

/** Every frame of one bar, with the placement its parent held for it. */
function frames(c: Case) {
  const world: World = {
    platform: "android",
    fontScale: c.scale,
    width: c.width,
    sync: states[c.state] as SyncState,
  };
  const parent = { bar: false };
  const onFit = (fits: boolean) => {
    parent.bar = fits;
  };
  return mount(world, "sites/ui.tsx", "ScreenBar").show((component) => ({
    kind: "screen",
    title: c.title,
    place: { bar: parent.bar, content: !parent.bar, onFit },
    back: { label: c.screen.back, onPress: noop },
    trailing: c.screen.more
      ? h(component("MoreControl"), { label: "More", onPress: noop })
      : undefined,
  }));
}

/** One frame: where the title is, and anything wrong with it. */
function read(c: Case, d: Drawn) {
  const bar = d.parts.find((p) => named(p.type) === "ScreenBar");
  const place = bar?.props.place as { content: boolean };
  const headers = d.parts.filter(
    (p) =>
      p.type === "HumText" &&
      p.props.accessibilityRole === "header" &&
      !measuring(p),
  );
  const inline = headers[0];
  const width = inline ? frame(inline.node).width : 0;
  const wrong: string[] = [];
  const titles = headers.length + (place.content ? 1 : 0);
  if (titles !== 1) wrong.push(`${titles} titles`);
  // TalkBack hears one title: no header in the hidden measuring layer.
  for (const p of d.parts)
    if (measuring(p) && p.props.accessibilityRole === "header")
      wrong.push("a header in the measuring layer");
  if (inline && width < natural(c.title, c.scale) - 0.5)
    wrong.push(
      `inline title ${width.toFixed(1)} of ${natural(c.title, c.scale).toFixed(1)}dp, ellipsized`,
    );
  // Back, the pill and More stay on the bar (styles.androidBar's padding).
  for (const p of d.parts)
    if (
      !measuring(p) &&
      ["BackControl", "BarPill", "MoreControl"].includes(named(p.type))
    ) {
      const f = frame(p.node);
      if (f.x < 3.5 || f.x + f.width > c.width - 3.5)
        wrong.push(`${named(p.type)} at x=${f.x}..${f.x + f.width}`);
    }
  return { inline: Boolean(inline), width, wrong };
}

function sweep() {
  const out: string[] = [];
  const placed = new Map<string, Set<string>>();
  for (const screen of screens)
    for (const title of screen.titles)
      for (const scale of scales)
        for (const width of widths)
          for (const state of Object.keys(states)) {
            const c = { screen, title, state, scale, width };
            const at = `${screen.name} "${title}" ${width}dp ${scale}× ${state}`;
            const all = frames(c);
            for (const [i, d] of all.entries())
              for (const w of read(c, d).wrong)
                out.push(`${at}, frame ${i}: ${w}`);
            if (read(c, all[0] as Drawn).inline)
              out.push(
                `${at}, frame 0: the title is in the bar before it is measured`,
              );
            const settled = read(c, all.at(-1) as Drawn);
            if (scale >= 1.5 && settled.inline)
              out.push(`${at}: in the bar from 1.5×`);
            const key = `${screen.name} "${title}" ${width}dp ${scale}×`;
            const seen = placed.get(key) ?? new Set<string>();
            seen.add(settled.inline ? "bar" : "content");
            placed.set(key, seen);
          }
  for (const [key, seen] of placed)
    if (seen.size > 1)
      out.push(`${key}: moves between bar and content with sync`);
  return { out, placed };
}

describe("the Android bar title by fit (#717 round 8)", () => {
  const { out, placed } = sweep();

  it("draws one title, whole when inline, in one place across every sync state", () => {
    assert.deepEqual(out, []);
  });

  it("puts a title that fits in the bar, and one that doesn't in the content", () => {
    const at = (key: string) => [...(placed.get(key) ?? [])].join();
    const planner = t(
      "mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.title",
    );
    // Fit, not scale: at 1× `Documents` has the room at 412dp and not at
    // 360dp; Planner's week beside More and the widest sync label doesn't
    // have it at 360dp/1.3×.
    assert.equal(at(`Documents "${documentCopy.documents}" 412dp 1×`), "bar");
    assert.equal(
      at(`Documents "${documentCopy.documents}" 360dp 1×`),
      "content",
    );
    assert.equal(at(`Documents "${documentCopy.add}" 412dp 1×`), "content");
    assert.equal(at(`Documents "Pump manual" 412dp 1×`), "bar");
    assert.equal(at(`Planner week "${planner}" 360dp 1.3×`), "content");
    assert.equal(at(`Planner week "${planner}" 412dp 1.5×`), "content");
  });
});
