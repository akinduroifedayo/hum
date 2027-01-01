import type { CostPageView, CostRow } from "@hum/session/cost-page";

// The widths of the Cost page's table, in whole pixels. The chart above it is
// laid out from the same numbers, so each column of the chart ends exactly
// where its column of the table does, at any width (#1730).

/** The card's padding, inside the first and last columns. */
export const COST_EDGE = 24;
const NAME = 298;
const AMOUNT = 116;
const TOTAL = 104;
const SHARE = 62;
const EARLIER = 90;
const GAP = 152;
const CHEVRON = 24;
/** A step of `What changed`, and the least one can be before it is a list. */
const STEP = 144;
const LEAST_STEP = 88;

const widest = (texts: readonly string[], each: number) =>
  Math.ceil(Math.max(...texts.map(({ length }) => length)) * each) + 12;

/** `natural` widened to fill `width`; null when it doesn't fit. */
function filled(natural: readonly number[], width: number): number[] | null {
  const least = natural.reduce((all, each) => all + each, 0);
  const room = width - 2 * COST_EDGE;
  if (room < least) return null;
  // The chevron keeps its size; the rest share what is over.
  const grow = (room - CHEVRON) / (least - CHEVRON);
  const made = natural.map((each, n) =>
    n === natural.length - 1 ? each : Math.floor(each * grow),
  );
  const over = room - made.reduce((all, each) => all + each, 0);
  return made.map((each, n) => (n === 0 ? each + over : each));
}

const totals = ({ all }: CostPageView) => [
  ...Object.values(all.cells).map(({ text }) => text),
  all.total.text,
];

/** Name, the four kinds, the total, what follows it, and the chevron. */
export function spendColumns(
  view: CostPageView,
  width: number,
): number[] | null {
  const amount = Math.max(AMOUNT, widest(totals(view), 9.5));
  const earlier = (row: CostRow) => row.earlier ?? "";
  return filled(
    [
      NAME,
      amount,
      amount,
      amount,
      amount,
      Math.max(TOTAL, widest([view.all.total.text], 9.5)),
      ...(view.columns.gap ? [GAP] : []),
      ...(view.columns.share ? [SHARE] : []),
      ...(view.columns.earlier
        ? [Math.max(EARLIER, widest([earlier(view.all)], 8))]
        : []),
      CHEVRON,
    ],
    width,
  );
}

/** Name, the earlier amount, the bar, the change, the amount now, the chevron. */
export function changeColumns(
  view: CostPageView,
  width: number,
): number[] | null {
  const amount = Math.max(STEP, widest(totals(view), 9.5));
  return filled([NAME, amount, 332, 100, amount, CHEVRON], width);
}

/** The name column, then one column for each bar; null when they don't fit. */
export function stepColumns(
  steps: number,
  columns: readonly number[],
): number[] | null {
  const [name = 0, ...rest] = columns;
  const room = rest.reduce((all, each) => all + each, 0) - CHEVRON;
  const each = Math.floor(room / Math.max(5, steps));
  if (each < LEAST_STEP) return null;
  // The last bar ends where the amounts under it do.
  const last = steps < 5 ? each : room - each * (steps - 1);
  return [name, ...Array(steps - 1).fill(each), last];
}

/** Where a change's bar lies, from one line for all of them. */
export function changeBars(
  values: readonly number[],
  { zero, width }: { zero: number; width: number },
): { left: number; width: number }[] {
  const more = Math.max(0, ...values);
  const less = Math.max(0, ...values.map((value) => -value));
  const scale = Math.min(
    more > 0 ? (width - zero - 8) / more : Number.POSITIVE_INFINITY,
    less > 0 ? (zero - 8) / less : Number.POSITIVE_INFINITY,
  );
  return values.map((value) => {
    if (value === 0) return { left: zero, width: 0 };
    const size = Math.max(2, Math.round(Math.abs(value) * scale));
    return { left: value > 0 ? zero : zero - size, width: size };
  });
}
