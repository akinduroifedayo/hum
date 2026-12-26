import { Alert } from "react-native";
import { revokeConfirm } from "./model.ts";

/**
 * Android asks with the Material 3 dialog `Alert` draws (#660): Keep key
 * dismisses, Revoke key is destructive, and system Back or a tap outside
 * keeps the key. iOS asks with an action sheet (`ask-revoke.ios.ts`).
 */
function keepKey() {}

export function askRevoke(
  name: string,
  waiting: number | undefined,
  onRevoke: () => void,
): void {
  const words = revokeConfirm(name, waiting);
  Alert.alert(
    words.title,
    words.body,
    [
      { text: words.keep, style: "cancel" },
      { text: words.revoke, style: "destructive", onPress: onRevoke },
    ],
    { cancelable: true, onDismiss: keepKey },
  );
}
