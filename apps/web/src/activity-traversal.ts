import type { Stamp } from "./activity-return.ts";

// Browser Back and Forward between the entries Hum stamped (#768), behind
// the page's leave checks. By the time `popstate` fires the browser has
// already moved, and Hum can neither see a press before it lands nor cancel
// one queued. So a guarded page asks where the tab has landed and shows
// nothing of it. Discard shows the page for the entry the tab is on by then
// and never moves the tab: a traversal of Hum's can run after presses already
// queued and undo them. A press that lands after the answer is a move of its
// own. Keep editing takes the tab back to where it started.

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
  /**
   * A `popstate` landed on `to`, or on an entry this Shell didn't stamp (null).
   * An `addressed` entry names its record, so it opens even past the ceiling.
   */
  popped: (to: Stamp | null, addressed?: boolean) => void;
}

export function createTraversal(io: {
  /**
   * Traverses to `to`'s entry, wherever the tab is when the browser runs it.
   * `missed` runs if the browser never goes there.
   */
  traverse: (to: Stamp, missed: () => void) => void;
  /** Whether the page shown asks before it is left. */
  guarded: () => boolean;
  /**
   * Opens the page's leave check: `discard` goes on, `stay` cancels. Returns
   * what closes it unanswered, keeping the draft.
   */
  ask: (discard: () => void, stay: () => void) => () => void;
  /** Shows `to`'s page, leaving `from`'s. */
  show: (to: Stamp, from: Stamp) => void;
}): Traversal {
  let here: Stamp | null = null;
  /** Where the tab is, as of the last `popstate`. */
  let at: Stamp | null = null;
  /**
   * The leave check that is open. `landed` is the last entry Hum can open
   * that the tab landed on: where the tab is, unless it went on to an entry
   * that isn't Hum's, which leaves Hum's page as it was.
   */
  let asking: { close: () => void; origin: Stamp; landed: Stamp } | null = null;
  /** Keep editing's way back, until it lands: presses queued before it are passed over. */
  let homing: Stamp | null = null;
  /** The reader moved on from `here`, so landing on its entry shows it again. */
  let away = false;
  /** Entries past it are dead: Back and Forward there are the browser's own. */
  let ceiling = Number.POSITIVE_INFINITY;

  const live = (to: Stamp | null): to is Stamp =>
    to !== null && to.idx <= ceiling;

  const showAt = (to: Stamp) => {
    if (here === null) return;
    const from = here;
    here = to;
    away = false;
    io.show(to, from);
  };

  return {
    get here() {
      return here;
    },
    moved(next) {
      asking?.close();
      asking = null;
      homing = null;
      here = next;
      at = next;
      away = false;
      ceiling = Number.POSITIVE_INFINITY;
    },
    left() {
      if (here === null) return;
      asking?.close();
      asking = null;
      homing = null;
      away = true;
      ceiling = here.idx;
    },
    popped(to, addressed = false) {
      if (here === null) return;
      if (addressed && to) ceiling = Math.max(ceiling, to.idx);
      const was = at;
      at = to;
      if (asking !== null) {
        // Back on the entry the reader was on: the question is moot, the
        // draft stays. Any other landing waits for the answer.
        if (to?.idx === asking.origin.idx) {
          asking.close();
          asking = null;
        } else if (live(to)) asking.landed = to;
        return;
      }
      if (homing !== null) {
        // Keep editing's way back runs after every press queued before it.
        if (to?.idx === homing.idx) homing = null;
        return;
      }
      // Not Hum's, or a dead entry: the browser's own.
      if (!live(to)) return;
      if (to.idx === here.idx && !away) return;
      if (!io.guarded()) return showAt(to);
      const origin = live(was) ? was : here;
      const question = { origin, landed: to, close: () => {} };
      asking = question;
      question.close = io.ask(
        () => {
          if (asking !== question) return;
          asking = null;
          showAt(question.landed);
        },
        () => {
          if (asking !== question) return;
          asking = null;
          if (at?.idx === origin.idx) return;
          homing = origin;
          io.traverse(origin, () => {
            if (homing === origin) homing = null;
          });
        },
      );
    },
  };
}
