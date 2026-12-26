import { iconSize, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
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
  const { colors, type } = useShell();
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
              <Icon
                name={row.icon}
                size={iconSize.prominent}
                color={colors.textSecondary}
              />
            </View>
            <HumText
              type="body"
              text={type.fact}
              tabular
              color={colors.textPrimary}
              style={styles.fill}
            >
              {row.text}
            </HumText>
          </View>
        ))}
      </View>
      <HumText type="body" text={type.fact} color={colors.textPrimary}>
        {preview.body}
      </HumText>
      <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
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
  const { colors, type } = useShell();
  const [text, setText] = useState("");
  const { changed, sent, setSent } = useSentDraft(text);
  const [message, setMessage] = useState<string | null>(null);
  const submit = () => {
    const reason = unlockReason(text);
    if (!reason.ok) {
      setMessage(reason.message);
      return;
    }
    setMessage(null);
    setSent(text);
    onUnlock(reason.reason);
  };
  const leaveForm = useLeaveForm(!busy && changed, sent && weekCopy.reason);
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
      ask={leaveForm}
      onClose={onClose}
    >
      <HumText type="body" text={type.fact} color={colors.textPrimary}>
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

/** A required reason: several lines, with the helper or what is wrong under them. */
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
  return (
    <Field
      label={label}
      multiline
      value={value}
      onChangeText={onChange}
      help={helper}
      error={message ?? undefined}
      accessibilityHint={message ?? helper}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  rows: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  lane: { width: 20, height: 22, justifyContent: "center" },
});
