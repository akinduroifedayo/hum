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
import { type BackStep, backStep } from "../src/sites/back-step.ts";
import { bar } from "../src/sites/copy.ts";

// #672: a long parent name must not push the bar's trailing controls off
// screen. These run the bar's shipped flex styles (`backBar`) through Yoga,
// the engine React Native lays out with. The verifier's case: a 343pt bar, a
// 290pt back label and a 100pt sync pill put More at x=450. Since the #717
// ruling the label never truncates: the pill steps down to `Back` or the
// chevron alone (`backStep`, fed the widths these bars measure).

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

/** The words each step draws: the parent's name, `Back` (37pt), none. */
const BACK = 37;

function backPill(label: number, step: BackStep) {
  const width = step === "parent" ? label : step === "back" ? BACK : null;
  if (width === null)
    return { pill: fixed(frostedBack.height), name: null, width }; // round
  const name = text(width, backBar.label);
  const pill = box(backBar.pill, [fixed(frostedBack.chevron), name]);
  return { pill, name, width };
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

/** AssetsTab's LevelBar: back, a fill, then the sync pill and More. */
function levelBar(label: number) {
  const draw = (step: BackStep) => {
    const { pill, name, width } = backPill(label, step);
    const more = fixed(frostedBack.height);
    const end = box(backBar.end, [fixed(PILL), more]);
    const row = box({ ...backBar.row, width: BAR }, [
      pill,
      box(backBar.fill),
      end,
    ]);
    row.calculateLayout(BAR, undefined);
    return { row, end, pill, name, width, more, step };
  };
  const first = draw("parent");
  return draw(
    backStep({
      bar: BAR,
      end: first.end.getComputedLayout().width,
      title: 0,
      parent: label,
      back: BACK,
    }),
  );
}

/** ScreenBar's iOS bar (nested Documents, every pushed screen). */
function screenBar(label: number) {
  const draw = (step: BackStep) => {
    const { pill, name, width } = backPill(label, step);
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
    return { row, start, end, pill, name, width, more, step };
  };
  const first = draw("parent");
  return draw(
    backStep({
      bar: BAR,
      end: first.end.getComputedLayout().width,
      title: 0,
      parent: label,
      back: BACK,
      lead: backBar.lead.minWidth,
    }),
  );
}

/** A label is never cut: it draws at its natural width or not at all. */
function whole(name: Node | null, width: number | null) {
  if (name === null) return;
  assert.equal(name.getComputedLayout().width, width, "the label is whole");
}

describe("iOS back pill beside trailing controls (#672)", () => {
  it("keeps More inside the asset level bar with a long parent name", () => {
    const { row, end, pill, name, width, more, step } = levelBar(290);
    assert.ok(
      right(more, [row, end]) <= BAR,
      `More ends at x=${right(more, [row, end])}, past the ${BAR}pt bar`,
    );
    assert.equal(step, "back");
    whole(name, width);
    assert.equal(pill.getComputedLayout().height, frostedBack.height);
    assert.ok(pill.getComputedLayout().width >= frostedBack.height);
  });

  it("keeps More inside ScreenBar with a long parent name", () => {
    const { row, end, pill, name, width, more, step } = screenBar(290);
    const edge = SCREEN - MARGIN;
    const at = right(more, [row, end]);
    assert.ok(at <= edge, `More ends at x=${at}, past the bar at ${edge}`);
    assert.equal(step, "back");
    whole(name, width);
    assert.equal(pill.getComputedLayout().height, frostedBack.height);
    assert.ok(pill.getComputedLayout().width >= frostedBack.height);
  });

  it("leaves a short parent name whole", () => {
    assert.equal(levelBar(60).name?.getComputedLayout().width, 60);
    assert.equal(screenBar(60).name?.getComputedLayout().width, 60);
  });

  it("still says the whole parent name and keeps the 48pt hit", () => {
    const parent = "North Wing Plant Room Level 3 Mechanical Services Riser";
    assert.ok(bar.backTo(parent).includes(parent));
    const slop = (frostedBack.hit - frostedBack.height) / 2;
    assert.equal(frostedBack.height + slop * 2, 48);
  });
});
