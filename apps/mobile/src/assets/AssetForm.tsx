import {
  type AssetChanges,
  type AssetState,
  type AssetType,
  type AssetTypeField,
  type AssetValues,
  assetFieldsOf,
  assetNameProblem,
  assetStateLabels,
  assetValueProblemMessages,
  creatableAssetStates,
  fieldDraftOf,
  formatAssetValue,
  isAssetState,
  nameplateFields,
  nameplateProblem,
  nameplateValue,
  pickableAssetTypes,
  readFieldDrafts,
} from "@hum/session";
import { useState } from "react";
import { FormSheet, OptionSheet } from "../asset-types/ui";
import { ChoiceField, Field, FieldGroup } from "../auth/ui";
import { locations } from "../locations/copy.ts";
import { HumText, useShell } from "../shell/ui";
import {
  assetEditProblem,
  assetCopy as copy,
  nameplateLabels,
} from "./copy.ts";
import type { AssetEdit, AssetEditResult, AssetNode } from "./store.ts";

type Choice = {
  title: string;
  selected: string;
  options: { id: string; label: string }[];
  apply: (value: string) => void;
};

const emptyValues: AssetValues = {};
const sameValues = (a: AssetValues, b: AssetValues) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([id, value]) => value === b[id]);

export function AssetForm({
  asset,
  parent,
  place,
  types,
  offline,
  onSave,
  onClose,
  onSaved,
}: {
  asset?: AssetNode;
  parent?: AssetNode;
  place: { id: string; path: string };
  types: readonly AssetType[] | null;
  offline: boolean;
  onSave: (edit: AssetEdit) => AssetEditResult;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { colors } = useShell();
  const [assetAtOpen] = useState(asset);
  const [name, setName] = useState(assetAtOpen?.name ?? "");
  const [nameplate, setNameplate] = useState({
    make: assetAtOpen?.make ?? "",
    model: assetAtOpen?.model ?? "",
    serial_number: assetAtOpen?.serial_number ?? "",
    installed_on: assetAtOpen?.installed_on ?? "",
  });
  const [typeId, setTypeId] = useState(assetAtOpen?.asset_type_id ?? "");
  const [state, setState] = useState<AssetState>("in_service");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState<Choice | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const type = types?.find((t) => t.id === typeId);
  const sameType = typeId === (assetAtOpen?.asset_type_id ?? "");
  const saved = sameType
    ? (assetAtOpen?.field_values ?? emptyValues)
    : emptyValues;
  const current = sameType ? (asset?.field_values ?? saved) : emptyValues;
  const editedFields = type ? assetFieldsOf(type, saved) : null;
  const nameProblem = assetNameProblem(name);
  const fieldCheck = type ? readFieldDrafts(type, drafts, saved) : null;
  const errors = fieldCheck?.problems;
  const nameplateErrors = Object.fromEntries(
    nameplateFields.map((key) => [key, nameplateProblem(key, nameplate[key])]),
  );

  const submit = () => {
    setSubmitted(true);
    setFailure(null);
    if (
      nameProblem ||
      Object.values(nameplateErrors).some(Boolean) ||
      (errors && Object.keys(errors).length > 0)
    )
      return;

    const plate = {
      make: nameplateValue(nameplate.make),
      model: nameplateValue(nameplate.model),
      serial_number: nameplateValue(nameplate.serial_number),
      installed_on: nameplateValue(nameplate.installed_on),
    };
    const result = assetAtOpen
      ? onSave({ kind: "edit", id: assetAtOpen.id, changes: changes() })
      : onSave({
          kind: "add",
          input: {
            ...plate,
            name: name.trim(),
            location_id: place.id,
            parent_id: parent?.id ?? null,
            state,
            asset_type_id: typeId || null,
            field_values: fieldCheck?.values ?? {},
          },
        });
    if (result.ok) onSaved(result.id);
    else setFailure(assetEditProblem[result.problem]);

    function changes(): AssetChanges {
      if (!assetAtOpen) return {};
      const updated: AssetChanges = {};
      if (name.trim() !== assetAtOpen.name) updated.name = name.trim();
      for (const key of nameplateFields)
        if (plate[key] !== assetAtOpen[key]) updated[key] = plate[key];
      if (!sameType) {
        updated.asset_type_id = typeId || null;
        updated.field_values = fieldCheck?.values ?? {};
      } else if (fieldCheck) {
        // Whole type-value objects sync as one field. Keep values outside
        // the form's edits, including removed fields, in the local view.
        const next = { ...current };
        for (const field of type?.fields ?? []) {
          const id = field.id;
          if (!(id in drafts)) continue;
          const value = fieldCheck.values[id];
          if (value === saved[id]) continue;
          if (value === undefined) delete next[id];
          else next[id] = value;
        }
        if (!sameValues(current, next)) updated.field_values = next;
      }
      return updated;
    }
  };

  const entry = (
    field: AssetTypeField,
    savedValue: AssetValues[string] | undefined,
  ) => {
    const draft = drafts[field.id] ?? fieldDraftOf(savedValue);
    const setDraft = (value: string) =>
      setDrafts((was) => ({ ...was, [field.id]: value }));
    const problem = errors?.[field.id];
    const error =
      submitted && problem ? assetValueProblemMessages[problem] : undefined;
    const label = field.required ? `${field.name} *` : field.name;
    if (field.kind === "choice" || field.kind === "boolean") {
      const options =
        field.kind === "boolean"
          ? [
              { id: "true", label: "Yes" },
              { id: "false", label: "No" },
            ]
          : (field.options ?? []).filter((o) => !o.removed);
      const removed =
        field.kind === "choice" &&
        field.options?.some((o) => o.id === savedValue && o.removed);
      if (removed)
        return (
          <Field
            key={field.id}
            label={label}
            editable={false}
            value={
              savedValue === undefined
                ? ""
                : formatAssetValue(field, savedValue)
            }
            help={copy.removedChoice}
          />
        );
      return (
        <ChoiceField
          key={field.id}
          label={label}
          value={options.find((o) => o.id === draft)?.label ?? copy.none}
          error={error}
          onPress={() =>
            setChoice({
              title: field.name,
              selected: draft,
              options: field.required
                ? options
                : [{ id: "", label: copy.none }, ...options],
              apply: setDraft,
            })
          }
        />
      );
    }
    return (
      <Field
        key={field.id}
        label={label}
        value={draft}
        onChangeText={setDraft}
        error={error}
        help={field.kind === "date" ? copy.dateHint : field.unit}
        keyboardType={field.kind === "number" ? "numeric" : "default"}
        autoCapitalize={field.kind === "text" ? "sentences" : "none"}
        mono={field.kind === "number"}
        wraps={field.kind === "text"}
      />
    );
  };

  return (
    <FormSheet
      title={assetAtOpen ? copy.edit : parent ? copy.newChild : copy.newAsset}
      confirm={{
        label: assetAtOpen ? copy.save : copy.add,
        disabled: false,
        busy: false,
        onPress: submit,
      }}
      onClose={onClose}
    >
      {offline ? (
        <HumText type="body" color={colors.textSecondary}>
          {copy.offline}
        </HumText>
      ) : null}
      {failure ? (
        <HumText
          type="body"
          color={colors.redline}
          accessibilityLiveRegion="polite"
        >
          {failure}
        </HumText>
      ) : null}
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {copy.basics}
      </HumText>
      <FieldGroup>
        <Field
          label={`${copy.name} *`}
          value={name}
          onChangeText={setName}
          error={
            submitted && nameProblem
              ? nameProblem === "blank"
                ? copy.blank
                : copy.long
              : undefined
          }
          wraps
        />
        <Field
          label={copy.code}
          value={asset?.code ?? locations.codeLater}
          editable={false}
          mono={Boolean(asset?.code)}
          help={asset?.code ? undefined : copy.codeHelp}
        />
        {types ? (
          <ChoiceField
            label={copy.type}
            value={type?.name ?? (typeId ? copy.unknownType : copy.none)}
            onPress={() =>
              setChoice({
                title: copy.type,
                selected: typeId,
                options: [
                  { id: "", label: copy.none },
                  ...pickableAssetTypes(types).map((t) => ({
                    id: t.id,
                    label: t.name,
                  })),
                ],
                apply: (id) => {
                  if (id !== typeId) {
                    setTypeId(id);
                    setDrafts({});
                  }
                },
              })
            }
          />
        ) : (
          <Field
            label={copy.type}
            value={types === null && typeId ? copy.unknownType : copy.none}
            editable={false}
            help={copy.typeUnavailable}
          />
        )}
        {assetAtOpen ? null : (
          <ChoiceField
            label={copy.state}
            value={assetStateLabels[state]}
            onPress={() =>
              setChoice({
                title: copy.state,
                selected: state,
                options: creatableAssetStates.map((id) => ({
                  id,
                  label: assetStateLabels[id],
                })),
                apply: (id) => {
                  if (isAssetState(id)) setState(id);
                },
              })
            }
          />
        )}
        <Field
          label={copy.location}
          value={place.path}
          editable={false}
          wraps
        />
        <Field
          label={assetAtOpen ? copy.parent : copy.optionalParent}
          value={parent?.name ?? copy.none}
          editable={false}
          wraps
        />
      </FieldGroup>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {type ? copy.typeFields(type.name) : copy.nameplate}
      </HumText>
      <FieldGroup>
        {nameplateFields.map((key) => (
          <Field
            key={key}
            label={nameplateLabels[key]}
            value={nameplate[key]}
            onChangeText={(value) =>
              setNameplate((was) => ({ ...was, [key]: value }))
            }
            error={
              submitted && nameplateErrors[key]
                ? key === "installed_on"
                  ? copy.date
                  : copy.long
                : undefined
            }
            help={key === "installed_on" ? copy.dateHint : undefined}
            mono={key === "serial_number"}
            wraps={key !== "installed_on"}
          />
        ))}
        {editedFields?.live.map(({ field, value }) => entry(field, value))}
      </FieldGroup>
      {editedFields?.removed.length ? (
        <>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {copy.removedFields}
          </HumText>
          <FieldGroup>
            {editedFields.removed.map(({ field, text }) => (
              <Field
                key={field.id}
                label={field.name}
                editable={false}
                value={text}
                help={copy.removed}
                wraps
              />
            ))}
          </FieldGroup>
        </>
      ) : null}
      {choice ? (
        <OptionSheet
          {...choice}
          onPick={(id) => {
            choice.apply(id);
            setChoice(null);
          }}
          onClose={() => setChoice(null)}
        />
      ) : null}
    </FormSheet>
  );
}
