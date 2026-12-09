import type { AssetTypeCommand } from "@hum/session";
import {
  type AssetType,
  type AssetTypeField,
  type FieldKind,
  fieldKindLabels,
  fieldKinds,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Switch, View } from "react-native";
import { ChoiceField, Field, FieldGroup, Note } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { fieldForm, saveError } from "./copy.ts";
import {
  addImpact,
  type FieldDraft,
  type FieldErrors,
  fieldDraftOf,
  fieldErrors,
  fieldInput,
  kindLocked,
  newFieldDraft,
} from "./form.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OptionSheet, TextAction } from "./ui";

const formFields: Record<string, keyof FieldErrors> = {
  "field.name": "name",
  "field.kind": "kind",
  "field.unit": "unit",
  "field.options": "choices",
};

/** Add an extra field, or rename and edit one, with its impact on existing assets. */
export function FieldSheet({
  type,
  field,
  organisation,
  online,
  run,
  onDone,
  onClose,
}: {
  type: AssetType;
  field?: AssetTypeField;
  organisation: string;
  /** The type page's connection: the primary waits for it (#702). */
  online: boolean;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [draft, setDraft] = useState<FieldDraft>(() =>
    field ? fieldDraftOf(field) : newFieldDraft(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const newChoice = useRef(0);
  const locked = kindLocked(field);
  const set = (change: Partial<FieldDraft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setErrors({});
  };

  const moveChoice = (index: number, step: -1 | 1) => {
    const options = [...draft.options];
    const [choice] = options.splice(index, 1);
    if (!choice) return;
    options.splice(index + step, 0, choice);
    set({ options });
  };

  const save = () => {
    if (!online) return;
    const found = fieldErrors(draft, type, field);
    setErrors(found);
    const first = Object.values(found)[0];
    if (first) {
      AccessibilityInfo.announceForAccessibility(first);
      return;
    }
    setSaving(true);
    setFailed(null);
    const input = fieldInput(draft, field);
    run(
      field
        ? { kind: "edit-field", fieldId: field.id, field: input }
        : { kind: "add-field", field: input },
    ).then((outcome) => {
      setSaving(false);
      if (outcome.kind === "ok") return onDone();
      if (outcome.kind === "unreachable")
        return setFailed(saveError.noConnection);
      const r = outcome.refusal;
      if (r.kind === "lost") return;
      if (r.kind === "field") {
        const at = formFields[r.field];
        if (at) return setErrors({ [at]: r.text });
      }
      setFailed(r.text);
    });
  };

  const errorCount = Object.keys(errors).length;
  const name = (
    <Field
      key="name"
      label={fieldForm.name}
      value={draft.name}
      onChangeText={(text) => set({ name: text })}
      error={errors.name}
      help={field ? fieldForm.was(field.name) : fieldForm.nameHelp(type.name)}
      autoFocus={!field}
      autoCapitalize="sentences"
      returnKeyType="done"
      stacked
    />
  );
  const kind = (
    <ChoiceField
      key="kind"
      label={fieldForm.kind}
      value={fieldKindLabels[draft.kind]}
      error={errors.kind}
      help={
        locked && field ? fieldForm.locked(field.usedOn, type.name) : undefined
      }
      onPress={locked ? () => {} : () => setPicking(true)}
    />
  );
  const unit =
    draft.kind === "number" ? (
      <Field
        key="unit"
        label={fieldForm.unit}
        value={draft.unit}
        onChangeText={(text) => set({ unit: text })}
        error={errors.unit}
        help={fieldForm.unitHelp}
        autoCapitalize="none"
        autoCorrect={false}
        stacked
      />
    ) : null;
  const choices =
    draft.kind === "choice" ? (
      <Field
        key="choices"
        label={fieldForm.choices}
        value={draft.choices}
        onChangeText={(text) => set({ choices: text })}
        error={errors.choices}
        help={fieldForm.choicesHelp}
        multiline
        wraps
        stacked
      />
    ) : null;
  const existingChoices =
    draft.kind === "choice" && field ? (
      <View style={styles.choices}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.strong}
        >
          {fieldForm.choices}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {fieldForm.choicesKept}
        </HumText>
        {draft.options.map((option, index) => (
          <View key={option.key}>
            <Field
              label={fieldForm.choiceLabel(index + 1)}
              value={option.label}
              onChangeText={(label) =>
                set({
                  options: draft.options.map((item) =>
                    item.key === option.key ? { ...item, label } : item,
                  ),
                })
              }
              stacked
            />
            <View style={styles.choiceActions}>
              {index > 0 ? (
                <TextAction
                  label={fieldForm.moveChoice(index + 1, "up")}
                  onPress={() => moveChoice(index, -1)}
                />
              ) : null}
              {index + 1 < draft.options.length ? (
                <TextAction
                  label={fieldForm.moveChoice(index + 1, "down")}
                  onPress={() => moveChoice(index, 1)}
                />
              ) : null}
              <TextAction
                label={fieldForm.removeChoice(index + 1)}
                onPress={() =>
                  set({
                    options: draft.options.filter(
                      (item) => item.key !== option.key,
                    ),
                  })
                }
              />
            </View>
          </View>
        ))}
        <TextAction
          label={fieldForm.addChoice}
          onPress={() =>
            set({
              options: [
                ...draft.options,
                { key: `new-${++newChoice.current}`, label: "" },
              ],
            })
          }
        />
      </View>
    ) : null;

  return (
    <FormSheet
      title={field ? fieldForm.editTitle : fieldForm.addTitle}
      confirm={{
        label: field ? fieldForm.save : fieldForm.add,
        disabled: !online || draft.name.trim() === "",
        busy: saving,
        onPress: save,
      }}
      onClose={onClose}
    >
      <HumText type="body" color={colors.textSecondary} style={styles.strong}>
        {fieldForm.context(type.name, organisation)}
      </HumText>
      {failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : !online ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={saveError.noConnection}
        />
      ) : errorCount > 0 ? (
        <Note
          tone="redline"
          icon="alert"
          title={fieldForm.errorSummary(errorCount)}
          body={Object.values(errors).join(" ")}
        />
      ) : null}
      {ios ? (
        <>
          <FieldGroup>{name}</FieldGroup>
          <FieldGroup>
            {kind}
            {unit}
            {field ? existingChoices : choices}
          </FieldGroup>
        </>
      ) : (
        <FieldGroup>
          {name}
          {kind}
          {unit}
          {field ? existingChoices : choices}
        </FieldGroup>
      )}
      <View
        style={[
          styles.toggle,
          { borderColor: colors.hairline },
          ios ? styles.toggleIos : null,
        ]}
      >
        <View style={styles.fill}>
          <HumText type="body-large" color={colors.textPrimary}>
            {fieldForm.required}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {fieldForm.requiredHelp(type.name)}
          </HumText>
        </View>
        <Switch
          accessibilityLabel={spokenText(fieldForm.required)}
          value={draft.required}
          onValueChange={(required) => set({ required })}
          trackColor={{
            true: colors.textPrimary,
            false: colors.hairlineStrong,
          }}
          thumbColor={colors.surface}
          ios_backgroundColor={colors.hairlineStrong}
        />
      </View>
      <Note
        tone="neutral"
        icon="info"
        title={
          field
            ? fieldForm.impactEditTitle
            : fieldForm.impactAddTitle(type.name, type.totalCount)
        }
        body={
          field
            ? fieldForm.impactEdit(type.name, type.totalCount, field.usedOn)
            : addImpact(type, draft)
        }
      />
      <HumText type="body" color={colors.textMuted}>
        {fieldForm.audit}
      </HumText>
      {picking ? (
        <OptionSheet
          title={fieldForm.pickKind}
          selected={draft.kind}
          options={fieldKinds.map((k) => ({
            id: k,
            label: fieldKindLabels[k],
          }))}
          onPick={(k) => {
            set({ kind: k as FieldKind });
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  choices: { padding: spacing.md, gap: spacing.sm },
  choiceActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleIos: { paddingHorizontal: spacing.lg },
});
