import type { AssetType, AssetTypeCommand, AssetTypeField } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note, TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, useShell } from "../shell/ui";
import { Notice, Panel } from "../work-orders/blocks";
import { removeField, saveError } from "./copy.ts";
import { removeImpact } from "./page.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote } from "./ui";

/**
 * Remove an extra field, with exactly what happens to the assets that have a
 * value. The confirm is the primary fill, not red: nothing is deleted.
 */
export function RemoveFieldSheet({
  type,
  field,
  organisation,
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  field: AssetTypeField;
  organisation: string;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors, type: roles } = useShell();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);
  const impact = removeImpact(type, field);

  const remove = () => {
    setSaving(true);
    setFailed(null);
    run({ kind: "remove-field", fieldId: field.id }).then((outcome) => {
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
      title={removeField.title}
      bottom={motion}
      onClose={close}
      footer={
        <>
          <ActionButton
            label={removeField.confirm}
            disabled={!online}
            busy={saving}
            onPress={remove}
          />
          <TextButton
            label={removeField.keep}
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
          {impact.heading}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {removeField.sub(organisation)}
        </HumText>
      </View>
      {!online ? (
        <OfflineFormNote />
      ) : failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : null}
      {impact.impact ? (
        <Notice
          icon="alert"
          color={colors.amberText}
          title={impact.impact}
          action={
            impact.samples.length > 0 ? (
              <View accessible style={styles.samples}>
                {impact.samples.map((s) => (
                  <View key={s.code} style={styles.sample}>
                    <HumText type="body" mono color={colors.textSecondary}>
                      {s.code}
                    </HumText>
                    <HumText
                      type="body-large"
                      text={roles.fact}
                      tabular
                      color={colors.textPrimary}
                      style={styles.value}
                    >
                      {s.value}
                    </HumText>
                  </View>
                ))}
                {impact.more ? (
                  <HumText
                    type="body"
                    text={roles.rowMeta}
                    color={colors.textSecondary}
                  >
                    {impact.more}
                  </HumText>
                ) : null}
              </View>
            ) : undefined
          }
        />
      ) : (
        <Note tone="neutral" icon="info" body={removeField.none(type.name)} />
      )}
      <Panel kind="lead">
        <View style={styles.head}>
          <HumText
            type="body-large"
            text={roles.rowTitle}
            color={colors.textPrimary}
          >
            {removeField.rulesTitle}
          </HumText>
          {impact.rules.map((rule) => (
            <HumText
              key={rule}
              type="body-large"
              text={roles.fact}
              color={colors.textSecondary}
            >
              {removeField.bullet(rule)}
            </HumText>
          ))}
        </View>
      </Panel>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  head: { gap: spacing.sm },
  samples: { gap: spacing.sm, marginTop: spacing.sm },
  sample: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.md,
    rowGap: spacing.unit,
  },
  value: { marginLeft: "auto", flexShrink: 1 },
});
