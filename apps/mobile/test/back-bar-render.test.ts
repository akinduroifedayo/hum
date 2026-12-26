import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { nativeType } from "@hum/tokens";
import { documentCopy } from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { syncPill } from "../src/shell/sync.ts";
import { backPillWidth } from "../src/sites/back-step.ts";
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

/** A control stands at the level bar's end, as Ask Hum does. */
const levelProps =
  (back: string) => (component: (name: string) => unknown) => ({
    back,
    onBack: noop,
    ask: h(component("MoreControl"), { label: "Ask Hum", onPress: noop }),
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
/** The live `name` elements: not the hidden, inert copies a bar measures. */
const parts = (d: Drawn, name: string) =>
  d.parts.filter(
    (p) => named(p.type) === name && !p.path.includes("/MeasureLayer"),
  );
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
  return label ? String([label.props.children].flat().join("")) : null;
}

/** Controls drawn past the bar's padding, by name. */
function outside(d: Drawn, edge = EDGE) {
  const out: string[] = [];
  for (const name of ["BackControl", "BarPill", "MoreControl"])
    for (const p of parts(d, name)) {
      const f = frame(p.node);
      if (f.x < edge.start - 0.5 || f.x + f.width > edge.end + 0.5)
        out.push(`${name} at x=${f.x}..${f.x + f.width}`);
    }
  return out;
}

const bars = {
  "place level bar": (back: string) => levelBar(back),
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
    // A place's bar at 375pt, uploading: `Main Pump Bay` fits beside
    // `Uploading` and Ask Hum, not beside `Uploading · 0 of 2`.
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
  const said = [part.props.children].flat().join("");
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
    const frames = screenBar("Shop", "WWWWWWWWW");
    assert.deepEqual(everyFrame("Shop beside WWWWWWWWW", frames), []);
    // Nine Ws want more than the bar has even beside the chevron, so the
    // pill settles there and the title, last to give way, is cut.
    assert.equal(shownBack(frames.at(-1) as Drawn), null);
  });

  it("measures a long translated sync word rather than guessing it", () => {
    const w: World = { ...world, pill: translated };
    const out: string[] = [];
    for (const back of ["Main Pump Bay", "Plant", "Mechanical Services Area"]) {
      out.push(...everyFrame(`place level bar, ${back}`, levelBar(back, w)));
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

describe("a bar's title keeps every word it had room for (#1345)", () => {
  it("draws the iPhone back pill, line and all, as wide as the bars reckon", () => {
    const natural = (said: string) =>
      [...said].reduce((sum, g) => sum + advance(g), 0) *
      nativeType.ios["body-large"].size;
    for (const frames of [
      levelBar("Plant"),
      inboxBar("Plant"),
      screenBar("Plant", "Alerts"),
    ]) {
      const drawn = frames.at(-1) as Drawn;
      assert.equal(shownBack(drawn), "Plant");
      const { width, height } = frame(one(drawn, "BackControl").node);
      assert.ok(
        Math.abs(width - backPillWidth(natural("Plant"))) < 0.5,
        `${width} for ${backPillWidth(natural("Plant"))}`,
      );
      assert.equal(height, 40);
    }
  });

  it("draws an Android screen's title at the app bar's regular weight", () => {
    const drawn = render(
      { ...world, platform: "android", width: 360 },
      "sites/ui.tsx",
      "ScreenBar",
      () => ({
        kind: "screen",
        title: documentCopy.documents,
        back: { label: "Work orders", onPress: noop },
      }),
    ).at(-1) as Drawn;
    // The title and the hidden copy the bar measures it by: a bolder title
    // is wider, so it would be cut where the bar has room for this one.
    const weights = drawn.parts
      .filter(
        (p) =>
          p.type === "HumText" &&
          [p.props.children].flat().join("") === documentCopy.documents,
      )
      .map(
        (p) =>
          Object.assign({}, ...[p.props.style].flat(5).filter(Boolean))
            .fontWeight,
      );
    assert.deepEqual(weights, ["400", "400"]);
  });
});

// #717 round 5: a width measured for another window counts as unmeasured,
// and on Android the title comes before the pill's suffix (#673).

describe("the bar refits on resize, and Android titles before the pill (#717 round 5)", () => {
  it("keeps the pill and More inside when a mounted bar narrows 650→375pt", () => {
    const out: string[] = [];
    for (const back of ["Mechanical Services Area", "Main Pump Bay"]) {
      const w: World = { ...world, width: 650 };
      const kept = mount(w, "locations/AssetsTab.tsx", "LevelBar");
      const wide = kept.show(levelProps(back)).at(-1) as Drawn;
      assert.equal(shownBack(wide), back, "the parent shows at 650pt");
      w.width = 375;
      const narrow = kept.show(levelProps(back));
      out.push(...everyFrame(`${back}, 650→375`, narrow));
    }
    assert.deepEqual(out, []);
  });

  const android: World = {
    platform: "android",
    fontScale: 1.3,
    width: 360,
    sync: UPLOADING,
  };
  // styles.androidBar's padding.
  const ANDROID_EDGE = { start: 4, end: 360 - 4 };
  const androidBar = (title: string, more: boolean, w = android) =>
    render(w, "sites/ui.tsx", "ScreenBar", (component) => ({
      kind: "screen",
      title,
      back: { label: "Work orders", onPress: noop },
      trailing: more
        ? h(component("MoreControl"), { label: "More", onPress: noop })
        : undefined,
    }));
  /** The Android bar title's natural width: 26sp at the scale, 8dp a side. */
  const natural = (said: string, scale = android.fontScale) =>
    [...said].reduce((sum, g) => sum + advance(g), 0) *
      nativeType.android["title-page"].size *
      scale +
    16;

  it("gives an Android title its width before the pill keeps its suffix", () => {
    const cases: [string, boolean][] = [
      [t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen"), true],
      [documentCopy.documents, false],
      [documentCopy.technical, false],
      [documentCopy.add, false],
      [workOrderDocumentsCopy.entry, false],
    ];
    const out: string[] = [];
    for (const [said, more] of cases) {
      const frames = androidBar(said, more);
      for (const [i, d] of frames.entries()) {
        for (const o of outside(d, ANDROID_EDGE))
          out.push(`${said}, frame ${i}: ${o}`);
        const shown = title(d);
        const width = shown ? shown.width : 0;
        const fit = one(d, "BarPill").props.fit;
        if (width < natural(said) - 0.5 && fit === "full")
          out.push(
            `${said}, frame ${i}: title cut to ${width} of ${natural(said)} beside the full pill`,
          );
      }
    }
    assert.deepEqual(out, []);
  });

  it("keeps an Android title whole where it fits beside the state word", () => {
    // At 320dp and 1×, `Documents` fits beside `Uploading`, not beside
    // `Uploading · 0 of 2`. (At 1.3× no shipped title fits beside either,
    // so there it is cut beside the state word, as the case above checks.)
    const said = documentCopy.documents;
    const frames = androidBar(said, false, {
      ...android,
      width: 320,
      fontScale: 1,
    });
    const settled = frames.at(-1) as Drawn;
    assert.equal(one(settled, "BarPill").props.fit, "word");
    const shown = title(settled);
    assert.ok(
      shown && shown.width >= natural(said, 1) - 0.5,
      `the title is whole: ${shown?.width} of ${natural(said, 1)}`,
    );
  });
});

// #717 round 6: a resize or a new text size re-measures the controls without
// remounting them. React keeps a host instance, and the screen reader's or
// keyboard's focus on it, only while its key path stays the same.

describe("the live controls keep their identity as the bar refits (#717 round 6)", () => {
  /** Key paths of the live `name` controls. */
  const live = (d: Drawn, name: string) => parts(d, name).map((p) => p.path);

  /**
   * Shows `bar` mounted at 650 wide and 1×, then narrowed to `narrow` and
   * then at `scale`, and lists every frame whose live Back or More is not
   * where it was (so would be a new host instance), or is past the bar.
   */
  function refit(
    w: World,
    narrow: number,
    scale: number,
    file: string,
    name: string,
    props: Parameters<ReturnType<typeof mount>["show"]>[0],
    pad: number,
  ) {
    w.width = 650;
    w.fontScale = 1;
    const kept = mount(w, file, name);
    const first = kept.show(props).at(-1) as Drawn;
    const was = {
      BackControl: live(first, "BackControl"),
      MoreControl: live(first, "MoreControl"),
    };
    assert.equal(was.BackControl.length, 1, `${name}: one live Back`);
    assert.equal(was.MoreControl.length, 1, `${name}: one live More`);
    const out: string[] = [];
    for (const [change, apply] of [
      [`${650}→${narrow}`, () => (w.width = narrow)],
      [`1×→${scale}×`, () => (w.fontScale = scale)],
    ] as const) {
      apply();
      for (const [i, d] of kept.show(props).entries()) {
        for (const [control, path] of Object.entries(was)) {
          const now = live(d, control);
          if (now.length !== 1 || now[0] !== path[0])
            out.push(
              `${name}, ${change}, frame ${i}: ${control} at ${now.join(" | ")}, was ${path[0]}`,
            );
        }
        for (const o of outside(d, { start: pad, end: w.width - pad }))
          out.push(`${name}, ${change}, frame ${i}: ${o}`);
        // The copies it measures can't be tapped or focused.
        for (const p of d.parts)
          if (p.path.includes("/MeasureLayer") && p.type === "Press")
            if (!p.path.includes("/Inert"))
              out.push(`${name}, ${change}, frame ${i}: live copy ${p.path}`);
      }
    }
    return out;
  }

  it("keeps the iPhone back pill and More when the window narrows 650→375pt and the text grows", () => {
    const w: World = { ...world };
    const out = [
      ...refit(
        w,
        375,
        1.15,
        "locations/AssetsTab.tsx",
        "LevelBar",
        levelProps("Main Pump Bay"),
        16,
      ),
      ...refit(
        w,
        375,
        1.15,
        "sites/ui.tsx",
        "ScreenBar",
        (component) => ({
          kind: "screen",
          title: "Alerts",
          back: { label: "Main Pump Bay", onPress: noop },
          trailing: h(component("MoreControl"), {
            label: "More",
            onPress: noop,
          }),
        }),
        16,
      ),
    ];
    assert.deepEqual(out, []);
  });

  it("keeps the Android back arrow and More when the window narrows 650→360dp and the text grows", () => {
    const w: World = { ...world, platform: "android" };
    const out = refit(
      w,
      360,
      1.3,
      "sites/ui.tsx",
      "ScreenBar",
      (component) => ({
        kind: "screen",
        title: t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen"),
        back: { label: "Work orders", onPress: noop },
        trailing: h(component("MoreControl"), {
          label: "More",
          onPress: noop,
        }),
      }),
      4,
    );
    assert.deepEqual(out, []);
  });
});
