import { spokenText } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { ImpactFeedbackStyle, impactAsync } from "expo-haptics";
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type ScrollViewProps,
  StyleSheet,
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
  openDetentOf,
  scrimOf,
  sheetDragOf,
  sheetKeyboardInsetOf,
  sheetReleaseOf,
  sheetTopOf,
} from "./detent-sheet.ts";
import { useTopInset } from "./frame";
import { landingOf } from "./gestures.ts";
import { largeTextScale } from "./layout.ts";
import { useKeyboardShown } from "./pinned-bar";
import { useShell } from "./ui";

/** Closes the sheet the way Cancel does: it leaves, then `onClose` runs. */
export interface DetentSheetHandle {
  dismiss(): void;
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

/** A scroll view that tells its DetentSheet when it is at its top. */
export function SheetScrollView({
  ref,
  ...props
}: ScrollViewProps & { ref?: Ref<ScrollViewInstance> }) {
  const sheet = useSheetScroll();
  return <ScrollView ref={ref} {...props} {...sheet} />;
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
 */
export function DetentSheet({
  ref,
  background,
  full = false,
  mayClose,
  onClose,
  children,
}: {
  ref?: Ref<DetentSheetHandle>;
  background?: string;
  /** Holds the sheet at full, as for a layer drawn inside it. */
  full?: boolean;
  mayClose?: () => boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors, fontScale, platform, reduceMotion, scheme } = useShell();
  const { height } = useWindowDimensions();
  const topInset = useTopInset();
  const tops = detentTopsOf(height, topInset);
  const opening = openDetentOf(fontScale >= largeTextScale);
  const [detent, setDetent] = useState<Detent>(opening);
  const at = useRef<Detent>(opening);
  const leaving = useRef(false);
  const [gone, setGone] = useState(false);
  const top = useSharedValue(reduceMotion ? tops[opening] : tops.closed);
  const shown = useSharedValue(reduceMotion ? 0 : 1);
  const now = useSharedValue<Detent>(opening);
  const atTop = useSharedValue(true);
  const start = useSharedValue(0);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  const keyboard = useKeyboardShown();
  const keyboardInset = useSheetKeyboardInset(platform === "ios", height);

  const finish = () => onClose();
  /** Moves the top edge to `y`; `done` runs once it is there. */
  const land = (y: number, done?: () => void) => {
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
  const go = (to: Detent | "close") => {
    if (leaving.current) return;
    if (to === "close" && (mayClose?.() ?? true)) {
      leaving.current = true;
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
  useImperativeHandle(ref, () => ({ dismiss: () => go("close") }));

  // Effects reach the latest `go` through a ref, so they run on their own
  // changes only.
  const goNow = useRef(go);
  useEffect(() => {
    goNow.current = go;
  });
  const goLatest = (to: Detent | "close") => goNow.current(to);
  // Opens from below, or fades in where it opens under Reduce Motion.
  useEffect(() => {
    goNow.current(at.current);
  }, []);
  // A focused field (the keyboard) or a layer inside the sheet holds it full.
  useEffect(() => {
    if (keyboard || full) goNow.current("full");
  }, [keyboard, full]);
  // A turned phone moves the detents; the sheet stays on its own.
  const { full: fullTop, half: halfTop } = tops;
  const placed = useRef(`${fullTop} ${halfTop}`);
  useEffect(() => {
    const here = `${fullTop} ${halfTop}`;
    if (placed.current === here || leaving.current) return;
    placed.current = here;
    top.set(at.current === "full" ? fullTop : halfTop);
  }, [fullTop, halfTop, top]);

  const pan = usePanGesture({
    enabled: !gone,
    manualActivation: true,
    onTouchesDown: (e) => {
      const touch = e.allTouches[0];
      if (!touch) return;
      fromX.set(touch.absoluteX);
      fromY.set(touch.absoluteY);
    },
    onTouchesMove: (e) => {
      const touch = e.allTouches[0];
      if (!touch) return;
      const drag = sheetDragOf({
        dx: touch.absoluteX - fromX.get(),
        dy: touch.absoluteY - fromY.get(),
        detent: now.get(),
        atTop: atTop.get(),
      });
      if (drag === "sheet") GestureStateManager.activate(e.handlerTag);
      else if (drag === "other") GestureStateManager.fail(e.handlerTag);
    },
    onActivate: () => {
      start.set(top.get());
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
  });

  const scrim = useAnimatedStyle(() => ({
    opacity: scrimOf(top.get(), tops) * shown.get(),
  }));
  const sheet = useAnimatedStyle(() => ({
    top: top.get(),
    opacity: shown.get(),
  }));
  const padded = useAnimatedStyle(() => ({
    paddingBottom: sheetKeyboardInsetOf(top.get(), tops, keyboardInset),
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
      visible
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
              sheet,
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={spokenText(
                detent === "half" ? copy.showAll : copy.showFewer,
              )}
              accessibilityState={{ expanded: detent === "full" }}
              accessibilityActions={[
                { name: "expand", label: copy.showAll },
                { name: "collapse", label: copy.showFewer },
              ]}
              onAccessibilityAction={(e) =>
                go(e.nativeEvent.actionName === "expand" ? "full" : "half")
              }
              onPress={toggle}
              hitSlop={spacing.md}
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
                {children}
              </Reanimated.View>
            </SheetScroll.Provider>
          </Reanimated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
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
