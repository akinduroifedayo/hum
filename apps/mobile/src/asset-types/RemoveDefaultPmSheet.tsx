import {
  type AssetType,
  type AssetTypeCommand,
  type DefaultPm,
  defaultPmChanges,
  defaultPmRemoveLine,
  defaultPmText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { HumText, useShell } from "../shell/ui";
import { saveError } from "./copy.ts";
import { useFailedSave } from "./failed-save.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote } from "./ui";

export function RemoveDefaultPmSheet({
  type,
  pm,
  organisation,
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  pm: DefaultPm;
  organisation: string;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useFailedSave<string>(online);

  const remove = () => {
    setSaving(true);
    setFailed(null);
    run({ kind: "remove-default-pm", defaultPmId: pm.id }).then((outcome) => {
      setSaving(false);
      if (outcome.kind === "ok") return onDone();
      if (outcome.kind === "unreachable")
        return setFailed(saveError.noConnection);
      if (outcome.refusal.kind !== "lost") setFailed(outcome.refusal.text);
    });
  };

  return (
    <FormSheet
      title={defaultPmText.remove()}
      bottom
      onClose={onClose}
      footer={
        <>
          <ActionButton
            label={defaultPmText.remove()}
            disabled={!online}
            busy={saving}
            onPress={remove}
          />
          <TextButton
            label={defaultPmText.keep()}
            align="stretch"
            disabled={saving}
            onPress={onClose}
          />
        </>
      }
    >
      <View style={styles.head}>
        <HumText
          type="title-page"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.strong}
        >
          {defaultPmText.removeTitle(pm.title, type.name)}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {defaultPmRemoveLine(pm, organisation)}
        </HumText>
      </View>
      {!online ? (
        <OfflineFormNote />
      ) : failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : null}
      <ChangesBox
        lines={defaultPmChanges("remove", {
          type: type.name,
          organisation,
          assets: type.totalCount,
        })}
      />
    </FormSheet>
  );
}

export function ChangesBox({ lines }: { lines: readonly string[] }) {
  const { colors, scheme } = useShell();
  return (
    <View
      accessible
      style={[
        styles.box,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surface,
          borderColor: colors.hairline,
        },
      ]}
    >
      <HumText
        type="body-large"
        color={colors.textPrimary}
        style={styles.strong}
      >
        {defaultPmText.whatChanges()}
      </HumText>
      {lines.map((line) => (
        <HumText
          key={line}
          type="body"
          color={colors.textSecondary}
          style={{
            paddingTop: spacing.sm,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.hairline,
          }}
        >
          {line}
        </HumText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  head: { gap: spacing.sm },
  box: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
