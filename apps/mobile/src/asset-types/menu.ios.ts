import { askInSheet } from "../shell/system-window.ts";
import type { MenuAction } from "./menu.ts";

/** iOS: the native action sheet. Returns true when it was shown. */
export function showMenu(
  title: string,
  actions: readonly MenuAction[],
  cancel: string,
  onPick: (id: string) => void,
): boolean {
  void askInSheet({
    title,
    options: [...actions.map((a) => a.label), cancel],
    cancelButtonIndex: actions.length,
  }).then((i) => {
    const action = actions[i];
    if (action) onPick(action.id);
  });
  return true;
}
