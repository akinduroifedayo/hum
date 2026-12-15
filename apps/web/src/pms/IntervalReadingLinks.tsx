import type { intervalReadingDetails } from "@hum/session";
import { useCallback } from "react";
import { Icon } from "../shell/Icon.tsx";

export interface ReadingFocus {
  orderId: string;
  scrollTop: number;
}

export type OpenReading = (id: string, scrollTop: number) => void;

function readingScroller(node: HTMLElement): Element | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (
      parent.scrollHeight > parent.clientHeight &&
      /^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)
    ) {
      return parent;
    }
  }
  return node.ownerDocument.scrollingElement;
}

export function IntervalReadingLinks({
  readings,
  onOpen,
  focus,
  onRestored,
}: {
  readings: ReturnType<typeof intervalReadingDetails>;
  onOpen: OpenReading;
  focus?: ReadingFocus;
  onRestored?: () => void;
}) {
  const scrollTop = focus?.scrollTop;
  const restoreFocus = useCallback(
    (node: HTMLButtonElement | null) => {
      if (!node || scrollTop === undefined) return;
      const frame = requestAnimationFrame(() => {
        const scroller = readingScroller(node);
        if (scroller) scroller.scrollTop = scrollTop;
        node.focus({ preventScroll: true });
        onRestored?.();
      });
      return () => cancelAnimationFrame(frame);
    },
    [scrollTop, onRestored],
  );
  if (!readings) return null;
  return (
    <ul className="pm-interval-readings">
      {readings.records.map(({ id, day, value, order, outside, label }) => (
        <li key={id}>
          <button
            type="button"
            className="pm-interval-reading"
            aria-label={label}
            ref={id === focus?.orderId ? restoreFocus : undefined}
            onClick={(event) =>
              onOpen(id, readingScroller(event.currentTarget)?.scrollTop ?? 0)
            }
          >
            <span>{day}</span>
            <span
              className={outside ? "pm-interval-reading-outside" : undefined}
            >
              {value}
            </span>
            <span>{order}</span>
            <Icon id="chevron-right" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}
