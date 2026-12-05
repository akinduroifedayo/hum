import { ToastAndroid } from "react-native";

/** Shows a long-pressed sync pill's full label. React Native has no Material tooltip, so a toast stands in. */
export function showFullLabel(label: string): void {
  ToastAndroid.show(label, ToastAndroid.SHORT);
}
