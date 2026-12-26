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
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Switch, View } from "react-native";
import {
  ChoiceField,
  Field,
  FieldGroup,
  Message,
  Note,
  PlainField,
} from "../auth/ui";
import { useProblemFocus } from "../pms/problem-focus";
import { switchLook } from "../primitives.ts";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { Panel, PanelRow } from "../work-orders/blocks";
import { fieldForm, saveError } from "./copy.ts";
import {
  addImpact,
  type FieldDraft,
  type FieldErrors,
  fieldDraftChanged,
  fieldDraftOf,
  fieldErrors,
  fieldInput,
  fieldOrder,
  kindLocked,
  newFieldDraft,
  wrongChoice,
} from "./form.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote, OptionSheet, TextAction } from "./ui";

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
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  field?: AssetTypeField;
  organisation: string;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors, platform, type: roles } = useShell();
  const ios = platform === "ios";
  const [openedAt] = useState<FieldDraft>(() =>
    field ? fieldDraftOf(field) : newFieldDraft(),
  );
  const [draft, setDraft] = useState(openedAt);
  const { changed, sent, setSent } = useSentDraft(draft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const newChoice = useRef(0);
  const problem = useProblemFocus<keyof FieldErrors>();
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
    const found = fieldErrors(draft, type, field);
    setErrors(found);
    const first = fieldOrder.find((at) => found[at]);
    if (first) {
      AccessibilityInfo.announceForAccessibility(found[first] ?? "");
      problem.focus(first);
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
      if (outcome.kind === "unreachable") {
        setSent(draft);
        return setFailed(saveError.noConnection);
      }
      const r = outcome.refusal;
      if (r.kind === "lost") return;
      if (r.kind === "field") {
        const at = formFields[r.field];
        if (at) {
          setErrors({ [at]: r.text });
          return problem.focus(at);
        }
      }
      setFailed(r.text);
    });
  };

  const leaveForm = useLeaveForm(
    !saving && changed && fieldDraftChanged(draft, openedAt),
    field?.name ?? sent?.name ?? null,
  );
  const close = () => leaveForm(onClose);

  const errorCount = Object.keys(errors).length;
  const name = (
    <Field
      key="name"
      ref={problem.input("name")}
      label={fieldForm.name}
      value={draft.name}
      onChangeText={(text) => set({ name: text })}
      error={errors.name}
      help={field ? fieldForm.was(field.name) : fieldForm.nameHelp(type.name)}
      autoFocus={!field}
      autoCapitalize="sentences"
      returnKeyType="done"
    />
  );
  const kind = locked ? (
    <PlainField
      key="kind"
      label={fieldForm.kind}
      value={fieldKindLabels[draft.kind]}
      help={field ? fieldForm.locked(field.usedOn, type.name) : undefined}
    />
  ) : (
    <ChoiceField
      key="kind"
      ref={problem.choice("kind")}
      label={fieldForm.kind}
      value={fieldKindLabels[draft.kind]}
      error={errors.kind}
      onPress={() => setPicking(true)}
    />
  );
  const unit =
    draft.kind === "number" ? (
      <Field
        key="unit"
        ref={problem.input("unit")}
        label={fieldForm.unit}
        value={draft.unit}
        onChangeText={(text) => set({ unit: text })}
        error={errors.unit}
        help={fieldForm.unitHelp}
        autoCapitalize="none"
        autoCorrect={false}
      />
    ) : null;
  const choices =
    draft.kind === "choice" ? (
      <Field
        key="choices"
        ref={problem.input("choices")}
        label={fieldForm.choices}
        value={draft.choices}
        onChangeText={(text) => set({ choices: text })}
        error={errors.choices}
        help={fieldForm.choicesHelp}
        multiline
        wraps
      />
    ) : null;
  const wrong = errors.choices ? wrongChoice(draft.options) : -1;
  const existingChoices =
    draft.kind === "choice" && field ? (
      <View style={styles.choices}>
        <HumText
          type="body-large"
          text={roles.rowTitle}
          color={colors.textPrimary}
        >
          {fieldForm.choices}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {fieldForm.choicesKept}
        </HumText>
        {draft.options.map((option, index) => (
          <View key={option.key}>
            <Field
              ref={index === wrong ? problem.input("choices") : undefined}
              label={fieldForm.choiceLabel(index + 1)}
              value={option.label}
              error={index === wrong ? errors.choices : undefined}
              onChangeText={(label) =>
                set({
                  options: draft.options.map((item) =>
                    item.key === option.key ? { ...item, label } : item,
                  ),
                })
              }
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
        {errors.choices && wrong < 0 ? (
          <View ref={problem.choice("choices")}>
            <Message error={errors.choices} />
          </View>
        ) : null}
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
        disabled: draft.name.trim() === "" || !online,
        busy: saving,
        onPress: save,
      }}
      onClose={close}
      scroll={problem.scroll}
    >
      <HumText type="body" color={colors.textSecondary} style={styles.strong}>
        {fieldForm.context(type.name, organisation)}
      </HumText>
      {!online ? (
        <OfflineFormNote />
      ) : failed ? (
        <Note tone="redline" icon="alert" body={failed} />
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
      <Panel>
        <PanelRow>
          <View style={styles.fill}>
            <HumText
              type="body-large"
              text={roles.fact}
              color={colors.textPrimary}
            >
              {fieldForm.required}
            </HumText>
            <HumText
              type="body"
              text={roles.rowMeta}
              color={colors.textSecondary}
            >
              {fieldForm.requiredHelp(type.name)}
            </HumText>
          </View>
          <Switch
            accessibilityLabel={spokenText(fieldForm.required)}
            value={draft.required}
            onValueChange={(required) => set({ required })}
            {...switchLook(colors)}
          />
        </PanelRow>
      </Panel>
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
      <HumText type="body" color={colors.textSecondary}>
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
  choices: { gap: spacing.sm },
  choiceActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
});
