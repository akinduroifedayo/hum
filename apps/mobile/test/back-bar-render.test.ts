import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import type { SyncState } from "../src/shell/sync.ts";
import { syncPill } from "../src/shell/sync.ts";
import { bar } from "../src/sites/copy.ts";
import { type Drawn, h, mount, render, type World } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// #717 round 3: the iPhone back pill in the bars as they render, hooks and
// all (render-bar.ts), laid out by Yoga with the shipped stylesheets.
// Frame 0 is drawn before any onLayout; the last frame is where the bar
// settles once it has measured itself.

const UPLOADING: SyncState = { kind: "uploading", done: 0, total: 2 };
const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 375,
  sync: UPLOADING,
};
const EDGE = { start: 16, end: 375 - 16 };
const noop = () => {};

const levelProps = (back: string) => () => ({
  back,
  onBack: noop,
  onActions: noop,
});
const levelBar = (back: string, w = world) =>
  render(w, "locations/AssetsTab.tsx", "LevelBar", levelProps(back));
const inboxBar = (back: string, w = world) =>
  render(w, "shell/PhoneShell.tsx", "InboxBar", () => ({
    back,
    background: "#fff",
    onBack: noop,
  }));
const screenBar = (back: string, title: string | null, w = world) =>
  render(w, "sites/ui.tsx", "ScreenBar", (component) => ({
    kind: "screen",
    title,
    back: { label: back, onPress: noop },
    trailing: h(component("MoreControl"), { label: "More", onPress: noop }),
  }));

const named = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const parts = (d: Drawn, name: string) =>
  d.parts.filter((p) => named(p.type) === name);
const one = (d: Drawn, name: string) => {
  const found = parts(d, name);
  assert.equal(found.length, 1, `one ${name}`);
  return found[0] as Drawn["parts"][number];
};

/** The back pill's words as drawn: the parent, `Back`, or null. */
function shownBack(d: Drawn) {
  const back = one(d, "BackControl").node;
  const press = d.parts.find((p) => p.type === "Press" && p.node === back);
  const label = d.parts.find(
    (p) => p.type === "HumText" && press?.kids.includes(p.node),
  );
  return label ? String((label.props.children as unknown[]).join("")) : null;
}

/** Controls drawn past the bar's padding, by name. */
function outside(d: Drawn) {
  const out: string[] = [];
  for (const name of ["BackControl", "BarPill", "MoreControl"])
    for (const p of parts(d, name)) {
      const f = frame(p.node);
      if (f.x < EDGE.start - 0.5 || f.x + f.width > EDGE.end + 0.5)
        out.push(`${name} at x=${f.x}..${f.x + f.width}`);
    }
  return out;
}

const bars = {
  "asset level bar": (back: string) => levelBar(back),
  "inbox bar": (back: string) => inboxBar(back),
  "screen bar": (back: string) => screenBar(back, "Notifications"),
};

describe("the iPhone back pill as the bars render (#717 round 3)", () => {
  it("keeps the first frame, before onLayout, inside the bar", () => {
    const out: string[] = [];
    for (const [bar, draw] of Object.entries(bars))
      for (const back of [
        "Mechanical Services Area",
        "Main Pump Bay",
        "North Wing Plant Room Level 3 Mechanical Services Riser Cupboard",
      ]) {
        const first = draw(back)[0] as Drawn;
        for (const o of outside(first)) out.push(`${bar}, ${back}: ${o}`);
      }
    assert.deepEqual(out, []);
  });

  it("shortens the sync pill to its word before the back label steps down", () => {
    // Asset level bar at 375pt, uploading: `Main Pump Bay` fits beside
    // `Uploading` and More, not beside `Uploading · 0 of 2`.
    const asset = levelBar("Main Pump Bay").at(-1) as Drawn;
    assert.equal(one(asset, "BarPill").props.fit, "word");
    assert.equal(shownBack(asset), "Main Pump Bay");
    // The screen bar with no title, More trailing: the same order.
    const screen = screenBar("Main Pump Bay", null).at(-1) as Drawn;
    assert.equal(one(screen, "BarPill").props.fit, "word");
    assert.equal(shownBack(screen), "Main Pump Bay");
    // Beside a title as well, the suffix is gone before the label steps.
    const titled = screenBar("Main Pump Bay", "Alerts").at(-1) as Drawn;
    assert.equal(shownBack(titled), bar.back);
    assert.equal(one(titled, "BarPill").props.fit, "word");
    assert.deepEqual(outside(titled), []);
  });

  it("keeps the pill's suffix when everything fits, and steps to Back past the word", () => {
    const out: string[] = [];
    for (const [bar, draw] of Object.entries(bars))
      for (const back of ["Mechanical Services Area", "Main Pump Bay", "Plant"])
        for (const o of outside(draw(back).at(-1) as Drawn))
          out.push(`${bar}, ${back}: ${o}`);
    assert.deepEqual(out, [], "settled inside the bar");
    const roomy = levelBar("Plant").at(-1) as Drawn;
    assert.equal(one(roomy, "BarPill").props.fit, "full");
    assert.equal(shownBack(roomy), "Plant");
    const tight = levelBar("Mechanical Services Area").at(-1) as Drawn;
    assert.equal(one(tight, "BarPill").props.fit, "word");
    assert.equal(shownBack(tight), bar.back);
  });

  it("starts the first frame at a step that is safe, and says Back to the parent", () => {
    const first = levelBar("Mechanical Services Area")[0] as Drawn;
    assert.notEqual(shownBack(first), "Mechanical Services Area");
    const back = one(first, "BackControl").node;
    const press = first.parts.find(
      (p) => p.type === "Press" && p.node === back,
    );
    assert.equal(press?.props.label, bar.backTo("Mechanical Services Area"));
  });
});

// #717 round 4: no step from a guess. Text here is as wide as its glyphs
// (`advance`), so a flat-ratio estimate falls short of wide words, and a
// bar kept mounted across levels must not reuse the last parent's width.

/** A sync pill in another language, its word twice `Uploading`'s width. */
const translated = (() => {
  const word = "アップロードしています";
  const label = `${word} · 0 / 2`;
  return { ...syncPill(UPLOADING), word, label, spokenLabel: label };
})();

/** The bar's title as drawn, and the width its words want. */
function title(d: Drawn) {
  const part = d.parts.find(
    (p) => p.type === "HumText" && p.props.accessibilityRole === "header",
  );
  if (!part) return null;
  const said = (part.props.children as unknown[]).join("");
  const ems = [...said].reduce((sum, g) => sum + advance(g), 0);
  return {
    width: frame(part.node).width,
    natural: ems * nativeType.ios["title-section"].size,
  };
}

/** Every frame's controls past the bar, and titles cut beside a label. */
function everyFrame(label: string, frames: Drawn[]) {
  const out: string[] = [];
  for (const [i, d] of frames.entries()) {
    for (const o of outside(d)) out.push(`${label}, frame ${i}: ${o}`);
    const t = title(d);
    if (t && t.width < t.natural - 0.5 && shownBack(d) !== null)
      out.push(
        `${label}, frame ${i}: title cut to ${t.width} of ${t.natural} beside ${shownBack(d)}`,
      );
  }
  return out;
}

describe("the iPhone back pill never steps from a guess (#717 round 4)", () => {
  it("keeps a wide-glyph parent's bar inside on every frame", () => {
    const out: string[] = [];
    for (const [name, draw] of Object.entries(bars))
      out.push(...everyFrame(name, draw("MWM-WMW-MWM")));
    assert.deepEqual(out, []);
    const settled = levelBar("MWM-WMW-MWM").at(-1) as Drawn;
    assert.notEqual(shownBack(settled), null, "steps back up once measured");
  });

  it("never cuts a wide title while the back label shows", () => {
    const frames = screenBar("Shop", "WWWWWWW");
    assert.deepEqual(everyFrame("Shop beside WWWWWWW", frames), []);
    // Seven Ws want more than the bar has even beside the chevron, so the
    // pill settles there and the title, last to give way, is cut.
    assert.equal(shownBack(frames.at(-1) as Drawn), null);
  });

  it("measures a long translated sync word rather than guessing it", () => {
    const w: World = { ...world, pill: translated };
    const out: string[] = [];
    for (const back of ["Main Pump Bay", "Plant", "Mechanical Services Area"]) {
      out.push(...everyFrame(`asset level bar, ${back}`, levelBar(back, w)));
      out.push(
        ...everyFrame(
          `inbox bar, ${back}`,
          render(w, "shell/PhoneShell.tsx", "InboxBar", () => ({
            back,
            background: "#fff",
            onBack: noop,
            pill: translated,
          })),
        ),
      );
      out.push(
        ...everyFrame(`screen bar, ${back}`, screenBar(back, "Alerts", w)),
      );
    }
    assert.deepEqual(out, []);
  });

  it("re-measures when the same bar moves to another level", () => {
    const kept = mount(world, "locations/AssetsTab.tsx", "LevelBar");
    const plant = kept.show(levelProps("Plant"));
    assert.equal(shownBack(plant.at(-1) as Drawn), "Plant");
    const next = kept.show(levelProps("Mechanical Services Area"));
    assert.deepEqual(everyFrame("Plant → Mechanical Services Area", next), []);
    const back = one(next[0] as Drawn, "BackControl").node;
    const press = (next[0] as Drawn).parts.find(
      (p) => p.type === "Press" && p.node === back,
    );
    assert.equal(press?.props.label, bar.backTo("Mechanical Services Area"));
  });
});
