import {
  animate,
  domMax,
  LazyMotion,
  m,
  type PanInfo,
  useDragControls,
  useMotionValue,
} from "motion/react";
import type { PointerEvent, ReactNode } from "react";
import { createContext, useContext, useRef, useSyncExternalStore } from "react";
import { OverlayTriggerStateContext } from "react-aria-components";
import {
  prefersReducedMotion,
  settleCurve,
  settleSeconds,
  shouldDismiss,
} from "./settle.ts";

/**
 * Drag to dismiss a bottom sheet: Motion use 1 (DESIGN.md › Component
 * sources › Motion (the library)). Only the confirmation sheet below 768px
 * and Drawer's `bottom` placement use it; the 440px side sheet and centred
 * dialogs have none.
 *
 * - The grabber and the header are the drag area; the body keeps its scroll
 *   and buttons and fields keep their presses. Mouse, pen and touch.
 * - Downward only, 1:1, no pull above rest, no glide.
 * - A release past a third of the sheet's height, or faster than 500px/s
 *   down, closes it the way Esc does: the sheet carries on down by its own
 *   height on the exit (`--duration-drawer-exit`, `--ease-drawer`), the scrim
 *   fades and focus returns to the opener. Otherwise it returns to rest on
 *   the same token and curve, and a new press picks it up on the way.
 * - Reduced motion: the drag still tracks; a dismiss is a 200ms linear fade
 *   with no slide; a return is at 0ms.
 * - No drag while busy.
 */

interface SheetDragValue {
  /** The sheet can be dragged at this width: draw the grabber. */
  enabled: boolean;
  /** Starts a drag from a press in the drag area; unset while busy. */
  grab?: (event: PointerEvent<HTMLElement>) => void;
}

const SheetDragContext = createContext<SheetDragValue>({ enabled: false });

/** The drag for the grabber and header, when the sheet around them has one. */
export const useSheetDrag = () => useContext(SheetDragContext);

// A press on one of these is its own, not the start of a drag.
const PRESSABLE =
  "button,a[href],input,select,textarea,[contenteditable=true],[role=button]";

// i18n-ignore: Tailwind classes, not words
export const sheetDragStyles = {
  // Passes the panel's column and height limit through to the dialog.
  sheet: "box-border flex max-h-full min-h-0 w-full flex-col",
  // 36 × 4, 2px radius, --border-strong, centred, 8px under the top edge.
  grabber:
    "mx-auto mt-2 block h-1 w-9 shrink-0 rounded-[2px] bg-strong touch-none",
  // The header is the rest of the drag area.
  area: "touch-none select-none",
} as const;

export function useMedia(query: string | undefined): boolean {
  return useSyncExternalStore(
    (change) => {
      if (!query) return () => {};
      const list = matchMedia(query);
      list.addEventListener("change", change);
      return () => list.removeEventListener("change", change);
    },
    () => (query ? matchMedia(query).matches : true),
    () => false,
  );
}

export interface SheetDragProps {
  /** A media query the drag needs (the confirmation sheet's width); none for always. */
  when?: string;
  isBusy?: boolean;
  children: ReactNode;
}

/**
 * Wraps a bottom sheet's dialog inside the React Aria Modal. The wrapper
 * stays at every width so the dialog never remounts; only the drag and the
 * grabber come and go with `when`.
 */
export function SheetDrag({ when, isBusy = false, children }: SheetDragProps) {
  const enabled = useMedia(when);
  const active = enabled && !isBusy;
  const state = useContext(OverlayTriggerStateContext);
  const controls = useDragControls();
  const y = useMotionValue(0);
  const ref = useRef<HTMLDivElement>(null);

  const grab = (event: PointerEvent<HTMLElement>) => {
    if ((event.target as Element).closest(PRESSABLE)) return;
    controls.start(event);
  };

  const release = (_: unknown, info: PanInfo) => {
    const sheet = ref.current;
    const height = sheet?.offsetHeight ?? 0;
    if (shouldDismiss(y.get(), height, info.velocity.y)) {
      // The React Aria Modal runs the exit (motion-sheet): from here, down by
      // its own height, or a fade. The fade is linear for this close.
      const panel = sheet?.parentElement;
      if (panel && prefersReducedMotion())
        panel.style.transitionTimingFunction = "linear";
      state?.close();
      return;
    }
    animate(y, 0, {
      duration: prefersReducedMotion()
        ? 0
        : settleSeconds("--duration-drawer-exit"),
      ease: settleCurve("--ease-drawer"),
    });
  };

  return (
    <LazyMotion features={domMax} strict>
      <SheetDragContext.Provider
        value={{ enabled, grab: active ? grab : undefined }}
      >
        <m.div
          ref={ref}
          data-sheet-drag={enabled ? "" : undefined}
          className={sheetDragStyles.sheet}
          drag={active ? "y" : false}
          dragListener={false}
          dragControls={controls}
          dragConstraints={{ top: 0 }}
          dragElastic={{ top: 0, bottom: 1 }}
          dragMomentum={false}
          onDragEnd={release}
          style={{ y }}
        >
          {children}
        </m.div>
      </SheetDragContext.Provider>
    </LazyMotion>
  );
}
