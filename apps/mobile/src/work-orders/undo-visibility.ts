import { spacing } from "@hum/tokens";
import type { RefObject } from "react";
import type { HostInstance } from "react-native";

interface Viewport {
  height: number;
  clear: number;
  offset: number;
  interaction: number;
}

export type RevealUndo = (bar: HostInstance, current: () => boolean) => void;

/** Capture the visit at Confirm. Measure the new bar in the sheet's content
 * after layout, using the latest scroll position and pinned bar clearance. */
export function prepareUndoReveal(
  scroll: RefObject<{
    getInnerViewRef(): HostInstance | null;
    scrollTo(options: { y: number; animated: boolean }): void;
  } | null>,
  view: Viewport,
  reduceMotion: boolean,
  nextFrame: (run: () => void) => void = requestAnimationFrame,
): RevealUndo {
  const { interaction } = view;
  const sheet = scroll.current;
  return (bar, current) => {
    const valid = () =>
      sheet === scroll.current && interaction === view.interaction && current();
    nextFrame(() => {
      if (!sheet || !valid()) return;
      const content = sheet.getInnerViewRef();
      if (!content) return;
      bar.measureLayout(content, (_, top, _width, height) => {
        if (!valid() || sheet.getInnerViewRef() !== content) return;
        const visible = view.height - view.clear;
        if (visible <= 0 || height <= 0) return;
        if (top >= view.offset && top + height <= view.offset + visible) return;
        const gap = Math.min(spacing.lg, Math.max(0, visible - height));
        const y = top < view.offset ? top - gap : top + height + gap - visible;
        sheet.scrollTo({ y: Math.max(0, y), animated: !reduceMotion });
      });
    });
  };
}
