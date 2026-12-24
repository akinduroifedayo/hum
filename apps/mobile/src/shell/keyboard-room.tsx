import { type ReactNode, useLayoutEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import {
  followKeyboardTop,
  formSheetKeyboardInset,
} from "../work-orders/close-out-draft-model";
import { probe } from "./keyboard-probe";
import { useShell } from "./ui";

/**
 * What a sheet holds, kept above the keyboard. It ends at the window's bottom,
 * as an iPhone sheet does, so on iPhone it makes room for what the keyboard
 * covers of the window. React Native's KeyboardAvoidingView measures from the
 * sheet's own top and falls short by the sheet's offset (#390); Android's
 * dialogs fill the window, so there it is right.
 */
export function KeyboardRoom({
  enabled = true,
  style = styles.fill,
  children,
}: {
  /** Off where something else already makes the room. */
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { platform } = useShell();
  const ios = platform === "ios";
  const inset = useKeyboardInset(ios && enabled);
  if (ios)
    return <View style={[style, { paddingBottom: inset }]}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="padding" enabled={enabled} style={style}>
      {children}
    </KeyboardAvoidingView>
  );
}

function useKeyboardInset(follows: boolean): number {
  const { height } = useWindowDimensions();
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!follows) return;
    return followKeyboardTop(Keyboard, (top, event) => {
      // KeyboardAvoidingView's animation, so the bar rides with the keyboard.
      if (event?.duration && probe.mode !== "noanim") {
        const duration = Math.max(event.duration, 10);
        LayoutAnimation.configureNext({
          duration,
          update: { duration, type: LayoutAnimation.Types[event.easing] },
        });
      }
      setKeyboardTop(top);
    });
  }, [follows]);
  return follows ? formSheetKeyboardInset(height, keyboardTop) : 0;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
