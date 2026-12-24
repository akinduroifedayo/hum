import { spacing } from "@hum/tokens";
import {
  type ComponentRef,
  createContext,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  TextInput,
  type View,
} from "react-native";
import { focusedLine, revealOffset } from "../auth/look.ts";
import { moved, probe, say } from "./keyboard-probe.ts";

type Span = { top: number; bottom: number };

/** A View as its ref holds it. */
export type ViewRef = ComponentRef<typeof View>;

/**
 * Tells the page which field to keep in view, by the view that holds its
 * label, its box and its error: `on` as it takes focus and as it grows,
 * off as focus leaves it.
 */
export const RevealField = createContext<(field: ViewRef, on: boolean) => void>(
  (_field, on) => say("a field on a page where nothing asks", { on }),
);

/** What a form's scroll view and the fields in it share. */
export interface FocusReveal {
  /** The scroll view: set as its ref. */
  scroll: RefObject<ScrollViewInstance | null>;
  /** What `RevealField` gives the fields in the scroll view. */
  onField(field: ViewRef, on: boolean): void;
  /** The scroll view's onScroll: where it is. */
  onScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void;
  /** The scroll view's onLayout: a body the keyboard shrank reveals. */
  onLayout(event: LayoutChangeEvent): void;
  /** The scroll view's onFocus, bubbled from a field in it. */
  onFocus(): void;
}

/**
 * #824 G1: when the keyboard and the pinned bar coming into flow shrink a
 * form's body after a field takes focus, or the focused field grows as it is
 * typed in, UIScrollView keeps its offset and leaves the field behind the
 * bar, and Android's ScrollView brings only the field's text line on screen,
 * flush with the bar, its row cut. So the body scrolls the field whole between
 * the top of the body and the bar, with its label where both fit (#930's
 * reveal on On the spot).
 *
 * A field that takes focus with the keyboard already up reveals then, as the
 * body doesn't resize; an iPhone by itself brings only one-line fields into
 * view. On Android it reveals only while the keyboard is up: Back hides it and
 * leaves the field focused, and the body must stay where a person scrolls it.
 * There a field taller than the body is left to Android's own scroll, which
 * keeps the caret line on screen.
 *
 * It scrolls to a place in the content (`revealOffset`), never by a
 * distance from the last offset: the content shrinking pulls the native
 * offset in within the same commit while onScroll says so only later, and an
 * animated scroll leaves the offset behind until it lands, so a distance
 * overshoots and pushes the field or its label under the header (#930). For
 * the same reason the last offset counts only as far as the content reaches
 * now, and an iPhone is told the place also when it should be there already:
 * where it is, nothing moves.
 *
 * `obscured` is how much of the body's bottom the docked bar covers, and
 * `start` how far down the body opens.
 */
export function useFocusReveal({
  ios,
  reduceMotion,
  obscured,
  start,
  insets,
}: {
  insets: boolean;
  ios: boolean;
  reduceMotion: boolean;
  obscured: number;
  start: number;
}): FocusReveal {
  const scroll = useRef<ScrollViewInstance | null>(null);
  const offset = useRef(start);
  const height = useRef<number | null>(null);
  const holder = useRef<ViewRef | null>(null);
  const covered = useRef(0);
  const reveal = (why: string) => {
    // As it is today, nothing asks on a page iOS keeps clear by itself.
    if (insets && probe.mode !== "again")
      return say("a field in use, and nothing asks on this page", { why });
    const input = TextInput.State.currentlyFocusedInput();
    const view = scroll.current;
    const content = view?.getInnerViewRef();
    const shows = height.current === null
        ? null
        : height.current - Math.max(obscured, covered.current);
    if (!input || !view || !content || shows === null) return;
    if (!ios && !Keyboard.isVisible()) return;
    const go = (field: Span, group: Span) =>
      content.measure((_x, _y, _w, tall) => {
        const end = Math.max(
          tall - (height.current ?? 0) + covered.current,
          0,
        );
        const at = Math.min(offset.current, end);
        const y = revealOffset({
          offset: at,
          height: shows,
          group,
          field,
          margin: spacing.lg,
        });
        say("ask", {
          why,
          to: Math.round((y ?? at) * 10) / 10,
          stands: Math.round(offset.current * 10) / 10,
          shows: Math.round(shows * 10) / 10,
          content: Math.round(tall * 10) / 10,
          covered: Math.round(covered.current * 10) / 10,
          field: [Math.round(field.top), Math.round(field.bottom)],
          group: [Math.round(group.top), Math.round(group.bottom)],
        });
        if (y !== null || ios)
          view.scrollTo({ y: y ?? at, animated: !reduceMotion });
      });
    input.measureLayout(
      content,
      (_x, y, _w, h) => {
        // The box's line is drawn around what is typed in.
        const field = { top: y - focusedLine, bottom: y + h + focusedLine };
        if (!ios && field.bottom - field.top > shows) return;
        const alone = () => go(field, field);
        if (!holder.current) return alone();
        holder.current.measureLayout(
          content,
          (_hx, top, _hw, tall) => {
            const bottom = top + tall;
            if (top > y + 1 || bottom < y + h - 1) return alone();
            // Too tall together: the label and the box, without the help.
            go(field, { top, bottom: tall > shows ? field.bottom : bottom });
          },
          alone,
        );
      },
      // A focused field outside the body (a composer under it) stays put.
      () => {},
    );
  };
  const again = useRef(reveal);
  again.current = reveal;
  useEffect(() => {
    const up = Keyboard.addListener("keyboardDidShow", (e) => {
      if (probe.mode !== "again") return;
      if (!insets) return again.current("the keyboard is up");
      scroll.current?.measureInWindow((_x, y, _w, h) => {
        covered.current = Math.max(y + h - e.endCoordinates.screenY, 0);
        again.current("the keyboard is up");
      });
    });
    const down = Keyboard.addListener("keyboardWillHide", () => {
      covered.current = 0;
    });
    return () => {
      up.remove();
      down.remove();
    };
  }, [insets]);
  return {
    scroll,
    onField: (field, on) => {
      const known = holder.current === field;
      if (on) holder.current = field;
      else if (known) holder.current = null;
      // One already in use that says so again has grown.
      if (on && (known || Keyboard.isVisible()))
        reveal(known ? "the field grew" : "a field, keyboard up");
    },
    onScroll: (event) => {
      offset.current = event.nativeEvent.contentOffset.y;
      moved(insets ? "page" : "form", event);
    },
    onLayout: (event) => {
      height.current = event.nativeEvent.layout.height;
      say("the body is laid out", { shows: height.current });
      reveal("the body is laid out");
    },
    onFocus: () => {
      say("a field takes focus", { keyboard: Keyboard.isVisible() });
      if (Keyboard.isVisible()) reveal("focus, keyboard up");
    },
  };
}
