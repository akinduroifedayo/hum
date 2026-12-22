import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addHomeTab,
  type HomeDesign,
  type HomeLayoutContent,
  type HomeLayoutNames,
  type HomeMove,
  type HomeView,
  homeLayoutQuery,
  homePinPlace,
  homeScreen,
  moveOnHome,
  openHomeLayout,
  parseHomeDesign,
  parseHomeLayoutDraft,
  parseHomeLayoutNames,
  parseSaveHomeLayout,
  parseSaveHomeLayoutName,
  parseStartingHomeLayout,
  plainHomeDesign,
  removeHomeSection,
  removeHomeTab,
  returnToHome,
  setHomeWidget,
} from "../src/index.ts";

const A = "30000000-0000-4000-8000-00000000000a";
const B = "30000000-0000-4000-8000-00000000000b";
const C = "30000000-0000-4000-8000-00000000000c";
const D = "30000000-0000-4000-8000-00000000000d";
const DAY = "40000000-0000-4000-8000-000000000001";
const WEEK = "40000000-0000-4000-8000-000000000002";
const CREW = "50000000-0000-4000-8000-000000000001";
const PLAN = "50000000-0000-4000-8000-000000000002";
const NIGHTS = "60000000-0000-4000-8000-000000000001";
const GONE = "60000000-0000-4000-8000-000000000009";

const pins = [A, B, C, D].map((id) => ({ id }));
const design: HomeDesign = {
  spacing: "compact",
  density: "standard",
  tabs: [
    { id: DAY, name: "Today" },
    { id: WEEK, name: "This week" },
  ],
  sections: [
    { id: CREW, tab_id: DAY, heading: "Crew", fold: "closed" },
    { id: PLAN, tab_id: WEEK, heading: null, fold: "fixed" },
  ],
  widgets: [
    { pin_id: B, title: "Line 3", color: "teal", section_id: CREW },
    { pin_id: C, title: null, color: "iris", section_id: PLAN },
    { pin_id: D, title: null, color: "rose", section_id: CREW },
  ],
};
const content: HomeLayoutContent = {
  placements: [A, B, C, D].map((pin_id) => ({ pin_id, size: "medium" })),
  design,
};
const layout = { layout_id: null, ...content, to_add: [] };
const opened = openHomeLayout(null);

describe("showing a Home layout", () => {
  const screen = (view: HomeView, on = layout) => {
    const shown = homeScreen(pins, on, view);
    assert.ok(shown);
    return {
      tab: shown.tab_id,
      groups: shown.groups.map(({ section, folded, widgets }) => [
        section?.id ?? null,
        folded,
        widgets.map(({ pin }) => pin.id),
      ]),
      outOfSight: shown.out_of_sight.map(({ id }) => id),
    };
  };

  it("shows a plain layout as one group, with nothing out of sight", () => {
    assert.deepEqual(screen(opened, { ...layout, design: plainHomeDesign }), {
      tab: null,
      groups: [[null, false, [A, B, C, D]]],
      outOfSight: [],
    });
  });

  it("names every pin a tab or a folded section hides, so its warning can stay", () => {
    assert.deepEqual(screen(opened), {
      tab: DAY,
      groups: [
        [null, false, [A]],
        [CREW, true, [B, D]],
      ],
      outOfSight: [B, C, D],
    });
    assert.deepEqual(screen({ ...opened, folded: { [CREW]: false } }), {
      tab: DAY,
      groups: [
        [null, false, [A]],
        [CREW, false, [B, D]],
      ],
      outOfSight: [C],
    });
    assert.deepEqual(screen({ ...opened, tab_id: WEEK }), {
      tab: WEEK,
      groups: [[PLAN, false, [C]]],
      outOfSight: [A, B, D],
    });
  });

  it("never folds a section that can't fold, and opens the first tab for one that is gone", () => {
    const { groups } = screen({
      ...opened,
      tab_id: WEEK,
      folded: { [PLAN]: true },
    });
    assert.deepEqual(groups, [[PLAN, false, [C]]]);
    assert.equal(screen({ ...opened, tab_id: GONE }).tab, DAY);
  });

  it("gives each widget its title and colour, or the defaults", () => {
    const shown = homeScreen(pins, layout, {
      ...opened,
      folded: { [CREW]: false },
    });
    assert.deepEqual(
      shown?.groups.flatMap(({ widgets }) =>
        widgets.map(({ pin, title, color }) => [pin.id, title, color]),
      ),
      [
        [A, null, "iris"],
        [B, "Line 3", "teal"],
        [D, null, "rose"],
      ],
    );
  });

  it("never shows a late answer for a layout switched away from", () => {
    assert.equal(homeScreen(pins, layout, openHomeLayout(NIGHTS)), null);
  });
});

describe("opening and returning to Home", () => {
  const names: HomeLayoutNames = {
    layouts: [{ id: NIGHTS, revision: 1, name: "Nights" }],
    starting: NIGHTS,
    phone_starting: null,
  };

  it("starts fresh with the starting layout", () => {
    assert.deepEqual(returnToHome(names, null, "web"), openHomeLayout(NIGHTS));
  });

  it("returns to the layout, tab and sections left open", () => {
    const left = { layout_id: null, tab_id: WEEK, folded: { [CREW]: false } };
    assert.deepEqual(returnToHome(names, left, "web"), left);
  });

  it("goes back to the starting layout when the one left is gone", () => {
    assert.deepEqual(
      returnToHome(names, openHomeLayout(GONE), "web"),
      openHomeLayout(NIGHTS),
    );
  });
});

describe("moving a widget without dragging", () => {
  const ids = ({ placements }: HomeLayoutContent) =>
    placements.map(({ pin_id }) => pin_id);
  const place = (from: HomeLayoutContent, pin: string) => {
    const found = homePinPlace(from, pin);
    assert.ok(found);
    return found;
  };

  it("offers only the moves that change something", () => {
    assert.deepEqual(place(content, B), {
      section_id: CREW,
      position: 1,
      count: 2,
      moves: [
        { to: "later" },
        { to: "section", section_id: null },
        { to: "section", section_id: PLAN },
      ],
    });
    assert.deepEqual(place({ ...content, design: plainHomeDesign }, D), {
      section_id: null,
      position: 4,
      count: 4,
      moves: [{ to: "earlier" }],
    });
    assert.equal(homePinPlace(content, GONE), null);
  });

  it("moves within the section, past pins shown elsewhere", () => {
    const later = moveOnHome(content, B, { to: "later" });
    assert.deepEqual(ids(later), [A, C, D, B]);
    assert.equal(place(later, B).position, 2);
    const earlier = moveOnHome(content, D, { to: "earlier" });
    assert.deepEqual(ids(earlier), [A, D, B, C]);
  });

  it("moves to the end of another section and keeps the title and colour", () => {
    const moved = moveOnHome(content, B, { to: "section", section_id: PLAN });
    const { section_id, position, count } = place(moved, B);
    assert.deepEqual([section_id, position, count], [PLAN, 2, 2]);
    assert.deepEqual(
      moved.design.widgets.find(({ pin_id }) => pin_id === B),
      { pin_id: B, title: "Line 3", color: "teal", section_id: PLAN },
    );
  });

  it("changes nothing for a move that isn't there", () => {
    const moves: [string, HomeMove][] = [
      [B, { to: "earlier" }],
      [B, { to: "section", section_id: GONE }],
      [GONE, { to: "later" }],
    ];
    for (const [pin, move] of moves)
      assert.deepEqual(moveOnHome(content, pin, move), content);
  });
});

describe("changing a Home design", () => {
  it("changes one widget and starts the rest from the defaults", () => {
    const { widgets } = setHomeWidget(plainHomeDesign, A, { color: "rose" });
    assert.deepEqual(widgets, [
      { pin_id: A, title: null, color: "rose", section_id: null },
    ]);
    const renamed = setHomeWidget(design, B, { title: "Fillers" });
    assert.equal(renamed.widgets.length, design.widgets.length);
    assert.deepEqual(renamed.widgets[0], {
      ...design.widgets[0],
      title: "Fillers",
    });
  });

  it("keeps every section and widget as tabs and sections come and go", () => {
    const one = removeHomeTab(design, WEEK);
    assert.deepEqual(
      one.sections.map(({ tab_id }) => tab_id),
      [DAY, DAY],
    );
    const none = removeHomeTab(one, DAY);
    assert.deepEqual(
      none.sections.map(({ tab_id }) => tab_id),
      [null, null],
    );
    const again = addHomeTab(none, { id: WEEK, name: "This week" });
    assert.deepEqual(
      again.sections.map(({ tab_id }) => tab_id),
      [WEEK, WEEK],
    );
    const flat = removeHomeSection(design, CREW);
    assert.deepEqual(
      flat.widgets.map(({ section_id }) => section_id),
      [null, PLAN, null],
    );
    for (const each of [one, none, again, flat])
      assert.deepEqual(parseHomeDesign(each), each);
  });
});

describe("reading a Home design", () => {
  const input = { revision: 2, placements: content.placements };

  it("reads a design, and a save that leaves it out", () => {
    assert.deepEqual(parseSaveHomeLayout({ ...input, design }), {
      ...input,
      design,
    });
    assert.deepEqual(parseSaveHomeLayout(input), input);
    assert.deepEqual(parseHomeDesign(plainHomeDesign), plainHomeDesign);
  });

  it("refuses a design it can't keep whole", () => {
    const [tab] = design.tabs;
    const [section] = design.sections;
    const [widget] = design.widgets;
    for (const bad of [
      null,
      { ...design, hidden: [A] },
      { ...design, spacing: "none" },
      { ...design, density: 3 },
      { ...design, tabs: [tab, tab] },
      { ...design, tabs: [] },
      { ...design, tabs: [{ ...tab, name: " " }, design.tabs[1]] },
      { ...design, sections: [{ ...section, tab_id: null }], widgets: [] },
      { ...design, sections: [{ ...section, heading: null }], widgets: [] },
      { ...design, sections: [] },
      { ...design, widgets: [widget, widget] },
      { ...design, widgets: [{ ...widget, color: "amber" }] },
      { ...design, widgets: [{ ...widget, color: "#5B45C2" }] },
      { ...design, widgets: [{ ...widget, title: "x".repeat(81) }] },
      { ...design, widgets: [{ ...widget, hidden: true }] },
    ])
      assert.deepEqual(parseSaveHomeLayout({ ...input, design: bad }), {
        error: "bad_request",
        field: "design",
      });
  });

  it("needs the server to say which layout and design it answers with", () => {
    const draft = {
      surface: "web",
      layout_id: NIGHTS,
      ...input,
      design,
      to_add: [],
    };
    assert.deepEqual(parseHomeLayoutDraft(draft), draft);
    for (const bad of [
      { ...draft, design: undefined },
      { ...draft, layout_id: undefined },
      { ...draft, layout_id: "nights" },
    ])
      assert.throws(() => parseHomeLayoutDraft(bad));
  });
});

describe("reading Home layout names", () => {
  it("reads a name to save, trimmed", () => {
    assert.deepEqual(
      parseSaveHomeLayoutName({ revision: 0, name: "  Nights " }),
      { revision: 0, name: "Nights" },
    );
    for (const [bad, field] of [
      [null, "name"],
      [{ revision: 0, name: " " }, "name"],
      [{ revision: 0, name: "x".repeat(81) }, "name"],
      [{ revision: -1, name: "Nights" }, "revision"],
      [{ revision: 0, name: "Nights", starting: true }, "name"],
    ] as const)
      assert.deepEqual(parseSaveHomeLayoutName(bad), {
        error: "bad_request",
        field,
      });
  });

  it("reads the starting layout, null for the original Home", () => {
    assert.deepEqual(parseStartingHomeLayout({ layout_id: null }), {
      layout_id: null,
    });
    assert.deepEqual(
      parseStartingHomeLayout({ layout_id: NIGHTS.toUpperCase() }),
      { layout_id: NIGHTS },
    );
    for (const bad of [null, {}, { layout_id: "nights" }])
      assert.deepEqual(parseStartingHomeLayout(bad), {
        error: "bad_request",
        field: "layout_id",
      });
  });

  it("refuses a list that starts with a layout it doesn't have", () => {
    const row = { id: NIGHTS, revision: 1, name: "Nights" };
    const names = { layouts: [row], starting: NIGHTS, phone_starting: null };
    assert.deepEqual(parseHomeLayoutNames(names), names);
    for (const bad of [
      { ...names, starting: GONE },
      { ...names, layouts: [row, row], starting: null },
      { ...names, starting: undefined },
      { ...names, layouts: null, starting: null },
    ])
      assert.throws(() => parseHomeLayoutNames(bad));
  });

  it("asks for the original Home with no layout in the address", () => {
    assert.equal(homeLayoutQuery(null), "");
    assert.equal(homeLayoutQuery(NIGHTS), `?layout=${NIGHTS}`);
    assert.equal(homeLayoutQuery(null, 3), "?revision=3");
    assert.equal(homeLayoutQuery(NIGHTS, 3), `?revision=3&layout=${NIGHTS}`);
  });
});
