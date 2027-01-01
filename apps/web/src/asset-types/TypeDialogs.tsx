import { t } from "@hum/i18n/web";
import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeField,
  assetTypeDrawings,
  assetTypeNameProblem,
  assetTypeProblemMessages,
  type CreateAssetType,
  type CriticalityQuestion,
  criticalityAnchors,
  criticalityLabels,
  criticalityQuestions,
  drawingName,
  type FieldKind,
  fieldKindLabels,
  fieldKinds,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Checkbox } from "@/checkbox.tsx";
import { RadioChoice, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import {
  completeAnswers,
  type DraftAnswers,
  type DraftProblem,
  type DraftSpot,
  type FieldDraft,
  fieldDraft,
  fieldInput,
  fieldProblems,
  levelSummary,
  removalImpact,
  serverDraftProblem,
  sortTypes,
} from "../asset-types-model.ts";
import { focusFirstField, useModalDialog } from "../modal-dialog.ts";
import { FieldValue } from "../shell/FieldValue.tsx";
import { focusAfterAnswer, focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { submitInPlace } from "../submit-in-place.ts";
import { Drawing } from "./Drawing.tsx";
import type { WriteOutcome } from "./useAssetTypes.ts";

export type TypeDialogMode =
  | { kind: "new"; name?: string }
  | { kind: "edit-type"; typeId: string }
  | { kind: "add-field"; typeId: string }
  | { kind: "edit-field"; typeId: string; fieldId: string }
  | { kind: "remove-field"; typeId: string; fieldId: string }
  | { kind: "defaults"; typeId: string }
  | { kind: "archive"; typeId: string };

type Change = (
  target: AssetType,
  command: AssetTypeCommand,
  what: string,
  done: string,
) => Promise<WriteOutcome>;

interface Shared {
  organisation: string;
  siteName: string;
  online: boolean;
  onClose: () => void;
}

export function TypeDialog({
  mode,
  types,
  onChange,
  onCreate,
  ...shared
}: Shared & {
  mode: TypeDialogMode;
  types: readonly AssetType[];
  onChange: Change;
  onCreate: (input: CreateAssetType) => Promise<WriteOutcome>;
}) {
  if (mode.kind === "new")
    return (
      <NewTypeDialog
        {...shared}
        types={types}
        name={mode.name ?? ""}
        onCreate={onCreate}
      />
    );
  const type = types.find((t) => t.id === mode.typeId);
  if (!type) return null;
  switch (mode.kind) {
    case "edit-type":
      return <EditTypeDialog {...shared} type={type} onChange={onChange} />;
    case "add-field":
      return <FieldDialog {...shared} type={type} onChange={onChange} />;
    case "edit-field": {
      const field = type.fields.find((f) => f.id === mode.fieldId);
      return field ? (
        <FieldDialog
          {...shared}
          type={type}
          field={field}
          onChange={onChange}
        />
      ) : null;
    }
    case "remove-field": {
      const field = type.fields.find((f) => f.id === mode.fieldId);
      return field ? (
        <RemoveFieldDialog
          {...shared}
          type={type}
          field={field}
          onChange={onChange}
        />
      ) : null;
    }
    case "defaults":
      return <DefaultsDialog {...shared} type={type} onChange={onChange} />;
    case "archive":
      return <ArchiveDialog {...shared} type={type} onChange={onChange} />;
  }
}

/** The modal frame the asset type and asset dialogs share: title, intro, close, body, footer. */
export function Modal({
  width,
  className = "",
  title,
  intro,
  announceIntro = false,
  busy,
  onClose,
  onSubmit,
  body,
  note,
  actions,
  headerActions,
  cancel,
  bodyDescribes = false,
}: {
  width: 480 | 500 | 520 | 540 | 560 | 580 | 640 | 1010;
  className?: string;
  title: string;
  /** What it is about, under the title. Empty when the title says it all. */
  intro: string;
  announceIntro?: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  body: ReactNode;
  note: ReactNode;
  actions: ReactNode;
  headerActions?: ReactNode;
  cancel?: string;
  /** The body is words, read out with the intro when the dialog opens. */
  bodyDescribes?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const introId = useId();
  const bodyId = useId();
  const describedBy = [
    intro ? introId : "",
    bodyDescribes && body !== null ? bodyId : "",
  ]
    .filter(Boolean)
    .join(" ");
  const bodyRef = useRef<HTMLDivElement>(null);
  // Runs after the header's ref (a child commits first) opened the dialog and
  // any named target took focus.
  useLayoutEffect(() => {
    focusFirstField(bodyRef.current);
  }, []);
  // On the header, which comes before every autoFocus control (#881).
  const openFirst = useModalDialog(ref);
  // An answer that refuses a field puts focus on it, as a wrong form does.
  const sent = useRef(busy);
  const left = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (sent.current && !busy) focusAfterAnswer(bodyRef.current, left.current);
    sent.current = busy;
  }, [busy]);
  return (
    <dialog
      ref={ref}
      className={`at-dialog is-${width} ${className}`}
      aria-labelledby={titleId}
      aria-describedby={describedBy || undefined}
      onFocus={(e) => {
        left.current = e.target;
      }}
      onCancel={(e) => {
        // A Modal opened over another dialog closes alone.
        e.stopPropagation();
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      {/* The browser never submits it itself; handlers need no stop (#969). */}
      <form
        onSubmit={submitInPlace((event) => {
          if (busy) return;
          flushSync(() => onSubmit(event));
          if (!sent.current) focusFirstWrong(bodyRef.current);
        })}
        noValidate
      >
        <header className="at-dialog-head" ref={openFirst}>
          {cancel ? (
            <button
              type="button"
              className="at-link at-dialog-cancel"
              disabled={busy}
              onClick={onClose}
            >
              {cancel}
            </button>
          ) : null}
          <div>
            <h2 id={titleId} className="hum-type-title-section at-dialog-title">
              {title}
            </h2>
            {intro ? (
              <p
                id={introId}
                className="at-dialog-intro"
                aria-live={announceIntro ? "polite" : undefined}
                aria-atomic={announceIntro || undefined}
              >
                {intro}
              </p>
            ) : null}
          </div>
          {cancel ? null : (
            <button
              type="button"
              className="site-form-close"
              aria-label={words.close}
              disabled={busy}
              onClick={onClose}
            >
              <Icon id="close" size={16} />
            </button>
          )}
          {headerActions}
        </header>
        {body === null ? null : (
          <div
            ref={bodyRef}
            id={bodyId}
            className={`at-dialog-body${busy ? " is-busy" : ""}`}
          >
            {body}
          </div>
        )}
        <footer className="at-dialog-foot">
          <p className="at-dialog-note" aria-live="polite">
            {note}
          </p>
          {actions}
        </footer>
      </form>
    </dialog>
  );
}

function footNote(online: boolean, failed: boolean, fallback: string) {
  if (!online) return words.noConnectionNote;
  if (failed) return words.serverErrorNote;
  return fallback;
}

/** A dialog's one save: busy while it is sent, dead without a connection. */
export function Primary({
  busy,
  online,
  label,
  busyLabel,
  disabled = false,
  destructive = false,
}: {
  busy: boolean;
  online: boolean;
  label: string;
  busyLabel: string;
  /** Nothing to send, even with a connection. */
  disabled?: boolean;
  /** It takes something away for good. */
  destructive?: boolean;
}) {
  return (
    <button
      type="submit"
      className={`hum-btn ${destructive ? "is-destructive" : "hum-btn--primary"}`}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      disabled={!online || disabled}
    >
      {busy ? (
        <>
          <span className="hum-spinner" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        label
      )}
    </button>
  );
}

export function Secondary({
  ref,
  busy,
  label,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  busy: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={busy}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/** Label above, control, help, then the inline error, all tied to the control. */
export function Row({
  id: given,
  label,
  help,
  error,
  hideLabel = false,
  mark,
  children,
}: {
  /** Set when an error summary links to this control. */
  id?: string;
  label: string;
  help?: string | null;
  error?: ReactNode;
  hideLabel?: boolean;
  /** After the label, and read with it: who filled the field in. */
  mark?: ReactNode;
  children: (control: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const own = useId();
  const id = given ?? own;
  const described = [error ? `${id}-error` : null, help ? `${id}-help` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="at-row-field">
      <label
        className={
          hideLabel ? "sr-only" : `hum-label${mark ? " plate-label" : ""}`
        }
        htmlFor={id}
      >
        {mark ? <span>{label}</span> : label}
        {mark}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": described || undefined,
      })}
      {error ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
      {help ? (
        <p id={`${id}-help`} className="at-help">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export function Impact({
  title,
  tone = "neutral",
  icon = "info",
  children,
}: {
  title?: string;
  tone?: "neutral" | "amber";
  icon?: IconId;
  children: ReactNode;
}) {
  return (
    <div className={`at-impact${tone === "amber" ? " is-amber" : ""}`}>
      <Icon id={icon} size={16} />
      <div>
        {title ? <p className="at-impact-title">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const run = async <T,>(send: () => Promise<T>): Promise<T | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    try {
      return await send();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}

// New asset type and Edit type share the name and the drawing picker.

/** The radio value of "No drawing"; drawing ids are never empty. */
const NO_DRAWING = "";

function DrawingPicker({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  disabled: boolean;
}) {
  const name = useId();
  return (
    <RadioGroup
      aria-labelledby={`${name}-legend`}
      name={name}
      value={value ?? NO_DRAWING}
      onChange={(id) => onChange(id === NO_DRAWING ? null : id)}
      isDisabled={disabled}
      optionsClassName=""
    >
      <fieldset role="presentation" className="at-drawings" disabled={disabled}>
        <legend id={`${name}-legend`} className="hum-label at-drawings-legend">
          {words.drawing}
          <span className="at-help">
            {words.drawingsAvailable(assetTypeDrawings.length)}
          </span>
        </legend>
        <RadioChoice
          className="hum-choice-tile at-drawing-none"
          value={NO_DRAWING}
        >
          <Drawing id={null} size={36} />
          <span>
            <span>{words.noDrawing}</span>
            <span className="at-help">{words.noDrawingHelp}</span>
          </span>
        </RadioChoice>
        <div className="at-drawing-grid">
          {assetTypeDrawings.map((d) => (
            <RadioChoice
              key={d.id}
              className="hum-choice-tile at-drawing"
              title={drawingName(d.id) ?? d.name}
              value={d.id}
            >
              <Drawing id={d.id} size={24} />
              <span className="at-drawing-name">
                {drawingName(d.id) ?? d.name}
              </span>
            </RadioChoice>
          ))}
        </div>
      </fieldset>
    </RadioGroup>
  );
}

function nameMessage(
  problem: keyof typeof assetTypeProblemMessages,
  name: string,
  organisation: string,
) {
  if (problem === "blank") return words.typeProblems.nameBlank;
  if (problem === "taken")
    return words.typeProblems.nameTaken(name.trim(), organisation);
  return assetTypeProblemMessages[problem];
}

function NewTypeDialog({
  organisation,
  online,
  onClose,
  types,
  name: startName,
  onCreate,
}: Shared & {
  types: readonly AssetType[];
  name: string;
  onCreate: (input: CreateAssetType) => Promise<WriteOutcome>;
}) {
  const [name, setName] = useState(startName);
  const [copyFrom, setCopyFrom] = useState("");
  const [drawing, setDrawing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { busy, run } = useBusy();
  const nameRef = useRef<HTMLInputElement>(null);
  const starters = sortTypes(
    types.filter((t) => t.starter && t.archivedAt === null),
  );
  const shownName = name.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = assetTypeNameProblem(name);
    if (problem) {
      setError(nameMessage(problem, name, organisation));
      nameRef.current?.focus();
      return;
    }
    const outcome = await run(() =>
      onCreate({
        name: name.trim(),
        drawing,
        ...(copyFrom ? { copyFromId: copyFrom } : {}),
      }),
    );
    if (outcome?.kind === "invalid") {
      setError(nameMessage(outcome.problem, name, organisation));
      nameRef.current?.focus();
    } else if (outcome?.kind === "failed") setFailed(true);
  };

  return (
    <Modal
      width={580}
      title={words.newTitle}
      intro={words.newIntro(organisation)}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <>
          <Row
            label={words.typeName}
            help={words.typeNameHelp(organisation)}
            error={error}
          >
            {(control) => (
              <input
                {...control}
                ref={nameRef}
                className="hum-input at-input"
                autoComplete="off"
                // biome-ignore lint/a11y/noAutofocus: opening the dialog is asking to type here.
                autoFocus
                readOnly={busy}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
              />
            )}
          </Row>
          <Row label={words.startFields} help={words.startFieldsHelp}>
            {(control) => (
              <Select
                {...control}
                className="hum-input at-input"
                disabled={busy}
                value={copyFrom}
                onChange={(e) => setCopyFrom(e.target.value)}
              >
                <option value="">{words.startBlank}</option>
                {starters.map((t) => (
                  <option key={t.id} value={t.id}>
                    {words.copyFrom(t.name, t.fields.length)}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          <DrawingPicker
            value={drawing}
            onChange={setDrawing}
            disabled={busy}
          />
          <Impact title={words.newNotScoredTitle}>
            <p>
              {shownName
                ? words.newNotScoredBody(shownName)
                : words.newNotScoredUnnamed}
            </p>
          </Impact>
        </>
      }
      note={footNote(online, failed, words.auditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.cancel} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={words.createType}
            busyLabel={words.creatingType}
          />
        </>
      }
    />
  );
}

function EditTypeDialog({
  organisation,
  online,
  onClose,
  type,
  onChange,
}: Shared & { type: AssetType; onChange: Change }) {
  const [name, setName] = useState(type.name);
  const [drawing, setDrawing] = useState<string | null>(type.drawing);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const nameRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = assetTypeNameProblem(name);
    if (problem) {
      setError(nameMessage(problem, name, organisation));
      nameRef.current?.focus();
      return;
    }
    if (name.trim() === type.name && drawing === type.drawing) {
      onClose();
      return;
    }
    const outcome = await run(() =>
      onChange(
        type,
        { kind: "edit-type", name: name.trim(), drawing },
        name.trim(),
        words.toastTypeSaved(name.trim()),
      ),
    );
    if (outcome?.kind === "invalid") {
      setError(nameMessage(outcome.problem, name, organisation));
      nameRef.current?.focus();
    }
  };

  return (
    <Modal
      width={580}
      title={words.editTypeTitle(type.name)}
      intro={words.editTypeIntro(organisation)}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <>
          <Row
            label={words.typeName}
            help={words.typeNameHelp(organisation)}
            error={error}
          >
            {(control) => (
              <input
                {...control}
                ref={nameRef}
                className="hum-input at-input"
                autoComplete="off"
                // biome-ignore lint/a11y/noAutofocus: opening the dialog is asking to type here.
                autoFocus
                readOnly={busy}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
              />
            )}
          </Row>
          <DrawingPicker
            value={drawing}
            onChange={setDrawing}
            disabled={busy}
          />
        </>
      }
      note={footNote(online, false, words.auditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.cancel} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={words.saveType}
            busyLabel={words.savingType}
          />
        </>
      }
    />
  );
}

// Add and edit an extra field (54-05, 54-06, 54-11)

const kindIcons: Record<FieldKind, IconId> = {
  text: "kind-text",
  number: "kind-number",
  date: "calendar",
  choice: "kind-choice",
  boolean: "kind-boolean",
};

function FieldDialog({
  organisation,
  online,
  onClose,
  type,
  field,
  onChange,
}: Shared & { type: AssetType; field?: AssetTypeField; onChange: Change }) {
  const adding = field === undefined;
  const [draft, setDraft] = useState<FieldDraft>(() => fieldDraft(field));
  const [tried, setTried] = useState(false);
  const [serverProblem, setServerProblem] = useState<DraftProblem | null>(null);
  const { busy, run } = useBusy();
  const formRef = useRef<HTMLDivElement>(null);
  const kindName = useId();
  const locked = !adding && field.usedOn > 0;
  const problems = tried
    ? [
        ...fieldProblems(draft, type, field),
        ...(serverProblem ? [serverProblem] : []),
      ]
    : [];
  const errorAt = (spot: DraftSpot) =>
    problems.find((p) => p.spot === spot)?.message ?? null;
  const shownName = draft.name.trim() || words.thisField;
  const ids = {
    name: useId(),
    unit: useId(),
    choices: useId(),
  };

  const edit = (change: Partial<FieldDraft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setServerProblem(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (fieldProblems(draft, type, field).length > 0) return;
    const input = fieldInput(draft, field);
    const command: AssetTypeCommand = adding
      ? { kind: "add-field", field: input }
      : { kind: "edit-field", fieldId: field.id, field: input };
    const outcome = await run(() =>
      onChange(
        type,
        command,
        input.name,
        adding
          ? words.toastAdded(input.name, type.name)
          : words.toastSaved(input.name),
      ),
    );
    if (outcome?.kind === "invalid")
      setServerProblem(
        serverDraftProblem(outcome.field, outcome.problem) ?? {
          spot: "name",
          message: assetTypeProblemMessages[outcome.problem],
        },
      );
  };

  const optionRows =
    !adding && field.kind === "choice" && draft.kind === "choice";

  return (
    <Modal
      width={520}
      title={adding ? words.addTitle(type.name) : words.editTitle(type.name)}
      intro={
        adding
          ? words.addIntro(type.name)
          : words.editIntro(type.name, organisation)
      }
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <div ref={formRef} className="at-dialog-stack">
          {problems.length > 0 ? (
            <div className="at-summary">
              <Icon id="alert" size={16} />
              <div>
                <p className="at-impact-title">
                  {words.fixProblems(problems.length, adding)}
                </p>
                <ul>
                  {problems.map((p) => (
                    <li key={p.spot}>
                      <a href={`#${ids[p.spot]}`}>
                        {words.summary[p.spot]}: {p.message}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          <Row
            id={ids.name}
            label={words.fieldName}
            help={
              !adding && draft.name.trim() !== field.name
                ? words.was(field.name)
                : words.fieldNameHelp(type.name)
            }
            error={errorAt("name")}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                autoComplete="off"
                // biome-ignore lint/a11y/noAutofocus: opening the dialog is asking to type here.
                autoFocus
                readOnly={busy}
                value={draft.name}
                onChange={(e) => edit({ name: e.target.value })}
              />
            )}
          </Row>
          {locked ? (
            <FieldValue
              label={words.fieldType}
              help={words.lockedKind(field.usedOn, type.name)}
            >
              {fieldKindLabels[field.kind]}
            </FieldValue>
          ) : (
            <fieldset role="presentation" className="at-kinds" disabled={busy}>
              <legend id={`${kindName}-legend`} className="hum-label">
                {words.fieldType}
              </legend>
              <RadioGroup
                aria-labelledby={`${kindName}-legend`}
                name={kindName}
                value={draft.kind}
                onChange={(kind) => edit({ kind: kind as FieldKind })}
                isDisabled={busy}
                optionsClassName="at-kind-options"
              >
                {fieldKinds.map((k) => (
                  <RadioChoice key={k} className="hum-choice-tile" value={k}>
                    <Icon id={kindIcons[k]} size={14} />
                    {fieldKindLabels[k]}
                  </RadioChoice>
                ))}
              </RadioGroup>
            </fieldset>
          )}
          {draft.kind === "number" ? (
            <Row
              id={ids.unit}
              label={words.unit}
              help={words.unitHelp}
              error={errorAt("unit")}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input at-unit"
                  autoComplete="off"
                  readOnly={busy}
                  value={draft.unit}
                  onChange={(e) => edit({ unit: e.target.value })}
                />
              )}
            </Row>
          ) : null}
          {draft.kind === "choice" && optionRows ? (
            <fieldset className="at-options" disabled={busy}>
              <legend className="hum-label">{words.choicesEdit}</legend>
              <ol id={ids.choices} tabIndex={-1}>
                {draft.options.map((o, i) => (
                  <li key={o.key}>
                    <input
                      className="hum-input at-input"
                      aria-label={words.choiceLabel(i + 1)}
                      aria-invalid={errorAt("choices") ? true : undefined}
                      autoComplete="off"
                      value={o.label}
                      onChange={(e) =>
                        edit({
                          options: draft.options.map((p) =>
                            p.key === o.key
                              ? { ...p, label: e.target.value }
                              : p,
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="tray-clear at-option-remove"
                      aria-label={words.takeOutChoice(
                        o.label || words.choiceLabel(i + 1),
                      )}
                      onClick={() =>
                        edit({
                          options: draft.options.filter((p) => p.key !== o.key),
                        })
                      }
                    >
                      <Icon id="close" size={14} />
                    </button>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="hum-btn hum-btn--secondary at-add-choice"
                onClick={() =>
                  edit({
                    options: [
                      ...draft.options,
                      { key: crypto.randomUUID(), label: "" },
                    ],
                  })
                }
              >
                <Icon id="plus" size={14} />
                {words.addChoice}
              </button>
              {errorAt("choices") ? (
                <p className="hum-field-error" role="alert">
                  {errorAt("choices")}
                </p>
              ) : null}
              <p className="at-help">{words.choicesKeptHelp}</p>
            </fieldset>
          ) : draft.kind === "choice" ? (
            <Row
              id={ids.choices}
              label={words.choices}
              help={words.choicesHelp}
              error={errorAt("choices")}
            >
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input at-input at-textarea"
                  rows={3}
                  readOnly={busy}
                  value={draft.choicesText}
                  onChange={(e) => edit({ choicesText: e.target.value })}
                />
              )}
            </Row>
          ) : null}
          <Checkbox
            isSelected={draft.required}
            isDisabled={busy}
            onChange={(on) => edit({ required: on })}
            hint={words.requiredHelp(type.name)}
          >
            <span className="at-check-title">{words.requiredLabel}</span>
          </Checkbox>
          <Impact title={words.impactTitle(type.name, type.totalCount)}>
            <p>
              {adding
                ? draft.required
                  ? words.impactAddRequired(type.name, shownName)
                  : words.impactAddOptional(type.name, shownName)
                : draft.name.trim() !== field.name && draft.name.trim() !== ""
                  ? words.impactRename(
                      type.totalCount,
                      type.name,
                      field.usedOn,
                      field.name,
                    )
                  : words.impactEdit(type.totalCount, type.name, field.usedOn)}
            </p>
          </Impact>
        </div>
      }
      note={footNote(online, false, words.auditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.cancel} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={adding ? words.addField : words.saveField}
            busyLabel={adding ? words.addingField : words.savingField}
          />
        </>
      }
    />
  );
}

// Remove an extra field (54-07): the exact outcome, nothing destroyed.

function RemoveFieldDialog({
  organisation,
  online,
  onClose,
  type,
  field,
  onChange,
}: Shared & { type: AssetType; field: AssetTypeField; onChange: Change }) {
  const { busy, run } = useBusy();
  const impact = removalImpact(field, type);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await run(() =>
      onChange(
        type,
        { kind: "remove-field", fieldId: field.id },
        field.name,
        words.toastRemoved(field.name, type.name),
      ),
    );
  };
  return (
    <Modal
      width={540}
      className="at-confirm-sheet"
      title={words.removeTitle(field.name, type.name)}
      intro={words.removeIntro(type.name, organisation)}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <div className="at-dialog-stack">
          {impact.used > 0 ? (
            <Impact
              tone="amber"
              icon="alert"
              title={
                impact.liveAssetTotal === null
                  ? words.removeCountAll(impact.used, type.name, field.name)
                  : words.removeCount(
                      impact.used,
                      impact.liveAssetTotal,
                      type.name,
                      field.name,
                    )
              }
            >
              {impact.samples.length > 0 ? (
                <ul className="at-samples">
                  {impact.samples.map((s) => (
                    <li key={s.code}>
                      <span className="at-mono at-sample-code">{s.code}</span>
                      <span className="at-sample-value">{s.value}</span>
                    </li>
                  ))}
                  {impact.more > 0 ? (
                    <li className="at-samples-more">
                      {words.removeMore(impact.more, type.name)}
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </Impact>
          ) : (
            <Impact title={words.removeNone(type.name, field.name)}>
              <p>{words.removeNoneBody}</p>
            </Impact>
          )}
          <div className="at-rules">
            <p className="at-impact-title">{words.removeWhat}</p>
            <ul>
              <li>{words.removeRuleForms(field.name, type.name)}</li>
              {impact.used > 0 ? (
                <li>{words.removeRuleKept(impact.used)}</li>
              ) : null}
              <li>{words.removeRuleRetired(type.name, field.name)}</li>
            </ul>
          </div>
        </div>
      }
      note={footNote(online, false, words.auditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.keepField} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={words.removeField}
            busyLabel={words.removing}
          />
        </>
      }
    />
  );
}

export function CriticalityInstrument({
  answers,
  onAnswer,
  busy,
  tried,
  levelTitle,
  info,
  origin,
}: {
  answers: DraftAnswers;
  onAnswer: (question: CriticalityQuestion, answer: number) => void;
  busy: boolean;
  tried: boolean;
  levelTitle: (level: string) => string;
  info: ReactNode;
  origin?: (question: CriticalityQuestion) => string | null;
}) {
  const base = useId();
  const summary = levelSummary(completeAnswers(answers));
  const question = (q: CriticalityQuestion) => {
    const from = origin?.(q) ?? null;
    return (
      <fieldset
        key={q}
        role="presentation"
        className="at-question"
        data-unanswered={(tried && answers[q] === undefined) || undefined}
        disabled={busy}
      >
        <legend id={`${base}-${q}-legend`} className="at-question-legend">
          <span className="hum-label">{criticalityLabels[q]}</span>
          {summary?.setBy === q ? (
            <span className="at-tag">{words.levelSetsTag}</span>
          ) : null}
          {from ? <span className="at-chip-note">{from}</span> : null}
        </legend>
        <p className="at-help">{words.questions[q]}</p>
        <RadioGroup
          aria-labelledby={`${base}-${q}-legend`}
          name={`${base}-${q}`}
          value={answers[q] === undefined ? null : String(answers[q])}
          onChange={(n) => onAnswer(q, Number(n))}
          isDisabled={busy}
          optionsClassName="at-scale"
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <RadioChoice
              key={n}
              className="hum-choice-tile"
              aria-label={words.answer(criticalityLabels[q], n)}
              value={String(n)}
            >
              {n}
            </RadioChoice>
          ))}
        </RadioGroup>
        <p className="at-anchors">
          <span>1 · {criticalityAnchors[q][1]}</span>
          <span>5 · {criticalityAnchors[q][5]}</span>
        </p>
      </fieldset>
    );
  };
  return (
    <div className="at-dialog-stack">
      <div className="at-level" aria-live="polite">
        {summary ? (
          <>
            <span key={summary.level} className="at-level-tile">
              {summary.level}
            </span>
            <div>
              <p className="at-level-title">{levelTitle(summary.level)}</p>
              <p>{words.levelBody(summary.question, summary.answer)}</p>
            </div>
          </>
        ) : (
          <>
            <span className="at-level-tile is-empty">–</span>
            <div>
              <p className="at-level-title">{words.notScored}</p>
              <p className={tried ? "hum-field-error" : undefined}>
                {words.answerAll}
              </p>
            </div>
          </>
        )}
      </div>
      {info}
      <div className="criticality-progress" role="status">
        {t("web.review.answered", {
          done: criticalityQuestions.filter((q) => answers[q] !== undefined)
            .length,
          total: criticalityQuestions.length,
        })}
      </div>
      {criticalityQuestions.map(question)}
    </div>
  );
}

// Default criticality (54-09): the #53 four-question instrument.

function DefaultsDialog({
  online,
  onClose,
  type,
  onChange,
}: Shared & { type: AssetType; onChange: Change }) {
  const [answers, setAnswers] = useState<DraftAnswers>(() => ({
    ...(type.defaults ?? {}),
  }));
  const [tried, setTried] = useState(false);
  const { busy, run } = useBusy();
  const complete = completeAnswers(answers);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!complete) return;
    await run(() =>
      onChange(
        type,
        { kind: "set-defaults", defaults: complete },
        words.saveLabels.defaults,
        words.toastDefaults(type.name),
      ),
    );
  };

  return (
    <Modal
      width={560}
      title={words.defaultsDialogTitle(type.name)}
      intro={words.defaultsDialogIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <CriticalityInstrument
          answers={answers}
          onAnswer={(q, n) => setAnswers((a) => ({ ...a, [q]: n }))}
          busy={busy}
          tried={tried}
          levelTitle={words.levelTitle}
          info={
            <Impact>
              <p>{words.defaultsInfo(type.name, type.totalCount)}</p>
            </Impact>
          }
        />
      }
      note={footNote(online, false, words.changesAuditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.cancel} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={words.saveDefaults}
            busyLabel={words.savingDefaults}
          />
        </>
      }
    />
  );
}

// Archive a custom type (54-32) or say why it can't be (54-34).

function ArchiveDialog({
  organisation,
  siteName,
  online,
  onClose,
  type,
  onChange,
}: Shared & { type: AssetType; onChange: Change }) {
  const { busy, run } = useBusy();
  const [inUse, setInUse] = useState<number | null>(
    type.totalCount > 0 ? type.totalCount : null,
  );

  if (inUse !== null)
    return (
      <Modal
        width={520}
        className="at-confirm-sheet"
        title={words.blockedTitle(type.name)}
        intro={words.blockedIntro}
        busy={false}
        onClose={onClose}
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
        body={
          <div className="at-dialog-stack">
            <Impact
              tone="amber"
              icon="alert"
              title={words.blockedCardTitle(inUse, organisation, type.name)}
            >
              <p>{words.blockedCardBody(type.siteCount, siteName)}</p>
            </Impact>
            <p className="at-plain">{words.blockedGuide(inUse, type.name)}</p>
            <p className="at-help">{words.starterNeverFull}</p>
          </div>
        }
        note={words.nothingChanged}
        actions={
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            // biome-ignore lint/a11y/noAutofocus: Close is the only way on from here.
            autoFocus
          >
            {words.close}
          </button>
        }
      />
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const outcome = await run(() =>
      onChange(
        type,
        { kind: "archive" },
        words.saveLabels.archive,
        words.toastArchived(type.name),
      ),
    );
    if (outcome?.kind === "in_use") setInUse(outcome.assets);
  };

  return (
    <Modal
      width={500}
      className="at-confirm-sheet"
      title={words.archiveTitle(type.name)}
      intro={words.archiveIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      body={
        <div className="at-dialog-stack">
          <Impact
            icon="archive"
            title={words.archiveCardTitle(type.name, organisation)}
          >
            <p>{words.archiveCardBody(type.name)}</p>
          </Impact>
          <p className="at-help">{words.starterNever}</p>
        </div>
      }
      note={footNote(online, false, words.auditFoot)}
      actions={
        <>
          <Secondary busy={busy} label={words.keepActive} onClick={onClose} />
          <Primary
            busy={busy}
            online={online}
            label={words.archiveType}
            busyLabel={words.archiving}
          />
        </>
      }
    />
  );
}
