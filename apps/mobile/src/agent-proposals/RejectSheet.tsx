import { MAX_REJECT_REASON_LENGTH } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, PrimaryButton } from "../auth/ui";
import { largeTextScale } from "../shell/layout.ts";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { rejectCopy } from "./copy.ts";
import { REJECT_COUNTER_FROM } from "./model.ts";

/**
 * Reject needs a reason, which the agent gets back (DESIGN *Reject*). iOS: a
 * form sheet with Cancel and Reject in the bar. Android: an M3 bottom sheet
 * with Keep proposal and Reject proposal.
 */
export function RejectSheet({
  agent,
  initial = "",
  busy,
  onReject,
  onClose,
}: {
  agent: string;
  /** The reason typed before, when Hum asked for another look at the card. */
  initial?: string;
  busy: boolean;
  onReject: (reason: string) => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const [reason, setReason] = useState(initial);
  const empty = reason.trim() === "";
  const leaveForm = useLeaveForm(!busy && !empty, null);
  const motion = useSheetMotion();
  const close = () => leaveForm(() => motion.leave(onClose));
  const send = () => {
    if (!empty && !busy) onReject(reason.trim());
  };
  return (
    <FormSheet
      title={rejectCopy.title(agent)}
      titleInBody
      bottom={motion}
      onClose={close}
      confirm={
        ios
          ? {
              label: rejectCopy.barReject,
              disabled: empty,
              busy,
              onPress: send,
            }
          : undefined
      }
      footer={
        ios ? undefined : (
          <View
            style={fontScale >= largeTextScale ? styles.stack : styles.buttons}
          >
            <View style={styles.fill}>
              <PrimaryButton
                label={rejectCopy.keep}
                tone="secondary"
                onPress={close}
              />
            </View>
            <View style={styles.fill}>
              <PrimaryButton
                label={rejectCopy.reject}
                tone="destructive"
                disabled={empty}
                loading={busy}
                onPress={send}
              />
            </View>
          </View>
        )
      }
    >
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {rejectCopy.title(agent)}
      </HumText>
      <Field
        label={rejectCopy.reason(agent)}
        value={reason}
        editable={!busy}
        multiline
        onChangeText={(text) =>
          setReason(text.slice(0, MAX_REJECT_REASON_LENGTH))
        }
        help={
          reason.length >= REJECT_COUNTER_FROM
            ? rejectCopy.count(reason.length, MAX_REJECT_REASON_LENGTH)
            : undefined
        }
      />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1 },
  stack: { gap: spacing.sm },
  buttons: { flexDirection: "row", gap: spacing.md },
});
