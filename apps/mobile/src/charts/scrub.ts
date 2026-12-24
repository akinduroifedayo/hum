import { spacing } from "@hum/tokens";
import {
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { inset } from "./plot.ts";

/** A sideways drag or a tap picks the reading or the column under the finger. */
export function useScrub(
  count: number,
  width: number,
  columns: boolean,
  onPick: (at: number) => void,
) {
  const last = useSharedValue(-1);
  const scrub = (x: number) => {
    "worklet";
    const under = columns
      ? Math.floor((x / Math.max(width, 1)) * count)
      : Math.round(
          ((x - inset) / Math.max(width - 2 * inset, 1)) * (count - 1),
        );
    const at = Math.min(count - 1, Math.max(0, under));
    if (at !== last.get()) {
      last.set(at);
      scheduleOnRN(onPick, at);
    }
  };
  const pan = usePanGesture({
    activeOffsetX: [-spacing.sm, spacing.sm],
    failOffsetY: [-spacing.sm, spacing.sm],
    maxPointers: 1,
    onActivate: (e) => {
      last.set(-1);
      scrub(e.x);
    },
    onUpdate: (e) => scrub(e.x),
  });
  const tap = useTapGesture({
    // A finger that travels further scrolls the page and leaves the pick alone.
    maxDistance: spacing.sm,
    onActivate: (e) => {
      last.set(-1);
      scrub(e.x);
    },
  });
  return useCompetingGestures(pan, tap);
}
