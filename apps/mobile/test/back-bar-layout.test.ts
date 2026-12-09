import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Yoga, {
  Align,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  MeasureMode,
  type Node,
} from "yoga-layout";
import { backBar, frostedBack } from "../src/shell/layout.ts";
import { bar } from "../src/sites/copy.ts";

// #672: a long parent name must not push the bar's trailing controls off
// screen. These run the bar's shipped flex styles (`backBar`) through Yoga,
// the engine React Native lays out with. The verifier's case: a 343pt bar, a
// 290pt back label and a 100pt sync pill put More at x=450.

type Style = Record<string, string | number>;

const align = {
  center: Align.Center,
  "flex-start": Align.FlexStart,
  "flex-end": Align.FlexEnd,
} as Record<string, Align>;
const justify = { "flex-end": Justify.FlexEnd } as Record<string, Justify>;

function pick<T>(table: Record<string, T>, value: string): T {
  const found = table[value];
  if (found === undefined) throw new Error(`back-bar-layout: no ${value}`);
  return found;
}

function box(style: Style = {}, children: Node[] = []): Node {
  const node = Yoga.Node.create();
  for (const [key, value] of Object.entries(style)) {
    const n = value as number;
    const s = value as string;
    if (key === "flexDirection") {
      assert.equal(s, "row");
      node.setFlexDirection(FlexDirection.Row);
    } else if (key === "alignItems") node.setAlignItems(pick(align, s));
    else if (key === "alignSelf") node.setAlignSelf(pick(align, s));
    else if (key === "justifyContent") node.setJustifyContent(pick(justify, s));
    else if (key === "gap") node.setGap(Gutter.All, n);
    else if (key === "width") node.setWidth(n);
    else if (key === "height") node.setHeight(n);
    else if (key === "minWidth") node.setMinWidth(n);
    else if (key === "paddingLeft") node.setPadding(Edge.Left, n);
    else if (key === "paddingRight") node.setPadding(Edge.Right, n);
    else if (key === "paddingHorizontal") node.setPadding(Edge.Horizontal, n);
    else if (key === "flex") node.setFlex(n);
    else if (key === "flexGrow") node.setFlexGrow(n);
    else if (key === "flexShrink") node.setFlexShrink(n);
    else throw new Error(`back-bar-layout: no Yoga mapping for ${key}`);
  }
  for (const [i, child] of children.entries()) node.insertChild(child, i);
  return node;
}

/** A one-line label `natural` wide: React Native's text measure. */
function text(natural: number, style: Style): Node {
  const node = box(style);
  node.setMeasureFunc((width, mode) => ({
    width: mode === MeasureMode.Undefined ? natural : Math.min(natural, width),
    height: 22,
  }));
  return node;
}

const fixed = (width: number) =>
  box({ width, height: frostedBack.height, flexShrink: 0 });

function backPill(label: number) {
  const name = text(label, backBar.label);
  const pill = box(backBar.pill, [fixed(frostedBack.chevron), name]);
  return { pill, name };
}

function right(node: Node, parents: Node[]) {
  const own = node.getComputedLayout();
  return (
    parents.reduce((x, p) => x + p.getComputedLayout().left, 0) +
    own.left +
    own.width
  );
}

const SCREEN = 375;
const MARGIN = 16;
const BAR = SCREEN - MARGIN * 2; // 343
const PILL = 100;

/** AssetsTab's LevelBar: back, the sync pill pushed to the end, More. */
function levelBar(label: number) {
  const { pill, name } = backPill(label);
  const more = fixed(frostedBack.height);
  const push = box(backBar.push, [fixed(PILL)]);
  const row = box({ ...backBar.row, width: BAR }, [pill, push, more]);
  row.calculateLayout(BAR, undefined);
  return { row, pill, name, more };
}

/** ScreenBar's iOS bar (nested Documents, every pushed screen). */
function screenBar(label: number) {
  const { pill, name } = backPill(label);
  const more = fixed(frostedBack.height);
  const start = box(backBar.lead, [pill]);
  const end = box(
    { ...backBar.side, flexDirection: "row", alignItems: "center", gap: 8 },
    [fixed(PILL), more],
  );
  const row = box(
    { ...backBar.row, width: SCREEN, paddingHorizontal: MARGIN },
    [start, box(backBar.fill), end],
  );
  row.calculateLayout(SCREEN, undefined);
  return { row, start, end, pill, name, more };
}

describe("iOS back pill beside trailing controls (#672)", () => {
  it("keeps More inside the asset level bar with a long parent name", () => {
    const { row, pill, name, more } = levelBar(290);
    assert.ok(
      right(more, [row]) <= BAR,
      `More ends at x=${right(more, [row])}, past the ${BAR}pt bar`,
    );
    assert.ok(name.getComputedLayout().width < 290, "the label truncates");
    assert.equal(pill.getComputedLayout().height, frostedBack.height);
    assert.ok(pill.getComputedLayout().width >= frostedBack.height);
  });

  it("keeps More inside ScreenBar with a long parent name", () => {
    const { row, end, pill, name, more } = screenBar(290);
    const edge = SCREEN - MARGIN;
    const at = right(more, [row, end]);
    assert.ok(at <= edge, `More ends at x=${at}, past the bar at ${edge}`);
    assert.ok(name.getComputedLayout().width < 290, "the label truncates");
    assert.equal(pill.getComputedLayout().height, frostedBack.height);
    assert.ok(pill.getComputedLayout().width >= frostedBack.height);
  });

  it("leaves a short parent name whole", () => {
    assert.equal(levelBar(60).name.getComputedLayout().width, 60);
    assert.equal(screenBar(60).name.getComputedLayout().width, 60);
  });

  it("still says the whole parent name and keeps the 48pt hit", () => {
    const parent = "North Wing Plant Room Level 3 Mechanical Services Riser";
    assert.ok(bar.backTo(parent).includes(parent));
    const slop = (frostedBack.hit - frostedBack.height) / 2;
    assert.equal(frostedBack.height + slop * 2, 48);
  });
});
