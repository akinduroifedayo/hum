import { ActionSheetIOS } from "react-native";
import { discard } from "./copy.ts";

export function showDiscardSheet(message: string, onDiscard: () => void): void {
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: discard.title,
      message,
      options: [discard.discard, discard.keep],
      destructiveButtonIndex: 0,
      cancelButtonIndex: 1,
    },
    (i) => {
      if (i === 0) onDiscard();
    },
  );
}
