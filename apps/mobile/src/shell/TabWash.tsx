import { nativeWash } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useShell } from "./ui";
import { washSvgStops } from "./wash.ts";

/**
 * The page wash behind a main tab's root: brand violet fading out from the
 * top of the screen. Drawn first, so the screen's own surfaces sit over it.
 */
export function TabWash() {
  const { scheme } = useShell();
  const wash = nativeWash(scheme);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.wash, { height: wash.height }]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="tab-wash" x1="0" y1="0" x2="0" y2="1">
            {washSvgStops(wash).map((s) => (
              <Stop
                key={s.offset}
                offset={s.offset}
                stopColor={wash.color}
                stopOpacity={s.opacity}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#tab-wash)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wash: { position: "absolute", top: 0, left: 0, right: 0 },
});
