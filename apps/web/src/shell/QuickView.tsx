import { t } from "@hum/i18n/web";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { markMotion } from "@/menu.tsx";
import { Icon } from "./Icon.tsx";
import { quickViewPlace } from "./quick-view-place.ts";

export function QuickView({
  label,
  tabIndex,
  onFocus,
  trigger,
  children,
}: {
  label: string;
  tabIndex?: number;
  onFocus?: () => void;
  trigger: ReactNode;
  children: (close: () => HTMLButtonElement | null) => ReactNode;
}) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    panel.current?.hidePopover();
    anchor.current?.focus({ preventScroll: true });
    return anchor.current;
  };
  useEffect(() => {
    const element = panel.current;
    if (!element || !open) return;
    element.scrollTop = 0;
    if (document.activeElement === anchor.current)
      element
        .querySelector<HTMLElement>("input, .quick-panel-title button")
        ?.focus({ preventScroll: true });
    const dismiss = (event: Event) => {
      if (
        event.type === "resize" ||
        (event.target instanceof Node && !element.contains(event.target))
      )
        element.hidePopover();
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        ref={anchor}
        tabIndex={tabIndex}
        onFocus={onFocus}
        className="quick-trigger"
        popoverTarget={id}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-describedby={`${id}-name`}
      >
        {trigger}
      </button>
      <div
        popover="auto"
        id={id}
        role="dialog"
        aria-labelledby={`${id}-name`}
        ref={panel}
        className="quick-panel"
        onBeforeToggle={(event) => {
          const show = event.newState === "open";
          setOpen(show);
          if (!show || !anchor.current) return;
          markMotion(event.currentTarget);
          Object.assign(
            event.currentTarget.style,
            quickViewPlace(anchor.current.getBoundingClientRect(), {
              width: window.innerWidth,
              height: window.innerHeight,
            }),
          );
        }}
      >
        <div className="quick-panel-title">
          <strong id={`${id}-name`}>{label}</strong>
          <button
            type="button"
            aria-label={t("web.planner.close")}
            onClick={close}
          >
            <Icon id="close" size={16} />
          </button>
        </div>
        {open && children(close)}
      </div>
    </>
  );
}
