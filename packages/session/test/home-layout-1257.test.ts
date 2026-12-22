import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arrangeHomePins,
  type Backlog,
  backlogPinCard,
  backlogTargetText,
  backlogViewSettings,
  type HomePin,
  type HomePlacement,
  homePinSizes,
  moveHomePin,
  openingBacklogView,
  parseHomeLayout,
  parseHomeLayoutDraft,
  parseSaveHomeLayout,
  plainHomeDesign,
  resizeHomePin,
} from "../src/index.ts";

const A = "30000000-0000-4000-8000-00000000000a";
const B = "30000000-0000-4000-8000-00000000000b";
const C = "30000000-0000-4000-8000-00000000000c";
const pins = [{ id: A }, { id: B }, { id: C }];
const placed: HomePlacement[] = [
  { pin_id: A, size: "medium" },
  { pin_id: B, size: "large" },
  { pin_id: C, size: "small" },
];
const ids = (placements: readonly HomePlacement[]) =>
  placements.map(({ pin_id }) => pin_id);

describe("arranging Home pins", () => {
  it("follows the layout's order and sizes", () => {
    assert.deepEqual(arrangeHomePins(pins, placed.toReversed()), [
      { pin: { id: C }, size: "small" },
      { pin: { id: B }, size: "large" },
      { pin: { id: A }, size: "medium" },
    ]);
  });

  it("puts a pin the layout leaves out at the end, and drops one that is gone", () => {
    assert.deepEqual(
      arrangeHomePins([{ id: A }, { id: C }], [{ pin_id: B, size: "large" }]),
      [
        { pin: { id: A }, size: "medium" },
        { pin: { id: C }, size: "medium" },
      ],
    );
  });

  it("shows a pin once even when it is placed twice", () => {
    assert.deepEqual(
      arrangeHomePins([{ id: A }], [...placed, { pin_id: A, size: "small" }]),
      [{ pin: { id: A }, size: "medium" }],
    );
  });

  it("moves a pin to a place, stopping at either end", () => {
    assert.deepEqual(ids(moveHomePin(placed, A, 1)), [B, A, C]);
    assert.deepEqual(ids(moveHomePin(placed, C, -1)), [C, A, B]);
    assert.deepEqual(ids(moveHomePin(placed, A, 9)), [B, C, A]);
    assert.deepEqual(moveHomePin(placed, "gone", 0), placed);
    assert.deepEqual(ids(placed), [A, B, C]);
  });

  it("resizes one pin and leaves the others", () => {
    assert.deepEqual(resizeHomePin(placed, B, "small"), [
      placed[0],
      { pin_id: B, size: "small" },
      placed[2],
    ]);
  });

  it("keeps every target warning whatever the order, size or omission", () => {
    const pin = (id: string): HomePin => ({
      id,
      kind: "backlog",
      view_id: "20000000-0000-4000-8000-000000000001",
      link: "linked",
      state: "available",
      name: `View ${id}`,
      settings: backlogViewSettings(openingBacklogView),
    });
    const backlog: Backlog = {
      state: "available",
      site_id: "site-1",
      as_of: "2026-12-22T15:00:00.000Z",
      definition: "Counts work orders.",
      orders: [1, 2].map((n) => ({
        id: `${n}`,
        code: `WO-${n}`,
        title: `Work ${n}`,
        status: "approved",
        priority: 1,
        scheduled_day: null,
        scheduled_shift_id: null,
        estimated_hours: null,
        planned_headcount: null,
        labour_hours_override: 3,
        asset: { id: "asset-1", code: "AST-0001", name: "Filler F-1" },
        locations: [],
        assigned: [],
      })),
      limits: { count: 1, hours: null },
    };
    const warnings = (placements: readonly HomePlacement[]) =>
      arrangeHomePins([pin(A), pin(B)], placements)
        .flatMap(({ pin: each }) => {
          assert.ok(each.kind === "backlog");
          const card = backlogPinCard(each, backlog);
          assert.ok(card.state === "shown");
          return card.targets.map(
            (line) => `${card.id} ${backlogTargetText(line)}`,
          );
        })
        .filter((text) => text.endsWith("Over target"))
        .sort();
    const all = [A, B].map((id) => `${id} target at most 1 · Over target`);
    assert.deepEqual(warnings([]), all);
    for (const size of homePinSizes)
      for (const order of [[A, B], [B, A], [B]])
        assert.deepEqual(
          warnings(order.map((pin_id) => ({ pin_id, size }))),
          all,
        );
  });
});

describe("reading a Home layout", () => {
  const input = { revision: 2, placements: placed };

  it("reads what a person asks to save", () => {
    assert.deepEqual(parseSaveHomeLayout(input), input);
    assert.deepEqual(
      parseSaveHomeLayout({
        revision: 0,
        placements: [{ pin_id: A.toUpperCase(), size: "small" }],
      }),
      { revision: 0, placements: [{ pin_id: A, size: "small" }] },
    );
  });

  it("refuses a layout it can't keep whole, and any way to hide a pin", () => {
    for (const [bad, field] of [
      [null, "placements"],
      [{ ...input, hidden: [A] }, "placements"],
      [{ ...input, revision: -1 }, "revision"],
      [{ ...input, revision: "2" }, "revision"],
      [{ ...input, placements: {} }, "placements"],
      [{ ...input, placements: [placed[0], placed[0]] }, "placements"],
      [
        { ...input, placements: [{ pin_id: "x", size: "small" }] },
        "placements",
      ],
      [{ ...input, placements: [{ pin_id: A, size: "none" }] }, "placements"],
      [
        { ...input, placements: [{ ...placed[0], hidden: true }] },
        "placements",
      ],
    ] as const)
      assert.deepEqual(parseSaveHomeLayout(bad), {
        error: "bad_request",
        field,
      });
  });

  it("reads the server's layout and draft, and refuses a part of one", () => {
    const draft = {
      surface: "phone",
      layout_id: null,
      design: plainHomeDesign,
      to_add: [],
      ...input,
    };
    const layout = { ...draft, inherited: true, has_draft: false };
    assert.deepEqual(parseHomeLayoutDraft(draft), draft);
    assert.deepEqual(parseHomeLayout(layout), layout);
    for (const bad of [
      null,
      { ...layout, surface: "watch" },
      { ...layout, inherited: undefined },
      { ...layout, has_draft: "no" },
      { ...layout, placements: [{ pin_id: A }] },
    ])
      assert.throws(() => parseHomeLayout(bad));
  });
});
