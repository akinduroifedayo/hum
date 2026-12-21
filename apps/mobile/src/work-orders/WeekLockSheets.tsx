import { spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { DialogFailure, WeekDialog } from "./WeekParts";
import { type LockPreview, unlockReason, weekCopy } from "./week-lock.ts";

/** L1: the lock confirmation, previewing what the baseline will hold. */
export function LockWeekSheet({
  preview,
  busy,
  failed,
  onLock,
  onClose,
}: {
  preview: LockPreview;
  busy: boolean;
  failed: boolean;
  onLock: () => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  return (
    <WeekDialog
      title={preview.title}
      primary={{
        label: weekCopy.lockAction,
        busyLabel: weekCopy.locking,
        onPress: onLock,
      }}
      secondary={weekCopy.cancel}
      busy={busy}
      onClose={onClose}
    >
      <View style={styles.rows}>
        {preview.rows.map((row) => (
          <View key={row.icon} style={styles.row}>
            <View style={styles.lane}>
              <Icon name={row.icon} size={20} color={colors.textSecondary} />
            </View>
            <HumText
              type="body"
              mono={row.icon === "crew"}
              color={colors.textPrimary}
              style={styles.fill}
            >
              {row.text}
            </HumText>
          </View>
        ))}
      </View>
      <HumText type="body" color={colors.textPrimary}>
        {preview.body}
      </HumText>
      <HumText type="meta" color={colors.textMuted}>
        {preview.note}
      </HumText>
      {failed ? (
        <DialogFailure text={weekCopy.lockFailed} onRetry={onLock} />
      ) : null}
    </WeekDialog>
  );
}

/** L4: unlock with a required reason; the baseline and its history stay. */
export function UnlockWeekSheet({
  title,
  body,
  busy,
  failed,
  onUnlock,
  onClose,
}: {
  title: string;
  body: string;
  busy: boolean;
  failed: boolean;
  onUnlock: (reason: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const submit = () => {
    const reason = unlockReason(text);
    if (!reason.ok) {
      setMessage(reason.message);
      return;
    }
    setMessage(null);
    onUnlock(reason.reason);
  };
  return (
    <WeekDialog
      title={title}
      primary={{
        label: weekCopy.unlockAction,
        busyLabel: weekCopy.unlocking,
        onPress: submit,
      }}
      secondary={weekCopy.keepLocked}
      busy={busy}
      onClose={onClose}
    >
      <HumText type="body" color={colors.textPrimary}>
        {body}
      </HumText>
      <ReasonField
        label={weekCopy.reason}
        value={text}
        onChange={(v) => {
          setText(v);
          if (message) setMessage(null);
        }}
        message={message}
      />
      {failed ? (
        <DialogFailure text={weekCopy.unlockFailed} onRetry={submit} />
      ) : null}
    </WeekDialog>
  );
}

/** A required reason: label, multi-line field, helper and the inline problem. */
export function ReasonField({
  label,
  helper,
  value,
  onChange,
  message,
}: {
  label: string;
  helper?: string;
  value: string;
  onChange: (value: string) => void;
  message: string | null;
}) {
  const { colors } = useShell();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
      <TextInput
        value={value}
        onChangeText={onChange}
        multiline
        accessibilityLabel={spokenText(label)}
        accessibilityHint={message ?? helper}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          {
            color: colors.textPrimary,
            borderColor: message
              ? colors.redline
              : focused
                ? colors.focus
                : colors.controlLine,
            backgroundColor: colors.surfaceElevated,
          },
        ]}
      />
      {helper ? (
        <HumText type="meta" color={colors.textSecondary}>
          {helper}
        </HumText>
      ) : null}
      {message ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <Icon name="alert" size={16} color={colors.redlineText} />
          <HumText type="meta" color={colors.redlineText} style={styles.fill}>
            {message}
          </HumText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  rows: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  lane: { width: 20, alignItems: "center" },
  field: { gap: 6 },
  input: {
    minHeight: 76,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    textAlignVertical: "top",
  },
});
