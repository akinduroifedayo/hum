import type { AssetType, AssetTypeCommand, AssetTypeField } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { noteBorder } from "../auth/look.ts";
import { Note } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { removeField, saveError } from "./copy.ts";
import { removeImpact } from "./page.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, WideButton } from "./ui";

/**
 * Remove an extra field, with exactly what happens to the assets that have a
 * value. The confirm is the primary fill, not red: nothing is deleted.
 */
export function RemoveFieldSheet({
  type,
  field,
  organisation,
  online,
  run,
  onDone,
  onClose,
}: {
  type: AssetType;
  field: AssetTypeField;
  organisation: string;
  /** The type page's connection: the primary waits for it (#702). */
  online: boolean;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors, scheme } = useShell();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const impact = removeImpact(type, field);

  const remove = () => {
    if (!online) return;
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

  return (
    <FormSheet
      title={removeField.title}
      bottom
      onClose={onClose}
      footer={
        <>
          <WideButton
            label={removeField.confirm}
            busy={saving}
            disabled={!online}
            onPress={remove}
          />
          <WideButton
            label={removeField.keep}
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
          {impact.heading}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {removeField.sub(organisation)}
        </HumText>
      </View>
      {failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : !online ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={saveError.noConnection}
        />
      ) : null}
      {impact.impact ? (
        <View
          accessible
          style={[
            styles.impact,
            {
              backgroundColor: colors.amberBg,
              borderColor: noteBorder(colors.amber),
            },
          ]}
        >
          <View style={styles.impactHead}>
            <Icon name="alert" size={20} color={colors.amberText} />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={[styles.fill, styles.strong]}
            >
              {impact.impact}
            </HumText>
          </View>
          {impact.samples.length > 0 ? (
            <View
              style={[
                styles.samples,
                {
                  backgroundColor:
                    scheme === "dark" ? colors.surfaceElevated : colors.surface,
                  borderColor: colors.hairline,
                },
              ]}
            >
              {impact.samples.map((s) => (
                <View key={s.code} style={styles.sample}>
                  <HumText type="body" mono color={colors.textSecondary}>
                    {s.code}
                  </HumText>
                  <HumText
                    type="body"
                    mono
                    color={colors.textPrimary}
                    style={styles.value}
                  >
                    {s.value}
                  </HumText>
                </View>
              ))}
              {impact.more ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {impact.more}
                </HumText>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <Note tone="neutral" icon="info" body={removeField.none(type.name)} />
      )}
      <View
        style={[
          styles.rules,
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
          {removeField.rulesTitle}
        </HumText>
        {impact.rules.map((rule) => (
          <HumText key={rule} type="body" color={colors.textSecondary}>
            {removeField.bullet(rule)}
          </HumText>
        ))}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  head: { gap: spacing.sm },
  impact: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  impactHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  samples: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sample: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md },
  value: { marginLeft: "auto" },
  rules: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
