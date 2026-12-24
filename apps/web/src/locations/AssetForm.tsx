import {
  type AssetTypeField,
  assetFieldsOf,
  assetStateLabels,
  creatableAssetStates,
  fieldDraftOf,
  formatAssetValue,
  isAssetState,
  type NameplateKey,
  nameplateFields,
  pickableAssetTypes,
  startingCriticality,
} from "@hum/session";
import {
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { DateField } from "@/date-field.tsx";
import { Select } from "@/select.tsx";
import type { AssetsFailure } from "../assets-api.ts";
import {
  criticalityCopy,
  nameplateLabels,
  assetsCopy as words,
} from "../assets-copy.ts";
import {
  type AssetFormTarget,
  type AssetProblems,
  answerProblems,
  assetDraftValue,
  assetWrite,
  availableAssetParents,
  changeAssetDraftLocation,
  openAssetDraft,
} from "../assets-model.ts";
import { previewLine } from "../criticality-model.ts";
import { createDocumentsApi } from "../documents-api.ts";
import { locationsCopy } from "../locations-copy.ts";
import { matches } from "../locations-model.ts";
import { nameplateCopy as plateWords } from "../nameplate-copy.ts";
import { attachNameplatePhoto } from "../nameplate-keep.ts";
import {
  awaitsReading,
  bannerOf,
  boxesOf,
  type FieldMark,
  fieldMarkOf,
  fieldState,
  marksOf,
  nameplateInputOf,
  nameplateReducer,
  openNameplateForm,
  type PlatePhoto,
  panelViewOf,
  readValueText,
} from "../nameplate-model.ts";
import { platePhotoOf } from "../nameplate-photo.ts";
import { FieldValue } from "../shell/FieldValue.tsx";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { CritChip } from "./AssetPage.tsx";
import { NameplatePanel } from "./NameplatePanel.tsx";
import type { Assets } from "./useAssets.ts";

export const formId = "asset-edit-form";
const parentOptionLimit = 100;
const documents = createDocumentsApi();

const failureMessage = (failure: AssetsFailure): string => {
  switch (failure.error) {
    case "role_refused":
      return words.writeRefused;
    case "asset_retired":
      return words.retired;
    case "not_found":
      return words.assetGone;
    case "nameplate_read_not_found":
      return plateWords.readingUnavailable;
    case "asset_location_missing":
    case "asset_location_other_site":
      return words.placeGone;
    case "asset_parent_missing":
    case "asset_parent_other_site":
    case "asset_parent_other_location":
    case "asset_parent_retired":
      return words.parentGone;
    case "asset_type_archived":
    case "asset_type_other_organisation":
    case "asset_value_unknown_field":
    case "asset_value_field_removed":
      return words.chooseAnotherType;
    default:
      return words.writeFailed;
  }
};

export function AssetForm({
  target,
  assets,
  siteName,
  onSaved,
  onSaving,
  onAddLocation,
  onAiMarks,
}: {
  target: AssetFormTarget;
  assets: Assets;
  siteName: string;
  onSaved: (text: string) => void;
  onSaving: (busy: boolean) => void;
  onAddLocation?: () => void;
  /** How many fields are still marked AI: the primary reads Confirm and add asset while any are. */
  onAiMarks?: (marked: number) => void;
}) {
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [plate, dispatch] = useReducer(nameplateReducer, target, (t) =>
    openNameplateForm(openAssetDraft(t)),
  );
  const { draft } = plate;
  const setDraft = (update: SetStateAction<typeof draft>) =>
    dispatch({
      kind: "edit",
      update: typeof update === "function" ? update : () => update,
    });
  const [reads, setReads] = useState<boolean | null>(null);
  const [paired, setPaired] = useState<number | null>(null);
  const readSeq = useRef(0);
  const photoSeq = useRef(0);
  const reader = useRef<AbortController | null>(null);
  const [parentQuery, setParentQuery] = useState("");
  const [refused, setRefused] = useState({
    problems: {} as AssetProblems,
    draft,
  });
  const [listsProblems, setListsProblems] = useState(false);
  const [failure, setFailure] = useState<AssetsFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const base = useId();
  const fieldId = (field: string) => `${base}-${field}`;
  const original = target.kind === "edit" ? target.detail : null;
  const creating = target.kind === "create";
  const parent =
    target.kind === "create"
      ? target.parent
      : assets.activeAsset?.parent_id
        ? assets.tree.get(assets.activeAsset.parent_id)
        : null;
  const mayChooseParent = creating && !parent;
  const choices = useMemo(
    () =>
      mayChooseParent && draft.locationId
        ? availableAssetParents(assets.tree, draft.locationId)
        : [],
    [mayChooseParent, draft.locationId, assets.tree],
  );
  const selectedParent = useMemo(
    () => choices.find((row) => row.id === draft.parentId),
    [choices, draft.parentId],
  );
  const visibleParents = useMemo(() => {
    const rows = choices
      .filter((row) => matches(row, parentQuery))
      .slice(0, parentOptionLimit);
    if (selectedParent && !rows.includes(selectedParent))
      rows.unshift(selectedParent);
    return rows;
  }, [choices, parentQuery, selectedParent]);
  const place = assets.tree.locations.get(draft.locationId);
  const locationPath = (id: string) =>
    locationsCopy.fullPath([
      ...assets.tree.locations.path(id).map((row) => row.name),
      assets.tree.locations.get(id)?.name ?? "",
    ]);
  const type = assets.assetTypes.get(draft.typeId);
  const savedValues =
    original?.asset_type_id === draft.typeId ? original.field_values : {};
  const typeFields = type ? assetFieldsOf(type, savedValues) : null;
  const start = creating
    ? startingCriticality(parent ?? selectedParent ?? null, type ?? null)
    : null;
  const heading = original
    ? words.editName(original.name)
    : parent
      ? words.addChildTo(parent.name)
      : words.newAssetIn(place?.name ?? siteName);
  const places = assets.locationRows;
  const availableTypes = pickableAssetTypes(assets.catalog ?? []);
  const labels: Record<string, string> = {
    name: words.name,
    type: words.type,
    location: words.place,
    parent: words.parent,
    ...nameplateLabels,
    ...Object.fromEntries(
      type?.fields.map((field) => [field.id, field.name]) ?? [],
    ),
  };
  const offline = !assets.online || failure?.error === "no_connection";
  const withPhoto = creating && assets.mayEdit;
  const marks = marksOf(plate);
  const banner = bannerOf(plate);
  const panel = panelViewOf(plate, {
    reads: reads !== false,
    online: assets.online,
  });
  const typeName = (id: string) => assets.assetTypes.get(id)?.name;
  const plateKeys: NameplateKey[] = [
    "asset_type",
    "make",
    "model",
    "serial_number",
    ...(type?.fields.map((f) => `field:${f.id}` as const) ?? []),
  ];

  useEffect(() => {
    if (name.current) name.current.focus();
    else title.current?.focus();
  }, []);
  useEffect(() => {
    if (assets.online)
      setFailure((was) => (was?.error === "no_connection" ? null : was));
  }, [assets.online]);
  const { nameplateAvailability } = assets;
  useEffect(() => {
    if (!withPhoto || !assets.online) return;
    let live = true;
    void nameplateAvailability().then((result) => {
      if (live && result.ok) setReads(result.value.reading);
    });
    return () => {
      live = false;
    };
  }, [withPhoto, assets.online, nameplateAvailability]);
  useEffect(
    () => () => {
      photoSeq.current += 1;
      reader.current?.abort();
    },
    [],
  );
  const photoUrl = plate.panel.kind === "photo" ? plate.panel.photo.url : null;
  useEffect(
    () => () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    },
    [photoUrl],
  );
  useEffect(() => {
    onAiMarks?.(marks.size);
  }, [onAiMarks, marks.size]);

  const read = (photo: PlatePhoto) => {
    reader.current?.abort();
    const seq = ++readSeq.current;
    const controller = new AbortController();
    reader.current = controller;
    dispatch({ kind: "read_started", seq });
    void assets
      .readNameplate(photo.base64, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.ok) {
          dispatch({
            kind: "read_answered",
            seq,
            reading: result.value,
            typeOf: (id) => availableTypes.find((item) => item.id === id),
          });
          return;
        }
        if (result.error.error === "ai_off") setReads(false);
        dispatch({
          kind: "read_failed",
          seq,
          offline:
            result.error.error === "no_connection" ||
            result.error.error === "ai_off",
        });
      });
  };
  const choosePhoto = async (file: File) => {
    const seq = ++photoSeq.current;
    reader.current?.abort();
    const photo = await platePhotoOf(file);
    if (seq !== photoSeq.current) {
      if (photo) URL.revokeObjectURL(photo.url);
      return;
    }
    reader.current?.abort();
    if (!photo) {
      dispatch({ kind: "undecodable" });
      return;
    }
    dispatch({ kind: "photo", photo });
    const lastRead = readSeq.current;
    let canRead = reads;
    if (canRead === null && assets.online) {
      const avail = await assets.nameplateAvailability();
      if (seq !== photoSeq.current) return;
      if (avail.ok) {
        canRead = avail.value.reading;
        setReads(canRead);
      }
    }
    if (canRead === true && assets.online && lastRead === readSeq.current)
      read(photo);
  };
  const stopReading = () => {
    reader.current?.abort();
    dispatch({ kind: "stop" });
  };
  const removePhoto = () => {
    photoSeq.current += 1;
    reader.current?.abort();
    dispatch({ kind: "remove" });
  };

  const write = assetWrite(target, draft, type);
  const check = useFieldCheck({
    ...(write.ok ? {} : write.problems),
    ...(mayChooseParent && draft.parentId && !selectedParent
      ? { parent: words.parentGone }
      : {}),
  });
  // What the server refused stands until that field is changed.
  const problems: AssetProblems = {
    ...Object.fromEntries(
      Object.entries(refused.problems).filter(
        ([field]) =>
          assetDraftValue(draft, field) ===
          assetDraftValue(refused.draft, field),
      ),
    ),
    ...check.problems,
  };
  if (listsProblems && Object.keys(problems).length === 0)
    setListsProblems(false);
  const reportProblems = (next?: AssetProblems) => {
    flushSync(() => {
      check.askAll();
      if (next) setRefused({ problems: next, draft });
      setListsProblems(true);
    });
    focusFirstWrong(form.current);
  };

  const updateField = (id: string, value: string) => {
    setDraft((was) => ({ ...was, fields: { ...was.fields, [id]: value } }));
  };
  const proposal = panel.kind === "proposal" ? plate.panel : null;
  const alsoOnPlate =
    proposal?.kind === "photo" &&
    proposal.read.kind === "read" &&
    !proposal.read.cleared
      ? proposal.read.result.also_on_plate
      : [];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !assets.online || !assets.mayEdit) return;
    if (!write.ok || (mayChooseParent && draft.parentId && !selectedParent)) {
      reportProblems();
      return;
    }
    sending.current = true;
    setRefused({ problems: {}, draft });
    setListsProblems(false);
    setFailure(null);
    setSaving(true);
    onSaving(true);
    const nameplate = nameplateInputOf(plate);
    const photo =
      keepPhoto && plate.panel.kind === "photo" ? plate.panel.photo : null;
    let photoFailed = false;
    try {
      const result = await assets.save(
        target,
        write.kind === "create" && nameplate
          ? { ...write, body: { ...write.body, nameplate } }
          : write,
        photo
          ? async ({ id }) => {
              photoFailed =
                (await attachNameplatePhoto(id, photo.base64, documents)) ===
                "failed";
            }
          : undefined,
      );
      if (!result) return;
      if (result.ok) {
        const message = creating
          ? words.created(result.value.name)
          : words.updated(result.value.name);
        onSaved(
          photoFailed ? `${message} ${plateWords.keepPhotoFailed}` : message,
        );
      } else {
        const fieldProblems = answerProblems(result.error);
        if (fieldProblems) reportProblems(fieldProblems);
        else setFailure(result.error);
      }
    } finally {
      sending.current = false;
      setSaving(false);
      onSaving(false);
    }
  };

  const control = (
    field: string,
    label: string,
    render: (props: {
      id: string;
      className: string;
      "aria-invalid": boolean;
      "aria-describedby"?: string;
      placeholder?: string;
      onMouseEnter?: () => void;
      onMouseLeave?: () => void;
      onFocus?: () => void;
      onBlur: (event: FocusEvent) => void;
    }) => ReactNode,
    help?: string,
    required = false,
    plateKey?: NameplateKey,
  ) => {
    const id = fieldId(field);
    const problem = problems[field];
    const mark = plateKey ? fieldMarkOf(plate, plateKey) : null;
    const filled = plateKey !== undefined && mark?.kind !== "not_read" && mark;
    const markNote = mark ? markHelp(mark, label, plateKey) : null;
    const note = help || problem || markNote;
    const pairHandlers = mark
      ? {
          onMouseEnter: () => setPaired(mark.n),
          onMouseLeave: () => setPaired(null),
          onFocus: () => setPaired(mark.n),
        }
      : {};
    return (
      <div
        className={`hum-field asset-control${mark && paired === mark.n ? " is-paired" : ""}`}
        key={field}
      >
        <label htmlFor={id} className="hum-label plate-label">
          <span>
            {label}
            {required ? (
              <span className="asset-field-note"> · {words.required}</span>
            ) : null}
          </span>
          {filled ? (
            <span
              className={`plate-chip${mark.kind === "ai" ? "" : " is-gone"}`}
              aria-hidden={mark.kind !== "ai"}
            >
              <span aria-hidden="true">{plateWords.aiChip(mark.n)}</span>
              <span className="sr-only">{plateWords.aiChipLabel(mark.n)}</span>
            </span>
          ) : mark?.kind === "not_read" ? (
            <span className="plate-chip is-not-read">
              {plateWords.notReadChip(mark.n)}
            </span>
          ) : null}
        </label>
        {render({
          id,
          className: `hum-input${mark?.kind === "ai" ? " is-ai" : mark?.kind === "not_read" ? " is-not-read" : ""}${plateKey && awaitsReading(plate, plateKey) ? " is-awaiting" : ""}`,
          "aria-invalid": Boolean(problem),
          "aria-describedby": note ? `${id}-note` : undefined,
          ...(mark?.kind === "not_read"
            ? { placeholder: plateWords.notReadPlaceholder }
            : {}),
          ...pairHandlers,
          onBlur: (event) => {
            if (mark) setPaired(null);
            check.leave(field, event, assetDraftValue(draft, field));
          },
        })}
        {note ? (
          <div id={`${id}-note`}>
            {problem ? (
              <p className="hum-field-error" role="alert">
                {problem}
              </p>
            ) : null}
            {markNote ? <p className="hum-field-help">{markNote}</p> : null}
            {help ? <p className="hum-field-help">{help}</p> : null}
          </div>
        ) : null}
      </div>
    );
  };

  const markHelp = (
    mark: FieldMark,
    label: string,
    key: NameplateKey | undefined,
  ): string | null => {
    if (mark.kind === "edited" && key)
      return plateWords.editedHelp(
        readValueText(key, mark.read, type, typeName),
      );
    if (mark.kind === "not_read")
      return plateWords.notReadHelp(label.toLowerCase(), mark.reason);
    return null;
  };

  /** A box on the photo was chosen: focus the field it pairs with. */
  const focusMarked = (n: number) => {
    const key = plateKeys.find((k) => fieldMarkOf(plate, k)?.n === n);
    if (!key) return;
    const control =
      key === "asset_type"
        ? "type"
        : key.startsWith("field:")
          ? key.slice("field:".length)
          : key;
    document.getElementById(fieldId(control))?.focus();
  };

  const extraControl = (field: AssetTypeField) => {
    const originalValue = savedValues[field.id];
    const removedChoice =
      field.kind === "choice" &&
      field.options?.some(
        (option) => option.id === originalValue && option.removed,
      );
    if (removedChoice && originalValue !== undefined)
      return (
        <FieldValue
          key={field.id}
          label={field.name}
          help={words.removedChoice}
        >
          {formatAssetValue(field, originalValue)}
        </FieldValue>
      );
    const value = draft.fields[field.id] ?? fieldDraftOf(originalValue);
    return control(
      field.id,
      field.name,
      (props) => {
        if (field.kind === "boolean" || field.kind === "choice")
          return (
            <Select
              {...props}
              value={value}
              aria-required={field.required}
              onChange={(event) => updateField(field.id, event.target.value)}
            >
              <option value="">{words.notSet}</option>
              {field.kind === "boolean" ? (
                <>
                  <option value="true">{words.yes}</option>
                  <option value="false">{words.no}</option>
                </>
              ) : (
                field.options
                  ?.filter((option) => !option.removed)
                  .map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))
              )}
            </Select>
          );
        if (field.kind === "date")
          return (
            <DateField
              {...props}
              className={fieldState(props.className)}
              aria-required={field.required}
              value={value}
              onChange={(event) => updateField(field.id, event.target.value)}
            />
          );
        return (
          <UnitInput
            {...props}
            unit={field.unit}
            inputMode={field.kind === "number" ? "decimal" : undefined}
            aria-required={field.required}
            value={value}
            onChange={(event) => updateField(field.id, event.target.value)}
          />
        );
      },
      undefined,
      field.required,
      creating ? `field:${field.id}` : undefined,
    );
  };

  const formView = (
    <form
      ref={form}
      id={formId}
      className="asset-form form-page"
      onSubmit={submit}
      noValidate
    >
      <h1 className="hum-type-title-page loc-name" ref={title} tabIndex={-1}>
        {heading}
      </h1>
      {panel.kind === "unreadable" ? (
        <p className="plate-subtitle">{plateWords.nothingRead}</p>
      ) : null}
      {offline ? (
        <div role="status" className="loc-offline">
          <Icon id="wifi-off" size={16} />
          <div>
            <p className="loc-offline-title">{words.offline}</p>
            <p>{withPhoto ? plateWords.offlineIntro : words.offlineDraft}</p>
          </div>
          {assets.online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setFailure(null);
                assets.reload();
              }}
            >
              {words.retry}
            </button>
          ) : null}
        </div>
      ) : null}
      {failure && failure.error !== "no_connection" ? (
        <p className="hum-field-error asset-form-problem" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
      {listsProblems ? (
        <div className="asset-form-problem">
          <p>{words.problems}</p>
          <ul>
            {Object.entries(problems).map(([id, problem]) => (
              <li key={id}>
                <a
                  href={`#${fieldId(id)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(fieldId(id))?.focus();
                  }}
                >
                  {labels[id] ?? problem}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {banner ? (
        <section className="plate-banner" aria-live="polite">
          <div>
            <p className="plate-banner-title">
              {plateWords.bannerTitle(banner.read)}
            </p>
            <p>
              {banner.changed
                ? plateWords.bannerMarked(banner.marked)
                : plateWords.bannerBody}
            </p>
            {banner.marked > 0 ? (
              <p className="plate-muted">
                {plateWords.confirmNote(banner.marked)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="plate-link plate-clear"
            onClick={() => dispatch({ kind: "clear" })}
          >
            {plateWords.clear}
          </button>
        </section>
      ) : panel.kind === "proposal" && panel.cleared ? (
        <section className="plate-banner is-cleared" aria-live="polite">
          <div>
            <p className="plate-banner-title">{plateWords.clearedTitle}</p>
            <p>{plateWords.clearedBody}</p>
          </div>
        </section>
      ) : null}
      {assets.catalogFailed ? (
        <div className="loc-failed" role="alert">
          <p>{words.typeUnavailable}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={assets.reload}
          >
            {words.retry}
          </button>
        </div>
      ) : null}
      <fieldset disabled={saving}>
        <section className="form-panel">
          <h2>{words.basics}</h2>
          <div className="asset-form-grid">
            {control(
              "name",
              words.name,
              (props) => (
                <input
                  {...props}
                  ref={name}
                  aria-required="true"
                  value={draft.name}
                  onChange={(event) => {
                    const { value } = event.target;
                    setDraft((was) => ({ ...was, name: value }));
                  }}
                />
              ),
              undefined,
              true,
            )}
            <FieldValue label={words.code}>
              {original ? (
                <span className="loc-code">{original.code}</span>
              ) : (
                words.codeGiven
              )}
            </FieldValue>
            {control(
              "type",
              words.type,
              (props) => (
                <Select
                  {...props}
                  disabled={!assets.catalog}
                  value={draft.typeId}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      typeId: event.target.value,
                      fields: {},
                    })
                  }
                >
                  <option value="">{words.noType}</option>
                  {draft.typeId &&
                  !availableTypes.some((item) => item.id === draft.typeId) ? (
                    <option value={draft.typeId} disabled>
                      {type?.name ?? words.typeUnavailable}
                    </option>
                  ) : null}
                  {availableTypes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              ),
              words.typeHelp,
              false,
              creating ? "asset_type" : undefined,
            )}
            {creating
              ? control("state", words.state, (props) => (
                  <Select
                    {...props}
                    value={draft.state}
                    onChange={(event) => {
                      const state = event.target.value;
                      if (isAssetState(state)) setDraft({ ...draft, state });
                    }}
                  >
                    {creatableAssetStates.map((state) => (
                      <option key={state} value={state}>
                        {assetStateLabels[state]}
                      </option>
                    ))}
                  </Select>
                ))
              : null}
            {!creating || parent ? (
              <FieldValue
                label={words.place}
                help={creating ? undefined : words.placeHelp}
              >
                {locationPath(draft.locationId)}
              </FieldValue>
            ) : (
              control(
                "location",
                words.place,
                (props) => (
                  <Select
                    {...props}
                    aria-required="true"
                    value={draft.locationId}
                    onChange={(event) => {
                      const locationId = event.target.value;
                      setDraft((was) =>
                        changeAssetDraftLocation(was, locationId),
                      );
                      setParentQuery("");
                    }}
                  >
                    <option value="">{words.chooseLocation}</option>
                    {places.map((row) => (
                      <option key={row.id} value={row.id}>
                        {locationPath(row.id)}
                      </option>
                    ))}
                  </Select>
                ),
                places.length === 0 ? words.formLocationFirst : undefined,
              )
            )}
            <div className="hum-field asset-control">
              {mayChooseParent && choices.length > parentOptionLimit ? (
                <input
                  type="search"
                  className="hum-input"
                  aria-label={words.findParent}
                  placeholder={words.findParent}
                  value={parentQuery}
                  onChange={(event) => setParentQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    document.getElementById(fieldId("parent"))?.focus();
                  }}
                />
              ) : null}
              {mayChooseParent ? (
                control(
                  "parent",
                  words.optionalParent,
                  (props) => (
                    <Select
                      {...props}
                      disabled={!draft.locationId}
                      value={draft.parentId ?? ""}
                      onChange={(event) => {
                        const parentId = event.target.value || null;
                        setDraft((was) => ({ ...was, parentId }));
                      }}
                    >
                      <option value="">{words.noParent}</option>
                      {draft.parentId && !selectedParent ? (
                        <option disabled value={draft.parentId}>
                          {words.parentGone}
                        </option>
                      ) : null}
                      {visibleParents.map((row) => {
                        const above = row.parent_id
                          ? assets.tree.get(row.parent_id)
                          : undefined;
                        return (
                          <option key={row.id} value={row.id}>
                            {above ? `${above.name} › ` : ""}
                            {row.name} · {row.code}
                          </option>
                        );
                      })}
                    </Select>
                  ),
                  parentQuery.trim() && visibleParents.length === 0
                    ? words.noParentMatches
                    : words.parentHelp,
                )
              ) : (
                <FieldValue label={words.parent}>
                  {parent?.name ?? words.noParent}
                </FieldValue>
              )}
            </div>
          </div>
          {places.length === 0 && onAddLocation ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onAddLocation}
            >
              {locationsCopy.addLocation}
            </button>
          ) : null}
        </section>
        <section className="form-panel">
          <div className="form-panel-head">
            <h2>{type ? words.typeFields(type.name) : words.nameplate}</h2>
            {type ? <p>{words.fromType(type.name)}</p> : null}
          </div>
          <div className="asset-form-grid">
            {nameplateFields.map((field) =>
              control(
                field,
                nameplateLabels[field],
                (props) => {
                  const shared = {
                    value: draft.nameplate[field],
                    onChange: (event: { target: { value: string } }) => {
                      const { value } = event.target;
                      setDraft((was) => ({
                        ...was,
                        nameplate: { ...was.nameplate, [field]: value },
                      }));
                    },
                  };
                  return field === "installed_on" ? (
                    <DateField
                      {...props}
                      className={fieldState(props.className)}
                      {...shared}
                    />
                  ) : (
                    <input {...props} {...shared} />
                  );
                },
                undefined,
                false,
                creating && field !== "installed_on" ? field : undefined,
              ),
            )}
            {typeFields?.live.map(({ field }) => extraControl(field))}
          </div>
          {alsoOnPlate.length > 0 ? (
            <div className="plate-also">
              <p className="plate-also-title">{plateWords.alsoTitle}</p>
              <p className="plate-also-values">{alsoOnPlate.join(" · ")}</p>
              <p className="plate-muted">
                {plateWords.alsoBody(type?.name ?? null)}
              </p>
            </div>
          ) : null}
        </section>
        {start ? (
          <section className="form-panel">
            <div className="form-panel-head">
              <h2>{criticalityCopy.criticality}</h2>
            </div>
            <ul className="at-chips asset-chips">
              <li>
                <CritChip answers={start.criticality} />
              </li>
              <li className="at-chip-note">
                {previewLine(start.criticality_source)}
              </li>
            </ul>
          </section>
        ) : null}
      </fieldset>
    </form>
  );

  if (!withPhoto) return formView;
  return (
    <div className="plate-layout">
      <NameplatePanel
        view={panel}
        boxes={boxesOf(plate)}
        active={paired}
        siteName={siteName}
        onActive={setPaired}
        onBox={focusMarked}
        onChoose={(file) => void choosePhoto(file)}
        onRead={() => {
          if (plate.panel.kind === "photo") read(plate.panel.photo);
        }}
        onStop={stopReading}
        onRemove={removePhoto}
        keepPhoto={{
          checked: keepPhoto,
          disabled: saving || !assets.online,
          set: setKeepPhoto,
        }}
      />
      {formView}
    </div>
  );
}
