import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Popover as AriaPopover } from "react-aria-components";
import { type ChartEndBox, chartEndTip, TIP_HEIGHT } from "./chart-end-tip.ts";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import {
  dialogAround,
  MenuList,
  MenuReturnContext,
  MenuSection,
  popMotion,
  themeAround,
} from "./menu.tsx";
import { ACTION_MENU_WIDTH, MENU_POPOVER_SURFACE } from "./menu-styles.ts";

/**
 * ChartEnds: the two ends of a stretch of days on a chart (DESIGN.md › Work
 * report, day by day). Hum's own part; BoardUI has none.
 *
 * - Each end is a slider with a 2px line the chart's height and a 20 × 28 grip.
 *   Its press area is 44 wide and full height, from its line outward, so the
 *   two never meet and never cover a mark between them.
 * - A press that moves 4px or more drags; a shorter one opens the end's menu,
 *   as Enter and Space do. One pointer at a time: a second is ignored. Escape,
 *   or a pointer the browser takes away, calls `onCancel`.
 * - The page owns the values: it turns pixels into days, keeps the limits and
 *   says what each key does.
 */

export type ChartEndSide = "start" | "end";

export interface ChartEnd {
  /** The slider's name: `Start`. */
  name: string;
  /** Where its line is, in pixels from the chart's left edge. */
  x: number;
  value: number;
  min: number;
  max: number;
  /** The value in words: `Mon 30 Nov`. */
  valueText: string;
  /** Beside the grip while it is dragged: where it will land. */
  tip: string;
  menuTitle: string;
  /** The menu's rows, as MenuItem. */
  menu: ReactNode;
}

export interface ChartEndsProps {
  /** The chart's width, and how far down the lines go. */
  width: number;
  height: number;
  start: ChartEnd;
  end: ChartEnd;
  isDisabled?: boolean;
  /** What the words beside a grip keep off when they can. */
  clearOf?: readonly ChartEndBox[];
  /** Where words dropped under the grips must end: before the scale, say. */
  under?: number;
  /** Where those words are; null once the drag is over. */
  onTip?: (box: ChartEndBox | null) => void;
  /** The line's new place under the pointer. */
  onDrag: (side: ChartEndSide, x: number) => void;
  onDrop: (side: ChartEndSide) => void;
  /** Put the value back to what it was before the drag. */
  onCancel: (side: ChartEndSide) => void;
  /** Returns whether the key did something. */
  onKey: (side: ChartEndSide, event: KeyboardEvent) => boolean;
}

const AREA = 44;
const GRIP = 20;
/** A shorter move is a press. */
const SLOP = 4;

// i18n-ignore: Tailwind classes, not words
const styles = {
  area: [
    "group/end absolute top-0 z-1 m-0 box-border flex w-11 cursor-ew-resize touch-pan-y p-0",
    // The ring is on the grip alone, so this beats the page's own focus outline.
    "outline-none! select-none aria-disabled:cursor-default",
  ].join(" "),
  line: "pointer-events-none absolute top-0 h-full w-0.5 bg-text-primary group-focus-visible/end:bg-link group-data-dragging/end:bg-link group-data-open/end:bg-link",
  grip: [
    "box-border flex h-7 w-5 shrink-0 items-center justify-center gap-[3px] border-2 border-solid border-text-primary bg-sheet text-text-primary",
    "group-focus-visible/end:ui-focus-ring group-focus-visible/end:border-link group-focus-visible/end:text-link",
    "group-data-open/end:ui-focus-ring group-data-open/end:border-link group-data-open/end:text-link",
    "group-data-dragging/end:border-link group-data-dragging/end:bg-signal-focus-bg group-data-dragging/end:text-link",
  ].join(" "),
  notch: "h-2.5 w-0.5 bg-current",
  tip: "pointer-events-none absolute z-2 flex h-6.5 items-center rounded-sm bg-text-primary px-2 font-sans text-meta font-semibold whitespace-nowrap text-sheet tabular-nums",
} as const;

export function ChartEnds({ start, end, ...props }: ChartEndsProps) {
  // Which pointer holds an end, whichever end that is.
  const held = useRef<number | null>(null);
  return (
    <>
      <End side="start" held={held} other={end.x} {...start} {...props} />
      <End side="end" held={held} other={start.x} {...end} {...props} />
    </>
  );
}

function End({
  side,
  held,
  other,
  name,
  x,
  value,
  min,
  max,
  valueText,
  tip,
  menuTitle,
  menu,
  width,
  height,
  isDisabled = false,
  clearOf,
  under,
  onTip,
  onDrag,
  onDrop,
  onCancel,
  onKey,
}: ChartEnd &
  Omit<ChartEndsProps, "start" | "end"> & {
    side: ChartEndSide;
    held: RefObject<number | null>;
    /** Where the other end's line is. */
    other: number;
  }) {
  const area = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLSpanElement>(null);
  const [isDragging, setDragging] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const direction = useDirection();
  /** Where the press began, how far that was from the line, and whether it moved. */
  const press = useRef<{ id: number; from: number; lead: number } | null>(null);
  /** The click that ends a drag, or a drag that was called off, isn't a press. */
  const spent = useRef(false);

  const letGo = () => {
    const pointer = press.current;
    press.current = null;
    held.current = null;
    setDragging(false);
    if (pointer && area.current?.hasPointerCapture(pointer.id))
      area.current.releasePointerCapture(pointer.id);
  };
  const callOff = () => {
    if (!press.current) return;
    const moved = isDragging;
    letGo();
    if (moved) onCancel(side);
  };
  const latest = useRef(callOff);
  latest.current = callOff;
  useEffect(() => {
    if (!isDragging) return;
    const callOffOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", callOffOnEscape, true);
    return () => window.removeEventListener("keydown", callOffOnEscape, true);
  }, [isDragging]);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (isDisabled || held.current !== null || event.button !== 0) return;
    held.current = event.pointerId;
    press.current = {
      id: event.pointerId,
      from: event.clientX,
      lead: x - event.clientX,
    };
    spent.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const on = press.current;
    if (on?.id !== event.pointerId) return;
    if (!isDragging) {
      if (Math.abs(event.clientX - on.from) < SLOP) return;
      setDragging(true);
      setOpen(false);
      spent.current = true;
    }
    onDrag(side, event.clientX + on.lead);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (press.current?.id !== event.pointerId) return;
    const moved = isDragging;
    letGo();
    if (moved) onDrop(side);
  };
  const lost = (event: PointerEvent<HTMLDivElement>) => {
    if (press.current?.id === event.pointerId) callOff();
  };

  const isStart = side === "start";
  const words = useRef<HTMLSpanElement>(null);
  const [wordsWide, setWordsWide] = useState(0);
  useLayoutEffect(() => {
    setWordsWide(words.current?.offsetWidth ?? 0);
  }, [isDragging, tip]);
  const tipAt = chartEndTip({
    side,
    start: isStart ? x : other,
    end: isStart ? other : x,
    width,
    words: wordsWide,
    clearOf,
    under,
  });
  const tell = useRef(onTip);
  tell.current = onTip;
  const { left, top } = tipAt;
  useLayoutEffect(() => {
    if (!isDragging) return;
    tell.current?.({
      left,
      top,
      right: left + wordsWide,
      bottom: top + TIP_HEIGHT,
    });
  }, [isDragging, left, top, wordsWide]);
  useLayoutEffect(() => {
    if (!isDragging) return;
    return () => tell.current?.(null);
  }, [isDragging]);
  return (
    <>
      <div
        ref={area}
        role="slider"
        tabIndex={isDisabled ? -1 : 0}
        aria-label={name}
        aria-orientation="horizontal"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        aria-disabled={isDisabled || undefined}
        aria-haspopup="menu"
        data-open={isOpen || undefined}
        data-end={side}
        data-dragging={isDragging || undefined}
        className={cx(styles.area, isStart ? "justify-end" : "justify-start")}
        style={{ left: isStart ? x - AREA : x, height }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={lost}
        onLostPointerCapture={lost}
        onClick={() => {
          if (!isDisabled && !spent.current) setOpen(true);
          spent.current = false;
        }}
        onKeyDown={(event) => {
          if (isDisabled || isDragging) return;
          if (event.key === "Enter" || event.key === " ") setOpen(true);
          else if (!onKey(side, event)) return;
          event.preventDefault();
        }}
      >
        <span
          className={cx(styles.line, isStart ? "-right-px" : "-left-px")}
          aria-hidden="true"
        />
        <span
          ref={grip}
          className={cx(styles.grip, isStart ? "rounded-s-md" : "rounded-e-md")}
          aria-hidden="true"
        >
          <span className={styles.notch} />
          <span className={styles.notch} />
        </span>
      </div>
      {isDragging ? (
        <span
          className={styles.tip}
          ref={words}
          style={tipAt}
          aria-hidden="true"
        >
          {tip}
        </span>
      ) : null}
      <AriaPopover
        triggerRef={grip}
        isOpen={isOpen}
        onOpenChange={setOpen}
        dir={direction}
        // i18n-ignore: React Aria placement, not words
        placement={isStart ? "bottom start" : "bottom end"}
        offset={4}
        crossOffset={isStart ? GRIP : -GRIP}
        containerPadding={8}
        UNSTABLE_portalContainer={
          isOpen ? dialogAround(area.current) : undefined
        }
        data-theme={isOpen ? themeAround(area.current) : undefined}
        className={() =>
          cx(
            MENU_POPOVER_SURFACE,
            ACTION_MENU_WIDTH,
            popMotion(),
            "w-58 min-w-0",
            // Clear of the line. An offset this far would be held at its edge.
            isStart && "ml-2",
          )
        }
      >
        <MenuReturnContext.Provider value={() => area.current}>
          <MenuList
            aria-label={menuTitle}
            autoFocus="first"
            onClose={() => setOpen(false)}
          >
            <MenuSection
              title={<span className="font-semibold">{menuTitle}</span>}
            >
              {menu}
            </MenuSection>
          </MenuList>
        </MenuReturnContext.Provider>
      </AriaPopover>
    </>
  );
}
