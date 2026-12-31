import {
  type HumColors,
  type MotionSettings,
  motionFor,
  type Scheme,
  themeForScheme,
} from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";

/** Follows the system Reduce Motion setting (iOS Reduce Motion, Android Remove animations). */
export function useReduceMotion(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (live) setEnabled(value);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setEnabled,
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return enabled;
}

export interface HumAppearance {
  scheme: Scheme;
  colors: HumColors;
  reduceMotion: boolean;
  motion: MotionSettings;
}

/** Light or OLED dark from the system appearance, plus Reduce Motion. */
export function useHumAppearance(): HumAppearance {
  const system = useColorScheme();
  const reduceMotion = useReduceMotion();
  return useMemo(
    () => ({
      scheme: system === "dark" ? "dark" : "light",
      colors: themeForScheme(system),
      reduceMotion,
      motion: motionFor(reduceMotion),
    }),
    [system, reduceMotion],
  );
}
