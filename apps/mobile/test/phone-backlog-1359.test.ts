import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BacklogOrder } from "@hum/session";
import { humTheme } from "@hum/tokens";
import { backlogStore } from "../src/backlog/store.ts";
import { type Look, type Part, styleOf } from "./draw-part.ts";
import {
  around,
  button,
  has,
  inside,
  isTarget,
  looks,
  readable,
  said,
  tap,
  texts,
} from "./inbox-screen.ts";
import { at } from "./phone-week-1359-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The Backlog page on phones (#1359, DESIGN.md > Charts): the chosen priority
// has its name in bold with a line under it, and the others never fade.

const order = (
  id: string,
  title: string,
  priority: BacklogOrder["priority"],
): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: "LOC-0001", name: "Line 3" }],
  assigned: [],
});
const orders = [
  order("1", "Inspect the infeed belt", 2),
  order("2", "Fix the guard on the filler", 2),
  order("3", "Clean the sensor heads", 4),
];

/** The page as it stands, and again after each press. */
async function openBacklog(look: Look) {
  const store = backlogStore({
    api: {
      read: async () => ({
        kind: "ok",
        value: {
          state: "available",
          site_id: "s1",
          as_of: "2026-12-16T15:00:00.000Z",
          definition: "Approved work with no day yet.",
          orders,
          limits: { count: null, hours: null },
        },
      }),
    },
    now: () => 1,
    onLost: () => {},
  });
  await store.load();
  store.show({ ...store.view(), presentation: "bars" });
  const draw = () =>
    at("backlog/BacklogScreen.tsx", "BacklogScreen", look, {
      useSyncExternalStore: () => 0,
      StyleSheet: { absoluteFill: { position: "absolute", left: 0, right: 0 } },
    })({
      store,
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      online: true,
      covered: false,
      openable: null,
      onOpenOrder: () => {},
      onClose: () => {},
    });
  const press = async (label: string) => {
    tap(button(draw(), label));
    return draw();
  };
  return { draw, press };
}

const HIGH = "P2 · 2 work orders";
const LOW = "P4 · 1 work order";
/** A priority's name, count, line and bar in one row. */
const row = (drawn: Drawn, label: string) => {
  const box = button(drawn, label);
  const inner = drawn.parts.filter((p) => has(box, p));
  const name = texts(drawn).find(
    (p) => has(box, p) && said(p) === label.split(" · ")[0],
  );
  assert.ok(name, `no name in ${label}`);
  const under = around(drawn, name, (p) => styleOf(p).borderBottomWidth === 2);
  const mark = inner.find((p) => styleOf(p).height === 8);
  assert.ok(mark, `no bar in ${label}`);
  return {
    box,
    name,
    line: styleOf(under).borderBottomColor,
    weight: styleOf(name).fontWeight,
    ink: name.props.color,
    mark,
    selected: (box.props.state as { selected?: boolean }).selected,
  };
};

describe("the Backlog page's bars", () => {
  for (const look of looks) {
    const colors = humTheme[look.scheme];
    const name = `${look.platform} ${look.scheme}${
      look.fontScale > 1 ? " largest text" : ""
    }`;

    it(`marks the chosen priority and fades none, ${name}`, async () => {
      const page = await openBacklog(look);
      const before = page.draw();
      inside(before);
      for (const label of [HIGH, LOW]) {
        const one = row(before, label);
        assert.equal(one.selected, false);
        assert.equal(one.line, "transparent");
        assert.notEqual(one.weight, "600");
        assert.equal(one.ink, colors.textPrimary);
        assert.equal(styleOf(one.mark).backgroundColor, colors.dataSeries1);
        assert.equal(styleOf(one.mark).borderRadius, undefined, "square ends");
        isTarget(one.box, look.platform);
      }
      const after = await page.press(HIGH);
      inside(after);
      const high = row(after, HIGH);
      assert.equal(high.selected, true);
      assert.equal(high.weight, "600");
      assert.equal(high.line, colors.dataSeries1);
      assert.equal(styleOf(high.box).backgroundColor, undefined, "no fill");
      assert.equal(
        frame(high.box.node).height,
        frame(row(before, HIGH).box.node).height,
        "choosing one moves nothing",
      );
      const low = row(after, LOW);
      assert.equal(low.line, "transparent");
      assert.equal(low.ink, colors.textPrimary);
      assert.deepEqual(styleOf(low.mark), styleOf(row(before, LOW).mark));
    });
  }

  it("lets go of the chosen priority when it is pressed again", async () => {
    const page = await openBacklog({});
    await page.press(HIGH);
    const drawn = await page.press(HIGH);
    assert.equal(row(drawn, HIGH).selected, false);
    assert.equal(row(drawn, HIGH).line, "transparent");
  });

  it("draws the line and the bar easy to see", () => {
    for (const { surface, dataSeries1 } of Object.values(humTheme))
      readable(dataSeries1, [surface], 3);
  });
});

describe("the Backlog page's title", () => {
  // Android has the title in its top bar, so there it is the site under it.
  for (const [platform, first] of [
    ["ios", "Backlog"],
    ["ios", "Dallas Plant 02"],
    ["android", "Dallas Plant 02"],
  ] as const)
    it(`${first} starts where the cards start, ${platform}`, async () => {
      const drawn = (await openBacklog({ platform })).draw();
      const title = texts(drawn)
        .filter((p) => said(p) === first)
        .at(-1) as Part;
      const card = around(
        drawn,
        button(drawn, HIGH),
        (p) => styleOf(p).borderWidth === 1,
      );
      assert.equal(frame(title.node).x, frame(card.node).x);
    });
});
