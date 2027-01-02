import { areaOf } from "./record-place.ts";

/** Something that shows: which one it is, and its place and size on screen. */
interface Part {
  name: string;
  box: readonly number[];
}

/** A part of the page, and the same part as it will be, laid out unseen. */
export interface Coming {
  now: HTMLElement;
  next: HTMLElement;
}

/** Less than this can't be seen. */
const LEAST = 0.5;

const viewOf = (area: Element) => {
  const top =
    area === document.scrollingElement ? 0 : area.getBoundingClientRect().top;
  return {
    from: Math.max(0, top),
    to: Math.min(window.innerHeight, top + area.clientHeight),
  };
};

/** Whether any of it is in view. What takes no room has nothing to show. */
export function shows(el: Element | null | undefined): boolean {
  const area = areaOf(el?.parentElement ?? null);
  if (!el || !area || (el as HTMLElement).offsetHeight === 0) return false;
  const { top, bottom } = el.getBoundingClientRect();
  const { from, to } = viewOf(area);
  return bottom > from && top < to;
}

/** Whether something lies over all of it that shows, as a wide drawer does. */
export function isCovered(page: Element, over: Element | null): boolean {
  const area = areaOf(page);
  if (!area || !over) return false;
  const { from, to } = viewOf(area);
  const { left, right } = area.getBoundingClientRect();
  const lies = over.getBoundingClientRect();
  return (
    lies.top <= from &&
    lies.bottom >= to &&
    lies.left <= Math.max(0, left) &&
    lies.right >= Math.min(window.innerWidth, right)
  );
}

/**
 * What shows of a part, with everything it goes down by. Words in a line have
 * no place of their own: a new number there moves nothing that has one. Nor
 * have the marks in a chart, which are its numbers drawn.
 */
function partsInView(
  root: HTMLElement,
  view: ReturnType<typeof viewOf>,
  by: { down: number; across: number },
  marks: string,
): Part[] {
  return [root, ...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
    const control = el.matches("button, [role=slider]");
    if (el instanceof SVGElement || (el.closest(marks) && !control)) return [];
    const { top, left, width, height } = el.getBoundingClientRect();
    const at = top + by.down;
    if (height === 0 || at >= view.to || at + height <= view.from) return [];
    if (!control && getComputedStyle(el).display === "inline") return [];
    const { opens = "", kind = "" } = el.dataset;
    const name = [el.tagName, opens, kind].join(" ");
    return { name, box: [at, left + by.across, width, height] };
  });
}

/**
 * Whether anything in view would change its place or its size once these parts
 * take their new ones, or the page would scroll by itself as it gets shorter.
 * `grows` is what each part pushes down what follows it by.
 */
export function wouldMove(
  page: HTMLElement,
  parts: readonly Coming[],
  grows: (part: Coming) => number,
  marks: string,
): boolean {
  const area = areaOf(page);
  if (!area) return false;
  const view = viewOf(area);
  /** How far what is over a part pushes it. */
  let down = 0;
  for (const part of parts) {
    const { now, next } = part;
    const [from, to] = [now, next].map((el) => el.getBoundingClientRect());
    if (!from || !to) return true;
    const was = partsInView(now, view, { down: 0, across: 0 }, marks);
    const will = partsInView(
      next,
      view,
      { down: from.top - to.top + down, across: from.left - to.left },
      marks,
    );
    const same =
      was.length === will.length &&
      was.every(({ name, box }, n) => {
        const then = will[n];
        return (
          then?.name === name &&
          box.every((side, k) => Math.abs(side - (then.box[k] ?? 0)) < LEAST)
        );
      });
    if (!same) return true;
    down += grows(part);
  }
  const most = area.scrollHeight - area.clientHeight + down;
  return area.scrollTop > Math.max(0, most) + LEAST;
}
