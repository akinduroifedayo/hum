import type { Ref } from "react";
import { View } from "react-native";
import { DetentSheet, type DetentSheetHandle } from "../src/shell/DetentSheet";

/** A sheet and its handle, to leave it for another window. */
export function LeavingSheet({
  sheet,
  mayClose,
  closing,
}: {
  sheet: Ref<DetentSheetHandle>;
  mayClose?: () => boolean;
  /** What closing means, read as it is drawn. */
  closing: { current: () => void };
}) {
  return (
    <DetentSheet ref={sheet} mayClose={mayClose} onClose={closing.current}>
      <View />
    </DetentSheet>
  );
}
