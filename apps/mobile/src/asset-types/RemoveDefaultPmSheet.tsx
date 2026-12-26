import {
  type AssetType,
  type AssetTypeCommand,
  type DefaultPm,
  defaultPmChanges,
  defaultPmRemoveLine,
  defaultPmText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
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

  const motion = useSheetMotion();
  const close = () => motion.leave(onClose);
  return (
    <FormSheet
      title={defaultPmText.remove()}
      bottom={motion}
      onClose={close}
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
            onPress={close}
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
  const { colors, type } = useShell();
  return (
    <Panel kind="lead">
      <View accessible style={styles.head}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {defaultPmText.whatChanges()}
        </HumText>
        {lines.map((line) => (
          <HumText
            key={line}
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
          >
            {line}
          </HumText>
        ))}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  head: { gap: spacing.sm },
});
