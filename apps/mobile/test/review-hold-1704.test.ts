import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import * as session from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import {
  HELD,
  shortageHum,
} from "../../../packages/session/test/shortage-hum.ts";
import { partsApi } from "../src/parts/api.ts";
import { asShipped, h, mount, testModal } from "./render-bar.ts";

// Ife approved it on 2026-12-30: on a phone too, confirm stays off for 600 ms
// after each new review shows (#1704). A tap here follows React Native's own
// rule: a button that is off takes no press, not even one that ends once it
// is on, and a screen reader's or a key's press comes without a press-in.

const HOLD = 600;
const clock = heldClock();
after(clock.restore);
const open: { unmount: () => void }[] = [];
/** While it is an array, what is drawn isn't on the screen yet. */
let undrawn: ((() => void) | null)[] | null = null;
/** While it is set, frames and the two threads run on their own time. */
let phone: ReturnType<typeof twoThreads> | null = null;
afterEach(() => {
  phone?.stop();
  phone = null;
  undrawn = null;
  for (const tree of open.splice(0)) tree.unmount();
});
type Props = Record<string, unknown>;

/**
 * A phone whose JavaScript frames keep going while its UI thread is stuck for
 * `stuck` ms, as on iOS. The first free UI frame mounts the drawing. The
 * display can present it later without slowing either thread.
 */
function twoThreads(stuck: number, displayDelay = 0) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let onUI = false;
  let js: (() => void)[] = [];
  let ui: (() => void)[] = [];
  let jobs: (() => void)[] = [];
  const free = performance.now() + stuck;
  let shownAt = Number.NaN;
  const all = (runs: (() => void)[]) => {
    for (const run of runs) run();
  };
  const jsFrame = () => {
    const due = js;
    js = [];
    all(due);
    timers.set("js", setTimeout(jsFrame, 16));
  };
  const uiFrame = () => {
    if (performance.now() >= free) {
      onUI = true;
      const due = ui;
      ui = [];
      all(due);
      const queued = jobs;
      jobs = [];
      all(queued);
      onUI = false;
      if (!timers.has("display"))
        timers.set(
          "display",
          setTimeout(() => {
            shownAt = performance.now();
          }, displayDelay),
        );
    }
    timers.set("ui", setTimeout(uiFrame, 16));
  };
  timers.set("js", setTimeout(jsFrame, 16));
  timers.set("ui", setTimeout(uiFrame, 16));
  return {
    frame: (run: () => void) => (onUI ? ui : js).push(run),
    toUI: (run: () => void) => void jobs.push(run),
    toJS: (run: () => void) => void setTimeout(run),
    shownAt: () => shownAt,
    stop: () => {
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}

/** The parts panel with the sheet open, its other job chosen. */
async function sheet(platform: "ios" | "android", kind: "fill" | "move") {
  const hum = shortageHum();
  const base = kind === "fill" ? hum.host : reservationFixture();
  let saves = 0;
  /** The next answers: a 409 to the save, no answer to a read, a slow review. */
  const at = {
    refuse: false,
    lose: false,
    down: false,
    gate: null as Promise<void> | null,
  };
  let loads = 0;
  const client: session.ReservationClient =
    kind === "fill"
      ? (partsApi("https://hum.invalid", "sample", {
          fetch: async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (path.endsWith("/preview")) await at.gate;
            if (
              init?.body &&
              path.endsWith("/part-shortage-fills") &&
              at.refuse
            )
              return Response.json(
                { error: "part_reservation_review_required" },
                { status: 409 },
              );
            if (init?.body && path.endsWith("/part-shortage-fills") && at.lose)
              return Response.json({ error: "internal" }, { status: 500 });
            if (!init?.body && at.down)
              return Response.json({ error: "internal" }, { status: 500 });
            return hum.fetch(url, init);
          },
        }).reservations as session.ReservationClient)
      : async (_site, _order, signal) => {
          if (at.down) throw Error("down");
          return {
            ...base.source,
            revision: `${++loads}`,
            current: () => !signal.aborted,
            preview: async (command) => {
              await at.gate;
              const preview = await base.source.preview(command);
              return preview && { ...preview, review_token: "a".repeat(64) };
            },
            commit: async () => {
              if (at.refuse) return "stale";
              if (at.lose) return "unknown";
              saves++;
              return "saved";
            },
            // Not saved, so the figures it was reviewed on are out of date.
            outcome: async () => "stale",
          };
        };
  const app = { state: "active", on: new Set<(state: string) => void>() };
  const tree = mount(
    {
      platform,
      fontScale: 1,
      width: 375,
      sync: { kind: "synced", ago: "just-now" },
    },
    "../test/shortage-parent-1704.tsx",
    "ShortageParent",
    {
      ...session,
      t,
      TextButton: "Press",
      Choice: "Press",
      Modal: testModal,
      KeyboardRoom: "View",
      SheetHeader: "Press",
      ScrollView: "View",
      PinnedActionBar: "View",
      PinnedBarScope: ({
        bar,
        children,
      }: Props & { children: () => unknown }) =>
        h("View", { children: [bar, children()] }),
      AppState: {
        get currentState() {
          return app.state;
        },
        addEventListener: (_: string, run: (state: string) => void) => {
          app.on.add(run);
          return { remove: () => app.on.delete(run) };
        },
      },
      requestAnimationFrame: (run: () => void) => {
        if (phone) return phone.frame(run);
        if (undrawn) return undrawn.push(run);
        run();
        return 0;
      },
      whenShown: asShipped,
      scheduleOnUI: (run: (...args: unknown[]) => void, ...args: unknown[]) =>
        phone ? phone.toUI(() => run(...args)) : run(...args),
      scheduleOnRN: (run: () => void) => (phone ? phone.toJS(run) : run()),
    },
    [
      "work-orders/PartsRequired.tsx",
      "work-orders/PartKit.tsx",
      "auth/ui.tsx",
      "work-orders/on-screen.ts",
    ],
  );
  open.push(tree);
  const parts = () => {
    const frames = tree.show(() => ({
      host: { ...base, online: true, may: () => true },
      client,
      person: "priya",
      sync: 0,
    }));
    const drawn = frames.at(-1)?.parts ?? [];
    for (const frame of frames) frame.root.freeRecursive();
    return drawn;
  };
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      parts();
      await new Promise((done) => setImmediate(done));
    }
    parts();
  };
  const main = () => {
    const found = parts().find(
      (p) => p.type === "Press" && p.path.includes("PrimaryButton"),
    )?.props;
    return found as
      | {
          label: string;
          state?: { disabled?: boolean; busy?: boolean };
          onPress?: () => void;
          onPressIn?: () => void;
          onPressOut?: () => void;
        }
      | undefined;
  };
  /** Off for the finger and for a screen reader alike. */
  const isOff = () => {
    const now = main();
    assert.ok(now, "the sheet is open");
    assert.equal(!now.onPress, !!now.state?.disabled);
    return !now.onPress;
  };
  /** A finger goes down; what comes back lifts it. */
  const down = () => {
    const taken = !isOff();
    if (taken) main()?.onPressIn?.();
    return () => {
      if (!taken) return;
      const now = main();
      now?.onPress?.();
      now?.onPressOut?.();
    };
  };
  const tap = () => down()();
  const seek = (label: RegExp) =>
    parts().find(
      (p) =>
        typeof p.props.onPress === "function" &&
        label.test(String(p.props.accessibilityLabel ?? p.props.label)),
    );
  const find = (label: RegExp) => {
    const found = seek(label);
    assert.ok(found, String(label));
    (found.props.onPress as () => void)();
  };
  const choose = () => {
    const pick = parts().find((p) => typeof p.props.onChange === "function");
    assert.ok(pick);
    (pick.props.onChange as (value: string) => void)(
      kind === "fill" ? HELD : id(3),
    );
  };
  const enter = () => {
    if (kind === "fill") find(/^Fill shortage of/);
    else {
      // The list of moves stays open under the sheet.
      if (!seek(/^Move reservation/)) find(/^Actions for/);
      find(/^Move reservation/);
    }
    choose();
  };
  const review = async () => {
    tap();
    await settle();
  };
  await settle();
  enter();
  await settle();
  await review();
  return {
    at,
    main,
    /** Answers come, and nothing new is drawn. */
    answered: async () => {
      for (let i = 0; i < 6; i++)
        await new Promise((done) => setImmediate(done));
    },
    isOff,
    down,
    tap,
    /** A screen reader, a switch or a key: no finger, so no press-in. */
    activate: () => main()?.onPress?.(),
    settle,
    review,
    choose,
    enter,
    app: (state: string) => {
      app.state = state;
      for (const run of [...app.on]) run(state);
    },
    listeners: () => app.on.size,
    close: () => {
      const head = parts().find((p) => typeof p.props.onClose === "function");
      assert.ok(head);
      (head.props.onClose as () => void)();
    },
    saves: () => (kind === "fill" ? hum.fills().length : saves),
  };
}

type On = Awaited<ReturnType<typeof sheet>>;
for (const platform of ["ios", "android"] as const)
  for (const [kind, label] of [
    ["fill", "Fill shortage"],
    ["move", "Move reservation"],
  ] as const)
    describe(`${platform}: 600 ms before ${label} can be confirmed`, () => {
      const start = () => sheet(platform, kind);
      for (const [ms, saves] of [
        [0, false],
        [599, false],
        [600, true],
        [601, true],
      ] as const)
        for (const how of ["tap", "activate"] as const)
          it(`${ms} ms after it shows, ${how} ${saves ? "saves once" : "does nothing, then or later"}`, async () => {
            const on = await start();
            assert.equal(on.main()?.label, label);
            clock.pass(ms);
            assert.equal(on.isOff(), !saves);
            assert.ok(!on.main()?.state?.busy);
            for (let i = 0; i < 4; i++) on[how]();
            await on.settle();
            assert.equal(on.saves(), saves ? 1 : 0);
            if (saves) return;
            clock.pass(2000);
            await on.settle();
            assert.equal(on.saves(), 0, "a dropped press is never replayed");
            on[how]();
            on[how]();
            await on.settle();
            assert.equal(on.saves(), 1);
            assert.equal(on.main(), undefined, "saved, so the sheet closed");
          });

      it("drops a press that starts at 599 ms and ends at 601", async () => {
        const on = await start();
        clock.pass(599);
        const lift = on.down();
        clock.pass(2);
        lift();
        await on.settle();
        assert.equal(on.saves(), 0);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      it("drops a press that started on Review change", async () => {
        const on = await start();
        on.choose();
        await on.settle();
        const lift = on.down();
        on.activate();
        await on.settle();
        assert.equal(on.main()?.label, label);
        clock.pass(HOLD);
        assert.equal(on.isOff(), false);
        lift();
        await on.settle();
        assert.equal(on.saves(), 0);
        clock.pass(1);
        on.activate();
        await on.settle();
        assert.equal(on.saves(), 1, "and it blocks no later press");
      });

      it("starts again for the same review asked for at 599 ms", async () => {
        const on = await start();
        clock.pass(599);
        on.choose();
        await on.settle();
        await on.review();
        for (const ms of [0, 1, 1, 597]) {
          clock.pass(ms);
          assert.equal(on.isOff(), true);
          on.tap();
        }
        clock.pass(1);
        assert.equal(on.isOff(), false);
        assert.equal(on.saves(), 0);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      it("starts again after a 409 and Refresh", async () => {
        const on = await start();
        clock.pass(HOLD);
        on.at.refuse = on.at.down = true;
        on.tap();
        await on.settle();
        assert.equal(on.main()?.label, "Refresh");
        on.at.refuse = on.at.down = false;
        const before = on.saves();
        await on.review();
        await on.review();
        assert.equal(on.main()?.label, label);
        clock.pass(599);
        assert.equal(on.isOff(), true);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), before);
        clock.pass(1);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), before + 1);
      });

      it("starts again after a lost save and Check outcome", async () => {
        const on = await start();
        clock.pass(HOLD);
        on.at.lose = true;
        on.tap();
        await on.settle();
        assert.equal(on.main()?.label, "Check outcome");
        on.at.lose = false;
        const before = on.saves();
        for (let i = 0; i < 3; i++) {
          on.tap();
          await on.settle();
          clock.pass(150);
        }
        assert.equal(on.main()?.label, label);
        assert.equal(on.saves(), before);
        clock.pass(HOLD);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), before + 1);
      });

      /** Presses a button as it was drawn, whatever has come since. */
      const pressDrawn = (drawn: ReturnType<On["main"]>, how: string) => {
        assert.ok(drawn?.onPress);
        if (how === "tap") drawn.onPressIn?.();
        drawn.onPress();
        if (how === "tap") drawn.onPressOut?.();
      };
      for (const how of ["tap", "activate"])
        it(`saves nothing from ${how} on Review change once the review is here but not drawn`, async () => {
          const on = await start();
          on.choose();
          await on.settle();
          const drawn = on.main();
          assert.match(String(drawn?.label), /^Review /);
          pressDrawn(drawn, how);
          await on.answered();
          pressDrawn(drawn, how);
          await on.answered();
          clock.pass(HOLD);
          pressDrawn(drawn, how);
          await on.answered();
          assert.equal(on.saves(), 0);
          assert.equal(on.main()?.label, label, "the review had come");
          clock.pass(HOLD);
          on.tap();
          await on.settle();
          assert.equal(on.saves(), 1);
        });

      for (const [step, refuse] of [
        ["Refresh", true],
        ["Check outcome", false],
      ] as const)
        it(`saves nothing from a ${step} still drawn after its answer came`, async () => {
          const on = await start();
          clock.pass(HOLD);
          on.at.refuse = on.at.down = refuse;
          on.at.lose = !refuse;
          on.tap();
          await on.settle();
          const drawn = on.main();
          assert.equal(drawn?.label, step);
          on.at.refuse = on.at.down = on.at.lose = false;
          const before = on.saves();
          for (let i = 0; i < 3; i++) {
            pressDrawn(drawn, "tap");
            await on.answered();
          }
          // The sheet draws the new review; the old button is pressed again.
          await on.review();
          await on.review();
          clock.pass(HOLD);
          assert.equal(on.main()?.label, label);
          pressDrawn(drawn, "tap");
          await on.answered();
          assert.equal(on.saves(), before);
        });

      for (const [what, change, saves] of [
        ["the choice changed", (on: On) => on.choose(), 0],
        ["the sheet was left", (on: On) => on.close(), 0],
        ["it saved", (_: On, press: () => void) => press(), 1],
      ] as const)
        it(`takes no press on a confirm still drawn after ${what}`, async () => {
          const on = await start();
          clock.pass(HOLD);
          const drawn = on.main();
          const press = () => pressDrawn(drawn, "tap");
          change(on, press);
          await on.answered();
          press();
          await on.answered();
          await on.settle();
          assert.equal(on.saves(), saves);
        });

      it("drops four rapid taps from Review change on", async () => {
        const on = await start();
        on.choose();
        await on.settle();
        for (let i = 0; i < 4; i++) {
          on.tap();
          await on.settle();
          clock.pass(110);
        }
        assert.equal(on.main()?.label, label);
        assert.equal(on.saves(), 0);
        clock.pass(HOLD);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      for (const ms of [600, 2000])
        it(`counts from when it shows, not from the press ${ms} ms before`, async () => {
          const on = await start();
          on.choose();
          await on.settle();
          const gate = Promise.withResolvers<void>();
          on.at.gate = gate.promise;
          await on.review();
          clock.pass(ms);
          on.at.gate = null;
          undrawn = [];
          gate.resolve();
          await on.settle();
          clock.pass(1000);
          assert.equal(on.isOff(), true, "it isn't on the screen yet");
          const frames = undrawn;
          undrawn = null;
          for (const frame of frames) frame?.();
          clock.pass(599);
          assert.equal(on.isOff(), true);
          clock.pass(1);
          assert.equal(on.isOff(), false);
        });

      /** The next tick only. What it asks for waits for the one after. */
      const oneFrame = () => {
        const frames = undrawn ?? [];
        undrawn = [];
        for (const frame of frames) frame?.();
      };

      it("starts as the fourth frame begins, the last three on the UI thread (#1766)", async () => {
        const on = await start();
        clock.pass(599);
        on.choose();
        await on.settle();
        undrawn = [];
        await on.review();
        // JavaScript's own frame, slow to come, then three in a burst.
        clock.pass(500);
        for (const _ of [1, 2, 3]) oneFrame();
        clock.pass(1000);
        assert.equal(on.isOff(), true);
        oneFrame();
        assert.equal(undrawn.length, 0);
        clock.pass(599);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), 0);
        assert.equal(on.isOff(), true);
        clock.pass(1);
        on.tap();
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      if (platform === "ios")
        it("measures UI frames against a separate presentation clock", async () => {
          const on = await start();
          on.choose();
          await on.settle();
          phone = twoThreads(0, 100);
          await on.review();
          clock.pass(664);
          assert.equal(performance.now() - phone.shownAt(), 548);
          on.tap();
          await on.settle();
          assert.equal(
            on.saves(),
            1,
            "known early acceptance after a display stall",
          );
        });

      for (const stuck of [0, 50, 100, 500, 1500])
        for (const replaced of [false, true])
          it(`stays off for 600 ms after a UI thread stuck for ${stuck} ms mounts ${replaced ? "the review that replaced it" : "it"} (#1766)`, async () => {
            const on = await start();
            const again = async () => {
              on.choose();
              await on.settle();
              await on.review();
            };
            phone = twoThreads(stuck);
            await again();
            if (replaced) {
              clock.pass(40);
              phone.stop();
              phone = twoThreads(stuck);
              await again();
            }
            for (let i = 0; i < 2000 && Number.isNaN(phone.shownAt()); i++)
              clock.pass(1);
            clock.pass(phone.shownAt() + 599 - performance.now());
            assert.equal(on.isOff(), true);
            on.tap();
            on.activate();
            await on.settle();
            assert.equal(on.saves(), 0);
            // It counts UI frames from the mount, so it comes a little later.
            clock.pass(100);
            on.tap();
            on.tap();
            await on.settle();
            assert.equal(on.saves(), 1);
          });

      it("starts nothing when closed before it is on screen (#1766)", async () => {
        const on = await start();
        clock.pass(600);
        const timers = clock.waiting();
        on.choose();
        await on.settle();
        undrawn = [];
        await on.review();
        oneFrame();
        on.close();
        await on.settle();
        for (const _ of [1, 2, 3, 4]) oneFrame();
        assert.equal(undrawn.length, 0);
        clock.pass(0);
        assert.equal(clock.waiting(), timers);
      });

      it("leaves nothing behind when closed at 300 ms, and starts again", async () => {
        const on = await start();
        clock.pass(300);
        const timers = clock.waiting();
        on.close();
        await on.settle();
        assert.equal(on.main(), undefined);
        assert.equal(clock.waiting(), timers - 1);
        assert.equal(on.listeners(), 0);
        on.enter();
        await on.settle();
        await on.review();
        clock.pass(599);
        assert.equal(on.isOff(), true);
        clock.pass(1);
        assert.equal(on.isOff(), false);
      });

      for (const away of ["background", "inactive"])
        it(`gives a full 600 ms after coming back from ${away}`, async () => {
          const on = await start();
          clock.pass(300);
          on.app(away);
          clock.pass(5000);
          assert.equal(on.isOff(), true, "time away doesn't count");
          on.app("active");
          clock.pass(599);
          assert.equal(on.isOff(), true);
          on.tap();
          clock.pass(1);
          assert.equal(on.isOff(), false);
          on.app(away);
          on.app("active");
          assert.equal(on.isOff(), false, "once on, it stays on");
          on.tap();
          await on.settle();
          assert.equal(on.saves(), 1);
        });

      it("waits for a review that arrived in the background to be seen", async () => {
        const on = await start();
        on.choose();
        await on.settle();
        on.app("background");
        await on.review();
        clock.pass(5000);
        assert.equal(on.isOff(), true);
        on.app("active");
        clock.pass(599);
        assert.equal(on.isOff(), true);
        clock.pass(1);
        assert.equal(on.isOff(), false);
      });
    });
