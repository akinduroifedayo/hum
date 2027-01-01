import { Component, type ReactNode, useLayoutEffect, useState } from "react";

// An answer can change the page while a person is pressing it. A finger that
// lifts presses whatever is under it by then, a held Enter presses whatever has
// focus by then, and a button that stayed can stand for other dates. While the
// page is busy the browser even tells of a press only once the page has changed.

const CONTROL =
  'button, a[href], [role="button"], [role="slider"], [role="option"], [role="radio"], [role^="menuitem"]';

/** A control, and what a press on it meant when the press began. */
type Began = { control: Element | null; meant: string };

/**
 * What a press on it means now, beyond which control it is: the dates it is
 * for (`data-of`, on what holds it), and whether it can be pressed at all.
 */
const meaning = (control: Element | null) =>
  [
    control?.closest<HTMLElement>("[data-of]")?.dataset.of,
    control?.matches(':disabled, [aria-disabled="true"]'),
  ].join();

const begin = (target: EventTarget | null): Began => {
  const control = controlOf(target);
  return { control, meant: meaning(control) };
};
const controlOf = (target: EventTarget | null) =>
  (target as Partial<Element> | null)?.closest?.(CONTROL) ?? null;
const same = (began: Began, control: Element | null) =>
  began.control === control && began.meant === meaning(control);

const drop = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/** A control on the page, and where it was before and after a change. */
type Was = { meant: string; before: DOMRect; after?: DOMRect };
type Change = { controls: Map<Element, Was>; shownAt: number };

/**
 * What the page changed, and when that was painted: until then a person sees,
 * and presses, the page from before. `page` holds the controls it speaks for.
 */
export class PageChanges {
  private readonly page: () => Element | null;
  private readonly painted: (then: () => void) => void;
  private started: Change["controls"] | null = null;
  /** How many parts of the page this one change is of. */
  private parts = 0;
  private changes: Change[] = [];

  constructor(
    page: () => Element | null,
    painted: (then: () => void) => void = oncePainted,
  ) {
    this.page = page;
    this.painted = painted;
  }

  /** Just before a change, while the page is still as it was. */
  before() {
    this.parts += 1;
    if (this.started) return;
    this.started = new Map();
    for (const control of this.page()?.querySelectorAll(CONTROL) ?? [])
      this.started.set(control, {
        meant: meaning(control),
        before: control.getBoundingClientRect(),
      });
  }

  /** Once it is made. With nothing from before, all on the page is new. */
  after() {
    this.parts = Math.max(0, this.parts - 1);
    if (this.parts > 0) return;
    const controls = this.started ?? new Map<Element, Was>();
    this.started = null;
    for (const [control, was] of controls)
      if (control.isConnected) was.after = control.getBoundingClientRect();
    const change: Change = { controls, shownAt: Number.POSITIVE_INFINITY };
    this.changes.push(change);
    this.painted(() => {
      change.shownAt = performance.now();
      // A press from before an earlier one has been told of by now.
      this.changes = this.changes.slice(this.changes.indexOf(change));
    });
  }

  /**
   * Whether a press that began `at` this time meant this control: it was on
   * the page then, for the same, and under the same `point` of the screen.
   */
  meant(
    control: Element,
    at: number,
    point: { x: number; y: number } | null,
  ): boolean {
    const unseen = this.changes.filter(({ shownAt }) => at < shownAt);
    if (unseen.length === 0 || !this.page()?.contains(control)) return true;
    const now = control.getBoundingClientRect();
    let [left, top] = [now.left, now.top];
    let was: Was | undefined;
    for (const { controls } of unseen.reverse()) {
      was = controls.get(control);
      if (!was?.after) return false;
      // What is left is how far the person has scrolled since.
      left += was.before.left - was.after.left;
      top += was.before.top - was.after.top;
    }
    if (!was || was.meant !== meaning(control)) return false;
    if (!point) return true;
    const [x, y] = [point.x - left, point.y - top];
    const { width, height } = was.before;
    return x >= 0 && x <= width && y >= 0 && y <= height;
  }
}

/** The frame is painted right after its callbacks, before any other task. */
function oncePainted(then: () => void) {
  requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      then();
    };
    port2.postMessage(null);
  });
}

/** Tells `of` of every change to what it holds. */
export class Changing extends Component<{
  of: PageChanges;
  /** Its page is new with it, rather than a part of one that is there. */
  isPage?: boolean;
  children: ReactNode;
}> {
  override componentDidMount() {
    if (this.props.isPage) this.props.of.after();
  }
  // Only a class hears of a change before it is made.
  override getSnapshotBeforeUpdate() {
    this.props.of.before();
    return null;
  }
  override componentDidUpdate() {
    this.props.of.after();
  }
  override render() {
    return this.props.children;
  }
}

/**
 * A press does what it meant where it began, or nothing. Hears mouse, touch,
 * pen and keys before any control does. A press with no beginning, as from a
 * screen reader, always counts. One that began before a change in `changes` was
 * painted, but is heard after it, meant what was there before.
 */
export function watchPresses(
  on: EventTarget,
  changes: PageChanges | null = null,
): () => void {
  let press: (Began & { pointer: number }) | null = null;
  let key: (Began & { code: string; up: boolean }) | null = null;

  const hear: Record<string, (event: never) => void> = {
    pointerdown(event: PointerEvent) {
      const { target, pointerId, isPrimary, timeStamp } = event;
      // A second finger has no click of its own.
      if (isPrimary === false) return;
      press = { ...begin(target), pointer: pointerId };
      key = null;
      const { control } = press;
      const point = { x: event.clientX, y: event.clientY };
      if (!control || !changes || changes.meant(control, timeStamp, point))
        return;
      press.control = null;
      // Some parts press as it goes down.
      drop(event);
    },
    pointercancel() {
      press = null;
    },
    // A finger's comes once it lifts, and would take focus to what is there.
    mousedown(event: MouseEvent) {
      const control = controlOf(event.target);
      if (press && control && !same(press, control)) drop(event);
    },
    keydown(event: KeyboardEvent) {
      const { code, repeat, target } = event;
      if (code !== "Enter" && code !== "NumpadEnter" && code !== "Space")
        return;
      const control = controlOf(target);
      if (!repeat) {
        press = null;
        key = { ...begin(target), code, up: false };
        if (
          !control ||
          !changes ||
          changes.meant(control, event.timeStamp, null)
        )
          return;
        key.control = null;
        drop(event);
      } else if (control && !(key?.code === code && same(key, control)))
        drop(event);
    },
    keyup({ code }: KeyboardEvent) {
      if (key?.code !== code) return;
      // Space presses as it comes up, just after this.
      if (code === "Space") key.up = true;
      else key = null;
    },
    click(event: PointerEvent) {
      const control = controlOf(event.target);
      if (!control) return;
      const byPointer =
        event.detail !== 0 &&
        (event.pointerId === undefined || event.pointerId === press?.pointer);
      if (byPointer) {
        if (press && !same(press, control)) return drop(event);
        press = null;
        return;
      }
      // By a key, or by a part that presses itself for a finger.
      const began = key ?? press;
      if (began?.control === control && !same(began, control))
        return drop(event);
      if (key?.up) key = null;
    },
  };
  const all = Object.entries(hear) as [string, EventListener][];
  const first = { capture: true };
  for (const [type, listener] of all)
    on.addEventListener(type, listener, first);
  return () => {
    for (const [type, listener] of all)
      on.removeEventListener(type, listener, first);
  };
}

/** Every press on the page, while it is there. `Changing` goes around it. */
export function useWholePresses(page: () => Element | null): PageChanges {
  const [changes] = useState(() => new PageChanges(page));
  useLayoutEffect(() => watchPresses(window, changes), [changes]);
  return changes;
}
