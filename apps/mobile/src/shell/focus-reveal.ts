import { spacing } from "@hum/tokens";
import {
  type ComponentRef,
  createContext,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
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
import { formSheetKeyboardInset } from "../work-orders/close-out-draft-model.ts";

type Span = { top: number; bottom: number };
type FocusedInput = NonNullable<
  ReturnType<typeof TextInput.State.currentlyFocusedInput>
>;

/** A View as its ref holds it. */
export type ViewRef = ComponentRef<typeof View>;

/**
 * Tells the page which field to keep in view, by the view that holds its
 * label, its box and its error: `on` as it takes focus and as it grows,
 * off as focus leaves it. With `fit`, that view ends in a line that stays in
 * sight before the label does, where both don't fit (`FieldWithLine`).
 */
export const RevealField = createContext<
  (field: ViewRef, on: boolean, fit?: FitBox) => void
>(() => {});

/**
 * Told how tall the box in use may be for it and the line under it to show
 * whole over the keyboard's bar; null while the keyboard is down.
 */
export type FitBox = (most: number | null) => void;

/**
 * Where a scroll view makes room for the keyboard: its `body` shrinks, as in a
 * sheet, and on Android's pages (`usePageRoom`); an iPhone's page keeps its
 * height and gains the room `under` its content
 * (`automaticallyAdjustKeyboardInsets`); or `none`, and nothing asks.
 */
export type RevealRoom = "body" | "under" | "none";

/** What a form's scroll view and the fields in it share. */
export interface FocusReveal {
  /** The scroll view: set as its ref. */
  scroll: RefObject<ScrollViewInstance | null>;
  /** What `RevealField` gives the fields in the scroll view. */
  onField(field: ViewRef, on: boolean, fit?: FitBox): void;
  /** The scroll view's onScroll: where it is. */
  onScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void;
  /** The scroll view's onLayout: a body that shrank reveals, unless dragged. */
  onLayout(event: LayoutChangeEvent): void;
  /** The scroll view's onFocus, bubbled from a field in it. */
  onFocus(): void;
  /** The scroll view's onScrollBeginDrag: from here a person places it. */
  onDrag(): void;
}

/** How long an iPhone's page still moves after its animation should be over. */
const settleMs = 32;

/** The window (React Native's Modal) a view is drawn in, null for the app's. */
function windowOf(view: ViewRef) {
  let up = view.parentElement;
  while (up && up.tagName !== "RN:ModalHostView") up = up.parentElement;
  return up ?? null;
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
 * An iPhone is asked once more when the keyboard and the body are at rest
 * (#1363). onLayout tells of a height the native scroll view reaches only as
 * its animation ends, and until then it goes no further than its old height
 * lets it: in a short sheet, nowhere. `keyboardDidShow` is still too early.
 * A person who drags the page has placed it: it stays there, also when a bar
 * then comes or grows, until a field takes focus or the one in use grows.
 *
 * On a page that takes its `room` under the content, an iPhone first brings
 * the typed line over the keyboard by itself, so this asks only once the
 * keyboard is up.
 *
 * `obscured` is how much of the body's bottom the docked bar covers, and
 * `start` how far down the body opens.
 */
export function useFocusReveal({
  ios,
  reduceMotion,
  obscured,
  start,
  room,
}: {
  ios: boolean;
  reduceMotion: boolean;
  obscured: number;
  start: number;
  room: RevealRoom;
}): FocusReveal {
  const scroll = useRef<ScrollViewInstance | null>(null);
  const offset = useRef(start);
  const height = useRef<number | null>(null);
  const holder = useRef<ViewRef | null>(null);
  const fit = useRef<FitBox | undefined>(undefined);
  const keyboard = useRef({ up: false, takes: 0 });
  const laidOutAt = useRef(0);
  const dragged = useRef(false);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Without `moves` it only fits the box: a person has placed the page. */
  const reveal = (moves = true) => {
    if (!moves && !fit.current) return;
    const input = TextInput.State.currentlyFocusedInput();
    const view = scroll.current;
    const content = view?.getInnerViewRef();
    if (!input || !view || !content || height.current === null) return;
    if (room === "none") return;
    if ((!ios || room === "under") && !Keyboard.isVisible())
      return fit.current?.(null);
    if (!ios)
      return show(input, view, content, height.current - obscured, 0, moves);
    // Fabric measures a field in a window over the page as though it were in
    // the page.
    if (windowOf(input) !== windowOf(content)) return;
    const body = height.current;
    view.measureInWindow((_x, top, _w, tall) => {
      const covered = keyboard.current.up
        ? formSheetKeyboardInset(
            top + tall,
            Keyboard.metrics()?.screenY ?? null,
          )
        : 0;
      show(
        input,
        view,
        content,
        body - Math.max(obscured, covered),
        room === "under" ? covered : 0,
        moves,
      );
    });
  };
  /** `shows` is the part of the body in sight, `under` the room past its end. */
  const show = (
    input: FocusedInput,
    view: ScrollViewInstance,
    content: ViewRef,
    shows: number,
    under: number,
    moves: boolean,
  ) => {
    const go = (field: Span, group: Span) => {
      if (!moves) return;
      content.measure((_x, _y, _w, tall) => {
        const end = Math.max(tall - (height.current ?? 0) + under, 0);
        const at = Math.min(offset.current, end);
        const y = revealOffset({
          offset: at,
          height: shows,
          group,
          field,
          margin: spacing.lg,
        });
        if (y !== null || ios)
          view.scrollTo({ y: y ?? at, animated: !reduceMotion });
      });
    };
    input.measureLayout(
      content,
      (_x, y, _w, h) => {
        // The box's line is drawn around what is typed in.
        const field = { top: y - focusedLine, bottom: y + h + focusedLine };
        const tooTall = !ios && field.bottom - field.top > shows;
        if (tooTall && !fit.current) return;
        const alone = () => {
          if (!tooTall) go(field, field);
        };
        if (!holder.current) return alone();
        holder.current.measureLayout(
          content,
          (_hx, top, _hw, tall) => {
            const bottom = top + tall;
            if (top > y + 1 || bottom < y + h - 1) return alone();
            if (fit.current) {
              // What the line leaves of the body is the box's. One that is
              // taller scrolls inside from there, and says so as it shrinks.
              fit.current(Math.floor(shows - (bottom - y - h) - focusedLine));
              if (tooTall) return;
              // The label gives way first: as much of it as fits, or none.
              if (tall > shows) {
                const top = Math.min(bottom - shows, field.top);
                return go({ top, bottom }, { top, bottom });
              }
            }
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
  const revealNow = useRef(reveal);
  useEffect(() => {
    revealNow.current = reveal;
  });
  const askAtRest = () => {
    clearTimeout(rest.current);
    if (!keyboard.current.up || dragged.current) return;
    const moves = laidOutAt.current + keyboard.current.takes - Date.now();
    rest.current = setTimeout(
      () => revealNow.current(),
      Math.max(moves, 0) + settleMs,
    );
  };
  const askAtRestNow = useRef(askAtRest);
  const asksAtRest = ios && room !== "none";
  useLayoutEffect(() => {
    if (!asksAtRest) return;
    keyboard.current = { up: Keyboard.isVisible(), takes: 0 };
    const events = [
      Keyboard.addListener("keyboardWillShow", (event) => {
        keyboard.current = { up: true, takes: event.duration };
      }),
      Keyboard.addListener("keyboardDidShow", () => askAtRestNow.current()),
      Keyboard.addListener("keyboardWillHide", () => {
        keyboard.current.up = false;
        clearTimeout(rest.current);
      }),
    ];
    return () => {
      for (const event of events) event.remove();
      clearTimeout(rest.current);
    };
  }, [asksAtRest]);
  return {
    scroll,
    onField: (field, on, fits) => {
      const known = holder.current === field;
      if (on) {
        holder.current = field;
        fit.current = fits;
      } else if (known) {
        holder.current = null;
        fit.current = undefined;
      }
      // One already in use that says so again has grown.
      if (on && (known || Keyboard.isVisible())) reveal();
    },
    onScroll: (event) => {
      offset.current = event.nativeEvent.contentOffset.y;
    },
    onLayout: (event) => {
      height.current = event.nativeEvent.layout.height;
      laidOutAt.current = Date.now();
      reveal(!ios || !dragged.current);
      askAtRest();
    },
    onFocus: () => {
      dragged.current = false;
      if (Keyboard.isVisible()) reveal();
    },
    onDrag: () => {
      dragged.current = true;
      clearTimeout(rest.current);
    },
  };
}

/**
 * An Android page's scroll view, ended at the keyboard's top. The app draws to
 * the screen's edges, so its window keeps its height with the keyboard up, and
 * the page would go on under it (#1363). The answer is the space below the
 * scroll view, `own` with no keyboard; `measure` is for its onLayout.
 */
export function usePageRoom(
  follows: boolean,
  scroll: RefObject<ScrollViewInstance | null>,
  own: number,
): { below: number; measure: () => void } {
  const [covered, setCovered] = useState<number | null>(null);
  const below = Math.max(covered ?? own, own);
  const laidOut = useRef(below);
  useLayoutEffect(() => {
    laidOut.current = below;
  }, [below]);
  const measure = () => {
    const top = Keyboard.metrics()?.screenY;
    const input = TextInput.State.currentlyFocusedInput();
    const content = scroll.current?.getInnerViewRef();
    if (!follows || top === undefined || !input || !content) return;
    // A window over the page makes its own room.
    if (windowOf(input) !== windowOf(content)) return;
    scroll.current?.measureInWindow((_x, y, _w, height) =>
      setCovered(formSheetKeyboardInset(y + height + laidOut.current, top)),
    );
  };
  const measureNow = useRef(measure);
  useEffect(() => {
    measureNow.current = measure;
  });
  useEffect(() => {
    if (!follows) return;
    const events = [
      Keyboard.addListener("keyboardDidShow", () => measureNow.current()),
      Keyboard.addListener("keyboardDidHide", () => setCovered(null)),
    ];
    return () => {
      for (const event of events) event.remove();
    };
  }, [follows]);
  return { below, measure };
}
