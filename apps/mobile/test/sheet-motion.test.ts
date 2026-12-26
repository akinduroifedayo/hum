import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { motionFor } from "@hum/tokens";
import { asShipped, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

class Value {
  now: number;
  constructor(now: number) {
    this.now = now;
  }
  setValue(now: number) {
    this.now = now;
  }
}
interface Run {
  value: Value;
  toValue: number;
  duration: number;
  done?: (end: { finished: boolean }) => void;
}

/** The Android row menu, with its sheet and the moves it asks for. */
function rowMenu(reduceMotion: boolean) {
  const runs: Run[] = [];
  let closed = 0;
  const timing = (value: Value, to: { toValue: number; duration: number }) => ({
    start: (done?: Run["done"]) => runs.push({ value, ...to, done }),
  });
  const world: World = {
    platform: "android",
    width: 390,
    fontScale: 1,
    sync: { kind: "synced", ago: "just-now" },
  };
  const screen = mount(
    world,
    "locations/RowMenu.tsx",
    "RowMenu",
    {
      useSheetMotion: asShipped,
      SheetScrim: asShipped,
      SheetCard: asShipped,
      t: (key: string) => key,
      locations: {},
      useBottomInset: () => 0,
      Platform: { OS: "android" },
      Easing: { bezier: (...curve: number[]) => curve },
      Modal: (p: { children: unknown }) =>
        h("View", { style: { height: 800 }, children: p.children }),
      Animated: {
        View: "View",
        Value,
        multiply: (a: Value, b: Value) => ({ a, b }),
        timing,
        parallel: (all: ReturnType<typeof timing>[]) => ({
          start: (done: Run["done"]) =>
            all.forEach((one, i) => {
              one.start(i === 0 ? done : undefined);
            }),
        }),
      },
      useShell: () => ({
        colors: {},
        platform: "android",
        fontScale: 1,
        scheme: "light",
        type: {},
        motion: motionFor(reduceMotion),
        reduceMotion,
      }),
    },
    ["shell/sheet-motion.tsx"],
  );
  const show = () => {
    const drawn = screen
      .show(() => ({
        row: { name: "Line 3", code: "LOC-0003" },
        actions: [{ id: "edit", label: "Edit" }],
        onPick: () => {},
        onClose: () => {
          closed += 1;
        },
      }))
      .at(-1);
    assert.ok(drawn);
    const card = drawn.parts.find((p) => p.props.accessibilityViewIsModal);
    const scrim = drawn.parts.find((p) => p.props.accessible === false);
    assert.ok(card && scrim);
    return {
      tall: frame(card.node).height,
      press: scrim.props.onPress as () => void,
    };
  };
  return { runs, show, closed: () => closed, unmount: screen.unmount };
}

describe("a bottom sheet comes and goes (DESIGN.md › Motion)", () => {
  it("slides its own height in 320, then out in 240 while the scrim fades in 150", () => {
    const menu = rowMenu(false);
    const { press } = menu.show();
    assert.deepEqual(
      menu.runs.map((r) => [r.value.now, r.toValue, r.duration]),
      [[1, 0, 320]],
    );
    for (const run of menu.runs.splice(0)) run.value.now = run.toValue;

    press();
    press();
    assert.deepEqual(
      menu.runs.map((r) => [r.value.now, r.toValue, r.duration]),
      [
        [0, 1, 240],
        [1, 0, 150],
      ],
      "a second press starts nothing",
    );
    assert.equal(menu.closed(), 0, "the window waits for the sheet");
    for (const run of menu.runs) run.done?.({ finished: true });
    assert.equal(menu.closed(), 1);
  });

  it("starts the next opening below the edge", () => {
    const menu = rowMenu(false);
    menu.show();
    const [slide] = menu.runs;
    assert.ok(slide);
    slide.value.now = 0;
    menu.unmount();
    assert.equal(slide.value.now, 1);
  });

  it("moves nothing under Reduce Motion, and closes at once", () => {
    const menu = rowMenu(true);
    menu.show().press();
    assert.deepEqual(menu.runs, []);
    assert.equal(menu.closed(), 1);
  });
});
