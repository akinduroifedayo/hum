import { Alert } from "react-native";
import { discard } from "./copy.ts";

/**
 * Android's discard confirm is the Material 3 dialog `Alert` draws (DESIGN.md
 * › Android Material 3 dialog, #660): Keep editing dismisses, Discard is
 * destructive. iOS asks with an action sheet (`ask-discard.ios.ts`).
 */
export function showDiscardSheet(message: string, onDiscard: () => void): void {
  Alert.alert(discard.title, message, [
    { text: discard.keep, style: "cancel" },
    { text: discard.discard, style: "destructive", onPress: onDiscard },
  ]);
}
