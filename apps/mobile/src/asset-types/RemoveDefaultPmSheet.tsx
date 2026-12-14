import {
  type AssetType,
  type AssetTypeCommand,
  type DefaultPm,
  defaultPmChanges,
  defaultPmRemoveLine,
  defaultPmText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { saveError } from "./copy.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote, WideButton } from "./ui";

/**
 * Remove a default PM, saying what happens to the copies already on assets.
 * The confirm is the primary fill, not red: nothing on an asset goes.
 */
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
  const [failed, setFailed] = useState<string | null>(null);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);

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
          <WideButton
            label={defaultPmText.remove()}
            disabled={!online}
            busy={saving}
            onPress={remove}
          />
          <WideButton
            label={defaultPmText.keep()}
            tone="text"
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

/** The `What this changes` box before a default PM is saved or removed. */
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
        <HumText key={line} type="body" color={colors.textSecondary}>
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
