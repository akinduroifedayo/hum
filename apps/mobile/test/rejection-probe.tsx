import type { ScrollViewInstance } from "react-native";
import { View } from "react-native";
import { useRejectionSight } from "../src/work-orders/useRejectionSight.ts";

export function RejectionProbe({
  scroll,
  top,
  approval,
  ios,
  layered,
  seen,
  capture,
}: {
  scroll: { current: ScrollViewInstance };
  top: boolean;
  approval: string | undefined;
  ios: boolean;
  layered: boolean;
  seen: ((order: string, approval: string) => void) | undefined;
  capture: (sight: ReturnType<typeof useRejectionSight>) => void;
}) {
  const sight = useRejectionSight(
    scroll,
    top,
    "order",
    approval,
    false,
    seen,
    layered,
    ios,
  );
  capture(sight);
  return <View />;
}
