import { t } from "@hum/i18n/web";
import { useRef, useState } from "react";
import { lookIsNext } from "../look.ts";

const min = 280;
const max = 480;

/** The width a list starts at, the same one its stylesheet draws. */
const startWidth = () => {
  if (!lookIsNext()) return 340;
  if (innerWidth >= 1440) return 376;
  return innerWidth >= 1280 ? 340 : 300;
};

export function ListDivider() {
  const [width, setWidth] = useState(startWidth);
  const drag = useRef<{ id: number; left: number; width: number } | null>(null);
  const resize = (handle: HTMLElement, value: number) => {
    const next = Math.round(Math.min(max, Math.max(min, value)));
    handle.parentElement?.style.setProperty("--list-width", `${next}px`);
    setWidth(next);
  };
  return (
    <hr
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
          Enter: startWidth(),
        };
        if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          resize(e.currentTarget, keys[e.key] ?? startWidth());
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
      onDoubleClick={(e) => resize(e.currentTarget, startWidth())}
    />
  );
}
