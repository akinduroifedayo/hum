import {
  ActionSheetIOS,
  type ActionSheetIOSOptions,
  Platform,
} from "react-native";

/**
 * The iPhone's own windows that are up over Hum's: the photo library, a share
 * sheet, a menu. An iPhone told to close what is under one leaves a blank
 * window. On Android it stays empty.
 */
export const systemWindows = new Set<symbol>();
export const windowChanges = new Set<() => void>();

/** Opens a window of the phone's own, known to be up until `open` settles. */
export async function inSystemWindow<T>(open: () => Promise<T>): Promise<T> {
  if (Platform.OS !== "ios") return open();
  const up = Symbol();
  systemWindows.add(up);
  try {
    return await open();
  } finally {
    systemWindows.delete(up);
    for (const check of windowChanges) check();
  }
}

/** iOS: the native action sheet. Answers which option was picked. */
export const askInSheet = (options: ActionSheetIOSOptions): Promise<number> =>
  inSystemWindow(
    () =>
      new Promise((picked) => {
        ActionSheetIOS.showActionSheetWithOptions(options, picked);
      }),
  );
