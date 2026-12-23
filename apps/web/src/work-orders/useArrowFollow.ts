import { useCallback, useEffect, useReducer, useRef } from "react";
import { unsavedDraft } from "../unsaved-draft.ts";
import type { DetailState } from "../work-orders-model.ts";
import {
  FOLLOW_WAIT_MS,
  focusesRecord,
  follow,
  followStart,
  mayAct,
  steps,
} from "./arrow-follow.ts";

const unsaved = () => unsavedDraft() !== null;

/** Runs the arrow-follow rules (arrow-follow.ts) against the page's own state. */
export function useArrowFollow({
  selected,
  details,
  loadDetail,
  onShow,
}: {
  selected: string | null;
  details: Readonly<Record<string, DetailState>>;
  loadDetail: (id: string) => Promise<void>;
  onShow: (id: string) => void;
}) {
  const [state, send] = useReducer(follow, selected, followStart);
  const { held, wanted, reading } = state;
  const ahead = useRef<string | null>(null);

  useEffect(() => send({ type: "shown", id: selected }), [selected]);

  useEffect(() => {
    if (!held) return;
    const release = () => send({ type: "release", unsaved: unsaved() });
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") release();
    };
    document.addEventListener("keyup", onKeyUp);
    // A key let go in another window never reports here.
    window.addEventListener("blur", release);
    return () => {
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, [held]);

  const settling = selected !== null && details[selected]?.kind === "loading";
  const stepping = steps(state) && !settling;
  useEffect(() => {
    if (stepping) send({ type: "step", unsaved: unsaved() });
  }, [stepping]);
  useEffect(() => {
    if (reading === null) return;
    ahead.current = reading;
    const pause = new Promise((done) => setTimeout(done, FOLLOW_WAIT_MS));
    void Promise.all([loadDetail(reading), pause]).then(() =>
      send({ type: "rested", id: reading }),
    );
  }, [reading, loadDetail]);

  const known = wanted === null ? undefined : details[wanted];
  const ready = known !== undefined && known.kind !== "loading";
  useEffect(() => {
    if (wanted === null) return;
    const settle = () => {
      send({ type: "settled", id: wanted });
      onShow(wanted);
    };
    if (ready) {
      settle();
      return;
    }
    // While the key is down the old record waits, however long the read takes.
    if (held) return;
    const timer = setTimeout(settle, FOLLOW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [wanted, ready, held, onShow]);

  /** True once for the order this already asked for, so it isn't fetched twice. */
  const loadedAhead = useCallback((id: string) => {
    if (ahead.current !== id) return false;
    ahead.current = null;
    return true;
  }, []);

  return {
    /** Where Tab lands in the list: the row the person last moved to. */
    row: state.ring ?? wanted ?? selected,
    waiting: !mayAct(state),
    asking: state.asking !== null,
    entering: focusesRecord(state) && state.shown === selected,
    loadedAhead,
    arrow: (id: string) => send({ type: "arrow", id }),
    enter: (id: string) => send({ type: "enter", id, unsaved: unsaved() }),
    open: (id: string) => send({ type: "open", id, unsaved: unsaved() }),
    entered: () => send({ type: "entered" }),
    leave: () => send({ type: "leave" }),
    stay: () => send({ type: "stay" }),
  };
}

export type ArrowFollow = ReturnType<typeof useArrowFollow>;
