import { t } from "@hum/i18n/mobile";
import { ActionSheetIOS } from "react-native";
import type { WeekOption } from "./WeekParts";

/** iOS: the native sheet, with the offline note as its message. */
export function showWeekOptions(
  title: string,
  options: readonly WeekOption[],
  note: string | null,
  onPick: (id: WeekOption["id"]) => void,
): boolean {
  const shown = options.filter((o) => !o.disabled);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      ...(note ? { message: note } : {}),
      options: [
        ...shown.map((o) => o.label),
        t("mobile.work-orders.week-options.ios.showWeekOptions.options"),
      ],
      cancelButtonIndex: shown.length,
    },
    (i) => {
      const option = shown[i];
      if (option) onPick(option.id);
    },
  );
  return true;
}
