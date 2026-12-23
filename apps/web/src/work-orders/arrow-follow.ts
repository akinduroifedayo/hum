/**
 * Up and Down move a focus ring through the list and the record follows it,
 * also while the key is held. `shown` is the record on screen and the filled
 * row: only `settled` moves it, so an action always runs on the job the person
 * can read.
 */
export interface Follow {
  shown: string | null;
  /** The row the arrows are on, while it isn't the record on screen. */
  ring: string | null;
  held: boolean;
  /** The order asked for. The old record stays up, unable to act, until it is ready. */
  wanted: string | null;
  /** The order last asked for, until its read has answered and the pause between steps is over. */
  reading: string | null;
  /** Put focus in the record once `wanted` is on screen. */
  enter: boolean;
  /** The order to open if the person agrees to lose what they typed. */
  asking: { id: string; enter: boolean } | null;
}

export type FollowEvent =
  | { type: "arrow"; id: string }
  | { type: "step"; unsaved: boolean }
  | { type: "release"; unsaved: boolean }
  | { type: "enter"; id: string; unsaved: boolean }
  | { type: "open"; id: string; unsaved: boolean }
  | { type: "leave" }
  | { type: "stay" }
  | { type: "settled"; id: string }
  | { type: "rested"; id: string }
  | { type: "shown"; id: string | null }
  | { type: "entered" };

export const followStart = (shown: string | null): Follow => ({
  shown,
  ring: null,
  held: false,
  wanted: null,
  reading: null,
  enter: false,
  asking: null,
});

const want = (state: Follow, id: string, enter: boolean): Follow => ({
  ...state,
  ring: null,
  held: false,
  asking: null,
  ...(id === state.shown ? { wanted: null } : { wanted: id, reading: id }),
  enter,
});

const ask = (state: Follow, id: string, enter: boolean): Follow => ({
  ...state,
  held: false,
  wanted: null,
  enter: false,
  asking: { id, enter },
});

/** The record is ready to take the ring's row while the key is down: one read at a time. */
export const steps = (state: Follow): boolean =>
  state.held &&
  state.ring !== null &&
  state.wanted === null &&
  state.reading === null;

export function follow(state: Follow, event: FollowEvent): Follow {
  switch (event.type) {
    case "arrow":
      return event.id === state.shown
        ? { ...state, ring: null, held: true, wanted: null, enter: false }
        : { ...state, ring: event.id, held: true, enter: false };
    case "step":
      return steps(state) && !event.unsaved
        ? { ...state, wanted: state.ring, reading: state.ring }
        : state;
    case "release":
      if (!state.held) return state;
      if (state.ring === null || event.unsaved)
        return { ...state, held: false };
      return state.ring === state.wanted
        ? { ...state, ring: null, held: false }
        : want(state, state.ring, false);
    case "enter":
    case "open": {
      const enter = event.type === "enter";
      return event.unsaved && event.id !== state.shown
        ? ask(state, event.id, enter)
        : want(state, event.id, enter);
    }
    case "leave":
      return state.asking
        ? want(state, state.asking.id, state.asking.enter)
        : state;
    case "stay":
      return { ...state, asking: null };
    case "settled":
      return state.wanted === event.id
        ? {
            ...state,
            shown: event.id,
            wanted: null,
            ring: state.ring === event.id ? null : state.ring,
          }
        : state;
    case "rested":
      return state.reading === event.id ? { ...state, reading: null } : state;
    case "shown":
      return event.id === state.shown ? state : followStart(event.id);
    case "entered":
      return state.enter ? { ...state, enter: false } : state;
  }
}

/** The old record can't act while another one is on its way. */
export const mayAct = (state: Follow): boolean => state.wanted === null;

/** Focus goes into the record only once the asked-for one is on screen. */
export const focusesRecord = (state: Follow): boolean =>
  state.enter && state.wanted === null;

/**
 * How long the old record stays up before the new one's skeleton, and the
 * least time between two records while a key is held.
 */
export const FOLLOW_WAIT_MS = 150;
