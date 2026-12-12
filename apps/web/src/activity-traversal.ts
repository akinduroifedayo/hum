import type { Stamp } from "./activity-return.ts";

// Browser Back and Forward between the entries Hum stamped (#768), behind
// the page's leave checks. By the time `popstate` fires the browser has
// already moved, so a guarded page goes back to where the reader was and
// asks. The move the reader answers is the first one held: a later press
// while the dialog is open is undone and never replaces it.
//
// The browser runs traversals (a press, or Hum's own) one at a time, in
// order, and Hum can neither see a press before it lands nor cancel one
// queued. So the view isn't driven by landings. Everything goes through one
// settle point: while a move is held, or a traversal of Hum's is on its way,
// a landing is only noted. Hum takes the tab to the entry it should rest on
// (where the reader was, or the move confirmed with Discard), and the view
// changes once, when the tab has gone quiet there.

export interface Traversal {
  /** The entry Hum shows. */
  readonly here: Stamp | null;
  /** Hum moved without a traversal (an open from Activity, a site change). */
  moved: (here: Stamp | null) => void;
  /**
   * The reader opened a record or page of their own: `here` no longer shows,
   * and the entries after it open nothing again.
   */
  left: () => void;
  /** A `popstate` landed on `to`, or on an entry this Shell didn't stamp (null). */
  popped: (to: Stamp | null) => void;
}

export function createTraversal(io: {
  /**
   * Traverses to `to`'s entry, wherever the tab is when the browser runs it,
   * and calls `done` once the tab has been there and every `popstate` up to
   * then has fired. A press already queued that lands there does it instead.
   */
  traverse: (to: Stamp, done: () => void) => void;
  /** Whether the page shown asks before it is left. */
  guarded: () => boolean;
  /** Runs the page's leave check: `discard` goes on, `stay` cancels. */
  ask: (discard: () => void, stay: () => void) => void;
  /** Shows `to`'s page, leaving `from`'s. */
  show: (to: Stamp, from: Stamp) => void;
  /** Calls `then` once the browser has gone quiet: no `popstate` for a while. */
  wait: (then: () => void) => void;
}): Traversal {
  let here: Stamp | null = null;
  /** Where the tab is, as of the last `popstate`. */
  let at: Stamp | null = null;
  /** Where Hum's latest traversal is going, until it is done. */
  let goal: Stamp | null = null;
  let trips = 0;
  /** The move asked about, until it shows or the reader stays. */
  let held: Stamp | null = null;
  /** The entry the reader was on when that move landed, until the tab is back. */
  let origin: Stamp | null = null;
  /** The reader chose Discard: the tab rests on `held`, not `here`. */
  let discarded = false;
  /** Bumped by every `popstate`: a rest that sees it changed is off. */
  let landings = 0;
  /** The reader moved on from `here`, so landing on its entry shows it again. */
  let away = false;
  /** Entries past it are dead: Back and Forward there are the browser's own. */
  let ceiling = Number.POSITIVE_INFINITY;

  const go = (to: Stamp) => {
    goal = to;
    trips += 1;
    const trip = trips;
    io.traverse(to, () => {
      // Only the latest counts: it runs after every earlier one.
      if (trip !== trips) return;
      goal = null;
      settle();
    });
  };

  /**
   * The one place the view changes. With nothing of Hum's on its way, take
   * the tab to the entry it should rest on; once it has gone quiet there,
   * show Discard's move.
   */
  const settle = () => {
    if (here === null || at === null || goal !== null) return;
    const target = held !== null && discarded ? held : (origin ?? here);
    if (at.idx !== target.idx) return go(target);
    if (held === null) origin = null;
    if (held === null || !discarded) return;
    const mine = landings;
    io.wait(() => {
      if (mine !== landings || held !== target || goal !== null) return;
      if (here === null) return;
      const from = here;
      here = target;
      held = null;
      origin = null;
      discarded = false;
      away = false;
      io.show(target, from);
    });
  };

  return {
    get here() {
      return here;
    },
    moved(next) {
      here = next;
      at = next;
      goal = null;
      trips += 1;
      held = null;
      origin = null;
      discarded = false;
      landings += 1;
      away = false;
      ceiling = Number.POSITIVE_INFINITY;
    },
    left() {
      if (here === null) return;
      away = true;
      ceiling = here.idx;
    },
    popped(to) {
      if (here === null) return;
      const was = at;
      at = to;
      landings += 1;
      // A move is held or Hum's traversal is on its way: only noted.
      if (held !== null || goal !== null) return settle();
      // Not Hum's, or a dead entry: the browser's own.
      if (to === null || to.idx > ceiling) return;
      if (to.idx === here.idx && !away) return;
      if (!io.guarded()) {
        const from = here;
        here = to;
        away = false;
        io.show(to, from);
        return;
      }
      const move = to;
      held = move;
      origin = was ?? here;
      io.ask(
        () => {
          if (held !== move) return;
          discarded = true;
          settle();
        },
        () => {
          if (held !== move) return;
          held = null;
          // Settles on where the reader stays, past any press still queued.
          settle();
        },
      );
      // Back to where the reader was; nothing of the destination shows.
      settle();
    },
  };
}
