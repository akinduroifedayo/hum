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
  const focused = useRef(true);
  useLayoutEffect(() => {
    const listeners = [
      AppState.addEventListener("blur", () => {
        focused.current = false;
        check.current();
      }),
      AppState.addEventListener("focus", () => {
        focused.current = true;
        check.current();
      }),
    ];
    return () => {
      for (const listener of listeners) listener.remove();
    };
  }, []);
  useLayoutEffect(() => {
    if (!approval || !seen || !topPage || started) return;

    let revision = 0;
    let finished = false;
    const measure = () => {
      const ticket = ++revision;
      if (
        finished ||
        !view.current.shown ||
        !focused.current ||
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
                  focused: focused.current,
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
      AppState.addEventListener("change", measure),
      Keyboard.addListener("keyboardDidHide", measure),
    ];
    windowChanges.add(measure);
    check.current = measure;
    measure();
    return () => {
      ++revision;
      check.current = () => {};
      windowChanges.delete(measure);
      for (const event of events) event.remove();
    };
  }, [scroll, topPage, order, approval, started, seen]);
  const show = useCallback(() => {
    view.current.shown = true;
    check.current();
  }, []);
  const cover = useCallback((up: boolean) => {
    view.current.covered = up;
    check.current();
  }, []);
  useLayoutEffect(() => {
    check.current();
  });
  return { show, cover, heading, reason, view, check: () => check.current() };
}
