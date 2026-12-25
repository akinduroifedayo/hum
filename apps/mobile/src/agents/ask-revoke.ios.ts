import { askInSheet } from "../shell/system-window.ts";
import { revokeConfirm } from "./model.ts";

export function askRevoke(name: string, onRevoke: () => void): void {
  const words = revokeConfirm(name);
  void askInSheet({
    title: words.title,
    message: words.body,
    options: [words.revoke, words.keep],
    destructiveButtonIndex: 0,
    cancelButtonIndex: 1,
  }).then((i) => {
    if (i === 0) onRevoke();
  });
}
