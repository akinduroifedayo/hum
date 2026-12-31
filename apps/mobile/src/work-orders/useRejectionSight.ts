import {
  type ComponentRef,
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { AppState, Keyboard, type ScrollViewInstance } from "react-native";
import { systemWindows, windowChanges } from "../shell/system-window.ts";
import type { HumText } from "../shell/ui";
import { rejectionVisible } from "./rejection-visible.ts";

// A shell cover can outlast its native window. Keep it separate from
// permission to report a look, which is also absent in a role preview.
export const RecordCovered = createContext(false);

export function useRejectionSight(
  scroll: RefObject<ScrollViewInstance | null>,
  onPage: boolean,
  order: string,
  approval: string | undefined,
  started: boolean,
  seen: ((order: string, approval: string) => void) | undefined,
  layered: boolean,
  ios: boolean,
) {
  const shellCovered = useContext(RecordCovered);
  const topPage = onPage && !shellCovered;
  const heading = useRef<ComponentRef<typeof HumText>>(null);
  const reason = useRef<ComponentRef<typeof HumText>>(null);
  const view = useRef({
    shown: layered,
    covered: false,
    clearance: null as number | null,
    firstLine: 0,
  });
  const check = useRef(() => {});
  // Android blurs the activity for the record's own Dialog. An opening
  // or uncovering allows exactly one complete measurement of this rejection.
  const pending = useRef(approval);
  const reported = useRef<string | undefined>(undefined);
  const gesture = useRef<"drag" | "released" | "fling" | null>(null);
  const revision = useRef<symbol | null>(null);
  const cancel = useCallback(() => {
    revision.current = null;
    pending.current = undefined;
    gesture.current = null;
  }, []);
  const previousTop = useRef(topPage);
  const action = useCallback(() => check.current(), []);
  const layout = useCallback(() => {
    if (ios || pending.current) action();
  }, [ios, action]);
  /** A finger on the page: nothing covers it any more. */
  const touch = useCallback(() => {
    view.current.shown = true;
    action();
  }, [action]);
  const uncover = useRef(() => {});
  useLayoutEffect(() => {
    if (
      !approval ||
      !seen ||
      !topPage ||
      started ||
      reported.current === approval
    ) {
      cancel();
      return;
    }
    if (pending.current !== approval) cancel();
    if (AppState.currentState !== "active") cancel();
    uncover.current = () => {
      if (view.current.covered || AppState.currentState !== "active") return;
      pending.current = approval;
      action();
    };
    const obscured = () =>
      view.current.covered || systemWindows.size > 0 || Keyboard.isVisible();
    const measure = () => {
      const ticket = Symbol();
      revision.current = ticket;
      if (
        reported.current === approval ||
        !view.current.shown ||
        obscured() ||
        AppState.currentState !== "active"
      )
        return;
      requestAnimationFrame(() => {
        if (ticket !== revision.current) return;
        scroll.current?.measureInWindow((_, viewportTop, width, height) => {
          if (ticket !== revision.current || !width || !height) return;
          heading.current?.measureInWindow((_, headingTop, w, h) => {
            if (ticket !== revision.current || !w || !h) return;
            reason.current?.measureInWindow((_, reasonTop, rw, rh) => {
              if (ticket !== revision.current || !rw || !rh) return;
              if (
                obscured() ||
                view.current.clearance === null ||
                view.current.firstLine <= 0
              )
                return;
              pending.current = undefined;
              if (
                rejectionVisible({
                  ...view.current,
                  viewportTop,
                  height,
                  headingTop,
                  reasonTop,
                  active: AppState.currentState === "active",
                  focused: true,
                  topPage,
                  started,
                })
              ) {
                reported.current = approval;
                seen(order, approval);
              }
            });
          });
        });
      });
    };
    const events = [
      AppState.addEventListener("change", () => {
        if (AppState.currentState !== "active") cancel();
        else if (ios) action();
      }),
      Keyboard.addListener("keyboardDidHide", layout),
    ];
    windowChanges.add(layout);
    check.current = measure;
    return () => {
      revision.current = null;
      gesture.current = null;
      check.current = () => {};
      uncover.current = () => {};
      windowChanges.delete(layout);
      for (const event of events) event.remove();
    };
  }, [
    scroll,
    topPage,
    order,
    approval,
    started,
    seen,
    action,
    cancel,
    ios,
    layout,
  ]);
  const show = useCallback(() => {
    view.current.shown = true;
    layout();
  }, [layout]);
  const cover = useCallback(
    (up: boolean) => {
      const was = view.current.covered;
      view.current.covered = up;
      if (up) cancel();
      else if (was) uncover.current();
    },
    [cancel],
  );
  useLayoutEffect(() => {
    if (!previousTop.current && topPage) uncover.current();
    else layout();
    previousTop.current = topPage;
  });
  // Android emits momentum begin immediately after end drag. A later
  // scrollTo emits its own momentum events without that pair.
  function drag() {
    gesture.current =
      approval &&
      topPage &&
      !view.current.covered &&
      AppState.currentState === "active"
        ? "drag"
        : null;
  }
  function release() {
    if (gesture.current !== "drag") return;
    gesture.current = "released";
    action();
    requestAnimationFrame(() => {
      if (gesture.current === "released") gesture.current = null;
    });
  }
  function momentum() {
    gesture.current = gesture.current === "released" ? "fling" : null;
  }
  function rested() {
    if (gesture.current === "fling") action();
    gesture.current = null;
  }
  return {
    show,
    cover,
    heading,
    reason,
    view,
    check: layout,
    action,
    touch,
    drag,
    release,
    momentum,
    rested,
  };
}
