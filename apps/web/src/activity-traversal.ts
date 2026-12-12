import type { Stamp } from "./activity-return.ts";

// Browser Back and Forward between the entries Hum stamped (#768), behind
// the page's leave checks. By the time `popstate` fires the browser has
// already moved, so a guarded page steps back to where the reader was and
// asks. The move the reader answers is the first one held: a later press
// while the dialog is open is stepped back and never replaces it.
//
// The browser runs traversals (a press, or Hum's `history.go`) one at a
// time, in order, each relative to where the tab is when it runs. Hum keeps
// at most one step of its own on its way: a `popstate` that moved by that
// step's distance is taken as it landing, and only then, from where the tab
// really is, does Hum step again. Discard's replay waits the same way.

export interface Traversal {
  /** The entry Hum shows. */
  readonly here: Stamp | null;
  /** Hum moved without a traversal (an open from Activity, a site change). */
  moved: (here: Stamp | null) => void;
  /** A `popstate` landed on `to`, or on an entry this Shell didn't stamp (null). */
  popped: (to: Stamp | null) => void;
}

export function createTraversal(io: {
  go: (delta: number) => void;
  /** Whether the page shown asks before it is left. */
  guarded: () => boolean;
  /** Runs the page's leave check: `discard` goes on, `stay` cancels. */
  ask: (discard: () => void, stay: () => void) => void;
  /** Shows `to`'s page, leaving `from`'s. */
  show: (to: Stamp, from: Stamp) => void;
}): Traversal {
  let here: Stamp | null = null;
  /** Where the tab is, as of the last `popstate`. */
  let at: number | null = null;
  /** Hum's own step on its way, by its distance. */
  let stepping: number | null = null;
  /** The move asked about, until Discard lands it or the reader stays. */
  let held: Stamp | null = null;
  /** Discard came while Hum was still stepping back. */
  let confirmed = false;
  /** Where Discard's replay is going. */
  let passing: Stamp | null = null;

  const step = (delta: number) => {
    stepping = delta;
    io.go(delta);
  };
  const replay = () => {
    if (held === null || here === null || at === null) return;
    confirmed = false;
    passing = held;
    step(held.idx - at);
  };

  return {
    get here() {
      return here;
    },
    moved(next) {
      here = next;
      at = next?.idx ?? null;
      stepping = null;
      held = null;
      confirmed = false;
      passing = null;
    },
    popped(to) {
      if (to === null || here === null || at === null) return;
      const ours = stepping !== null && to.idx - at === stepping;
      if (ours) stepping = null;
      at = to.idx;
      if (passing !== null) {
        if (at === passing.idx) {
          const from = here;
          here = to;
          passing = null;
          held = null;
          io.show(to, from);
        } else if (stepping === null) step(passing.idx - at);
        return;
      }
      if (at === here.idx) {
        if (stepping === null && confirmed) replay();
        return;
      }
      if (!ours && held === null) {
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
            if (stepping === null && at === here?.idx) replay();
            else confirmed = true;
          },
          () => {
            if (held !== move) return;
            held = null;
            confirmed = false;
          },
        );
      }
      // Back to where the reader was; nothing of the destination shows.
      if (stepping === null) step(here.idx - at);
    },
  };
}
