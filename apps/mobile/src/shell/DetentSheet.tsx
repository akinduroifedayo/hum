import { spokenText } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { ImpactFeedbackStyle, impactAsync } from "expo-haptics";
import {
  createContext,
  type ReactNode,
  type Ref,
  type RefObject,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type ScrollViewProps,
  StyleSheet,
  type TextInputInstance,
  type TextInputProps,
  useWindowDimensions,
  View,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  GestureStateManager,
  usePanGesture,
} from "react-native-gesture-handler";
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  followSheetKeyboardTop,
  formSheetKeyboardInset,
} from "../work-orders/close-out-draft-model.ts";
import { detentSheet as copy } from "./copy.ts";
import {
  type Detent,
  detentTopsOf,
  dragLeavesKeyboard,
  FIRST_FIELD_WAIT_MS,
  type FirstField,
  type GrabberBox,
  HALF_SHOWS_FIRST_FIELD,
  KEYBOARD_LEAVE_HOLD,
  keyboardLeaveOf,
  onGrabberOf,
  openDetentOf,
  openingDetentOf,
  scrimOf,
  sheetDragOf,
  sheetPaddingOf,
  sheetReleaseOf,
  sheetTopOf,
} from "./detent-sheet.ts";
import {
  type FocusReveal,
  RevealField,
  useFocusReveal,
  usePageRoom,
  type ViewRef,
} from "./focus-reveal.ts";
import { useTopInset } from "./frame";
import { landingOf } from "./gestures.ts";
import { largeTextScale } from "./layout.ts";
import { useKeyboardShown } from "./pinned-bar";
import { useShell } from "./ui";
import { Modal } from "./window";

/** Closes the sheet the way Cancel does: it leaves, then `onClose` runs. */
export interface DetentSheetHandle {
  /**
   * `then` opens the window the sheet makes way for. It runs after `onClose`,
   * once the sheet's own window has gone: an iPhone refuses a window over one
   * that is still leaving, and never asks again. A sheet that stays, or was
   * leaving already, never runs it.
   */
  dismiss(then?: () => void): void;
}

/** What the sheet's scroll view spreads so the sheet knows when it is at its top. */
export interface SheetScrollProps {
  scrollEnabled: boolean;
  bounces: boolean;
  overScrollMode: "never" | "auto";
  scrollEventThrottle: number;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

const SheetScroll = createContext<SheetScrollProps | null>(null);

const outsideSheet: SheetScrollProps = {
  scrollEnabled: true,
  bounces: true,
  overScrollMode: "auto",
  scrollEventThrottle: 0,
  onScroll: () => {},
};

/** Spread on the sheet's scroll view; plain scroll outside a DetentSheet. */
export function useSheetScroll(): SheetScrollProps {
  return useContext(SheetScroll) ?? outsideSheet;
}

const FieldReveal = createContext<FocusReveal | null>(null);

/**
 * The scroll view of a form, in a DetentSheet or on a page of its own. It
 * keeps the focused field whole above the keyboard's pinned bar, with its
 * label (#824 G1, `useFocusReveal`); `obscured` is the docked bar's
 * clearance, when it has one. It tells its DetentSheet when it is at its top.
 *
 * A page sets `automaticallyAdjustKeyboardInsets`: an iPhone's keyboard comes
 * up over it, and on Android it ends at the keyboard's top (#1363).
 */
export function SheetScrollView({
  ref,
  obscured,
  onScroll,
  onLayout,
  onFocus,
  onScrollBeginDrag,
  children,
  ...props
}: ScrollViewProps & {
  ref?: Ref<ScrollViewInstance>;
  obscured?: number | null;
}) {
  const sheet = useSheetScroll();
  const { platform, reduceMotion } = useShell();
  const ios = platform === "ios";
  const insets = props.automaticallyAdjustKeyboardInsets;
  const reveal = useFocusReveal({
    ios,
    reduceMotion,
    obscured: obscured ?? 0,
    start: props.contentOffset?.y ?? 0,
    room: insets === undefined || !ios ? "body" : insets ? "under" : "none",
  });
  const page = insets !== undefined && !ios;
  const own = StyleSheet.flatten(props.style)?.marginBottom;
  const room = usePageRoom(
    page,
    reveal.scroll,
    typeof own === "number" ? own : 0,
  );
  // At half the content can't scroll: the sheet shows its top (G1 States;
  // #824 G1, design ruling 7654506274), however far it was scrolled at full.
  useEffect(() => {
    if (sheet.scrollEnabled) return;
    reveal.scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }, [sheet.scrollEnabled, reduceMotion, reveal.scroll]);
  return (
    <FieldReveal.Provider value={reveal}>
      <ScrollView
        ref={(view: ScrollViewInstance | null) => {
          reveal.scroll.current = view;
          if (typeof ref === "function") ref(view);
          else if (ref) ref.current = view;
        }}
        {...props}
        {...(page
          ? { style: [props.style, { marginBottom: room.below }] }
          : null)}
        {...(sheet === outsideSheet ? null : sheet)}
        onScroll={(event) => {
          reveal.onScroll(event);
          sheet.onScroll(event);
          onScroll?.(event);
        }}
        onLayout={(event) => {
          room.measure();
          reveal.onLayout(event);
          onLayout?.(event);
        }}
        onFocus={(event) => {
          reveal.onFocus();
          onFocus?.(event);
        }}
        onScrollBeginDrag={(event) => {
          reveal.onDrag();
          onScrollBeginDrag?.(event);
        }}
      >
        <RevealField.Provider value={reveal.onField}>
          {children}
        </RevealField.Provider>
      </ScrollView>
    </FieldReveal.Provider>
  );
}

/** What a sheet's first field tells it, as it opens and as either changes. */
interface SheetOpeningProps {
  /** The sheet's top edge, an ancestor of the field, to measure from. */
  from: RefObject<ViewRef | null>;
  /** Where the first field ends below the sheet's top, and the bar's height. */
  place: (fieldBottom: number, barHeight: number) => void;
}

const SheetOpening = createContext<SheetOpeningProps | null>(null);

/**
 * #824 G1: the first field of a DetentSheet with `firstField`. The sheet
 * waits, out of sight, until this has measured where the field ends and
 * `bar` (the docked pinned bar's height, 0 with none, null until it has laid
 * out), then opens where `openingDetentOf` says. It goes on telling the sheet
 * after that: half is as tall as this field needs (`detentTopsOf`).
 */
export function SheetFirstField({
  bar,
  children,
}: {
  bar: number | null;
  children: ReactNode;
}) {
  const opening = useContext(SheetOpening);
  const reveal = useContext(FieldReveal);
  const field = useRef<ViewRef>(null);
  const [bottom, setBottom] = useState<number | null>(null);
  useEffect(() => {
    if (opening && bottom !== null && bar !== null) opening.place(bottom, bar);
  });
  const measure = (_: LayoutChangeEvent) => {
    const from = opening?.from.current;
    const scroll = reveal?.scroll.current;
    const content = scroll?.getInnerViewRef();
    if (!from || !scroll || !content) return;
    // In two steps, as Fabric's answer from the edge takes the scroll away.
    scroll.measureLayout(from, (_x, top) =>
      field.current?.measureLayout(content, (_fx, y, _w, h) =>
        setBottom(top + y + h),
      ),
    );
  };
  return (
    <View ref={field} collapsable={false} onLayout={measure}>
      {children}
    </View>
  );
}

/**
 * A field and the line under it, when that line is one to act on. While the
 * field is in use both stay in sight over the keyboard's bar. The line holds
 * its room from the start, so what comes to it later shows without a scroll.
 * Where the whole box and the line don't fit, the box grows as far as they do,
 * then scrolls, as every note does at its limit: `most` is that height.
 */
export function FieldWithLine({
  line,
  input,
  children,
}: {
  /** False while there is none: a field like any other. */
  line: boolean;
  input: RefObject<TextInputInstance | null>;
  children: (field: {
    most?: number;
    onSelectionChange?: TextInputProps["onSelectionChange"];
  }) => ReactNode;
}) {
  const ios = useShell().platform === "ios";
  const both = useRef<ViewRef>(null);
  const reveal = useContext(RevealField);
  const inUse = useRef(false);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const [most, setMost] = useState<number | null>(null);
  const tell = () => {
    if (both.current)
      reveal(both.current, inUse.current, line ? setMost : undefined);
  };
  // Android's box follows its caret as it shrinks. An iPhone's stays where it
  // was, and goes to the caret when it is told where that is.
  useEffect(() => {
    if (!ios || most === null || !caret.current) return;
    input.current?.setSelection(caret.current.start, caret.current.end);
  }, [ios, most, input]);
  return (
    <View
      ref={both}
      collapsable={false}
      // The line may come, or change its height, under a field in use.
      onLayout={() => {
        if (line && inUse.current) tell();
      }}
    >
      <RevealField.Provider
        value={(_field, on) => {
          inUse.current = on;
          if (!on) setMost(null);
          tell();
        }}
      >
        {children(
          line
            ? {
                most: most ?? undefined,
                onSelectionChange: ({ nativeEvent }) => {
                  caret.current = nativeEvent.selection;
                },
              }
            : {},
        )}
      </RevealField.Provider>
    </View>
  );
}

/**
 * #824 G1 (DESIGN.md › Phone gestures): a sheet with a half and a full
 * detent. It opens at half (full at the largest text sizes) and goes full
 * when a field is focused. The finger moves it 1:1, and only while its content
 * is at its top; a release lands on the nearest detent with the sheet spring,
 * or closes past 45% of its travel or at 500px/s. The grabber is a button
 * with expand and collapse actions. Under Reduce Motion the drag still tracks
 * 1:1 and opening, a detent change and a release are a 200ms fade. Back
 * (Android predictive back), the scrim, a drag down and `dismiss()` close it
 * like Cancel: it leaves, then `onClose` runs, unless `mayClose` says no.
 *
 * Where it opens (#824 G1 design ruling, `openingDetentOf`): `kept` (a kept
 * draft) opens it at full. With `firstField`, it waits out of sight until
 * its SheetFirstField has measured, then opens at half only when half shows
 * that field whole above the pinned action, and at full otherwise, never at
 * half first. Without either it opens as before. Half is as tall as the first
 * field needs (`detentTopsOf`); at rest there it moves as the field's need
 * does, once no finger is on it.
 */
export function DetentSheet({
  ref,
  background,
  full = false,
  kept = false,
  firstField = false,
  startInPlace = false,
  words = copy,
  mayClose,
  onClose,
  children,
}: {
  ref?: Ref<DetentSheetHandle>;
  background?: string;
  /** Holds the sheet at full, as for a layer drawn inside it. */
  full?: boolean;
  /** A kept draft fills it: it opens at full. Read as it opens. */
  kept?: boolean;
  /** It has a SheetFirstField to open around. Read as it opens. */
  firstField?: boolean;
  /** Starts at the opening detent when it is known at mount. */
  startInPlace?: boolean;
  /** What the grabber says, when the sheet has no fields to show. */
  words?: { showAll: string; showFewer: string };
  mayClose?: () => boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors, fontScale, platform, reduceMotion, scheme } = useShell();
  const { height } = useWindowDimensions();
  const topInset = useTopInset();
  const opening = openDetentOf(fontScale >= largeTextScale);
  const large = opening === "full";
  const [firstAt, setFirstAt] = useState<FirstField | null>(null);
  const topsFor = (field: FirstField | null) =>
    detentTopsOf(height, topInset, large ? null : field);
  const tops = topsFor(firstAt);
  const [first] = useState(() => ({
    detent: openingDetentOf({
      large,
      kept,
      fieldBottom: null,
      barHeight: 0,
      tops,
    }),
    // It waits for its first field only when that could make it full.
    waits: firstField && !kept && !large && HALF_SHOWS_FIRST_FIELD,
    skipOpeningSpring: startInPlace && !reduceMotion,
  }));
  const [waiting, setWaiting] = useState(first.waits);
  const [detent, setDetent] = useState<Detent>(first.detent);
  const at = useRef<Detent>(first.detent);
  const leaving = useRef(false);
  const [gone, setGone] = useState(false);
  const opens = useRef<(() => void) | undefined>(undefined);
  const [away, setAway] = useState(false);
  const top = useSharedValue(
    !first.waits && (reduceMotion || first.skipOpeningSpring)
      ? tops[first.detent]
      : tops.closed,
  );
  const shown = useSharedValue(reduceMotion ? 0 : 1);
  const now = useSharedValue<Detent>(first.detent);
  // The sheet's own top edge, an ancestor of its first field: Fabric's
  // measureLayout answers only from an ancestor (#824 G1).
  const edge = useRef<ViewRef>(null);
  const atTop = useSharedValue(true);
  const landed = useRef(tops[first.detent]);
  const touched = useSharedValue(false);
  const start = useSharedValue(0);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  // A drag that starts on the grabber always moves the sheet (#824 G1,
  // design ruling 7654506274): where its button is, and whether it began there.
  const grabberBox = useSharedValue<GrabberBox | null>(null);
  const fromGrabber = useSharedValue(false);
  // The grabber button's touch area past its frame; its drag zone too.
  const GRABBER_SLOP = spacing.md;
  const keyboard = useKeyboardShown();
  const ios = platform === "ios";
  const keyboardInset = useSheetKeyboardInset(ios, height);
  // #824 G1 (design rulings 7653433865, 7654506274): a drag that moves the
  // sheet lets the keyboard go. Until it has, the content keeps the keyboard's
  // padding (`held`), so the pinned action and the typed line stay above it.
  const insetNow = useSharedValue(keyboardInset);
  useEffect(() => {
    insetNow.set(keyboardInset);
  }, [keyboardInset, insetNow]);
  const held = useSharedValue(0);
  const hiding = useRef<{ remove(): void } | null>(null);
  const unheld = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      hiding.current?.remove();
      clearTimeout(unheld.current);
    },
    [],
  );
  const leaveKeyboard = () => {
    const leaving = keyboardLeaveOf(ios);
    hiding.current?.remove();
    clearTimeout(unheld.current);
    // A keyboard that sends no hide (gone already) holds nothing.
    unheld.current = setTimeout(() => {
      hiding.current?.remove();
      hiding.current = null;
      held.set(0);
    }, leaving.goneMs);
    hiding.current = Keyboard.addListener(leaving.event, (e) => {
      hiding.current?.remove();
      hiding.current = null;
      clearTimeout(unheld.current);
      // Android's did-hide comes once the keyboard is gone: nothing to ease.
      if (!ios) {
        held.set(0);
        return;
      }
      held.set(
        withTiming(0, {
          duration: e.duration * KEYBOARD_LEAVE_HOLD,
          easing: Easing.in(Easing.quad),
        }),
      );
    });
    Keyboard.dismiss();
  };

  // It closes some time after the press, so it asks what closing means by then.
  const closed = useRef(onClose);
  useLayoutEffect(() => {
    closed.current = onClose;
  });
  const over = () => {
    closed.current();
    opens.current?.();
  };
  // Only an iPhone says when a window has gone, and only it needs to be asked.
  const finish = () => {
    if (ios && opens.current) setAway(true);
    else over();
  };
  /** Moves the top edge to `y`; `done` runs once it is there. */
  const land = (y: number, done?: () => void) => {
    landed.current = y;
    const landing = landingOf("sheet", reduceMotion);
    if (landing.kind === "fade") {
      if (done) {
        shown.set(
          withTiming(0, { duration: landing.duration }, (finished) => {
            if (finished) scheduleOnRN(done);
          }),
        );
        return;
      }
      top.set(y);
      shown.set(0);
      shown.set(withTiming(1, { duration: landing.duration }));
      return;
    }
    top.set(
      withSpring(
        y,
        {
          duration: landing.duration,
          dampingRatio: landing.dampingRatio,
          overshootClamping: landing.overshootClamping,
        },
        (finished) => {
          if (finished && done) scheduleOnRN(done);
        },
      ),
    );
  };
  const go = (to: Detent | "close", then?: () => void) => {
    if (leaving.current) return;
    if (waiting) setWaiting(false);
    if (to === "close" && (mayClose?.() ?? true)) {
      leaving.current = true;
      opens.current = then;
      setGone(true);
      Keyboard.dismiss();
      land(tops.closed, finish);
      return;
    }
    const next = to === "close" ? at.current : to;
    if (next !== at.current) {
      void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
      at.current = next;
      now.set(next);
      setDetent(next);
      if (next === "half") Keyboard.dismiss();
    }
    land(tops[next]);
  };
  useImperativeHandle(ref, () => ({ dismiss: (then) => go("close", then) }));
  // Null: it never measured, and the sheet opens as though it had none.
  const place = (fieldBottom: number | null, barHeight: number) => {
    if (leaving.current) return;
    const field = fieldBottom === null ? null : { fieldBottom, barHeight };
    if (
      field &&
      (field.fieldBottom !== firstAt?.fieldBottom ||
        field.barHeight !== firstAt.barHeight)
    )
      setFirstAt(field);
    if (!waiting) return;
    setWaiting(false);
    const opens = topsFor(field);
    const to = openingDetentOf({
      large,
      kept,
      fieldBottom,
      barHeight,
      tops: opens,
    });
    at.current = to;
    now.set(to);
    setDetent(to);
    land(opens[to]);
  };

  // Effects reach the latest `go` through a ref, so they run on their own
  // changes only.
  const goNow = useRef(go);
  useEffect(() => {
    goNow.current = go;
  });
  const goLatest = (to: Detent | "close") => goNow.current(to);
  // Animate in unless already placed or waiting for the first field.
  useEffect(() => {
    if (!first.waits && !first.skipOpeningSpring) goNow.current(at.current);
  }, [first.waits, first.skipOpeningSpring]);
  // A first field that hasn't measured in time doesn't keep it waiting.
  const placeNow = useRef(place);
  useEffect(() => {
    placeNow.current = place;
  });
  useEffect(() => {
    if (!first.waits) return;
    const late = setTimeout(
      () => placeNow.current(null, 0),
      FIRST_FIELD_WAIT_MS,
    );
    return () => clearTimeout(late);
  }, [first.waits]);
  // A focused field (the keyboard) or a layer inside the sheet holds it full.
  useEffect(() => {
    if (keyboard || full) goNow.current("full");
  }, [keyboard, full]);
  // A turned phone moves the detents; the sheet stays on its own, at once.
  const settle = () => {
    const y = tops[at.current];
    if (landed.current === y || waiting || leaving.current) return;
    if (!touched.get()) land(y);
  };
  const settleNow = useRef(settle);
  useEffect(() => {
    settleNow.current = settle;
  });
  const settleLatest = () => settleNow.current();
  const { full: fullTop, half: halfTop } = tops;
  const screen = `${height} ${topInset}`;
  const placed = useRef(screen);
  useEffect(() => {
    if (placed.current === screen || leaving.current) return;
    placed.current = screen;
    const y = at.current === "full" ? fullTop : halfTop;
    landed.current = y;
    top.set(y);
  }, [screen, fullTop, halfTop, top]);
  useEffect(() => settleNow.current(), [halfTop]);

  const pan = usePanGesture({
    enabled: !gone,
    manualActivation: true,
    onTouchesDown: (e) => {
      touched.set(true);
      const touch = e.allTouches[0];
      if (!touch) return;
      fromX.set(touch.absoluteX);
      fromY.set(touch.absoluteY);
      fromGrabber.set(
        onGrabberOf(touch.x, touch.y, grabberBox.get(), GRABBER_SLOP),
      );
    },
    onTouchesMove: (e) => {
      const touch = e.allTouches[0];
      if (!touch) return;
      const drag = sheetDragOf({
        dx: touch.absoluteX - fromX.get(),
        dy: touch.absoluteY - fromY.get(),
        detent: now.get(),
        atTop: atTop.get(),
        grabber: fromGrabber.get(),
      });
      if (drag === "sheet") GestureStateManager.activate(e.handlerTag);
      else if (drag === "other") GestureStateManager.fail(e.handlerTag);
    },
    onActivate: () => {
      start.set(top.get());
      if (dragLeavesKeyboard(insetNow.get())) {
        held.set(insetNow.get());
        scheduleOnRN(leaveKeyboard);
      }
    },
    onUpdate: (e) => {
      top.set(sheetTopOf(start.get() + e.translationY, tops));
    },
    onDeactivate: (e) => {
      const to = e.canceled
        ? now.get()
        : sheetReleaseOf({ top: top.get(), velocityY: e.velocityY, tops });
      scheduleOnRN(goLatest, to);
    },
    onFinalize: () => {
      touched.set(false);
      scheduleOnRN(settleLatest);
    },
  });

  const scrim = useAnimatedStyle(() => ({
    opacity: scrimOf(top.get(), tops) * shown.get(),
  }));
  const sheet = useAnimatedStyle(() => ({
    top: top.get(),
    opacity: shown.get(),
  }));
  const padded = useAnimatedStyle(() => ({
    paddingBottom: sheetPaddingOf(top.get(), tops, keyboardInset, held.get()),
  }));
  const scroll: SheetScrollProps = {
    // At half a drag moves the sheet, so the content waits for full.
    scrollEnabled: detent === "full",
    bounces: false,
    overScrollMode: "never",
    scrollEventThrottle: 16,
    onScroll: (event) => atTop.set(event.nativeEvent.contentOffset.y <= 0),
  };
  const toggle = () => go(at.current === "half" ? "full" : "half");

  return (
    <Modal
      visible={!away}
      onDismiss={over}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => go("close")}
    >
      <GestureHandlerRootView style={styles.fill}>
        <Reanimated.View style={[StyleSheet.absoluteFill, scrim]}>
          <Pressable
            accessible={false}
            style={[styles.fill, { backgroundColor: shadows[scheme].scrim }]}
            onPress={() => go("close")}
          />
        </Reanimated.View>
        <GestureDetector gesture={pan}>
          <Reanimated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              // Android: the planner's WeekOptionsSheet's top corners (*Build values*, G1 Android).
              platform === "android" && styles.androidCorners,
              { backgroundColor: background ?? colors.canvas },
              // Waiting below the screen, it lays out at half's height, so its
              // first field measures where half would show it.
              waiting && { bottom: tops.half - tops.closed },
              sheet,
            ]}
          >
            <View ref={edge} collapsable={false} style={styles.fill}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={spokenText(
                  detent === "half" ? words.showAll : words.showFewer,
                )}
                accessibilityState={{ expanded: detent === "full" }}
                accessibilityActions={[
                  { name: "expand", label: words.showAll },
                  { name: "collapse", label: words.showFewer },
                ]}
                onAccessibilityAction={(e) =>
                  go(e.nativeEvent.actionName === "expand" ? "full" : "half")
                }
                onPress={toggle}
                onLayout={(e) => grabberBox.set(e.nativeEvent.layout)}
                hitSlop={GRABBER_SLOP}
                style={styles.grabberButton}
              >
                <View
                  style={[
                    styles.grabber,
                    { backgroundColor: colors.hairlineStrong },
                  ]}
                />
              </Pressable>
              <SheetScroll.Provider value={scroll}>
                <Reanimated.View style={[styles.fill, padded]}>
                  <SheetOpening.Provider value={{ from: edge, place }}>
                    {children}
                  </SheetOpening.Provider>
                </Reanimated.View>
              </SheetScroll.Provider>
              {/* The strip the grabber's hit slop names below the bar: drawn
                  over the content so a touch there is the grabber's, not the
                  content's (#824 G1, verifier note 1 on #977). Taps toggle as
                  on the button; screen readers keep the one button. */}
              <Pressable
                testID="grabber-strip"
                collapsable={false}
                accessible={false}
                importantForAccessibility="no"
                onPress={toggle}
                style={[
                  styles.grabberStrip,
                  {
                    // Right under the button: the bar and its padding.
                    top: styles.grabber.height + 2 * spacing.sm,
                    height: GRABBER_SLOP,
                    width: styles.grabber.width + 2 * GRABBER_SLOP,
                  },
                ]}
              />
            </View>
          </Reanimated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** A screen over the sheet: its body scrolls by itself, not with the sheet. */
export function OverSheet({ children }: { children: ReactNode }) {
  return <SheetScroll.Provider value={null}>{children}</SheetScroll.Provider>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: radius.sheet + spacing.sm,
    borderTopRightRadius: radius.sheet + spacing.sm,
    overflow: "hidden",
  },
  androidCorners: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  grabberButton: {
    alignSelf: "center",
    paddingVertical: spacing.sm,
  },
  grabberStrip: { position: "absolute", alignSelf: "center" },
  grabber: {
    width: 36,
    height: 5,
    borderRadius: radius.pill,
  },
});

/**
 * How far the keyboard reaches into the sheet. The sheet ends at the window's
 * bottom, so this is the keyboard's height over the window, and the sheet
 * pads its own content by it as it rises to full (G1: the pinned action sits
 * above the keyboard).
 * A KeyboardAvoidingView inside the sheet measures from the sheet's top, not
 * the screen's, and under-pads, so the sheets use this instead. Android's
 * edge-to-edge Modal window doesn't resize for the keyboard (#824).
 */
function useSheetKeyboardInset(ios: boolean, height: number): number {
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  useLayoutEffect(
    () => followSheetKeyboardTop(Keyboard, ios, setKeyboardTop),
    [ios],
  );
  return formSheetKeyboardInset(height, keyboardTop);
}
