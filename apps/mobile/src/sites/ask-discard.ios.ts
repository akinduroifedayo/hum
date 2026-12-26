import { askInSheet } from "../shell/system-window.ts";
import { discard } from "./copy.ts";

export function showDiscardSheet(
  message: string,
  onDiscard: () => void,
  onKeep?: () => void,
): void {
  void askInSheet({
    title: discard.title,
    message,
    options: [discard.discard, discard.keep],
    destructiveButtonIndex: 0,
    cancelButtonIndex: 1,
  }).then((i) => {
    if (i === 0) onDiscard();
    else onKeep?.();
  });
}
