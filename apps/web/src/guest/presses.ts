/** What a press needs from its event, so tests can send one without a page. */
interface PressEvent {
  target: EventTarget | null;
  preventDefault: () => void;
  stopPropagation: () => void;
}

interface Press {
  button: Element | null;
  /** Hum was holding the button when the press began. */
  held: boolean;
  result: unknown;
}

const buttonOf = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.("button") ?? null;
const isHeld = (button: Element | null) =>
  button?.getAttribute("aria-disabled") === "true";

/**
 * Lets a press reach a button only when the whole of it was made there. A
 * press that began on Check again, before a result showed or while a button
 * was held, does nothing when it ends somewhere else or later. Uses no clock.
 * A click with no press behind it, as assistive technology sends, goes through.
 */
export function trackPresses(result: () => unknown) {
  let pointer: Press | null = null;
  let key: Press | null = null;
  const begin = (button: Element | null): Press => ({
    button,
    held: isHeld(button),
    result: result(),
  });
  const whole = (press: Press | null, button: Element | null) =>
    !!press &&
    press.button === button &&
    !press.held &&
    press.result === result();

  return {
    onPointerDownCapture(event: PressEvent) {
      pointer = begin(buttonOf(event.target));
    },
    onPointerCancelCapture() {
      pointer = null;
    },
    onKeyDownCapture(event: PressEvent & { key: string; repeat: boolean }) {
      const button = buttonOf(event.target);
      if (!button || (event.key !== "Enter" && event.key !== " ")) return;
      if (!event.repeat) key = begin(button);
      // Holding Enter clicks again and again. Only the first may act.
      if (
        event.repeat
          ? event.key === "Enter" || key?.button !== button
          : isHeld(button)
      )
        event.preventDefault();
    },
    onKeyUpCapture(event: PressEvent & { key: string }) {
      const button = buttonOf(event.target);
      const press = key;
      if (event.key === "Enter" || event.key === " ") key = null;
      // Space clicks as it is let go.
      if (button && event.key === " " && !whole(press, button))
        event.preventDefault();
    },
    onClickCapture(event: PressEvent & { detail: number }) {
      const button = buttonOf(event.target);
      const press = pointer;
      pointer = null;
      if (!button) return;
      if (
        isHeld(button) ||
        (event.detail > 0 && press && !whole(press, button))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
