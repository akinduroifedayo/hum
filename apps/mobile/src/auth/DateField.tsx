import { t } from "@hum/i18n/mobile";
import { dayWithYear } from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { type Ref, useState } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { calendarDay } from "../pm-compliance/model.ts";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { PanelRow } from "../work-orders/blocks";
import { atNoon, type DayLimits, dateRoom, openingDay } from "./date-field.ts";
import { fieldBox, fieldPadding } from "./look.ts";
import { FieldFrame, TextButton, useFormLook } from "./ui";

interface DayProps extends DayLimits {
  label: string;
  /** `2026-12-23`, or nothing chosen yet. */
  value: string;
  /** Said in place of the date while there is none. */
  empty?: string;
  /** The day the picker opens on while there is none. */
  today: string;
  disabled?: boolean;
  onChange: (day: string) => void;
  /** An optional date only. */
  onClear?: () => void;
}

/** Folds the calendar opened last: a sheet has no room for two. */
let foldLast = () => {};

/**
 * The system's own date picker: Android's dialog, or the iPhone calendar in
 * place under its field, one at a time. A day counts as soon as it is tapped,
 * so closing either one without a tap leaves the date as it was.
 */
function useDayPicker({
  value,
  today,
  minimum,
  maximum,
  disabled = false,
  onChange,
}: DayProps) {
  const { colors, platform, scheme } = useShell();
  const form = useFormLook();
  const [opened, setOpened] = useState(false);
  // A day chosen while its form is being sent would be lost.
  const off = disabled || !form.pressable;
  const open = opened && !off;
  const day = openingDay({ value, today, minimum, maximum });
  const picker = {
    mode: "date" as const,
    value: atNoon(day),
    minimumDate: minimum ? atNoon(minimum) : undefined,
    maximumDate: maximum ? atNoon(maximum) : undefined,
    onValueChange: (_: unknown, date: Date) => onChange(calendarDay(date)),
  };
  const close = () => setOpened(false);
  return {
    off,
    opacity: form.opacity,
    open,
    close,
    press: off
      ? undefined
      : platform === "android"
        ? () => void DateTimePickerAndroid.open(picker)
        : () => {
            foldLast();
            foldLast = close;
            setOpened(!open);
          },
    calendar: open ? (
      <View>
        <DateTimePicker
          {...picker}
          display="inline"
          // In dark the phone's own blue: today's number is white on it, and
          // Hum's light link blue would leave it 2:1.
          accentColor={scheme === "dark" ? undefined : colors.link}
        />
        {value ? null : (
          // The iPhone calendar marks this day already, so a tap on it says nothing.
          <TextButton
            align="start"
            label={t("mobile.date.use")}
            onPress={() => {
              onChange(day);
              setOpened(false);
            }}
          />
        )}
      </View>
    ) : null,
  };
}

/** Its words, and the state VoiceOver reads for a calendar that opens in place. */
function useDayWords({ label, value, empty = "" }: DayProps, open: boolean) {
  const { platform } = useShell();
  const words = value ? dayWithYear(value) : empty;
  return {
    words,
    label: words ? `${label}, ${words}` : label,
    state: platform === "ios" ? { expanded: open } : undefined,
  };
}

function ClearDay({
  day: { value, label, disabled, onClear },
  off,
  close,
}: {
  day: DayProps;
  off: boolean;
  close: () => void;
}) {
  const { colors, platform, type } = useShell();
  if (!value || !onClear) return null;
  const target = phoneSizes.fact.tappable[platform];
  return (
    <Press
      label={t("mobile.date.clearSpoken", { label })}
      onPress={
        off
          ? undefined
          : () => {
              onClear();
              close();
            }
      }
      style={[styles.clear, { minWidth: target, minHeight: target }]}
    >
      <HumText
        type="body-large"
        text={type.fact}
        color={disabled ? colors.textMuted : colors.link}
        style={styles.strong}
      >
        {t("mobile.date.clear")}
      </HumText>
    </Press>
  );
}

/** One date in words, in a field of its own. */
export function DateField({
  ref,
  error,
  help,
  ...day
}: DayProps & {
  /** The field itself, to move a screen reader's focus to. */
  ref?: Ref<HostInstance>;
  error?: string;
  help?: string;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const picker = useDayPicker(day);
  const { words, ...spoken } = useDayWords(day, picker.open);
  const box = fieldBox(colors, platform, {
    focused: picker.open,
    wrong: Boolean(error),
  });
  return (
    <FieldFrame label={day.label} error={error} help={help}>
      <View style={[styles.line, styles.wraps, box]}>
        <Press
          ref={ref}
          {...spoken}
          onPress={picker.press}
          style={[
            styles.line,
            styles.fill,
            styles.day,
            // At the largest text sizes `Clear` goes under the date.
            { minWidth: dateRoom(type.fact.fontSize, fontScale) },
            fieldPadding(platform, box.borderWidth),
          ]}
        >
          <Icon
            name="calendar"
            size={iconSize.standard}
            color={colors.textSecondary}
          />
          <HumText
            type="body-large"
            text={type.fact}
            color={
              day.value && !day.disabled
                ? colors.textPrimary
                : colors.textSecondary
            }
            style={styles.fill}
          >
            {words}
          </HumText>
        </Press>
        <ClearDay day={day} off={picker.off} close={picker.close} />
      </View>
      {picker.calendar}
    </FieldFrame>
  );
}

/** One date as a row of a `Panel`. A range is two of these in one card. */
export function DateRow(day: DayProps) {
  const { colors, platform, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const picker = useDayPicker(day);
  const { words, ...spoken } = useDayWords(day, picker.open);
  return (
    <PanelRow style={[styles.range, { opacity: picker.opacity }]}>
      <View style={styles.line}>
        <Press
          {...spoken}
          onPress={picker.press}
          style={[
            styles.line,
            styles.fill,
            styles.rowDay,
            { minHeight: phoneSizes.fact.tappable[platform] },
          ]}
        >
          <Icon
            name="calendar"
            size={iconSize.standard}
            color={colors.textSecondary}
          />
          <View style={[styles.fill, !large && [styles.line, styles.rowWords]]}>
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textSecondary}
            >
              {day.label}
            </HumText>
            <HumText
              type="body-large"
              text={type.fact}
              color={
                day.value && !day.disabled
                  ? colors.textPrimary
                  : colors.textSecondary
              }
              style={[styles.shrink, !large && styles.end]}
            >
              {words}
            </HumText>
          </View>
        </Press>
        <ClearDay day={day} off={picker.off} close={picker.close} />
      </View>
      {picker.calendar}
    </PanelRow>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  wraps: { flexWrap: "wrap" },
  fill: { flex: 1 },
  day: { gap: spacing.sm },
  range: { flexDirection: "column", alignItems: "stretch", paddingVertical: 0 },
  rowDay: { gap: spacing.md, paddingVertical: phoneSizes.row.paddingVertical },
  rowWords: { gap: spacing.md },
  shrink: { flexShrink: 1 },
  end: { flex: 1, textAlign: "right" },
  clear: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  strong: { fontWeight: "600" },
});
