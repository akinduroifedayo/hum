import assert from "node:assert/strict";
import { after, afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import * as session from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import { id } from "../../../packages/session/test/reservation-fixture.ts";
import {
  HELD,
  shortageHum,
} from "../../../packages/session/test/shortage-hum.ts";
import { partsApi } from "../src/parts/api.ts";
import { barPress } from "../src/shell/parts-bar.ts";
import { h, mount, testModal } from "./render-bar.ts";

/** A review can't be confirmed until it has been up for 600 ms. */
const clock = heldClock();
after(clock.restore);
const open: { unmount: () => void }[] = [];
afterEach(() => {
  for (const tree of open.splice(0)) tree.unmount();
});

/** The parts panel over the real client and hook, drawn as shipped. */
function phone(
  platform: "ios" | "android",
  hum: ReturnType<typeof shortageHum>,
  mayMove = true,
) {
  const client = partsApi("https://hum.invalid", "sample", {
    fetch: hum.fetch,
  }).reservations;
  const now = {
    online: true,
    person: "priya",
    site: id(2),
    order: id(1),
    may: mayMove,
    read: true,
    status: "ready" as session.WorkOrderStatus,
  };
  let sync = 0;
  const may = (action: string) =>
    action === "readSiteRecords" ? now.read : now.may;
  const tree = mount(
    {
      platform,
      fontScale: 1,
      width: 375,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    "../test/shortage-parent-1704.tsx",
    "ShortageParent",
    {
      ...session,
      t,
      TextButton: "Press",
      PrimaryButton: "Press",
      Choice: "Press",
      Modal: testModal,
      KeyboardRoom: "View",
      SheetHeader: "View",
      ScrollView: "View",
      PinnedActionBar: "View",
      PinnedBarScope: ({
        bar,
        children,
      }: {
        bar: unknown;
        children: () => unknown;
      }) => h("View", { children: [bar, children()] }),
    },
    ["work-orders/PartsRequired.tsx", "work-orders/PartKit.tsx"],
  );
  open.push(tree);
  const draw = () => {
    const order = {
      ...hum.host.order,
      id: now.order,
      site_id: now.site,
      status: now.status,
    };
    const host = { ...hum.host, order, may, online: now.online };
    const frames = tree.show(() => ({
      host,
      client,
      person: now.person,
      sync,
    }));
    const parts = frames.at(-1)?.parts.map((p) => p.props) ?? [];
    for (const frame of frames) frame.root.freeRecursive();
    return parts;
  };
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      draw();
      await new Promise((done) => setImmediate(done));
    }
  };
  // The sheet draws last, over the row whose button has the same words.
  const button = (label: string) =>
    draw().findLast(
      (p) =>
        typeof p.onPress === "function" &&
        !p.disabled &&
        [p.label, p.accessibilityLabel].some((l) => l === label),
    );
  const press = async (label: string) => {
    clock.pass(session.REVIEW_HOLD_MS);
    const found = button(label);
    assert.ok(typeof found?.onPress === "function", label);
    found.onPress();
    await settle();
  };
  return {
    now,
    draw,
    settle,
    button,
    press,
    /** A sync finished, which also reads the parts again. */
    synced: async () => {
      sync++;
      await settle();
    },
    words: () => JSON.stringify(draw().map((p) => [p.children, p.label])),
    choose: (value = HELD) => {
      const choice = draw().find((p) => typeof p.onChange === "function");
      assert.ok(typeof choice?.onChange === "function");
      choice.onChange(value);
    },
    sheet: () => draw().some((p) => p.title === "Fill shortage"),
  };
}
const FILL = "Fill shortage of Filter";
const REVIEW = "Review change";
const CONFIRM = "Fill shortage";
const CHECK = "Check outcome";
const ACTIONS = "Actions for Filter · AF-220 · ea";
const RESERVE = "Reserve part";

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: a fill whose answer was lost, after a reconnect (#1704)`, () => {
    const sent = async (
      need: number,
      answer: "lost" | "hangs" | "never sent",
    ) => {
      const hum = shortageHum(need);
      const page = phone(platform, hum);
      await page.settle();
      await page.press(FILL);
      page.choose();
      await page.press(REVIEW);
      hum.at.answer = answer;
      await page.press(CONFIRM);
      page.now.online = false;
      await page.settle();
      page.now.online = true;
      await page.settle();
      await page.synced();
      return { hum, page };
    };

    for (const [need, left] of [
      [1, "none"],
      [2, "part"],
    ] as const)
      for (const answer of ["lost", "hangs"] as const)
        it(`keeps the same fill to check, with ${left} of the shortage left (answer ${answer})`, async () => {
          const { hum, page } = await sent(need, answer);
          assert.deepEqual([hum.at.pump, hum.at.vent], [1, 0]);
          assert.ok(page.sheet(), "the sheet is still there");
          await page.press(CHECK);
          assert.ok(!page.sheet(), "a saved fill closes the sheet");
          assert.match(page.words(), /Reservation updated/);
          assert.equal(hum.fills().length, 1, "the fill was sent once");
          assert.equal(
            hum.checks().at(-1)?.body?.fill_id,
            hum.fills()[0]?.body?.fill_id,
          );
        });

    it("asks for a new review when the fill never arrived", async () => {
      const { hum, page } = await sent(1, "never sent");
      await page.press(CHECK);
      assert.deepEqual([hum.at.pump, hum.at.vent], [0, 1]);
      assert.ok(page.sheet() && page.button(REVIEW));
      assert.ok(!page.button(CHECK));
    });

    for (const change of ["person", "site", "order"] as const)
      it(`shows nothing of it to another ${change}`, async () => {
        const { hum, page } = await sent(1, "lost");
        assert.ok(page.sheet());
        page.now[change] = change === "person" ? "omar" : id(9);
        await page.settle();
        assert.ok(!page.sheet());
        assert.equal(hum.fills().length, 1);
      });

    it("shows the parts when only the look-up fails, and tries that again", async () => {
      const hum = shortageHum();
      hum.at.sourcesDown = true;
      const page = phone(platform, hum);
      await page.settle();
      assert.match(page.words(), /Filter/);
      assert.doesNotMatch(page.words(), /load required parts/);
      assert.match(page.words(), /which work orders can give/);
      hum.at.sourcesDown = false;
      await page.press("Try again");
      assert.doesNotMatch(page.words(), /which work orders can give/);
      assert.ok(page.button(FILL));
    });

    it("never looks it up for someone who can't fill a shortage", async () => {
      const hum = shortageHum();
      hum.at.sourcesDown = true;
      const page = phone(platform, hum, false);
      await page.settle();
      assert.match(page.words(), /Filter/);
      assert.doesNotMatch(page.words(), /load required parts|can give/);
      assert.equal(hum.lookups().length, 0);
    });

    for (const [last, stale] of [
      ["found", "down"],
      ["down", "found"],
    ] as const)
      it(`tried twice, shows the last answer (${last}) over a later ${stale}`, async () => {
        const hum = shortageHum();
        hum.at.sourcesDown = true;
        const page = phone(platform, hum);
        await page.settle();
        hum.at.held = [];
        await page.press("Try again");
        await page.press("Try again");
        const [first, second] = hum.at.held;
        assert.ok(first && second, "both asked");
        second(last);
        await page.settle();
        first(stale);
        await page.settle();
        assert.equal(!!page.button(FILL), last === "found");
        assert.equal(
          /which work orders can give/.test(page.words()),
          last === "down",
        );
      });

    it("keeps the sheet through the outage itself, and sends nothing", async () => {
      const hum = shortageHum();
      const page = phone(platform, hum);
      await page.settle();
      await page.press(FILL);
      page.choose();
      await page.press(REVIEW);
      hum.at.answer = "lost";
      await page.press(CONFIRM);
      page.now.online = false;
      await page.settle();
      assert.ok(page.sheet(), "the sheet stays through the outage");
      assert.ok(!page.button(CHECK), "and can't be pressed yet");
      assert.match(page.words(), /once you’re connected/);
      page.now.may = false;
      await page.settle();
      assert.ok(page.sheet(), "and past a lost permission (#1766)");
      assert.match(page.words(), /once you’re connected/);
      page.now.may = true;
      page.now.online = true;
      await page.settle();
      await page.press(CHECK);
      assert.ok(!page.sheet());
      assert.equal(hum.fills().length, 1);
    });
  });

// #1766. Once a change is sent, the page has one change until Hum says what came
// of it, whichever way its sheet went.
for (const platform of ["ios", "android"] as const)
  for (const kind of ["fill", "move"] as const)
    describe(`${platform}: a ${kind} still in doubt, with its sheet away (#1766)`, () => {
      const openMove = async (page: ReturnType<typeof phone>) => {
        const move = () =>
          page
            .draw()
            .map((p) => String(p.label))
            .findLast((label) => /^Move /.test(label));
        if (!move()) await page.press(ACTIONS);
        await page.press(move() ?? "a move");
      };
      const inDoubt = async (
        answer: "lost" | "never sent" | "refused" = "lost",
      ) => {
        const hum = shortageHum(2);
        // The pump repair holds one of the two it needs, so it can do either.
        hum.at.pump = 1;
        const page = phone(platform, hum);
        await page.settle();
        if (kind === "fill") await page.press(FILL);
        else await openMove(page);
        page.choose(kind === "fill" ? HELD : id(3));
        await page.press(kind === "fill" ? REVIEW : "Review move");
        if (answer === "refused") hum.at.saveRefused = true;
        else hum.at.answer = answer;
        if (kind === "fill") await page.press(CONFIRM);
        else await openMove(page);
        assert.equal(!!page.button(CHECK), answer !== "refused");
        const sent = hum.posts().at(-1)?.id;
        hum.at.answer = "arrives";
        return { hum, page, sent, asked: hum.posts().length };
      };

      const reminder =
        "Hum couldn’t confirm the reservation change. It may still apply. Stay on this screen without reloading or closing Hum. When you’re back online, choose Check outcome in the sheet that reopens.";

      it("leaves ordinary offline parts alone", async () => {
        const page = phone(platform, shortageHum());
        await page.settle();
        page.now.online = false;
        await page.settle();
        assert.ok(!page.words().includes(reminder));
      });

      for (const change of ["person", "site", "order", "read"] as const)
        it(`clears the offline reminder on a change of ${change}`, async () => {
          const { hum, page } = await inDoubt();
          const asked = hum.posts().length;
          page.now.online = false;
          await page.settle();
          cancel(page);
          await page.settle();
          assert.ok(page.words().includes(reminder));
          if (change === "read") page.now.read = false;
          else page.now[change] = change === "person" ? "omar" : id(9);
          await page.settle();
          assert.ok(!page.words().includes(reminder));
          assert.equal(hum.posts().length, asked);
        });

      it("waits for the connection put away, and comes back as itself", async () => {
        const { hum, page, sent, asked } = await inDoubt();
        page.now.online = false;
        await page.settle();
        assert.match(page.words(), /once you’re connected/);
        assert.ok(!page.words().includes(reminder));
        const cancel = page.draw().find((p) => typeof p.onClose === "function");
        assert.ok(typeof cancel?.onClose === "function");
        cancel.onClose();
        await page.settle();
        assert.ok(!page.draw().some((p) => p.label === CHECK));
        const icon = page.draw().find((p) => p.name === "alert");
        assert.equal(icon?.size, 17);
        assert.equal(icon?.strokeWidth, 2);
        const offline = page.words();
        assert.ok(offline.includes(reminder), offline);
        assert.ok(
          offline.indexOf("Offline · Last synced parts") >= 0 &&
            offline.indexOf("Offline · Last synced parts") <
              offline.indexOf(reminder),
        );
        page.now.online = true;
        await page.synced();
        assert.ok(!page.words().includes(reminder));
        assert.equal(hum.posts().length, asked);
        await page.press(CHECK);
        assert.ok(!page.words().includes(reminder));
        assert.match(page.words(), /Reservation updated/);
        assert.deepEqual(hum.posts().slice(asked), [
          { step: "resolve", id: sent },
        ]);
      });

      const cancel = (page: ReturnType<typeof phone>) => {
        const found = page.draw().find((p) => typeof p.onClose === "function");
        assert.ok(typeof found?.onClose === "function");
        found.onClose();
      };

      it("stays at Check outcome when Hum can't say, and nothing else opens", async () => {
        for (const why of ["checkRefused", "noCheckRoute"] as const) {
          const { hum, page, sent, asked } = await inDoubt("never sent");
          hum.at[why] = true;
          for (let n = 0; n < 2; n++) {
            await page.press(CHECK);
            assert.match(page.words(), /Check the previous change/);
            cancel(page);
            await page.settle();
            assert.ok(page.button(CHECK), "Cancel does nothing yet");
          }
          for (const open of [
            () => page.press(FILL),
            () => openMove(page),
            () => page.press(RESERVE),
          ]) {
            await open();
            assert.ok(page.button(CHECK));
          }
          assert.doesNotMatch(page.words(), /Reservation updated/);
          hum.at[why] = false;
          await page.press(CHECK);
          assert.ok(!page.button(CHECK));
          assert.ok(page.button(kind === "fill" ? REVIEW : "Review move"));
          assert.deepEqual(
            hum.posts().slice(asked),
            Array(3).fill({ step: "resolve", id: sent }),
          );
        }
      });

      if (kind === "move")
        it("is known to be saved from an older Hum, which shows it moved", async () => {
          const { hum, page } = await inDoubt();
          hum.at.noCheckRoute = true;
          await page.press(CHECK);
          assert.match(page.words(), /Reservation updated/);
        });

      for (const [name, change] of [
        ["their role goes", { may: false }],
        ["the job closes", { status: "closed" }],
        ["the job is cancelled", { status: "cancelled" }],
      ] as const) {
        it(`stays when ${name}, and says it was saved`, async () => {
          const { hum, page, sent, asked } = await inDoubt();
          Object.assign(page.now, change);
          await page.synced();
          await page.press(CHECK);
          assert.ok(!page.button(CHECK));
          assert.match(page.words(), /Reservation updated/);
          assert.deepEqual(hum.posts().slice(asked), [
            { step: "resolve", id: sent },
          ]);
        });

        it(`stays when ${name}, and says so when it wasn't saved`, async () => {
          const { hum, page, sent } = await inDoubt("never sent");
          Object.assign(page.now, change);
          await page.synced();
          await page.press(CHECK);
          assert.ok(hum.at.retired.has(sent), "a late copy is refused");
          for (let n = 0; n < 2; n++) {
            assert.match(page.words(), /Refresh and review again/);
            assert.doesNotMatch(page.words(), /Check outcome|once you/);
            await page.press("Refresh");
          }
          cancel(page);
          await page.settle();
          assert.doesNotMatch(
            page.words(),
            /Refresh and review again|Reservation updated/,
          );
        });
      }

      if (platform === "ios") {
        for (const delay of [250, 800])
          it(`protects the bars during a ${delay} ms dismissal and for 500 ms after it`, async () => {
            const { page } = await inDoubt();
            await page.press(CHECK);
            const modal = page
              .draw()
              .find(
                (p) => p.visible === false && typeof p.onDismiss === "function",
              );
            let taps = 0;
            const tap = barPress(() => taps++);
            clock.pass(delay);
            tap();
            if (typeof modal?.onDismiss === "function") modal.onDismiss();
            await page.settle();
            clock.pass(250);
            tap();
            clock.pass(249);
            tap();
            assert.equal(taps, 0);
            assert.ok(modal, "the native window remains mounted for onDismiss");
            clock.pass(1);
            tap();
            assert.equal(taps, 1);
            if (typeof modal.onDismiss === "function") modal.onDismiss();
            await page.settle();
            assert.equal(
              session.partsBarBlocked(),
              false,
              "a duplicate dismissal cannot rearm it",
            );
          });

        it("allows another part sheet if the dismissal event was lost", async () => {
          const { page } = await inDoubt();
          await page.press(CHECK);
          const old = page.draw().find((p) => p.visible === false);
          await page.press(RESERVE);
          assert.ok(page.draw().some((p) => p.visible === true));
          if (typeof old?.onDismiss === "function") old.onDismiss();
          await page.settle();
          assert.ok(page.draw().some((p) => p.visible === true));
        });

        it("recovers if iOS never reports dismissal", async () => {
          const { page } = await inDoubt();
          await page.press(CHECK);
          clock.pass(10000);
          await page.settle();
          assert.equal(session.partsBarBlocked(), false);
          assert.ok(
            !page.draw().some((p) => p.visible === false && p.onDismiss),
          );
        });
      }

      it("ignores bottom bar taps for 500 ms only after a saved sheet closes", async () => {
        const { page } = await inDoubt();
        const actions: string[] = [];
        const tab = barPress((name: string) => actions.push(name));
        const start = barPress(() => actions.push("Start work"));
        assert.equal(session.partsBarBlocked(), false);
        await page.press(CHECK);
        assert.match(page.words(), /Reservation updated/);
        if (platform === "ios") {
          const modal = page.draw().find((p) => p.visible === false);
          assert.ok(typeof modal?.onDismiss === "function");
          modal.onDismiss();
          await page.settle();
        }
        start();
        clock.pass(499);
        tab("Assets");
        assert.deepEqual(actions, []);
        clock.pass(1);
        start();
        tab("Assets");
        assert.deepEqual(actions, ["Start work", "Assets"]);
      });

      it("refused for the sender's role, is settled before it shows Refresh or a review", async () => {
        const { hum, page, sent } = await inDoubt("refused");
        assert.ok(hum.at.retired.has(sent));
        assert.match(page.words(), /Stock refreshed. Review the/);
        await page.press(kind === "fill" ? REVIEW : "Review move");
        assert.doesNotMatch(page.words(), /Review move|Review change/);
        assert.match(page.words(), /Stock refreshed. Review the/);
        assert.deepEqual([hum.at.pump, hum.at.vent], [1, 1]);
      });

      it("goes with the site, and nothing of it is there after", async () => {
        const { hum, page, asked } = await inDoubt();
        page.now.read = false;
        await page.settle();
        assert.equal(page.draw().length, 0);
        page.now.read = true;
        await page.settle();
        assert.ok(!page.button(CHECK));
        assert.equal(hum.posts().length, asked);
      });

      it("isn't there after the job is left and opened again", async () => {
        const { page } = await inDoubt();
        page.now.order = id(9);
        await page.settle();
        page.now.order = id(1);
        await page.settle();
        assert.ok(!page.button(CHECK));
      });

      it("isn't there for the next person", async () => {
        const { hum, page, asked } = await inDoubt();
        hum.at.checkRefused = true;
        await page.press(CHECK);
        page.now.person = "omar";
        await page.settle();
        await page.press(RESERVE);
        assert.ok(!page.button(CHECK));
        assert.equal(hum.posts().length, asked + 1);
      });
    });
