/** Where a question stands beside the column it asks about (DESIGN.md, Import › Question). */

export interface Span {
  left: number;
  right: number;
}

/** The sheet in view, in pixels from its own left and top. */
export interface SheetView {
  width: number;
  height: number;
  /** How far the sheet is scrolled sideways, and how far it can be. */
  scrolled: number;
  scrollable: number;
}

/** The column in question, and where the columns that stay over it end. */
export interface Subject {
  column: Span;
  /** The identifier choices can wrap beside the old system number. */
  identifier?: boolean;
  /** Whether the column itself stays in place while the rest scrolls. */
  pinned: boolean;
  /** Where the pinned columns before it end. */
  after: number;
  /** Where the pinned columns that must stay in sight too end. */
  keep: number;
}

export interface QuestionPlace {
  width: number;
  left: number;
  /** From the top under the column head, or null when it stands at the foot. */
  top: number | null;
  bottom: number | null;
  maxHeight: number;
}

export const QUESTION_WIDTH = 424;
const HEAD = 64;
const ROW = 40;
const UNDER_HEAD = 6;
const GAP = 8;
const EDGE = 8;
const FOOT = 16;
/** Room for the title, two choices and the button. */
const LEAST = 264;

const beside = GAP + QUESTION_WIDTH + EDGE;

const fitsRight = (right: number, view: SheetView) =>
  right + beside <= view.width;
const fitsLeft = (left: number, keep: number) => left - beside >= keep;

/** The part of the column that is in view, or the edge it went behind. */
function inView({ column, pinned, after }: Subject, view: SheetView): Span {
  const from = pinned ? 0 : after;
  const within = (x: number) => Math.min(Math.max(x, from), view.width);
  return { left: within(column.left), right: within(column.right) };
}

/** To the right of its column, else to the left, else at the lower right under the first rows. */
export function questionPlace(
  subject: Subject | null,
  view: SheetView,
): QuestionPlace {
  const top = HEAD + UNDER_HEAD;
  const under = {
    width: QUESTION_WIDTH,
    top,
    bottom: null,
    maxHeight: view.height - top - FOOT,
  };
  if (subject) {
    const { left, right } = inView(subject, view);
    if (fitsRight(right, view)) return { left: right + GAP, ...under };
    if (fitsLeft(left, subject.keep))
      return { left: left - GAP - QUESTION_WIDTH, ...under };
    const width = view.width - right - GAP - EDGE;
    if (subject.identifier && width >= 300)
      return { ...under, left: right + GAP, width };
  }
  const room = [3, 2, 1]
    .map((rows) => view.height - HEAD - rows * ROW - GAP - FOOT)
    .find((height) => height >= LEAST);
  return {
    width: QUESTION_WIDTH,
    left: Math.max(EDGE, view.width - QUESTION_WIDTH - FOOT),
    top: null,
    bottom: FOOT,
    maxHeight: room ?? under.maxHeight,
  };
}

/** The nearest shift in this range the sheet can make, if it can make any. */
function shiftWithin(
  least: number,
  most: number,
  { scrolled, scrollable }: SheetView,
): number | null {
  const low = Math.max(least, -scrolled);
  const high = Math.min(most, scrollable - scrolled);
  return low > high ? null : Math.min(Math.max(0, low), high);
}

/**
 * How far to scroll the sheet sideways as the question opens, so that its
 * column shows whole with the question beside it, or at least shows.
 */
export function questionShift(subject: Subject, view: SheetView): number {
  const { column, pinned, after, keep } = subject;
  if (pinned) return 0;
  const { left, right } = column;
  const shows: Span = { left: right - view.width, right: left - after };
  const onRight = shiftWithin(right + beside - view.width, left - after, view);
  const onLeft = shiftWithin(shows.left, left - beside - keep, view);
  if (onRight === 0 || onLeft === 0) return 0;
  return onRight ?? onLeft ?? shiftWithin(shows.left, shows.right, view) ?? 0;
}
