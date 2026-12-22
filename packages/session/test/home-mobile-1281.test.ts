import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addHomePin,
  type HomeDesign,
  type HomeLayoutDraft,
  type HomeLayoutNames,
  homeScreen,
  openHomeLayout,
  parseHomeLayoutDraft,
  parseHomeLayoutNames,
  parsePhoneStartingHomeLayout,
  plainHomeDesign,
  returnToHome,
} from "../src/index.ts";

const A = "30000000-0000-4000-8000-00000000000a";
const B = "30000000-0000-4000-8000-00000000000b";
const NEW = "30000000-0000-4000-8000-00000000000c";
const NEWER = "30000000-0000-4000-8000-00000000000d";
const CREW = "50000000-0000-4000-8000-000000000001";
const GONE = "50000000-0000-4000-8000-000000000009";
const NIGHTS = "60000000-0000-4000-8000-000000000001";
const DAYS = "60000000-0000-4000-8000-000000000002";

const pins = [A, B, NEW, NEWER].map((id) => ({ id }));
const design: HomeDesign = {
  ...plainHomeDesign,
  sections: [{ id: CREW, tab_id: null, heading: "Crew", fold: "open" }],
  widgets: [{ pin_id: B, title: null, color: "iris", section_id: CREW }],
};
const phone: HomeLayoutDraft = {
  surface: "phone",
  layout_id: null,
  revision: 2,
  placements: [
    { pin_id: A, size: "small" },
    { pin_id: B, size: "medium" },
  ],
  design,
  to_add: [
    { pin_id: NEW, size: "large", title: "Line 3", color: "teal" },
    { pin_id: NEWER, size: "medium", title: null, color: "iris" },
  ],
};

describe("widgets waiting under Add to mobile", () => {
  it("previews them apart from the arrangement and keeps their warnings in reach", () => {
    const shown = homeScreen(pins, phone, openHomeLayout(null));
    assert.ok(shown);
    assert.deepEqual(
      shown.groups.flatMap(({ widgets }) => widgets.map(({ pin }) => pin.id)),
      [A, B],
    );
    assert.deepEqual(shown.to_add, [
      { pin: { id: NEW }, size: "large", title: "Line 3", color: "teal" },
      { pin: { id: NEWER }, size: "medium", title: null, color: "iris" },
    ]);
    assert.deepEqual(shown.out_of_sight, [{ id: NEW }, { id: NEWER }]);
  });

  it("previews nothing for a pin the person no longer has", () => {
    const left = pins.filter(({ id }) => id !== NEW);
    const shown = homeScreen(left, phone, openHomeLayout(null));
    assert.deepEqual(
      shown?.to_add.map(({ pin }) => pin.id),
      [NEWER],
    );
    assert.deepEqual(shown?.out_of_sight, [{ id: NEWER }]);
  });

  it("places one where the person chooses, with its size, title and colour", () => {
    const added = addHomePin(phone, NEW, { section_id: CREW, position: 1 });
    assert.deepEqual(added.placements, [
      { pin_id: A, size: "small" },
      { pin_id: NEW, size: "large" },
      { pin_id: B, size: "medium" },
    ]);
    assert.deepEqual(
      added.design.widgets.find(({ pin_id }) => pin_id === NEW),
      { pin_id: NEW, title: "Line 3", color: "teal", section_id: CREW },
    );
    assert.deepEqual(
      added.to_add.map(({ pin_id }) => pin_id),
      [NEWER],
    );
  });

  it("stops at either end of the group", () => {
    const order = (position: number) =>
      addHomePin(phone, NEW, { section_id: null, position }).placements.map(
        ({ pin_id }) => pin_id,
      );
    assert.deepEqual(order(0), [NEW, A, B]);
    assert.deepEqual(order(2), [A, B, NEW]);
    assert.deepEqual(order(9), [A, B, NEW]);
  });

  it("changes nothing for a widget or section that isn't there", () => {
    const top = { section_id: null, position: 1 };
    assert.deepEqual(addHomePin(phone, A, top), phone);
    assert.deepEqual(
      addHomePin(phone, NEW, { section_id: GONE, position: 1 }),
      phone,
    );
  });

  it("reads what the server lists, each pin in one place only", () => {
    assert.deepEqual(parseHomeLayoutDraft(phone), phone);
    const [first] = phone.to_add;
    for (const to_add of [
      undefined,
      [null],
      [first, first],
      [{ ...first, pin_id: A }],
      [{ ...first, size: "none" }],
      [{ ...first, color: "amber" }],
      [{ ...first, title: " " }],
    ])
      assert.throws(() => parseHomeLayoutDraft({ ...phone, to_add }));
  });
});

describe("starting Home on a phone", () => {
  const names: HomeLayoutNames = {
    layouts: [
      { id: DAYS, revision: 1, name: "Days" },
      { id: NIGHTS, revision: 1, name: "Nights" },
    ],
    starting: NIGHTS,
    phone_starting: null,
  };
  const opens = (on: HomeLayoutNames) =>
    (["web", "phone"] as const).map(
      (surface) => returnToHome(on, null, surface).layout_id,
    );

  it("shares one preference until the phone has its own", () => {
    assert.deepEqual(opens(names), [NIGHTS, NIGHTS]);
    assert.deepEqual(opens({ ...names, phone_starting: { layout_id: DAYS } }), [
      NIGHTS,
      DAYS,
    ]);
    assert.deepEqual(opens({ ...names, phone_starting: { layout_id: null } }), [
      NIGHTS,
      null,
    ]);
  });

  it("returns to the view left open whatever the phone starts with", () => {
    const left = openHomeLayout(NIGHTS);
    const own = { ...names, phone_starting: { layout_id: DAYS } };
    assert.deepEqual(returnToHome(own, left, "phone"), left);
  });

  it("reads the choice, and refuses one that isn't among the layouts", () => {
    for (const phone_starting of [
      null,
      { layout_id: null },
      { layout_id: DAYS },
    ])
      assert.deepEqual(parseHomeLayoutNames({ ...names, phone_starting }), {
        ...names,
        phone_starting,
      });
    for (const phone_starting of [undefined, DAYS, {}, { layout_id: GONE }])
      assert.throws(() => parseHomeLayoutNames({ ...names, phone_starting }));
  });

  it("reads a change, telling shared from the original Home", () => {
    for (const phone_starting of [
      null,
      { layout_id: null },
      { layout_id: DAYS },
    ])
      assert.deepEqual(parsePhoneStartingHomeLayout({ phone_starting }), {
        phone_starting,
      });
    for (const bad of [null, {}, { phone_starting: DAYS }, { layout_id: null }])
      assert.deepEqual(parsePhoneStartingHomeLayout(bad), {
        error: "bad_request",
        field: "phone_starting",
      });
  });
});
