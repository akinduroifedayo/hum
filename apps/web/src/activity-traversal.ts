import type { Stamp } from "./activity-return.ts";

// Browser Back and Forward between the entries Hum stamped (#768), behind
// the page's leave checks. By the time `popstate` fires the browser has
// already moved, so a guarded page goes back to where the reader was and
// asks. The move the reader answers is the first one held: a later press
// while the dialog is open is undone and never replaces it.
//
// The browser runs traversals (a press, or Hum's own) one at a time, in
// order. A press is relative to where the tab is when it runs; Hum's own
// traversal goes to one entry, by its place in history, wherever the tab
// is by then. So Hum never has to tell a press from its own landing: while
// its traversal is on its way a `popstate` is only noted, and when it is
// done Hum checks the tab is on that entry, going there again if a press
// moved it off.

export interface Traversal {
  /** The entry Hum shows. */
  readonly here: Stamp | null;
  /** Hum moved without a traversal (an open from Activity, a site change). */
  moved: (here: Stamp | null) => void;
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
}): Traversal {
  let here: Stamp | null = null;
  /** Where the tab is, as of the last `popstate`. */
  let at: Stamp | null = null;
  /** Where Hum's latest traversal is going, until it is done. */
  let goal: Stamp | null = null;
  let trips = 0;
  /** The move asked about, until Discard lands it or the reader stays. */
  let held: Stamp | null = null;
  /** Discard came while Hum was still going back. */
  let confirmed = false;

  const go = (to: Stamp) => {
    goal = to;
    trips += 1;
    const trip = trips;
    io.traverse(to, () => {
      // Only the latest counts: it runs after every earlier one.
      if (trip !== trips) return;
      goal = null;
      arrived(to);
    });
  };

  const replay = () => {
    if (held === null) return;
    confirmed = false;
    go(held);
  };

  const arrived = (to: Stamp) => {
    if (here === null || at === null) return;
    // A press got in after it: Hum's move isn't over until the tab is there.
    if (at.idx !== to.idx) return go(to);
    if (to.idx !== here.idx) {
      // Discard's move landed.
      const from = here;
      here = to;
      held = null;
      io.show(to, from);
    } else if (confirmed) replay();
  };

  /** A `popstate` Hum didn't cause: the reader moved to `to`. */
  const pressed = (to: Stamp) => {
    if (here === null) return;
    if (held !== null) {
      // The dialog is open: the press is undone, the held move kept.
      go(here);
      return;
    }
    if (!io.guarded()) {
      const from = here;
      here = to;
      io.show(to, from);
      return;
    }
    const move = to;
    held = move;
    io.ask(
      () => {
        if (held !== move) return;
        if (goal === null) replay();
        else confirmed = true;
      },
      () => {
        if (held !== move) return;
        held = null;
        confirmed = false;
        // Settles on where the reader stays, past any press still queued.
        if (here) go(here);
      },
    );
    // Back to where the reader was; nothing of the destination shows.
    go(here);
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
      confirmed = false;
    },
    popped(to) {
      if (here === null) return;
      at = to;
      if (goal !== null || to === null || to.idx === here.idx) return;
      pressed(to);
    },
  };
}
