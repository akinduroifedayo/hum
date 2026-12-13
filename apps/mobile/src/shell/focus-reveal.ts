import { spacing } from "@hum/tokens";
import { type ComponentRef, type RefObject, useRef } from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  TextInput,
  type View,
} from "react-native";
import { revealOffset } from "../auth/look.ts";

type Span = { top: number; bottom: number };

/** A View as its ref holds it. */
export type ViewRef = ComponentRef<typeof View>;

/** What a sheet's scroll view and the field groups in it share. */
export interface FocusReveal {
  /** The scroll view: set as its ref. */
  scroll: RefObject<ScrollViewInstance | null>;
  /** A label and its field, each drawn whole together where it fits. */
  groups: Set<RefObject<ViewRef | null>>;
  /** The scroll view's onScroll: where it is. */
  onScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void;
  /** The scroll view's onLayout: a body the keyboard shrank reveals. */
  onLayout(event: LayoutChangeEvent): void;
  /** The scroll view's onFocus, bubbled from a field in it. */
  onFocus(): void;
  /** Scrolls the focused field whole into the body. */
  reveal(): void;
}

/**
 * #824 G1: when the keyboard and the pinned bar coming into flow shrink a
 * sheet's body after a field takes focus, or the focused field grows as it is
 * typed in, UIScrollView keeps its offset and leaves the field behind the
 * bar, and Android's ScrollView brings only the field's text line on screen,
 * flush with the bar, its row cut. So the body scrolls the field whole between
 * the top of the body and the bar, with its label when they are a group and
 * fit (#930's reveal on On the spot).
 *
 * On Android, only while the keyboard is up: Back hides it and leaves the
 * field focused, and the body must stay where a person scrolls it. There a
 * field taller than the body, and large text, are left to Android's own
 * scroll, which keeps the caret line on screen; and a field that takes focus
 * with the keyboard already up reveals then, as the body doesn't resize.
 *
 * It scrolls to a place in the content (`revealOffset`), never by a
 * distance from the last offset: the content shrinking pulls the native
 * offset in within the same commit while onScroll says so only later, and an
 * animated scroll leaves the offset behind until it lands, so a distance
 * overshoots and pushes the field or its label under the header (#930).
 * `obscured` is how much of the body's bottom the docked bar covers.
 */
export function useFocusReveal({
  ios,
  large,
  reduceMotion,
  obscured,
}: {
  ios: boolean;
  large: boolean;
  reduceMotion: boolean;
  obscured: number;
}): FocusReveal {
  const scroll = useRef<ScrollViewInstance | null>(null);
  const offset = useRef(0);
  const height = useRef<number | null>(null);
  const groups = useRef(new Set<RefObject<ViewRef | null>>()).current;
  const reveal = () => {
    const input = TextInput.State.currentlyFocusedInput();
    const content = scroll.current?.getInnerViewRef();
    const shows = height.current === null ? null : height.current - obscured;
    if (!input || !content || shows === null) return;
    if (!ios && (large || !Keyboard.isVisible())) return;
    input.measureLayout(
      content,
      (_x, top, _w, h) => {
        if (!ios && h > shows) return;
        const field = { top, bottom: top + h };
        const go = (group: Span) => {
          const y = revealOffset({
            offset: offset.current,
            height: shows,
            group,
            field,
            margin: spacing.lg,
          });
          if (y !== null)
            scroll.current?.scrollTo({ y, animated: !reduceMotion });
        };
        const around = [...groups].flatMap((g) => g.current ?? []);
        if (around.length === 0) return go(field);
        // The label goes with the field only in the field's own group.
        let left = around.length;
        let group: Span = field;
        const done = () => {
          left -= 1;
          if (left === 0) go(group);
        };
        for (const wrap of around)
          wrap.measureLayout(
            content,
            (_wx, y, _ww, wh) => {
              if (field.top >= y - 0.5 && field.bottom <= y + wh + 0.5)
                group = { top: y, bottom: field.bottom };
              done();
            },
            done,
          );
      },
      // A focused field outside the body (a composer under it) stays put.
      () => {},
    );
  };
  return {
    scroll,
    groups,
    onScroll: (event) => {
      offset.current = event.nativeEvent.contentOffset.y;
    },
    onLayout: (event) => {
      height.current = event.nativeEvent.layout.height;
      reveal();
    },
    onFocus: () => {
      if (!ios) reveal();
    },
    reveal,
  };
}
