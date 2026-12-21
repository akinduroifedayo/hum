import { t } from "@hum/i18n/mobile";
import {
  type AssetChanges,
  type AssetState,
  type AssetTree,
  type AssetType,
  type AssetTypeField,
  type AssetValues,
  assetFieldsOf,
  assetNameProblem,
  assetStateLabels,
  assetValueProblemMessages,
  creatableAssetStates,
  criticalityLevel,
  fieldDraftOf,
  formatAssetValue,
  isAssetState,
  nameplateFields,
  nameplateProblem,
  nameplateValue,
  pickableAssetTypes,
  readFieldDrafts,
  startingCriticality,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { CritChip, FormSheet, OptionSheet } from "../asset-types/ui";
import { Picker } from "../auth/Picker";
import { ChoiceField, Field, FieldGroup, PrimaryButton } from "../auth/ui";
import { useDocumentsApi } from "../documents/DocumentsEntry";
import { locations } from "../locations/copy.ts";
import type { LocationNode } from "../locations/store.ts";
import { SEPARATOR } from "../locations/view.ts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import {
  assetEditProblem,
  assetCopy as copy,
  criticalityCopy,
  nameplateLabels,
} from "./copy.ts";
import { previewLine } from "./criticality.ts";
import { NameplatePanel, nameplateFieldReview } from "./NameplatePanel";
import { type PlatePhoto, plateReducer } from "./nameplate.ts";
import type { NameplateApi } from "./nameplate-api.ts";
import { keepNameplatePhoto } from "./nameplate-keep.ts";
import { locationChoices, parentChoices, selectLocation } from "./placement.ts";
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
  locationId,
  tree,
  types,
  offline,
  nameplateReader,
  onSave,
  onClose,
  onSaved,
}: {
  asset?: AssetNode;
  parent?: AssetNode;
  locationId: string;
  tree: AssetTree<AssetNode, LocationNode>;
  types: readonly AssetType[] | null;
  offline: boolean;
  nameplateReader?: NameplateApi;
  onSave: (edit: AssetEdit) => AssetEditResult;
  onClose: () => void;
  onSaved: (id: string, photoFailed?: boolean) => void;
}) {
  const { colors } = useShell();
  const documents = useDocumentsApi();
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [savingPhoto, setSavingPhoto] = useState<{ id: string; uri: string }>();
  const mounted = useRef(false);
  const finishingPhoto = useRef(false);
  const [photoWaitExpired, setPhotoWaitExpired] = useState(false);
  const [assetAtOpen] = useState(asset);
  const [name, setName] = useState(assetAtOpen?.name ?? "");
  const [plateForm, dispatch] = useReducer(plateReducer, {
    draft: {
      nameplate: {
        make: assetAtOpen?.make ?? "",
        model: assetAtOpen?.model ?? "",
        serial_number: assetAtOpen?.serial_number ?? "",
        installed_on: assetAtOpen?.installed_on ?? "",
      },
      typeId: assetAtOpen?.asset_type_id ?? "",
      fields: {},
    },
    photo: null,
    read: { kind: "idle" },
  });
  const { nameplate, typeId, fields: drafts } = plateForm.draft;
  const [selected, setSelected] = useState<number>();
  const createdSync = savingPhoto ? tree.get(savingPhoto.id)?.sync : undefined;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!savingPhoto) return;
    const timer = setTimeout(() => setPhotoWaitExpired(true), 20_000);
    return () => clearTimeout(timer);
  }, [savingPhoto]);
  useEffect(() => {
    if (!savingPhoto || !documents || finishingPhoto.current) return;
    const { id, uri } = savingPhoto;
    if (offline || createdSync === "needs_review" || photoWaitExpired) {
      finishingPhoto.current = true;
      onSaved(id, true);
    } else if (createdSync === "synced") {
      finishingPhoto.current = true;
      void keepNameplatePhoto(documents, id, uri).then((saved) => {
        if (mounted.current) onSaved(id, !saved);
      });
    }
  }, [createdSync, documents, offline, onSaved, photoWaitExpired, savingPhoto]);
  const readSeq = useRef(0);
  const live = useRef({ offline, types });
  useEffect(() => {
    live.current = { offline, types };
    if (offline) {
      readSeq.current += 1;
      dispatch({ kind: "stop" });
    }
  }, [offline, types]);
  useEffect(
    () => () => {
      readSeq.current += 1;
    },
    [],
  );

  const readPhoto = async (photo: PlatePhoto) => {
    if (!nameplateReader || live.current.offline) return;
    const request = ++readSeq.current;
    dispatch({ kind: "start", request });
    const finish = (status: "idle" | "off" | "failed" | "too_large") =>
      dispatch({ kind: "finish", request, status });
    if (!photo.base64) return finish("too_large");
    const available = await nameplateReader.availability();
    if (readSeq.current !== request || live.current.offline) return;
    if (available.kind !== "ok") return finish("failed");
    if (!available.value) return finish("off");
    const result = await nameplateReader.read(photo.base64);
    if (readSeq.current !== request) return;
    if (result.kind === "ok")
      dispatch({
        kind: "answer",
        request,
        reading: result.value,
        types: live.current.types ?? [],
      });
    else
      finish(
        result.kind === "refused" && result.error === "ai_off"
          ? "off"
          : result.kind === "refused" && result.error === "photo_too_large"
            ? "too_large"
            : "failed",
      );
  };
  const stopReading = () => {
    readSeq.current += 1;
    dispatch({ kind: "stop" });
  };
  const reviewed = plateForm.read.kind === "review" ? plateForm.read : null;
  const marked = reviewed ? Object.keys(reviewed.filled).length : 0;
  const pendingRead = plateForm.read.kind === "reading";
  const submittedOnce = useRef(false);
  const [state, setState] = useState<AssetState>("in_service");
  const [placement, setPlacement] = useState({
    locationId,
    parentId: parent?.id ?? null,
  });
  const [placePicker, setPlacePicker] = useState<"location" | "parent" | null>(
    null,
  );
  const canChoosePlace = !assetAtOpen && !parent;
  const chosenLocation = tree.locations.get(placement.locationId);
  const locationPath = chosenLocation
    ? [...tree.locations.path(chosenLocation.id), chosenLocation]
        .map((node) => node.name)
        .join(SEPARATOR)
    : copy.placeUnavailable;
  const chosenParent = placement.parentId
    ? tree.get(placement.parentId)
    : undefined;
  const placeOptions = useMemo(() => {
    const rows =
      placePicker === "location"
        ? locationChoices(tree.locations)
        : placePicker === "parent"
          ? parentChoices(tree, placement.locationId)
          : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      ids: rows.map((row) => row.id),
      labelOf: (id: string) => byId.get(id)?.label ?? "",
      detailOf: (id: string) => byId.get(id)?.detail,
    };
  }, [placePicker, tree, placement.locationId]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const [lastTypes, setLastTypes] = useState(types);
  useEffect(() => {
    if (types !== null) setLastTypes(types);
  }, [types]);
  const type = (types ?? lastTypes)?.find((t) => t.id === typeId);
  const start = assetAtOpen
    ? null
    : startingCriticality(chosenParent ?? null, type ?? null);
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
    if (submittedOnce.current || pendingRead) return;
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
    submittedOnce.current = true;
    const result = assetAtOpen
      ? onSave({ kind: "edit", id: assetAtOpen.id, changes: changes() })
      : onSave({
          kind: "add",
          input: {
            ...plate,
            ...(reviewed
              ? {
                  nameplate: {
                    reading_id: reviewed.readingId,
                    cleared: reviewed.cleared,
                  },
                }
              : {}),
            name: name.trim(),
            location_id: placement.locationId,
            parent_id: placement.parentId,
            state,
            asset_type_id: typeId || null,
            field_values: fieldCheck?.values ?? {},
          },
        });
    if (result.ok) {
      const photo = !assetAtOpen && keepPhoto ? plateForm.photo : null;
      if (photo && !offline && documents)
        setSavingPhoto({ id: result.id, uri: photo.uri });
      else onSaved(result.id, photo !== null);
    } else {
      submittedOnce.current = false;
      setFailure(assetEditProblem[result.problem]);
    }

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
    const key = `field:${field.id}` as const;
    const setDraft = (value: string) =>
      dispatch({
        kind: "edit",
        key,
        update: (was) => ({
          ...was,
          fields: { ...was.fields, [field.id]: value },
        }),
      });
    const problem = errors?.[field.id];
    const error =
      submitted && problem ? assetValueProblemMessages[problem] : undefined;
    const marker = nameplateFieldReview(
      plateForm,
      key,
      field.required ? `${field.name} *` : field.name,
      draft,
      (read) =>
        formatAssetValue(
          field,
          field.kind === "number"
            ? Number(read)
            : field.kind === "boolean"
              ? read === "true"
              : read,
        ),
    );
    const { label } = marker;
    if (field.kind === "choice" || field.kind === "boolean") {
      const options =
        field.kind === "boolean"
          ? [
              {
                id: "true",
                label: t(
                  "mobile.assets.AssetForm.AssetForm.entry.options.label",
                ),
              },
              {
                id: "false",
                label: t(
                  "mobile.assets.AssetForm.AssetForm.entry.options.label.2",
                ),
              },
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
          help={marker.help}
          highlighted={marker.n !== undefined && marker.n === selected}
          onPress={() => {
            setSelected(marker.n);
            setChoice({
              title: field.name,
              selected: draft,
              options: field.required
                ? options
                : [{ id: "", label: copy.none }, ...options],
              apply: setDraft,
            });
          }}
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
        help={
          marker.help ?? (field.kind === "date" ? copy.dateHint : field.unit)
        }
        highlighted={marker.n !== undefined && marker.n === selected}
        onFocus={() => setSelected(marker.n)}
        keyboardType={field.kind === "number" ? "numeric" : "default"}
        autoCapitalize={field.kind === "text" ? "sentences" : "none"}
        mono={field.kind === "number"}
        wraps={field.kind === "text"}
      />
    );
  };

  const typeMarker = nameplateFieldReview(
    plateForm,
    "asset_type",
    copy.type,
    typeId,
    (read) => types?.find((type) => type.id === read)?.name ?? copy.unknownType,
  );
  const addLabel =
    marked > 0 ? t("mobile.assets.AssetForm.AssetForm.addLabel") : copy.add;
  return (
    <FormSheet
      title={assetAtOpen ? copy.edit : parent ? copy.newChild : copy.newAsset}
      confirm={
        assetAtOpen
          ? { label: copy.save, disabled: false, busy: false, onPress: submit }
          : undefined
      }
      footer={
        assetAtOpen ? undefined : (
          <PrimaryButton
            label={addLabel}
            disabled={pendingRead}
            loading={!!savingPhoto}
            tone={marked > 0 ? "secondary" : "primary"}
            onPress={submit}
          />
        )
      }
      onClose={savingPhoto ? () => {} : onClose}
    >
      {offline ? (
        <HumText type="body" color={colors.textSecondary}>
          {copy.offline}
        </HumText>
      ) : null}
      {!assetAtOpen && nameplateReader ? (
        <NameplatePanel
          form={plateForm}
          offline={offline}
          selected={selected}
          onSelect={setSelected}
          onPhoto={(photo) => {
            readSeq.current += 1;
            setSelected(undefined);
            dispatch({ kind: "photo", photo });
            void readPhoto(photo);
          }}
          onRead={(photo) => void readPhoto(photo)}
          onStop={stopReading}
          onClear={() => {
            setSelected(undefined);
            dispatch({ kind: "clear" });
          }}
          onRemove={() => {
            readSeq.current += 1;
            setSelected(undefined);
            dispatch({ kind: "remove" });
          }}
        />
      ) : null}
      {!assetAtOpen && plateForm.photo && documents ? (
        <Press
          label={t("mobile.assets.AssetForm.AssetForm.label")}
          hint={
            offline ? t("mobile.assets.AssetForm.AssetForm.hint") : undefined
          }
          role="checkbox"
          state={{ checked: keepPhoto, disabled: !!savingPhoto }}
          onPress={
            savingPhoto ? undefined : () => setKeepPhoto((keep) => !keep)
          }
          style={{
            minHeight: 48,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderRadius: 4,
              borderColor: keepPhoto
                ? colors.textPrimary
                : colors.hairlineStrong,
            }}
          >
            {keepPhoto ? (
              <Icon name="check" size={16} color={colors.textPrimary} />
            ) : null}
          </View>
          <HumText type="body" color={colors.textPrimary} style={{ flex: 1 }}>
            {t("mobile.assets.AssetForm.AssetForm.2", {
              value: offline ? t("mobile.assets.AssetForm.AssetForm") : "",
            })}
          </HumText>
        </Press>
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
            label={typeMarker.label}
            help={typeMarker.help}
            highlighted={
              typeMarker.n !== undefined && typeMarker.n === selected
            }
            value={type?.name ?? (typeId ? copy.unknownType : copy.none)}
            onPress={() => {
              setSelected(typeMarker.n);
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
                  dispatch({
                    kind: "edit",
                    key: "asset_type",
                    update: (was) =>
                      id === was.typeId
                        ? was
                        : { ...was, typeId: id, fields: {} },
                  });
                },
              });
            }}
          />
        ) : (
          <Field
            label={copy.type}
            value={type?.name ?? (typeId ? copy.unknownType : copy.none)}
            editable={false}
            help={offline ? undefined : copy.typeUnavailable}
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
        {canChoosePlace ? (
          <ChoiceField
            label={copy.location}
            value={locationPath}
            onPress={() => setPlacePicker("location")}
          />
        ) : (
          <Field
            label={copy.location}
            value={locationPath}
            editable={false}
            wraps
          />
        )}
        {canChoosePlace ? (
          <ChoiceField
            label={copy.optionalParent}
            value={chosenParent?.name ?? copy.none}
            onPress={() => setPlacePicker("parent")}
          />
        ) : (
          <Field
            label={copy.parent}
            value={chosenParent?.name ?? copy.none}
            editable={false}
            wraps
          />
        )}
      </FieldGroup>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {type ? copy.typeFields(type.name) : copy.nameplate}
      </HumText>
      <FieldGroup>
        {nameplateFields.map((key) => {
          const label = nameplateLabels[key];
          const marker =
            key === "installed_on"
              ? { label, help: copy.dateHint, n: undefined }
              : nameplateFieldReview(
                  plateForm,
                  key,
                  label,
                  nameplate[key],
                  (read) => read,
                );
          return (
            <Field
              key={key}
              label={marker.label}
              value={nameplate[key]}
              highlighted={marker.n !== undefined && marker.n === selected}
              onFocus={() => setSelected(marker.n)}
              onChangeText={(value) =>
                dispatch({
                  kind: "edit",
                  key: key === "installed_on" ? undefined : key,
                  update: (was) => ({
                    ...was,
                    nameplate: { ...was.nameplate, [key]: value },
                  }),
                })
              }
              error={
                submitted && nameplateErrors[key]
                  ? key === "installed_on"
                    ? copy.date
                    : copy.long
                  : undefined
              }
              help={marker.help}
              mono={key === "serial_number"}
              wraps={key !== "installed_on"}
            />
          );
        })}
        {editedFields?.live.map(({ field, value }) => entry(field, value))}
      </FieldGroup>
      {start ? (
        <>
          <View style={styles.chipRow}>
            <HumText
              type="title-section"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {criticalityCopy.criticality}
            </HumText>
            <CritChip level={criticalityLevel(start.criticality)} />
          </View>
          <HumText type="body" color={colors.textSecondary}>
            {previewLine(start.criticality_source)}
          </HumText>
        </>
      ) : null}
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
      {placePicker ? (
        <Picker
          visible
          allowCustom={false}
          title={
            placePicker === "location" ? copy.pickLocation : copy.pickParent
          }
          searchLabel={
            placePicker === "location" ? copy.findLocation : copy.findParent
          }
          options={placeOptions.ids}
          selected={
            placePicker === "location"
              ? placement.locationId
              : (placement.parentId ?? "")
          }
          labelOf={placeOptions.labelOf}
          detailOf={placeOptions.detailOf}
          empty={copy.noMatchingPlaces}
          onPick={(id) => {
            if (!placeOptions.ids.includes(id)) return;
            setPlacement((current) =>
              placePicker === "location"
                ? selectLocation(current, id)
                : { ...current, parentId: id || null },
            );
            setPlacePicker(null);
          }}
          onClose={() => setPlacePicker(null)}
        />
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

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
  },
});
