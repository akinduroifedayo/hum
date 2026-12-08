import { t } from "@hum/i18n/mobile";
import { dayWithYear } from "@hum/session";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useState } from "react";
import { View } from "react-native";
import { TextButton } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";

function calendarDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/** The picker edits a calendar day. Hum applies the site's time zone at expiry. */
export function GuestEndDate({
  today,
  value,
  onChange,
}: {
  today: string;
  value: string;
  onChange: (day: string) => void;
}) {
  const { colors, platform } = useShell();
  const [draft, setDraft] = useState<Date | null>(null);
  const minimumDate = new Date(`${today}T12:00:00`);
  const choose = () => {
    const selected = new Date(
      `${value && value >= today ? value : today}T12:00:00`,
    );
    if (platform === "android") {
      DateTimePickerAndroid.open({
        mode: "date",
        minimumDate,
        value: selected,
        onValueChange: (_, date) => onChange(calendarDay(date)),
      });
    } else {
      setDraft(selected);
    }
  };

  return (
    <View>
      <HumText type="body" color={colors.textPrimary}>
        {t("mobile.people.guestEndDate.label")}
      </HumText>
      {draft ? (
        <>
          <DateTimePicker
            mode="date"
            display="compact"
            value={draft}
            minimumDate={minimumDate}
            onValueChange={(_, date) => setDraft(date)}
          />
          <TextButton
            align="start"
            label={t("mobile.people.guestEndDate.useDate")}
            onPress={() => {
              onChange(calendarDay(draft));
              setDraft(null);
            }}
          />
        </>
      ) : (
        <TextButton
          align="start"
          label={
            value
              ? dayWithYear(value)
              : t("mobile.people.guestEndDate.chooseDate")
          }
          onPress={choose}
        />
      )}
      <HumText type="meta" color={colors.textSecondary}>
        {t("mobile.work-orders.copy.workOrderCopy.guestEndsOnHelp")}
      </HumText>
    </View>
  );
}
