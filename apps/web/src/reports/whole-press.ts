import {
  Component,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// An answer can change the page while a person is pressing it. A finger that
// lifts presses whatever is under it by then, a held Enter presses whatever has
// focus by then, and a button that stayed can stand for other dates. While the
// page is busy the browser even tells of a press only once the page has changed.

const CONTROL =
  'button, a[href], [role="button"], [role="slider"], [role="option"], [role="radio"], [role^="menuitem"]';

/** A control, and what a press on it meant when the press began. */
type Began = { control: Element | null; meant: string };
/** Whether a click that comes now can be this press's own. */
type Ending = { clicks: boolean };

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
 * Changes remembered once they show. A browser can hold a touch back while
 * several are painted, and nothing tells when it has none left. This is only so
 * that a page left open doesn't keep them all.
 */
const KEPT = 20;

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

  /** Once it is made, and Hum has put the page where it should be. */
  after() {
    if (this.parts === 0) return;
    this.parts -= 1;
    if (this.parts > 0) return;
    const controls = this.started ?? new Map<Element, Was>();
    this.started = null;
    for (const [control, was] of controls)
      if (control.isConnected) was.after = control.getBoundingClientRect();
    this.note(controls);
  }

  /** The page itself is new, and all that is on it. */
  isNew() {
    this.note(new Map());
  }

  private note(controls: Change["controls"]) {
    const change: Change = { controls, shownAt: Number.POSITIVE_INFINITY };
    this.changes = [...this.changes, change].slice(-KEPT);
    this.painted(() => {
      change.shownAt = performance.now();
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

/**
 * A screen reader's press can come with a pointer that touches nothing, and
 * with the wrong place or even the wrong control (WebKit 222627, 223202).
 */
const byReader = ({ width, height }: PointerEvent) =>
  width === 0 && height === 0;

/** A key that is held, and what it began on. */
type Held = Began & Ending & { key: string; code: string };
/** What it is held on is there for something else now, or can't be pressed. */
const isStale = ({ control, meant }: Held) =>
  control !== null && meant !== meaning(control);

/**
 * Has what a key is held on hear that it was let go somewhere else. A part of
 * React Aria acts as the key comes up, and never ends its press if it hears of
 * none: it looks pressed, and the next key to come up would act on it. It
 * listens on the document, and so does nothing that this could press.
 */
const letGo = ({ control, key, code }: Held) =>
  control?.ownerDocument?.dispatchEvent(
    new KeyboardEvent("keyup", { key, code }),
  );

/** Once all that the browser is doing now is done. */
function afterThis(then: () => void) {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    then();
  };
  port2.postMessage(null);
}
/** The frame is painted right after its callbacks, before any other task. */
const oncePainted = (then: () => void) =>
  requestAnimationFrame(() => afterThis(then));

/**
 * When a press began. An event keeps the time of the finger, the mouse or the
 * key, on the page's own clock. One that can't be from before now has another.
 */
const beganAt = ({ timeStamp }: Event) => {
  const now = performance.now();
  return timeStamp > 0 && timeStamp <= now ? timeStamp : now;
};

/** Tells `of` of a page, and of every change to it. It goes around the page. */
export class Changing extends Component<{
  of: PageChanges;
  children: ReactNode;
}> {
  override componentDidMount() {
    this.props.of.isNew();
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
 * For a part of the page that also changes by itself, and then scrolls. It goes
 * in that part, with `usePartChanged` after the part's own layout effects.
 */
export class PartChanging extends Component<{ of: PageChanges }> {
  override getSnapshotBeforeUpdate() {
    this.props.of.before();
    return null;
  }
  override componentDidUpdate() {}
  override render() {
    return null;
  }
}
export function usePartChanged(changes: PageChanges) {
  const isNew = useRef(true);
  useLayoutEffect(() => {
    if (!isNew.current) changes.after();
    isNew.current = false;
  });
}

/**
 * A press does what it meant where it began, or nothing. Hears mouse, touch,
 * pen and keys before any control does. A press with no beginning, as from a
 * screen reader, always counts, and so does all that a script does. One that began before a change in
 * `changes` was painted, but is heard after it, meant what was there before.
 */
export function watchPresses(
  on: EventTarget,
  changes: PageChanges | null = null,
  after: (then: () => void) => void = afterThis,
): () => void {
  // A press can end in ways the page never hears. So neither of these says that
  // it still goes on: only `clicks` does, from when its click can come.
  let press: (Began & Ending & { pointer: number }) | null = null;
  const keys = new Map<string, Held>();
  const clicksNow = (ended: Ending) => {
    ended.clicks = true;
    after(() => {
      ended.clicks = false;
    });
  };

  const callOff = () => {
    press = null;
  };

  const hear: Record<string, (event: never) => void> = {
    pointerdown(event: PointerEvent) {
      const { target, pointerId, isPrimary, button } = event;
      // A second finger has no click of its own.
      if (isPrimary === false) return;
      press = null;
      // Nor has any button but the first.
      if (button > 0 || byReader(event)) return;
      press = { ...begin(target), pointer: pointerId, clicks: false };
      const { control } = press;
      const point = { x: event.clientX, y: event.clientY };
      if (!control || !changes || changes.meant(control, beganAt(event), point))
        return;
      press.control = null;
      // Some parts press as it goes down.
      drop(event);
    },
    pointerup({ pointerId, pointerType }: PointerEvent) {
      if (press?.pointer !== pointerId) return;
      // A finger's click can come much later than this.
      if (pointerType === "touch") press.clicks = true;
      else clicksNow(press);
    },
    // All that is heard with another button still down.
    mouseup({ button }: MouseEvent) {
      if (press && !press.clicks && button === 0) clicksNow(press);
    },
    pointercancel: callOff,
    // It turned into a menu, or into dragging something.
    contextmenu: callOff,
    dragstart: callOff,
    blur({ target }: FocusEvent) {
      // To another window, which hears how it ends.
      if (target !== on) return;
      press = null;
      for (const held of keys.values()) letGo(held);
      keys.clear();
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
        const held = { ...begin(target), key: event.key, code, clicks: false };
        keys.set(code, held);
        if (
          !control ||
          !changes ||
          changes.meant(control, beganAt(event), null)
        )
          return;
        held.control = null;
        drop(event);
      } else if (control) {
        const held = keys.get(code);
        if (!held || !same(held, control)) drop(event);
      }
    },
    keyup(event: KeyboardEvent) {
      // A Mac doesn't tell of a key let go with this one down. React Aria takes
      // them all as let go now.
      if (event.key === "Meta") {
        for (const held of keys.values()) if (isStale(held)) letGo(held);
        return;
      }
      const ended = keys.get(event.code);
      if (!ended) return;
      // Space presses as it comes up, just after this.
      const isSpace = ended.code === "Space";
      if (isStale(ended)) {
        drop(event);
        letGo(ended);
      } else if (isSpace && !ended.control) drop(event);
      const forget = () => {
        if (keys.get(ended.code) === ended) keys.delete(ended.code);
      };
      if (!isSpace) return forget();
      ended.clicks = true;
      after(forget);
    },
    click(event: PointerEvent) {
      const control = controlOf(event.target);
      if (!control) return;
      // An older browser doesn't say whose it is.
      const itsOwn =
        press?.clicks &&
        (event.pointerId === undefined || event.pointerId === press.pointer);
      if (press && itsOwn && event.detail !== 0) {
        if (!same(press, control)) {
          drop(event);
          // A part that hears of no click would press itself a moment later.
          if (typeof PointerEvent !== "undefined")
            control.dispatchEvent(
              new PointerEvent("pointercancel", {
                bubbles: true,
                pointerId: press.pointer,
              }),
            );
        }
        press = null;
        return;
      }
      const space = keys.get("Space");
      if (space?.clicks && space.control === control && isStale(space))
        drop(event);
    },
  };
  const all = Object.entries(hear).map(([type, does]) => {
    // What a script does began nowhere, and ends nothing a person began.
    const listener = (event: Event) => {
      if (event.isTrusted) does(event as never);
    };
    return [type, listener] as const;
  });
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
