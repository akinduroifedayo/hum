import {
  type ComponentRef,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { AppState, Keyboard, type ScrollViewInstance } from "react-native";
import { systemWindows, windowChanges } from "../shell/system-window.ts";
import type { HumText } from "../shell/ui";
import { rejectionVisible } from "./rejection-visible.ts";

export function useRejectionSight(
  scroll: RefObject<ScrollViewInstance | null>,
  topPage: boolean,
  order: string,
  approval: string | undefined,
  started: boolean,
  seen: ((order: string, approval: string) => void) | undefined,
  layered: boolean,
  ios: boolean,
) {
  const heading = useRef<ComponentRef<typeof HumText>>(null);
  const reason = useRef<ComponentRef<typeof HumText>>(null);
  const view = useRef({
    shown: layered,
    covered: false,
    clearance: null as number | null,
    firstLine: 0,
  });
  const check = useRef(() => {});
  // Android blurs the activity for the record's own Dialog. Only an
  // opening with this exact rejection, a gesture or uncovering the page
  // authorizes one measurement. Never carry a gesture into a later read.
  const opening = useRef(approval);
  const previousTop = useRef(topPage);
  const action = useCallback(() => check.current(), []);
  const automatic = useCallback(() => {
    if (ios) action();
  }, [ios, action]);
  useLayoutEffect(() => {
    if (!approval || !seen || !topPage || started) return;

    let revision = 0;
    let finished = false;
    const measure = () => {
      const ticket = ++revision;
      if (
        finished ||
        !view.current.shown ||
        view.current.covered ||
        AppState.currentState !== "active"
      )
        return;
      requestAnimationFrame(() => {
        if (ticket !== revision) return;
        scroll.current?.measureInWindow((_, viewportTop, width, height) => {
          if (ticket !== revision || !width) return;
          heading.current?.measureInWindow((_, headingTop, w, h) => {
            if (ticket !== revision || !w || !h) return;
            reason.current?.measureInWindow((_, reasonTop, rw, rh) => {
              if (ticket !== revision || !rw || !rh) return;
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
                  covered:
                    view.current.covered ||
                    systemWindows.size > 0 ||
                    Keyboard.isVisible(),
                })
              ) {
                finished = true;
                seen(order, approval);
              }
            });
          });
        });
      });
    };
    const events = [
      AppState.addEventListener("change", () => {
        ++revision;
        automatic();
      }),
      Keyboard.addListener("keyboardDidHide", automatic),
    ];
    windowChanges.add(automatic);
    check.current = measure;
    return () => {
      ++revision;
      check.current = () => {};
      windowChanges.delete(automatic);
      for (const event of events) event.remove();
    };
  }, [scroll, topPage, order, approval, started, seen, automatic]);
  const show = useCallback(() => {
    view.current.shown = true;
    if (ios || (approval && opening.current === approval)) action();
    opening.current = undefined;
  }, [ios, approval, action]);
  const cover = useCallback(
    (up: boolean) => {
      const was = view.current.covered;
      view.current.covered = up;
      if (was && !up) action();
    },
    [action],
  );
  useLayoutEffect(() => {
    if (layered && opening.current) show();
    else if (!previousTop.current && topPage) action();
    else automatic();
    previousTop.current = topPage;
  });
  return { show, cover, heading, reason, view, check: automatic, action };
}
