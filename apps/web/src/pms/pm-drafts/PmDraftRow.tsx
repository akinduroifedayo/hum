import { t } from "@hum/i18n/web";
import {
  type PmDraftKey,
  type PmDraftRow,
  pmDraftReviewCopy,
  pmDraftValueText,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Select } from "@/select.tsx";
import { AiMark } from "./AiMark.tsx";
import { pmDraftControlText, pmDraftControlValue } from "./pm-drafts-model.ts";
import type { PmDraftWidth } from "./use-width.ts";

type Typed = { text: string; quantity: string };

export const rowId = (at: PmDraftKey) => `pmd-row-${at}`;
export const inputId = (at: PmDraftKey) => `pmd-input-${at}`;
export const undoId = (at: PmDraftKey) => `pmd-undo-${at}`;
export const confirmId = (at: PmDraftKey) => `pmd-confirm-${at}`;

/** Moves focus once the row has drawn its new state. */
export function focusLater(id: string, fallback?: string) {
  requestAnimationFrame(() => {
    const target =
      document.getElementById(id) ??
      (fallback ? document.getElementById(fallback) : null);
    target?.focus();
  });
}

/**
 * One field of the review, in one of the five states DESIGN.md tables. A
 * value that can be typed saves as it leaves the field; `Edit` on a field
 * still marked AI opens the PM form's control with `Save` and `Cancel`.
 */
export function PmDraftRowView({
  row,
  width,
  selected,
  busy,
  error,
  partControl,
  onSelect,
  onDecide,
  onSave,
}: {
  row: PmDraftRow;
  width: PmDraftWidth;
  selected: boolean;
  busy: boolean;
  error: string | null;
  partControl?: ReactNode;
  onSelect: (at: PmDraftKey, opener: HTMLElement | null) => void;
  onDecide: (at: PmDraftKey, decision: "confirm" | "clear" | "undo") => void;
  /** Answers whether the value was taken, so an opened field can close. */
  onSave: (at: PmDraftKey, value: unknown) => Promise<boolean>;
}) {
  const copy = pmDraftReviewCopy;
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState<Typed>(() =>
    pmDraftControlText(row.key, row.value),
  );
  // A value that changes underneath (a save, an undo, a reload) resets the control.
  const shownValue = JSON.stringify(row.value);
  const [seen, setSeen] = useState(shownValue);
  if (seen !== shownValue) {
    setSeen(shownValue);
    setTyped(pmDraftControlText(row.key, row.value));
  }

  const { key, label, state } = row;
  const actions = partControl
    ? (["clear", "undo"] as const).filter(
        (action) =>
          row.actions.includes(action) || (action === "clear" && row.editable),
      )
    : row.actions;
  // Offline an opened field closes; what was typed comes back with the connection.
  const open =
    state === "ai"
      ? editing && row.actions.includes("edit")
      : row.editable && state !== "cleared";
  const describedBy = [
    error ? `${rowId(key)}-error` : null,
    row.note ? `${rowId(key)}-note` : null,
  ]
    .filter(Boolean)
    .join(" ");

  async function save() {
    const value = pmDraftControlValue(key, typed, row.value);
    const taken = await onSave(key, value);
    if (taken && state === "ai") {
      setEditing(false);
      focusLater(undoId(key));
    }
  }

  function cancel() {
    setTyped(pmDraftControlText(row.key, row.value));
    if (state === "ai") {
      setEditing(false);
      focusLater(`pmd-edit-${key}`);
    }
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };
  // A part has two inputs: it saves once focus leaves both. A picker's open
  // list sits outside the row and is still part of its field.
  const onLeave = (event: FocusEvent<HTMLDivElement>) => {
    if (state === "ai") return;
    const next = event.relatedTarget;
    if (event.currentTarget.contains(next)) return;
    if (next?.closest('[role="listbox"]')) return;
    void save();
  };

  const names = {
    confirm: t("web.pm-drafts.confirmName", { label }),
    clear: t("web.pm-drafts.clearName", { label }),
    undo: t("web.pm-drafts.undoName", { label }),
  };
  const placeholder = state === "no_support" ? row.hint : undefined;
  const inputClass = `hum-input${state === "no_support" ? " is-not-read" : ""}`;
  const control = open ? (
    // biome-ignore lint/a11y/noStaticElementInteractions: the inputs inside take the keys; this only hears them
    <div className="pmd-control" onBlur={onLeave} onKeyDown={onKey}>
      <Control
        at={key}
        typed={typed}
        label={label}
        className={inputClass}
        placeholder={placeholder}
        disabled={busy}
        invalid={error !== null}
        describedBy={describedBy || undefined}
        autoFocus={state === "ai"}
        onTyped={setTyped}
        onPicked={(next) => {
          setTyped(next);
          if (state !== "ai")
            void onSave(key, pmDraftControlValue(key, next, row.value));
        }}
      />
      {state === "ai" ? (
        <div className="pmd-control-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={() => void save()}
          >
            {t("web.pm-drafts.save")}
          </button>
          <button
            type="button"
            className="hum-btn pm-ghost"
            disabled={busy}
            onClick={cancel}
          >
            {t("web.pm-drafts.cancelEdit")}
          </button>
        </div>
      ) : null}
    </div>
  ) : state === "cleared" ? (
    <s className="pmd-struck">{row.drafted}</s>
  ) : state === "no_support" ? (
    <p className="pmd-value pmd-hint">{row.hint}</p>
  ) : (
    <p className="pmd-value">{row.shown}</p>
  );

  const link = row.source ? (
    row.source.page === null ? (
      <p className="pmd-source-plain">{row.source.text}</p>
    ) : (
      <button
        type="button"
        className="pmd-source-link"
        aria-current={selected && width === "wide" ? "true" : undefined}
        onClick={(e) => onSelect(key, e.currentTarget)}
      >
        {selected && width === "wide" ? row.source.textShown : row.source.text}
      </button>
    )
  ) : null;
  const why = row.why ? <p className="pmd-why">{row.why}</p> : null;

  return (
    <fieldset
      id={rowId(key)}
      aria-label={state === "ai" ? row.accessibleName : label}
      className={`pmd-row is-${state}${selected ? " is-selected" : ""}`}
      onFocus={() => onSelect(key, null)}
    >
      <div className="pmd-row-label">
        <span>{label}</span>
        {state === "ai" ? (
          <AiMark hidden>{copy.aiChip}</AiMark>
        ) : state === "no_support" ? (
          <Badge>{copy.noSupportChip}</Badge>
        ) : null}
      </div>
      <div className="pmd-row-value">
        {partControl ?? control}
        {width === "narrow" ? (
          <>
            {why}
            {link}
          </>
        ) : (
          <>
            {link}
            {why}
          </>
        )}
        {row.note ? (
          <p id={`${rowId(key)}-note`} className="pmd-note">
            {row.note}
          </p>
        ) : null}
        {error ? (
          <p
            id={`${rowId(key)}-error`}
            className="hum-field-error"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </div>
      {actions.length > 0 && !(state === "ai" && editing) ? (
        <div className="pmd-row-actions">
          {actions.map((action) =>
            action === "edit" ? (
              <button
                key={action}
                id={`pmd-edit-${key}`}
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-label={t("web.pm-drafts.editName", { label })}
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                {copy.edit}
              </button>
            ) : (
              <button
                key={action}
                id={
                  action === "undo"
                    ? undoId(key)
                    : action === "confirm"
                      ? confirmId(key)
                      : undefined
                }
                type="button"
                className={`hum-btn ${action === "undo" ? "pm-ghost" : "hum-btn--secondary"}`}
                aria-label={names[action]}
                aria-busy={busy || undefined}
                disabled={busy}
                onClick={() => onDecide(key, action)}
              >
                {copy[action]}
              </button>
            ),
          )}
        </div>
      ) : null}
    </fieldset>
  );
}

/** The PM form's own control for one field: text, number, choice, or a part's two. */
function Control({
  at,
  typed,
  label,
  className,
  placeholder,
  disabled,
  invalid,
  describedBy,
  autoFocus,
  onTyped,
  onPicked,
}: {
  at: PmDraftKey;
  typed: Typed;
  label: string;
  className: string;
  placeholder: string | undefined;
  disabled: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  autoFocus: boolean;
  onTyped: (typed: Typed) => void;
  /** A choice saves as soon as it is picked. */
  onPicked: (typed: Typed) => void;
}) {
  const common = {
    id: inputId(at),
    className,
    disabled,
    autoFocus,
    "aria-label": label,
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
  };
  if (at === "mode" || at === "urgency") {
    const options =
      at === "mode"
        ? (["fixed", "floating"] as const).map((v) => ({
            value: v,
            text: pmDraftValueText("mode", v) ?? v,
          }))
        : urgencies.map((u) => ({ value: u, text: urgencyLabels[u] }));
    return (
      <Select
        {...common}
        value={typed.text}
        onChange={(e) => onPicked({ text: e.target.value, quantity: "" })}
      >
        {typed.text === "" ? (
          <option value="">{placeholder ?? ""}</option>
        ) : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.text}
          </option>
        ))}
      </Select>
    );
  }
  if (at.startsWith("parts."))
    return (
      <div className="pmd-part">
        <input
          {...common}
          aria-label={t("web.pm-drafts.partName", { label })}
          placeholder={placeholder}
          value={typed.text}
          onChange={(e) => onTyped({ ...typed, text: e.target.value })}
        />
        <input
          className={`${className} pmd-quantity`}
          disabled={disabled}
          inputMode="decimal"
          aria-label={t("web.pm-drafts.quantity", { label })}
          aria-invalid={invalid || undefined}
          value={typed.quantity}
          onChange={(e) => onTyped({ ...typed, quantity: e.target.value })}
        />
      </div>
    );
  const numeric =
    at === "interval_days" || at === "lead_days" || at === "estimated_hours";
  return (
    <input
      {...common}
      inputMode={
        at === "estimated_hours" ? "decimal" : numeric ? "numeric" : undefined
      }
      placeholder={placeholder}
      value={typed.text}
      onChange={(e) => onTyped({ ...typed, text: e.target.value })}
    />
  );
}
