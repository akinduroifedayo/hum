import { ActionSheetIOS } from "react-native";
import { revokeConfirm } from "./model.ts";

export function askRevoke(name: string, onRevoke: () => void): void {
  const words = revokeConfirm(name);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: words.title,
      message: words.body,
      options: [words.revoke, words.keep],
      destructiveButtonIndex: 0,
      cancelButtonIndex: 1,
    },
    (i) => {
      if (i === 0) onRevoke();
    },
  );
}
