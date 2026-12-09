import { backBar, frostedBack } from "../shell/layout.ts";
import { bar } from "./copy.ts";

/**
 * How much of the iOS back pill shows (the design lead's ruling on #717): the
 * parent's name, then `‹ Back`, then the chevron alone (the AX1 state). Like
 * the native back button, the title wins: the pill steps down before the
 * title gives up a point, and the label never ellipsizes.
 */
export type BackStep = "parent" | "back" | "chevron";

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

/** What the pill shows at `step`, and what VoiceOver says at every step. */
export function backFace(step: BackStep, parent: string) {
  return {
    shown: step === "parent" ? parent : step === "back" ? bar.back : null,
    spoken: bar.backTo(parent),
  };
}
