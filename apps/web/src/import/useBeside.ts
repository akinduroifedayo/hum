import { type RefObject, useLayoutEffect, useState } from "react";
import { placeBeside } from "../import-proposals-model.ts";

/**
 * Brings a question's column into sight, stands the question beside it and
 * gives its title the focus. Null while there is no room, or when `on` is
 * false, which only gives the title the focus.
 */
export function useBeside({
  form,
  title,
  index,
  on,
}: {
  form: RefObject<HTMLFormElement | null>;
  title: RefObject<HTMLHeadingElement | null>;
  index: number;
  on: boolean;
}) {
  const [place, setPlace] = useState<{ insetInlineStart: number } | null>(null);
  useLayoutEffect(() => {
    const own = form.current;
    const sheet = own?.parentElement;
    const head = sheet?.querySelector(`[data-column="${index}"]`);
    if (on && own && sheet && head) {
      // The sheet brings a column clear of the pinned ones when it takes focus.
      head.querySelector("button")?.focus();
      const settle = () => {
        const { left, width } = sheet.getBoundingClientRect();
        const at = (head.closest("th") ?? head).getBoundingClientRect();
        const start = placeBeside(
          { left: at.left - left, right: at.right - left },
          width,
          own.offsetWidth,
          6,
        );
        setPlace(start === null ? null : { insetInlineStart: start });
      };
      settle();
      const watch = new ResizeObserver(settle);
      watch.observe(sheet);
      title.current?.focus({ preventScroll: true });
      return () => watch.disconnect();
    }
    title.current?.focus();
  }, [form, title, index, on]);
  return place;
}
