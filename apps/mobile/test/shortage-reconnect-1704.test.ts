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
import { h, mount } from "./render-bar.ts";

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
  };
  let sync = 0;
  const may = (action: string) => now.may || action === "readSiteRecords";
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
      PrimaryButton: "Press",
      Choice: "Press",
      Modal: "View",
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
    const order = { ...hum.host.order, id: now.order, site_id: now.site };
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
    choose: () => {
      const choice = draw().find((p) => typeof p.onChange === "function");
      assert.ok(typeof choice?.onChange === "function");
      choice.onChange(HELD);
    },
    sheet: () => draw().some((p) => p.title === "Fill shortage"),
  };
}
const FILL = "Fill shortage of Filter";
const REVIEW = "Review change";
const CONFIRM = "Fill shortage";
const CHECK = "Check outcome";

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
            hum.previews().at(-1)?.body?.fill_id,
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
      assert.ok(!page.sheet(), "but not past a lost permission");
      page.now.may = true;
      page.now.online = true;
      await page.settle();
      await page.press(CHECK);
      assert.ok(!page.sheet());
      assert.equal(hum.fills().length, 1);
    });
  });
