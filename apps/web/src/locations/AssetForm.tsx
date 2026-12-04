import {
  type AssetTypeField,
  assetFieldsOf,
  assetNameProblem,
  assetStateLabels,
  creatableAssetStates,
  fieldDraftOf,
  formatAssetValue,
  isAssetState,
  nameplateFields,
  pickableAssetTypes,
  startingCriticality,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
  assetWrite,
  availableAssetParents,
  changeAssetDraftLocation,
  openAssetDraft,
} from "../assets-model.ts";
import { previewLine } from "../criticality-model.ts";
import { locationsCopy } from "../locations-copy.ts";
import { matches } from "../locations-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { CritChip } from "./AssetPage.tsx";
import type { Assets } from "./useAssets.ts";

export const formId = "asset-edit-form";
const parentOptionLimit = 100;

const failureMessage = (failure: AssetsFailure): string => {
  switch (failure.error) {
    case "role_refused":
      return words.writeRefused;
    case "asset_retired":
      return words.retired;
    case "not_found":
      return words.assetGone;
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
}: {
  target: AssetFormTarget;
  assets: Assets;
  siteName: string;
  onSaved: (text: string) => void;
  onSaving: (busy: boolean) => void;
  onAddLocation?: () => void;
}) {
  const [draft, setDraft] = useState(() => openAssetDraft(target));
  const [parentQuery, setParentQuery] = useState("");
  const [problems, setProblems] = useState<AssetProblems>({});
  const [failure, setFailure] = useState<AssetsFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const focusSummary = useRef(false);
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

  useEffect(() => {
    if (name.current) name.current.focus();
    else title.current?.focus();
  }, []);
  useEffect(() => {
    if (!focusSummary.current || Object.keys(problems).length === 0) return;
    focusSummary.current = false;
    summary.current?.focus();
  }, [problems]);
  useEffect(() => {
    if (assets.online)
      setFailure((was) => (was?.error === "no_connection" ? null : was));
  }, [assets.online]);

  const reportProblems = (next: AssetProblems) => {
    focusSummary.current = true;
    setProblems(next);
  };
  const updateName = (value: string) => {
    setDraft((was) => ({ ...was, name: value }));
    if (problems.name && assetNameProblem(value) === null) {
      const next = { ...problems };
      delete next.name;
      setProblems(next);
    }
  };

  const updateField = (id: string, value: string) => {
    setDraft((was) => ({ ...was, fields: { ...was.fields, [id]: value } }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current || !assets.online || !assets.mayEdit) return;
    const write = assetWrite(target, draft, type);
    if (!write.ok || (mayChooseParent && draft.parentId && !selectedParent)) {
      const next = write.ok ? {} : write.problems;
      if (mayChooseParent && draft.parentId && !selectedParent)
        next.parent = words.parentGone;
      reportProblems(next);
      return;
    }
    sending.current = true;
    setProblems({});
    setFailure(null);
    setSaving(true);
    onSaving(true);
    try {
      const result = await assets.save(target, write);
      if (!result) return;
      if (result.ok)
        onSaved(
          creating
            ? words.created(result.value.name)
            : words.updated(result.value.name),
        );
      else {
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
    }) => ReactNode,
    help?: string,
    required = false,
  ) => {
    const id = fieldId(field);
    const problem = problems[field];
    return (
      <div className="hum-field asset-control" key={field}>
        <label htmlFor={id}>
          {label}
          {required ? (
            <span className="asset-field-note"> · {words.required}</span>
          ) : null}
        </label>
        {render({
          id,
          className: "hum-input",
          "aria-invalid": Boolean(problem),
          "aria-describedby": help || problem ? `${id}-note` : undefined,
        })}
        {help || problem ? (
          <div id={`${id}-note`}>
            {problem ? <p className="hum-field-error">{problem}</p> : null}
            {help ? <p className="asset-field-note">{help}</p> : null}
          </div>
        ) : null}
      </div>
    );
  };

  const extraControl = (field: AssetTypeField) => {
    const originalValue = savedValues[field.id];
    const removedChoice =
      field.kind === "choice" &&
      field.options?.some(
        (option) => option.id === originalValue && option.removed,
      );
    const value = draft.fields[field.id] ?? fieldDraftOf(originalValue);
    return control(
      field.id,
      field.name,
      (props) => {
        if (removedChoice && originalValue !== undefined)
          return (
            <input
              {...props}
              readOnly
              value={formatAssetValue(field, originalValue)}
            />
          );
        if (field.kind === "boolean" || field.kind === "choice")
          return (
            <select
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
            </select>
          );
        return (
          <input
            {...props}
            type={field.kind === "date" ? "date" : "text"}
            inputMode={field.kind === "number" ? "decimal" : undefined}
            aria-required={field.required}
            value={value}
            onChange={(event) => updateField(field.id, event.target.value)}
          />
        );
      },
      removedChoice ? words.removedChoice : field.unit,
      field.required,
    );
  };

  return (
    <form id={formId} className="asset-form" onSubmit={submit} noValidate>
      <h1 className="hum-type-title-page loc-name" ref={title} tabIndex={-1}>
        {heading}
      </h1>
      {offline ? (
        <div role="status" className="loc-offline">
          <Icon id="wifi-off" size={16} />
          <div>
            <p className="loc-offline-title">{words.offline}</p>
            <p>{words.offlineDraft}</p>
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
      {Object.keys(problems).length > 0 ? (
        <div
          role="alert"
          tabIndex={-1}
          ref={summary}
          className="asset-form-problem"
        >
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
        <section className="asset-form-section">
          <h2 className="hum-type-title-section">{words.basics}</h2>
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
                  onChange={(event) => updateName(event.target.value)}
                />
              ),
              undefined,
              true,
            )}
            {control("code", words.code, (props) => (
              <input
                {...props}
                className="hum-input loc-code"
                readOnly
                value={original?.code ?? words.codeGiven}
              />
            ))}
            {control(
              "type",
              words.type,
              (props) => (
                <select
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
                </select>
              ),
              words.typeHelp,
            )}
            {creating
              ? control("state", words.state, (props) => (
                  <select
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
                  </select>
                ))
              : null}
            {control(
              "location",
              words.place,
              (props) =>
                !creating || parent ? (
                  <input
                    {...props}
                    readOnly
                    value={locationPath(draft.locationId)}
                  />
                ) : (
                  <select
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
                  </select>
                ),
              !creating
                ? words.placeHelp
                : places.length === 0
                  ? words.formLocationFirst
                  : undefined,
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
              {mayChooseParent
                ? control(
                    "parent",
                    words.optionalParent,
                    (props) => (
                      <select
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
                      </select>
                    ),
                    parentQuery.trim() && visibleParents.length === 0
                      ? words.noParentMatches
                      : words.parentHelp,
                  )
                : control("parent", words.parent, (props) => (
                    <input
                      {...props}
                      readOnly
                      value={parent?.name ?? words.noParent}
                    />
                  ))}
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
        <section className="asset-form-section">
          <div className="asset-section-title">
            <h2 className="hum-type-title-section">
              {type ? words.typeFields(type.name) : words.nameplate}
            </h2>
            {type ? <p>{words.fromType(type.name)}</p> : null}
          </div>
          <div className="asset-form-grid">
            {nameplateFields.map((field) =>
              control(field, nameplateLabels[field], (props) => (
                <input
                  {...props}
                  type={field === "installed_on" ? "date" : "text"}
                  value={draft.nameplate[field]}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      nameplate: {
                        ...draft.nameplate,
                        [field]: event.target.value,
                      },
                    })
                  }
                />
              )),
            )}
            {typeFields?.live.map(({ field }) => extraControl(field))}
          </div>
        </section>
        {start ? (
          <section className="asset-form-section">
            <div className="asset-section-title">
              <h2 className="hum-type-title-section">
                {criticalityCopy.criticality}
              </h2>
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
}
