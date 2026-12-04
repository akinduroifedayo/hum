export interface MenuAction {
  id: string;
  label: string;
}

/**
 * A row's or page's actions. iOS shows the native action sheet
 * (`menu.ios.ts`); elsewhere this returns false and the screen shows its own
 * Material bottom sheet.
 */
export function showMenu(
  _title: string,
  _actions: readonly MenuAction[],
  _cancel: string,
  _onPick: (id: string) => void,
): boolean {
  return false;
}
