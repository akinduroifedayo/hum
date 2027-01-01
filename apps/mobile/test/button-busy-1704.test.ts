import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import * as session from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import {
  HELD,
  shortageHum,
} from "../../../packages/session/test/shortage-hum.ts";
import { partsApi } from "../src/parts/api.ts";
import { mountPart } from "./draw-part.ts";
import { h, mount, testModal } from "./render-bar.ts";
import { nativeButton } from "./spoken-native-1704.ts";

// A button that was busy stops saying so once it can be pressed again (#1704).

/** A review can't be confirmed until it has been up for 600 ms. */
const clock = heldClock();
after(clock.restore);
const open: { unmount: () => void }[] = [];
afterEach(() => {
  for (const one of open.splice(0)) one.unmount();
});
const keep = <T extends { unmount: () => void }>(one: T) => {
  open.push(one);
  return one;
};
type Props = Record<string, unknown>;
const FILL = "Fill shortage";
const REVIEW = "Review change";

for (const platform of ["ios", "android"] as const) {
  describe(`${platform}: one shared button`, () => {
    /** The same button on screen, through each set of props. */
    const through = (...steps: Props[]) => {
      const native = keep(nativeButton(platform));
      const button = keep(
        mountPart("shell/action-button.tsx", "ActionButton", {
          platform,
          extra: { ActivityIndicator: () => null },
        }),
      );
      return steps.map((step) => {
        const drawn = button.draw({ onPress: () => {}, ...step });
        const press = drawn.parts.find((p) => p.type === "Press");
        assert.ok(press);
        native.show(press.props);
        drawn.root.freeRecursive();
        return native.says();
      });
    };
    for (const label of [FILL, REVIEW])
      it(`${label}: ready, loading, ready, loading, ready`, () => {
        const ready = { label };
        const loading = { label, busy: true, disabled: true };
        assert.deepEqual(through(ready, loading, ready, loading, ready), [
          label,
          `${label}, busy (off)`,
          label,
          `${label}, busy (off)`,
          label,
        ]);
      });
    it("goes from busy to disabled, and from disabled to ready", () => {
      const label = FILL;
      assert.deepEqual(
        through(
          { label, busy: true },
          { label, disabled: true },
          { label },
          { label, onPress: undefined },
        ),
        [`${FILL}, busy (off)`, `${FILL} (off)`, FILL, `${FILL} (off)`],
      );
    });
    it("keeps whether what it folds is open, through a wait", () => {
      const label = "Details";
      const opened = platform === "ios" ? "Details, expanded" : "Details";
      assert.deepEqual(
        through(
          { label, expanded: true },
          { label, expanded: true, busy: true },
          { label, expanded: true },
          { label, expanded: false },
        ),
        [opened, `${opened}, busy (off)`, opened, "Details"],
      );
    });
  });

  describe(`${platform}: the Fill shortage sheet`, () => {
    const sheet = async () => {
      const hum = shortageHum();
      // Holds each answer about parts until the test lets it go.
      const at = { hold: false, refuse: false, down: false };
      let waiting: (() => void)[] = [];
      const client = partsApi("https://hum.invalid", "sample", {
        fetch: async (url, init) => {
          if (at.hold) await new Promise<void>((go) => waiting.push(go));
          // What is refused was never saved, which Hum still says (#1766).
          if (init?.body && at.refuse && !String(url).endsWith("/resolve"))
            return Response.json(
              { error: "part_reservation_review_required" },
              { status: 409 },
            );
          if (!init?.body && at.down)
            return Response.json({ error: "internal" }, { status: 500 });
          return hum.fetch(url, init);
        },
      }).reservations;
      const tree = keep(
        mount(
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
            ActivityIndicator: () => null,
            useFormLook: () => ({ pressable: true, opacity: 1 }),
            Choice: () => h("View", { testID: "choice" }),
            Modal: testModal,
            KeyboardRoom: "View",
            SheetHeader: "View",
            ScrollView: "View",
            PinnedActionBar: ({ children }: Props) =>
              h("View", { testID: "bar", children }),
            PinnedBarScope: ({
              bar,
              children,
            }: {
              bar: unknown;
              children: () => unknown;
            }) => h("View", { children: [bar, children()] }),
          },
          [
            "work-orders/PartsRequired.tsx",
            "work-orders/PartKit.tsx",
            "auth/ui.tsx",
          ],
        ),
      );
      const views = new Map<string, ReturnType<typeof nativeButton>>();
      let choose: ((value: string) => void) | undefined;
      const draw = () => {
        const frames = tree.show(() => ({
          host: { ...hum.host, online: true, may: () => true },
          client,
          person: "priya",
          sync: 0,
        }));
        const parts = frames.at(-1)?.parts ?? [];
        choose = parts.findLast((p) => typeof p.props.onChange === "function")
          ?.props.onChange as typeof choose;
        const buttons = parts.filter((p) => p.type === "Press");
        for (const { path, props } of buttons) {
          const view = views.get(path) ?? keep(nativeButton(platform));
          views.set(path, view);
          view.show(props);
        }
        for (const frame of frames) frame.root.freeRecursive();
        return buttons;
      };
      const settle = async () => {
        for (let i = 0; i < 4; i++) {
          draw();
          await new Promise((done) => setImmediate(done));
        }
      };
      const find = (which: (path: string, label: string) => boolean) => {
        const found = draw().find((p) => which(p.path, String(p.props.label)));
        return found && { ...found, says: views.get(found.path)?.says() };
      };
      const main = () => find((path) => path.includes("PinnedActionBar"));
      const press = async (button: ReturnType<typeof find>) => {
        assert.ok(typeof button?.props.onPress === "function");
        button.props.onPress();
        await settle();
      };
      await settle();
      await press(find((_, label) => label === "Fill shortage of Filter"));
      choose?.(HELD);
      await settle();
      return {
        at,
        hum,
        main: () => main()?.says,
        /** Presses it and stops while Hum is still working. */
        start: async () => {
          at.hold = true;
          await press(main());
        },
        finish: async () => {
          at.hold = false;
          for (let i = 0; i < 6; i++) {
            for (const go of waiting.splice(0)) go();
            await settle();
          }
          waiting = [];
          clock.pass(session.REVIEW_HOLD_MS);
        },
        /** Every other button on the page and in the sheet. */
        others: () =>
          draw()
            .filter((p) => !p.path.includes("PinnedActionBar"))
            .map((p) => String(views.get(p.path)?.says())),
      };
    };

    it("loads to ready: Review change, then Fill shortage", async () => {
      const page = await sheet();
      assert.equal(page.main(), REVIEW);
      await page.start();
      assert.equal(page.main(), `${REVIEW}, busy (off)`);
      await page.finish();
      assert.equal(page.main(), FILL);
      await page.start();
      assert.equal(page.main(), `${FILL}, busy (off)`);
      await page.finish();
      assert.equal(page.main(), undefined, "a saved fill closes the sheet");
      assert.equal(page.hum.fills().length, 1);
    });

    for (const refused of [REVIEW, FILL])
      it(`${refused} is refused (409), then reviewed again`, async () => {
        const page = await sheet();
        if (refused === FILL) {
          await page.start();
          await page.finish();
        }
        assert.equal(page.main(), refused);
        page.at.refuse = true;
        await page.start();
        assert.equal(page.main(), `${refused}, busy (off)`);
        await page.finish();
        assert.equal(page.main(), REVIEW, "ready for a new review");
        page.at.refuse = false;
        await page.start();
        assert.equal(page.main(), `${REVIEW}, busy (off)`);
        await page.finish();
        assert.equal(page.main(), FILL);
        await page.start();
        await page.finish();
        assert.equal(page.main(), undefined);
        assert.equal(page.hum.fills().length, 1, "sent once");
      });

    it("is refused, and what Hum has now can't be read either", async () => {
      const page = await sheet();
      page.at.refuse = page.at.down = true;
      await page.start();
      await page.finish();
      assert.equal(page.main(), "Refresh");
      page.at.refuse = page.at.down = false;
      await page.start();
      assert.equal(page.main(), "Refresh, busy (off)");
      await page.finish();
      assert.equal(page.main(), REVIEW);
    });

    it("the buttons beside it keep their own state", async () => {
      const page = await sheet();
      const before = page.others();
      await page.start();
      assert.deepEqual(page.others(), before, "a review holds only its own");
      await page.finish();
      const reviewed = page.others();
      const links = reviewed.filter((said) => !before.includes(said));
      assert.equal(links.length, 2, "a link to each job");
      page.at.refuse = true;
      await page.start();
      assert.deepEqual(
        page.others(),
        reviewed.map((said) => (links.includes(said) ? `${said} (off)` : said)),
        "the links wait, and none says it is busy",
      );
      await page.finish();
      assert.deepEqual(page.others(), before);
    });
  });
}
