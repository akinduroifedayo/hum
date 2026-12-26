import { Alert } from "react-native";
import { discard } from "./copy.ts";

/**
 * Android's discard confirm is the Material 3 dialog `Alert` draws (DESIGN.md
 * › Android Material 3 dialog, #660): Keep editing dismisses, Discard is
 * destructive, and system Back or a tap outside dismisses as Keep editing. iOS asks with an action sheet (`ask-discard.ios.ts`).
 */
export function showDiscardSheet(
  message: string,
  onDiscard: () => void,
  onKeep: () => void = () => {},
): void {
  Alert.alert(
    discard.title,
    message,
    [
      { text: discard.keep, style: "cancel", onPress: onKeep },
      { text: discard.discard, style: "destructive", onPress: onDiscard },
    ],
    // System Back or a tap outside is Keep editing: the form stays open.
    { cancelable: true, onDismiss: onKeep },
  );
}
