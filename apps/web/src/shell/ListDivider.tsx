import { t } from "@hum/i18n/web";
import { useEffect, useRef, useState } from "react";
import { lookIsNext } from "../look.ts";

const min = 280;
const max = 480;

const standard = 340;

/** New look: the start width is the stylesheet's, read as drawn. */
const drawn = (page: Element | null) =>
  (page && Number.parseFloat(getComputedStyle(page).gridTemplateColumns)) ||
  standard;

export function ListDivider() {
  const next = lookIsNext();
  const handle = useRef<HTMLHRElement>(null);
  const [width, setWidth] = useState(standard);
  const drag = useRef<{ id: number; left: number; width: number } | null>(null);
  useEffect(() => {
    const page = handle.current?.parentElement;
    if (!next || !page) return;
    const seen = new ResizeObserver(() => setWidth(Math.round(drawn(page))));
    seen.observe(page);
    return () => seen.disconnect();
  }, [next]);
  const resize = (target: HTMLElement, value: number) => {
    const to = Math.round(Math.min(max, Math.max(min, value)));
    target.parentElement?.style.setProperty("--list-width", `${to}px`);
    setWidth(to);
  };
  const restart = (target: HTMLElement) => {
    if (!next) return resize(target, standard);
    target.parentElement?.style.removeProperty("--list-width");
    setWidth(Math.round(drawn(target.parentElement)));
  };
  return (
    <hr
      ref={handle}
      tabIndex={0}
      aria-label={t("web.sidebar.resize")}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      className="list-divider"
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const step = e.shiftKey ? 40 : 10;
        const keys: Record<string, number> = {
          ArrowRight: width + step,
          ArrowLeft: width - step,
          Home: min,
          End: max,
        };
        if (e.key === "Enter") {
          e.preventDefault();
          restart(e.currentTarget);
        } else if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          resize(e.currentTarget, keys[e.key] ?? standard);
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, left: e.clientX, width };
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (start?.id === e.pointerId)
          resize(e.currentTarget, start.width + e.clientX - start.left);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={(e) => restart(e.currentTarget)}
    />
  );
}
