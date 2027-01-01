import { useLayoutEffect } from "react";

// An answer can change the page while a person is pressing it. A finger that
// lifts presses whatever is under it by then, a held Enter presses whatever has
// focus by then, and a button that stayed can stand for other dates.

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

/**
 * A press does what it meant where it began, or nothing. Hears mouse, touch,
 * pen and keys before any control does. A press with no beginning, as from a
 * screen reader, always counts.
 */
export function watchPresses(on: EventTarget): () => void {
  let press: (Began & { pointer: number }) | null = null;
  let key: (Began & { code: string; up: boolean }) | null = null;

  const hear: Record<string, (event: never) => void> = {
    pointerdown({ target, pointerId, isPrimary }: PointerEvent) {
      // A second finger has no click of its own.
      if (isPrimary === false) return;
      press = { ...begin(target), pointer: pointerId };
      key = null;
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

/** Every press on the page, while it is there. */
export function useWholePresses(): void {
  useLayoutEffect(() => watchPresses(window), []);
}
