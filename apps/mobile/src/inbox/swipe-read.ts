import { spacing } from "@hum/tokens";

// #824 G2, DESIGN.md › Phone gestures: swipe left on an unread notification
// row to mark it read. The functions a gesture calls on the UI thread start
// with the "worklet" directive.

/** The drag locks sideways past this, when more than twice as wide as tall. */
export const SWIPE_LOCK = spacing.md;

/** A release past this share of the row's width marks it read. */
export const SWIPE_COMMIT = 0.6;

/**
 * The system back gesture's edge: a swipe that starts this close to either
 * side of the screen never moves the row, on both platforms (*Build values*).
 */
export const BACK_EDGE = spacing["2xl"];

/** Whether a touch at `x` on a `screen` wide window starts in the back edge. */
export function inBackEdge(x: number, screen: number): boolean {
  "worklet";
  return x < BACK_EDGE || x > screen - BACK_EDGE;
}

/**
 * What a drag `dx` across and `dy` down from the touch means so far: a
 * swipe left (`sideways`), not one (`other`: a scroll or a swipe right), or
 * too short to say (`wait`).
 */
export type SwipeIntent = "wait" | "sideways" | "other";

export function swipeIntentOf(dx: number, dy: number): SwipeIntent {
  "worklet";
  const across = Math.abs(dx);
  if (across > 2 * Math.abs(dy) && across > SWIPE_LOCK)
    return dx < 0 ? "sideways" : "other";
  return Math.max(across, Math.abs(dy)) > SWIPE_LOCK ? "other" : "wait";
}

/**
 * Whether a touch that moved `dx` across and `dy` down has gone sideways,
 * either way: it is then no press on the row, which must not open under it.
 */
export function movedSideways(dx: number, dy: number): boolean {
  return swipeIntentOf(-Math.abs(dx), dy) === "sideways";
}

/** How far the row sits from rest: left only, never past its own width. */
export function swipeOffsetOf(translationX: number, width: number): number {
  "worklet";
  return Math.min(0, Math.max(-width, translationX));
}

/** A release marks the row read past 60% of its width; shorter, it returns. */
export function swipeReleaseOf({
  dx,
  width,
  canceled,
}: {
  dx: number;
  width: number;
  canceled: boolean;
}): "read" | "back" {
  "worklet";
  return !canceled && width > 0 && -dx >= SWIPE_COMMIT * width
    ? "read"
    : "back";
}

/**
 * Read marks held for `Undo`. Hum has no unread, so a swiped row is read on
 * the phone at once and Hum is told when the Undo window ends; `Undo` within
 * it tells Hum nothing. One Undo shows at a time: a new swipe sends the one
 * before. `flush` sends every held mark (the feed goes away).
 */
export interface ReadUndo {
  held(): ReadonlySet<string>;
  mark(id: string): void;
  undo(id: string): void;
  flush(): void;
}

/** What the feed's rows need: the held marks and how to mark one with Undo. */
export interface SwipeRead {
  held: ReadonlySet<string>;
  mark: (id: string) => void;
}

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function readUndo({
  markRead,
  windowMs,
  onChange,
  timers = realTimers,
}: {
  markRead: (ids: readonly string[]) => void;
  windowMs: number;
  onChange: () => void;
  timers?: Timers;
}): ReadUndo {
  const waiting = new Map<string, unknown>();
  let held: ReadonlySet<string> = new Set();
  const changed = () => {
    held = new Set(waiting.keys());
    onChange();
  };
  const send = (ids: readonly string[]) => {
    for (const id of ids) {
      timers.clear(waiting.get(id));
      waiting.delete(id);
    }
    if (ids.length > 0) markRead(ids);
  };
  return {
    held: () => held,
    mark(id) {
      if (waiting.has(id)) return;
      send([...waiting.keys()]);
      waiting.set(
        id,
        timers.set(() => {
          send([id]);
          changed();
        }, windowMs),
      );
      changed();
    },
    undo(id) {
      if (!waiting.has(id)) return;
      timers.clear(waiting.get(id));
      waiting.delete(id);
      changed();
    },
    flush() {
      if (waiting.size === 0) return;
      send([...waiting.keys()]);
      changed();
    },
  };
}
