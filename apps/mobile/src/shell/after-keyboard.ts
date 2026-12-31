import { Keyboard } from "react-native";
import { keyboardLeaveOf } from "./detent-sheet.ts";

/**
 * Runs `then` on the frame after the keyboard has gone, for a page that moves
 * back to where someone was: Android lays the page out again once it hides,
 * which would undo a move made before that. `then` hears whether one was up.
 */
export function afterKeyboard(
  ios: boolean,
  then: (wasUp: boolean) => void,
): void {
  if (!Keyboard.isVisible()) {
    requestAnimationFrame(() => then(false));
    return;
  }
  const { event, goneMs } = keyboardLeaveOf(ios);
  let done = false;
  const gone = () => {
    if (done) return;
    done = true;
    hiding.remove();
    clearTimeout(waited);
    requestAnimationFrame(() => then(true));
  };
  // A keyboard already on its way out may send no hide.
  const waited = setTimeout(gone, goneMs);
  const hiding = Keyboard.addListener(event, gone);
  Keyboard.dismiss();
}
