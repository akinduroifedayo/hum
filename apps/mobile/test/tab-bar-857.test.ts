import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Role, roles } from "@hum/session";
import { addSheet, tabLabels } from "../src/shell/copy.ts";
import { fabFill } from "../src/shell/fab.ts";
import { fabSize, touchTarget } from "../src/shell/layout.ts";
import {
  addActions,
  addButton,
  type TabId,
  tabLayout,
  tabName,
  type Who,
} from "../src/shell/tabs.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";

// #857: a bar item's label stays on one line and whole, drawn as shipped
// (render-bar.ts). On iOS the bar and its round `+` are drawn together, and
// each cell is its label's width plus an equal share of the spare room
// (DESIGN.md Phone tabs by permission › Bar size and Add).

const extra = {
  tabIcons: new Proxy({}, { get: () => "square" }),
  navStroke: 1.75,
  androidIndicator: { width: 64, height: 32 },
  tabLabels,
  tabName,
  fabFill,
  Svg: "View",
  Rect: "View",
};

const world = (platform: World["platform"], width: number): World => ({
  platform,
  fontScale: 1,
  width,
  sync: { kind: "synced", ago: "just-now" },
});

/** The shell's `add` for these roles on Home, as PhoneShell builds it. */
function addFor(who: Who) {
  const adding = addButton(addActions(who));
  if (adding.kind === "none") return null;
  const label =
    adding.kind === "sheet"
      ? addSheet.title
      : adding.kind === "request"
        ? addSheet.request
        : addSheet[adding.action];
  return {
    label,
    onPress: () => {},
    icon: "plus",
    request: adding.kind === "request",
  };
}

interface Cell {
  id: TabId;
  /** The tab's accessible name. */
  name: string;
  width: number;
  label: { said: string; width: number; natural: number; lines: unknown };
}

/** The iOS bar and its `+` at `width`, as the phone settles on them. */
function iosBottom(who: Who, width: number) {
  const items = tabLayout(who).bar;
  const draw = (w: number) =>
    mount(world("ios", w), "shell/PhoneShell.tsx", "IosBottom", extra)
      .show(() => ({
        items,
        active: "home",
        badges: {},
        onSelect: () => {},
        add: addFor(who),
        bottom: 0,
        onHeight: () => {},
      }))
      .at(-1) as Drawn;
  const drawn = draw(width);
  const natural = draw(10_000);
  const labelsOf = (d: Drawn) => d.parts.filter((p) => p.type === "HumText");
  const tabs = drawn.parts.filter((p) => p.props.role === "tab");
  const said = labelsOf(drawn);
  const wide = labelsOf(natural);
  const cells: Cell[] = items.map((id, i) => ({
    id,
    name: String(tabs[i]?.props.label),
    width: tabs[i]?.node.getComputedLayout().width ?? 0,
    label: {
      said: String(said[i]?.props.children),
      width: said[i]?.node.getComputedLayout().width ?? 0,
      natural: wide[i]?.node.getComputedLayout().width ?? Infinity,
      lines: said[i]?.props.lines,
    },
  }));
  const plus = drawn.parts.find(
    (p) => p.type === "Press" && p.props.role !== "tab",
  );
  return { items, cells, plus, texts: said.length };
}

const whole = (cell: Cell) => cell.label.width + 0.5 >= cell.label.natural;

const staff = (...held: Role[]): Who => ({ held, guest: false });
const requester = staff("Requester");
const viewerRequester = staff("Viewer", "Requester");

const fiveItemBars = (roles as readonly Role[])
  .map((role) => tabLayout(staff(role)).bar)
  .filter((bar) => bar.length === 5);

describe("five tab labels fit their bar (#857)", () => {
  it("has 5-item launch bars to measure", () => {
    assert.ok(fiveItemBars.length > 0);
  });

  it("ios: every built-in role's labels are whole and on one line at 375pt", () => {
    for (const role of roles as readonly Role[]) {
      const { cells } = iosBottom(staff(role), 375);
      for (const cell of cells) {
        assert.deepEqual(cell.label.lines, { normal: 1, large: 1 });
        assert.ok(whole(cell), `${role}: ${cell.label.said} is cut short`);
      }
    }
  });

  it("android: every label is whole and on one line at 360dp", () => {
    for (const bar of fiveItemBars) {
      const labels = (width: number) =>
        (
          mount(world("android", width), "shell/PhoneShell.tsx", "TabItems", {
            ...extra,
          })
            .show(() => ({
              items: bar,
              active: "home",
              badges: {},
              onSelect: () => {},
            }))
            .at(-1) as Drawn
        ).parts
          .filter((p) => p.type === "HumText")
          .map((p) => ({
            said: String(p.props.children),
            lines: p.props.lines,
            ...p.node.getComputedLayout(),
          }));
      // Full width, 8dp side padding.
      const drawn = labels(360 - 16);
      const natural = labels(10_000);
      assert.equal(drawn.length, 5);
      drawn.forEach((label, i) => {
        assert.deepEqual(label.lines, { normal: 1, large: 1 });
        assert.ok(
          label.width + 0.5 >= (natural[i]?.width ?? Infinity),
          `${bar.join(" · ")}: ${label.said} is cut short`,
        );
        assert.equal(label.height, natural[i]?.height, label.said);
      });
    }
  });
});

describe("iOS tab cells size to their label (#857)", () => {
  // A cell starts from its label or the 44pt floor, the wider (Yoga clamps
  // the flex basis to minWidth), then takes an equal share of what's left.
  const start = (cell: Cell) =>
    Math.max(cell.label.natural, touchTarget.ios.size);
  const spread = (ns: number[]) => Math.max(...ns) - Math.min(...ns);
  // The layout snaps each cell's edges and each label's width to a 3×
  // screen's pixels; equal cells would miss this by about 20pt.
  const snapped = 4 / 3 + 0.01;

  it("gives each cell its label plus an equal share, never under 44pt", () => {
    for (const who of [...roles.map((r) => staff(r)), viewerRequester])
      for (const width of [375, 393, 430]) {
        const { cells } = iosBottom(who, width);
        const shares = cells.map((c) => c.width - start(c));
        for (const cell of cells)
          assert.ok(cell.width >= touchTarget.ios.size - 0.01, cell.id);
        assert.ok(
          spread(shares) <= snapped,
          `${who.held.join(" + ")} at ${width}pt: spare room shared unequally (${shares.join(", ")})`,
        );
      }
  });

  it("draws the staff bars with equal cells, their labels being near-equal", () => {
    for (const role of roles.filter((r) => r !== "Requester")) {
      const { cells } = iosBottom(staff(role), 375);
      assert.ok(spread(cells.map((c) => c.width)) <= snapped, role);
    }
  });

  it("fits the Requester's 4 tabs whole beside the round + from 320 to 430pt", () => {
    for (const width of [320, 375, 390, 393, 430]) {
      const { items, cells } = iosBottom(requester, width);
      assert.deepEqual(items, ["home", "scan", "requests", "more"]);
      for (const cell of cells)
        assert.ok(whole(cell), `${width}pt: ${cell.label.said} is cut short`);
    }
  });

  it("fits Viewer + Requester's 5 tabs, Requests included, whole at 340 and 375pt", () => {
    for (const width of [340, 375]) {
      const { items, cells } = iosBottom(viewerRequester, width);
      assert.equal(items.length, 5);
      assert.ok(items.includes("requests"));
      for (const cell of cells)
        assert.ok(whole(cell), `${width}pt: ${cell.label.said} is cut short`);
    }
  });

  it("tail-truncates Requests at 320pt on a 5-item bar, its name whole", () => {
    const { cells } = iosBottom(viewerRequester, 320);
    const requests = cells.find((c) => c.id === "requests");
    assert.ok(requests && !whole(requests));
    assert.deepEqual(requests.label.lines, { normal: 1, large: 1 });
    assert.equal(requests.name, tabLabels.requests);
    for (const cell of cells)
      assert.ok(cell.width >= touchTarget.ios.size - 0.01, cell.id);
  });
});

describe("iOS Requester's add is the round + (#857)", () => {
  it("is the 56pt circle named Request, with no label beside the plus", () => {
    for (const width of [320, 375, 430]) {
      const { plus, texts, items } = iosBottom(requester, width);
      assert.ok(plus, "no +");
      const box = plus.node.getComputedLayout();
      assert.equal(box.width, fabSize);
      assert.equal(box.height, fabSize);
      assert.equal(plus.props.label, addSheet.request);
      assert.equal(plus.props.largeContentTitle, addSheet.request);
      // Only the tab labels are drawn: the `+ Request` pill is withdrawn.
      assert.equal(texts, items.length);
    }
  });

  it("is the same circle every other role with an add action has", () => {
    const { plus } = iosBottom(staff("Technician"), 375);
    assert.ok(plus);
    assert.equal(plus.node.getComputedLayout().width, fabSize);
    assert.equal(plus.props.label, addSheet.title);
    assert.equal(plus.props.largeContentTitle, undefined);
  });
});
