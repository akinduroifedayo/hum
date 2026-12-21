import { useLayoutEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import { useShell } from "./ui";

export function useDisclosure(open: boolean) {
  const { motion, reduceMotion } = useShell();
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;
  useLayoutEffect(() => {
    if (reduceMotion || !open) {
      progress.setValue(open ? 1 : 0);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: motion.settle.popover.enter,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [open, reduceMotion, motion.settle.popover.enter, progress]);
  return progress;
}
