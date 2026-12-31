import { motion, shadows } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { Press, useShell } from "./ui";

const easing = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * How a bottom sheet drawn in a transparent `Modal` comes and goes
 * (DESIGN.md › Motion): the sheet slides and the scrim behind it only fades.
 * Spread `modal` on the `Modal`, and draw `SheetScrim` and `SheetCard` in it.
 *
 * The window's own fade is all that Reduce Motion gets. It also closes a sheet
 * that goes without `leave`, because its work is done.
 */
export function useSheetMotion() {
  const { motion: moves, reduceMotion } = useShell();
  const window = useWindowDimensions();
  const card = useRef<"none" | "shown" | "leaving">("none");
  const [{ away, height, dim, reset }] = useState(() => {
    const away = new Animated.Value(1);
    return {
      away,
      height: new Animated.Value(window.height),
      dim: new Animated.Value(1),
      /** The next sheet in this window waits below the edge for its height. */
      reset: () => {
        card.current = "none";
        away.setValue(1);
      },
    };
  });
  const [left, setLeft] = useState(false);
  const { enter, exit } = moves.settle.drawer;
  const slide = (toValue: number, duration: number) =>
    Animated.timing(away, { toValue, duration, easing, useNativeDriver: true });
  return {
    modal: {
      // An iPhone would hold touches through a second, empty fade.
      animationType: left ? ("none" as const) : ("fade" as const),
    },
    dim,
    offset: reduceMotion ? 0 : Animated.multiply(away, height),
    /** A sheet that grows while it is up still clears the edge as it leaves. */
    resize: (tall: number) => height.setValue(tall),
    reset,
    /** The sheet has its height: it starts just below the screen's edge. */
    enter: (tall: number) => {
      if (reduceMotion) return;
      card.current = "shown";
      setLeft(false);
      dim.setValue(1);
      height.setValue(tall);
      away.setValue(1);
      slide(0, enter).start();
    },
    /**
     * Slides the sheet away, then calls `then`, which closes the window. With
     * no sheet of ours to slide, as in an iPhone's own form sheet, it only
     * calls `then`.
     */
    leave: (then: () => void) => {
      if (card.current === "leaving") return;
      if (card.current === "none") return then();
      card.current = "leaving";
      if (Platform.OS === "ios") setLeft(true);
      Animated.parallel([
        slide(1, exit),
        Animated.timing(dim, {
          toValue: 0,
          duration: motion.tempo.label,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        card.current = "none";
        if (finished) then();
      });
    },
  };
}

export type SheetMotion = ReturnType<typeof useSheetMotion>;

/** What dims behind a sheet. With `label`, a screen reader can press it too. */
export function SheetScrim({
  motion,
  label,
  onPress,
}: {
  motion: SheetMotion;
  label?: string;
  onPress?: () => void;
}) {
  const { scheme } = useShell();
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: shadows[scheme].scrim, opacity: motion.dim },
      ]}
    >
      {label ? (
        <Press label={label} onPress={onPress} style={styles.fill}>
          <View />
        </Press>
      ) : onPress ? (
        // Android makes any pressable a control, so `accessible` alone leaves
        // a nameless one ahead of the sheet. TalkBack leaves by Back.
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          style={styles.fill}
          onPress={onPress}
        />
      ) : null}
    </Animated.View>
  );
}

/** The sheet itself, at the bottom of whatever holds it. */
export function SheetCard({
  motion,
  style,
  below = 0,
  onAccessibilityEscape,
  children,
}: {
  motion: SheetMotion;
  /** The space kept under the sheet, which it has to clear as well. */
  below?: number;
  style?: StyleProp<ViewStyle>;
  onAccessibilityEscape?: () => void;
  children: ReactNode;
}) {
  const entered = useRef(false);
  useEffect(() => motion.reset, [motion.reset]);
  return (
    <Animated.View
      accessibilityViewIsModal
      onAccessibilityEscape={onAccessibilityEscape}
      onLayout={({ nativeEvent }) => {
        const tall = nativeEvent.layout.height + below;
        if (entered.current) return motion.resize(tall);
        entered.current = true;
        motion.enter(tall);
      }}
      style={[style, { transform: [{ translateY: motion.offset }] }]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
