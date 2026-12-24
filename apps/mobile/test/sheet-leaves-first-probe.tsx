import type { Ref } from "react";
import { View } from "react-native";
import { DetentSheet, type DetentSheetHandle } from "../src/shell/DetentSheet";

/** A sheet and its handle, to leave it for another window. */
export function LeavingSheet({
  sheet,
  mayClose,
  onClose,
}: {
  sheet: Ref<DetentSheetHandle>;
  mayClose?: () => boolean;
  onClose: () => void;
}) {
  return (
    <DetentSheet ref={sheet} mayClose={mayClose} onClose={onClose}>
      <View />
    </DetentSheet>
  );
}
