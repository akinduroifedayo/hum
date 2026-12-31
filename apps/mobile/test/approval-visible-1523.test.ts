import assert from "node:assert/strict";
import { it } from "node:test";
import { rejectionVisible } from "../src/work-orders/rejection-visible.ts";
import { mount } from "./render-bar.ts";

const page = {
  active: true,
  focused: true,
  topPage: true,
  shown: true,
  covered: false,
  started: false,
  viewportTop: 90,
  height: 600,
  clearance: 110,
  headingTop: 90,
  reasonTop: 550,
  firstLine: 30,
};

it("counts the heading and first reason line exactly between the two bars", () => {
  assert.ok(rejectionVisible(page));
  for (const hidden of [
    { active: false },
    { focused: false },
    { shown: false },
    { topPage: false },
    { covered: true },
    { started: true },
    { headingTop: 89 },
    { reasonTop: 551 },
    { firstLine: 0 },
    { clearance: null },
    { height: 0 },
  ]) {
    assert.equal(
      rejectionVisible({ ...page, ...hidden }),
      false,
      JSON.stringify(hidden),
    );
  }
});
it("scrolling, closing a sheet or returning to the foreground can expose a mounted rejection", () => {
  const views = [
    { reasonTop: 799 },
    { covered: true },
    { active: false },
    { focused: false },
    {},
    { topPage: false },
    {},
  ];
  assert.deepEqual(
    views.map((change) => rejectionVisible({ ...page, ...change })),
    [false, false, false, false, true, false, true],
  );
});

for (const mode of [
  "open",
  "sync",
  "sheet",
  "Ask Hum closes first",
  "Ask Hum closes last",
  "Ask Hum with keyboard",
  "Ask Hum over a preview",
  "Ask Hum closes in background",
  "Ask Hum offscreen",
  "Ask Hum stale measurement",
  "ios",
  "late Modal",
  "late layer",
  "a sheet leaves the app",
  "late uncover",
  "offscreen",
  "fling",
  "background",
  "replacement",
  "covered",
] as const)
  it(`a visible rejection on ${mode}`, () => {
    const events = new Map<string, () => void>();
    const frames: (() => void)[] = [];
    const listen = (name: string, fn: () => void) => {
      events.set(name, fn);
      return {
        remove() {
          events.delete(name);
        },
      };
    };
    const app = { currentState: "active", addEventListener: listen };
    const shell = { current: false };
    let keyboard = false;
    const record = mount(
      {
        platform:
          mode === "ios" || mode === "a sheet leaves the app"
            ? "ios"
            : "android",
        fontScale: 1,
        width: 390,
        sync: { kind: "synced", ago: "just-now" },
      },
      "../test/rejection-probe.tsx",
      "RejectionProbe",
      {
        rejectionVisible,
        AppState: app,
        RecordCovered: shell,
        windowChanges: new Set(),
        Keyboard: { isVisible: () => keyboard, addListener: listen },
        requestAnimationFrame: (next: () => void) => frames.push(next),
      },
      ["work-orders/useRejectionSight.ts"],
    );
    const draw = () => {
      for (const frame of frames.splice(0)) frame();
    };
    let calls = 0;
    type Box = {
      measureInWindow: (
        done: (x: number, y: number, w: number, h: number) => void,
      ) => void;
    };
    const at = (y: number, h = 30): Box => ({
      measureInWindow: (done) => done(0, y, 300, h),
    });
    let sight!: {
      view: { current: { clearance: number; firstLine: number } };
      heading: { current: Box };
      reason: { current: Box };
      action: () => void;
      touch: () => void;
      drag: () => void;
      release: () => void;
      momentum: () => void;
      rested: () => void;
      show: () => void;
      check: () => void;
      cover: (up: boolean) => void;
    };
    const scroll = { current: at(90, 600) };
    const seen = (order: string, approval: string) => {
      assert.equal(order, "order");
      assert.equal(approval, "rejection");
      calls++;
    };
    let preview = false;
    function show(top: boolean, approval: string | undefined) {
      const drawn = record.show(() => ({
        scroll,
        top,
        approval,
        ios: mode === "ios" || mode === "a sheet leaves the app",
        layered: mode === "late layer",
        seen: preview ? undefined : seen,
        capture: (value: typeof sight) => {
          sight = value;
        },
      }));
      for (const frame of drawn) frame.root.freeRecursive();
    }
    const ask = mode.startsWith("Ask Hum");
    const arriving =
      mode === "sync" || mode === "sheet" || mode === "ios" || ask;
    show(true, arriving ? undefined : "rejection");
    if (mode !== "open" && !arriving) {
      const leaving = mode === "a sheet leaves the app";
      if (mode !== "late layer" && !leaving) sight.show();
      draw(); // refs still missing
      if (mode === "late uncover") {
        sight.cover(true);
        sight.cover(false);
        draw();
      }
      if (mode === "background") {
        app.currentState = "background";
        events.get("change")?.();
        app.currentState = "active";
        events.get("change")?.();
      }
      if (mode === "replacement") {
        show(true, "other");
        show(true, "rejection");
      }
      if (mode === "covered") sight.cover(true);
      sight.heading.current = at(100);
      sight.reason.current = at(
        mode === "offscreen" || mode === "fling" ? 750 : 540,
      );
      sight.check();
      draw();
      sight.view.current.firstLine = 30;
      sight.check();
      draw();
      assert.equal(calls, 0);
      sight.view.current.clearance = 110;
      sight.check();
      draw();
      if (mode === "fling" || mode === "offscreen") {
        assert.equal(calls, 0);
        if (mode === "fling") {
          sight.drag();
          sight.release();
          sight.momentum();
          draw();
          assert.equal(calls, 0);
        }
        sight.reason.current = at(540);
        sight.check();
        draw();
        assert.equal(calls, 0);
        if (mode === "offscreen") sight.momentum();
        sight.rested();
        draw();
      }
      sight.check();
      draw();
      // Drawn in the app, under a sheet on its way out: no window says when
      // that has gone, so a look counts from the first touch (#1734).
      if (leaving) {
        assert.equal(calls, 0);
        sight.touch();
        draw();
        assert.equal(calls, 1);
        record.unmount();
        return;
      }
      assert.equal(calls, mode.startsWith("late") || mode === "fling" ? 1 : 0);
      record.unmount();
      return;
    }
    sight.view.current.clearance = 110;
    sight.view.current.firstLine = 30;
    sight.heading.current = at(100);
    sight.reason.current = at(550);
    events.get("blur")?.();
    sight.show();
    draw();
    if (ask) {
      // The rejection syncs while the sheet is up. The native Modal and
      // the shell can stop covering the record in either order.
      preview = mode === "Ask Hum over a preview";
      keyboard = mode === "Ask Hum with keyboard";
      shell.current = true;
      sight.cover(true);
      show(true, "rejection");
      sight.action();
      draw();
      assert.equal(calls, 0);
      if (mode === "Ask Hum closes last") {
        shell.current = false;
        show(true, "rejection");
        draw();
        assert.equal(calls, 0);
        sight.cover(false);
      } else {
        sight.cover(false);
        show(true, "rejection");
        draw();
        assert.equal(calls, 0);
        if (mode === "Ask Hum closes in background")
          app.currentState = "background";
        shell.current = false;
        show(true, "rejection");
      }
      if (mode === "Ask Hum stale measurement") {
        const answers: (() => void)[] = [];
        sight.reason.current = {
          measureInWindow: (done) => answers.push(() => done(0, 550, 300, 30)),
        };
        draw();
        assert.equal(answers.length, 1);
        shell.current = true;
        show(true, "rejection");
        answers[0]?.();
        assert.equal(calls, 0);
        shell.current = false;
        show(true, "rejection");
        draw();
        assert.equal(answers.length, 2);
        show(true, "other");
        answers[1]?.();
        sight.check();
        draw();
        assert.equal(calls, 0);
        assert.equal(answers.length, 2);
        record.unmount();
        return;
      }
      if (keyboard) {
        draw();
        assert.equal(calls, 0);
        keyboard = false;
        events.get("keyboardDidHide")?.();
      }
      if (mode === "Ask Hum offscreen") sight.reason.current = at(750);
      draw();
      const blocked =
        preview ||
        app.currentState !== "active" ||
        mode === "Ask Hum offscreen";
      assert.equal(
        calls,
        blocked ? 0 : 1,
        "closing Ask Hum needs no further touch",
      );
      preview = false;
      app.currentState = "active";
      events.get("change")?.();
      sight.reason.current = at(550);
      show(true, "rejection");
      sight.cover(false);
      sight.check();
      draw();
      assert.equal(
        calls,
        blocked ? 0 : 1,
        "no replay after layout, preview or resume",
      );
      sight.drag();
      sight.release();
      draw();
      assert.equal(calls, 1);
      shell.current = true;
      show(true, "rejection");
      shell.current = false;
      show(true, "rejection");
      sight.action();
      draw();
      assert.equal(calls, 1, "no second report after another close or touch");
      record.unmount();
      return;
    }
    if (mode !== "open") {
      if (mode === "sheet") sight.cover(true);
      if (mode === "ios") app.currentState = "inactive";
      show(true, "rejection");
      draw();
      show(true, "rejection");
      sight.check(); // layout or programmatic scroll
      draw();
      assert.equal(calls, 0);
      app.currentState = "active";
      events.get("change")?.();
      draw();
      if (mode === "sync") {
        assert.equal(calls, 0);
        sight.action();
      } else if (mode === "sheet") sight.cover(false);
      draw();
    }
    assert.equal(calls, 1);
    record.unmount();
  });
