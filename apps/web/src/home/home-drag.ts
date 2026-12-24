import type { HomeLayoutContent } from "@hum/session";
import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { dropOnHome } from "./home-model.ts";

const SLOP = 4;
const EDGE = 56;
const SPEED = 0.9;
const MOVE = { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };

/** The widget in hand, and the ones the pointer has crossed, in turn. */
export interface HomeDrag {
  id: string;
  over: readonly string[];
}

/** The layout as it would be if the widget in hand were dropped now. */
export const dragHome = <C extends HomeLayoutContent>(
  content: C,
  { id, over }: HomeDrag,
): C => over.reduce((now, target) => dropOnHome(now, id, target), content);

/** Pixels to scroll in `ms` while the pointer is near an edge of what scrolls. */
export function edgeScroll(
  y: number,
  { top, bottom }: { top: number; bottom: number },
  ms: number,
): number {
  const past =
    y < top + EDGE
      ? y - (top + EDGE)
      : y > bottom - EDGE
        ? y - (bottom - EDGE)
        : 0;
  return Math.max(-1, Math.min(1, past / EDGE)) * SPEED * ms;
}

interface Hand {
  id: string;
  pointer: number;
  /** Where in the widget the pointer took it. */
  grab: { x: number; y: number };
  from: { x: number; y: number };
  x: number;
  y: number;
  moving: boolean;
  /** The widget under the pointer. It counts again once the pointer has left it. */
  under: string | null;
  over: readonly string[];
}

const widgetsIn = (root: HTMLElement | null) =>
  [...(root?.querySelectorAll<HTMLElement>("[data-home-widget]") ?? [])].map(
    (place) => ({
      id: place.dataset.homeWidget ?? "",
      place,
      frame: place.firstElementChild as HTMLElement,
    }),
  );

/**
 * Drags a widget by its handle. Its place moves through the list as the pointer
 * crosses other widgets, and `onDrop` gets the whole path. `Escape` puts it back.
 */
export function useHomeDrag(
  root: RefObject<HTMLElement | null>,
  onDrop: (drag: HomeDrag) => void,
) {
  const [drag, setDrag] = useState<HomeDrag | null>(null);
  const hand = useRef<Hand | null>(null);
  const loop = useRef(0);
  const before = useRef(new Map<string, DOMRect>());

  const keepBoxes = () => {
    before.current = new Map(
      widgetsIn(root.current).map(({ id, frame }) => [
        id,
        frame.getBoundingClientRect(),
      ]),
    );
  };
  const widgetUnder = ({ x, y }: Hand) =>
    widgetsIn(root.current).find(({ place }) => {
      const { left, right, top, bottom } = place.getBoundingClientRect();
      return x >= left && x < right && y >= top && y < bottom;
    })?.id ?? null;
  const follow = ({ id, x, y, grab }: Hand) => {
    const own = widgetsIn(root.current).find((each) => each.id === id);
    if (!own) return;
    const { left, top } = own.place.getBoundingClientRect();
    own.frame.style.transform = `translate(${x - grab.x - left}px, ${y - grab.y - top}px)`;
  };
  const step = (now: Hand) => {
    follow(now);
    const under = widgetUnder(now);
    if (under === now.under) return;
    now.under = under;
    if (!under || under === now.id) return;
    keepBoxes();
    now.over = [...now.over, under];
    setDrag({ id: now.id, over: now.over });
  };
  const run = (last: number) => {
    loop.current = requestAnimationFrame((time) => {
      const now = hand.current;
      const sheet = root.current?.closest<HTMLElement>(".home-sheet");
      if (!now) return;
      if (sheet)
        sheet.scrollTop += edgeScroll(
          now.y,
          sheet.getBoundingClientRect(),
          Math.min(50, time - last),
        );
      step(now);
      run(time);
    });
  };
  const end = (drop: boolean) => {
    const now = hand.current;
    if (!now) return;
    if (now.moving && drop) step(now);
    cancelAnimationFrame(loop.current);
    hand.current = null;
    if (!now.moving) return;
    keepBoxes();
    if (drop && now.over.length > 0) onDrop({ id: now.id, over: now.over });
    setDrag(null);
  };
  const latestEnd = useRef(end);
  latestEnd.current = end;

  // The other widgets move aside from where they were. The one in hand stays
  // under the pointer, and goes to its place once it is let go.
  useLayoutEffect(() => {
    const now = hand.current;
    const boxes = before.current;
    before.current = new Map();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const { id, place, frame } of boxes.size > 0
      ? widgetsIn(root.current)
      : []) {
      if (id === now?.id) continue;
      const inHand = frame.style.transform !== "";
      frame.style.transform = "";
      for (const animation of frame.getAnimations()) animation.cancel();
      const was = boxes.get(id);
      const box = place.getBoundingClientRect();
      const x = was ? was.left - box.left : 0;
      const y = was ? was.top - box.top : 0;
      if (still || (x === 0 && y === 0)) continue;
      const zIndex = inHand ? 1 : 0;
      frame.animate(
        [
          { transform: `translate(${x}px, ${y}px)`, zIndex },
          { transform: "translate(0, 0)", zIndex },
        ],
        MOVE,
      );
    }
    if (!now) return;
    follow(now);
    // What the move itself put under the pointer has not been crossed.
    now.under = widgetUnder(now);
  }, [drag]);

  useEffect(() => {
    if (!drag) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      latestEnd.current(false);
    };
    addEventListener("keydown", cancel, true);
    return () => removeEventListener("keydown", cancel, true);
  }, [drag]);
  useEffect(
    () => () => {
      cancelAnimationFrame(loop.current);
      hand.current = null;
    },
    [],
  );

  return {
    drag,
    /** Takes a widget by its handle. */
    take: (event: PointerEvent, id: string) => {
      const box = event.currentTarget
        .closest("[data-home-widget]")
        ?.getBoundingClientRect();
      if (!box || event.button !== 0 || !event.isPrimary) return;
      const { clientX: x, clientY: y, pointerId: pointer } = event;
      // The board keeps the pointer: the widget's own element moves in the page.
      root.current?.setPointerCapture(pointer);
      hand.current = {
        id,
        pointer,
        grab: { x: x - box.left, y: y - box.top },
        from: { x, y },
        x,
        y,
        moving: false,
        under: id,
        over: [],
      };
    },
    board: {
      onPointerMove: (event: PointerEvent) => {
        const now = hand.current;
        if (now?.pointer !== event.pointerId) return;
        now.x = event.clientX;
        now.y = event.clientY;
        if (
          now.moving ||
          Math.hypot(now.x - now.from.x, now.y - now.from.y) < SLOP
        )
          return;
        now.moving = true;
        setDrag({ id: now.id, over: [] });
        run(performance.now());
      },
      onPointerUp: (event: PointerEvent) => {
        if (hand.current?.pointer === event.pointerId) end(true);
      },
      onPointerCancel: (event: PointerEvent) => {
        if (hand.current?.pointer === event.pointerId) end(false);
      },
      // The board's own hold, not the one a handle gives up to it. After a drop
      // the hand is empty, so this ends only a drag something else interrupted.
      onLostPointerCapture: (event: PointerEvent) => {
        if (event.target !== event.currentTarget) return;
        if (hand.current?.pointer === event.pointerId) end(false);
      },
    },
  };
}
