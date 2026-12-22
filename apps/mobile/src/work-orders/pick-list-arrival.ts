import { spacing } from "@hum/tokens";
import { type RefObject, useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  type ScrollViewInstance,
} from "react-native";

export interface PickListTarget {
  /** The Pick list's heading. */
  ref: RefObject<HostInstance | null>;
  onLayout: () => void;
}

/**
 * Shows a job's Pick list once per opening, when `asked`. It waits for the
 * list to load, then keeps it in place for 2 s while the sections above it
 * settle. `stop`, or leaving the page, ends it for good, so it never moves a
 * page the person is using. `follow` is for each change of content size.
 */
export function usePickListArrival(
  asked: boolean,
  onPage: boolean,
  scroll: RefObject<ScrollViewInstance | null>,
): { target: PickListTarget; follow: () => void; stop: () => void } {
  const heading = useRef<HostInstance>(null);
  const visit = useRef<{ done: boolean; landedAt: number | null }>({
    done: !asked,
    landedAt: null,
  });
  const stop = () => {
    visit.current.done = true;
  };
  useEffect(() => {
    if (!onPage) visit.current.done = true;
  }, [onPage]);
  const follow = () => {
    const now = visit.current;
    const node = heading.current;
    const content = scroll.current?.getInnerViewRef();
    if (now.done || !node || !content) return;
    if (now.landedAt !== null && Date.now() - now.landedAt > 2000) {
      now.done = true;
      return;
    }
    node.measureLayout(content, (_x, top) => {
      scroll.current?.scrollTo({
        y: Math.max(0, top - spacing.lg),
        animated: false,
      });
      if (now.landedAt !== null) return;
      now.landedAt = Date.now();
      AccessibilityInfo.sendAccessibilityEvent(node, "focus");
    });
  };
  return { target: { ref: heading, onLayout: follow }, follow, stop };
}
