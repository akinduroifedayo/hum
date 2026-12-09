import { backBar, frostedBack, type PillFit } from "../shell/layout.ts";
import { bar } from "./copy.ts";

/**
 * How much of the iOS back pill shows (the design lead's ruling on #717): the
 * parent's name, then `‹ Back`, then the chevron alone (the AX1 state). Like
 * the native back button, the title wins: the pill steps down before the
 * title gives up a point, and the label never ellipsizes.
 */
export type BackStep = "parent" | "back" | "chevron";

/**
 * Words not yet measured are budgeted this much wider than their estimate,
 * so the frame drawn before onLayout never pushes the bar's end off it.
 */
export const unmeasured = 1.25;

/** The frosted pill around a label `label` wide; the round chevron for null. */
export function backPillWidth(label: number | null) {
  return label === null
    ? frostedBack.height
    : frostedBack.padStart +
        frostedBack.chevron +
        frostedBack.gap +
        label +
        frostedBack.padEnd;
}

/**
 * The step for a bar laid out as back, title (or a fill), end, with the bar
 * row's gap between them. Every width is measured: `bar` the row inside its
 * padding, `end` the trailing slot (sync pill and More), `title` the title's
 * natural width (0 without one), `parent` and `back` the two labels' natural
 * widths. `lead` is the leading slot's minimum; `alone` is AX1.
 */
export function backStep({
  bar: row,
  end,
  title,
  parent,
  back,
  lead = 0,
  alone = false,
}: {
  bar: number;
  end: number;
  title: number;
  parent: number;
  back: number;
  lead?: number;
  alone?: boolean;
}): BackStep {
  if (alone) return "chevron";
  const room = row - end - backBar.row.gap * 2 - title;
  const fits = (label: number) => Math.max(lead, backPillWidth(label)) <= room;
  return fits(parent) ? "parent" : fits(back) ? "back" : "chevron";
}

/**
 * The sync pill's fit and the back pill's step together, for a bar laid out
 * as back, title (or a fill), then an end slot holding the sync pill and,
 * after a gap, `trailing` (More, an action; 0 for none). The bar gives way in
 * one order as it narrows (#717): the pill's suffix, then the back label
 * (parent's name, `Back`, chevron), then the title. `pill` holds the pill's
 * width with and without its suffix; `endMin` is the end slot's minimum.
 * The other widths are as `backStep` takes them.
 */
export function backBarFit({
  bar: row,
  title,
  parent,
  back,
  pill,
  trailing,
  endMin = 0,
  lead = 0,
  alone = false,
}: {
  bar: number;
  title: number;
  parent: number;
  back: number;
  pill: Record<PillFit, number>;
  trailing: number;
  endMin?: number;
  lead?: number;
  alone?: boolean;
}): { pill: PillFit; step: BackStep } {
  const end = (fit: PillFit) =>
    Math.max(
      endMin,
      pill[fit] + (trailing > 0 ? backBar.row.gap + trailing : 0),
    );
  const at = (fit: PillFit) =>
    backStep({ bar: row, end: end(fit), title, parent, back, lead, alone });
  const order: [PillFit, BackStep][] = [
    ["full", "parent"],
    ["word", "parent"],
    ["word", "back"],
  ];
  if (!alone)
    for (const [fit, step] of order)
      if (at(fit) === step) return { pill: fit, step };
  // The chevron alone: the suffix still goes first if the two don't fit.
  const fit: PillFit =
    Math.max(lead, backPillWidth(null)) +
      end("full") +
      backBar.row.gap * 2 +
      title <=
    row
      ? "full"
      : "word";
  return { pill: fit, step: "chevron" };
}

/** What the pill shows at `step`, and what VoiceOver says at every step. */
export function backFace(step: BackStep, parent: string) {
  return {
    shown: step === "parent" ? parent : step === "back" ? bar.back : null,
    spoken: bar.backTo(parent),
  };
}
