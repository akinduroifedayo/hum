import type { ScrollViewInstance } from "react-native";
import { View } from "react-native";
import { useRejectionSight } from "../src/work-orders/useRejectionSight.ts";

export function RejectionProbe({
  scroll,
  top,
  seen,
  capture,
}: {
  scroll: { current: ScrollViewInstance };
  top: boolean;
  seen: () => void;
  capture: (sight: ReturnType<typeof useRejectionSight>) => void;
}) {
  const sight = useRejectionSight(
    scroll,
    top,
    "order",
    "rejection",
    false,
    seen,
    false,
  );
  capture(sight);
  return <View />;
}
