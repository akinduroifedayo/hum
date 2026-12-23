import { t } from "@hum/i18n/web";
import {
  conflictFieldLabel,
  correctedValue,
  correctionFor,
  type LocationTree,
} from "@hum/session";
import { useState } from "react";
import type { InboxChange, InboxRefusal } from "../conflicts-api.ts";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import {
  parentChoices,
  parentOf,
  refusalName,
  refusalReason,
  TOP_LEVEL,
} from "../conflicts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  NeedsReviewPill,
  SaveProblem,
  SheetHead,
  SheetTitle,
} from "./SheetParts.tsx";

export function RefusalSheet({
  refusal,
  discardOnly = false,
  locationTree,
  siteName,
  online,
  headless = false,
  problem: unsaved,
  show,
  onAction,
  onOpenRecord,
}: {
  refusal: InboxRefusal;
  /** A Viewer or Requester discards their own change; nothing is resent. */
  discardOnly?: boolean;
  locationTree: LocationTree;
  siteName: string;
  online: boolean;
  /** A compact pushed detail: the page draws the `‹ Inbox` header instead. */
  headless?: boolean;
  /** Why the last resend or discard wasn't saved. */
  problem?: string | null;
  show: (value: unknown) => string;
  onAction: (change: InboxChange) => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const { table_name, record_id, site_id, change_id, op, fields, record } =
    refusal;
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // A location goes only where its tree allows: never itself or inside it.
  const places =
    table_name === "location" && op !== "command"
      ? parentChoices(
          locationTree,
          op === "create" ? null : record_id,
          siteName,
        )
      : [];
  const editable = Object.keys(fields).filter((field) => {
    const kind = correctionFor(table_name, field);
    return (
      kind === "text" ||
      kind === "date" ||
      (kind === "location" && places.length > 0)
    );
  });
  // What the person entered, when it is still a place it may go; else
  // nothing is chosen until they choose.
  const startValue = (field: string): string => {
    const value = fields[field];
    if (correctionFor(table_name, field) !== "location")
      return typeof value === "string" ? value : "";
    const entered = value === null ? TOP_LEVEL : value;
    return places.some((place) => place.value === entered)
      ? String(entered)
      : "";
  };
  const mayCorrect =
    !discardOnly &&
    refusal.reason === "invalid" &&
    (op === "create" || op === "update") &&
    editable.length > 0;
  const change = { table: table_name, record_id, site_id };
  const resend = () => {
    if (!edit || (op !== "create" && op !== "update")) return;
    const corrected = { ...fields };
    for (const [field, text] of Object.entries(edit)) {
      const place = correctionFor(table_name, field) === "location";
      if (place && !places.some((p) => p.value === text))
        return setProblem(field);
      const answer = correctedValue(
        table_name,
        field,
        place ? parentOf(text) : text,
      );
      if (!answer) return setProblem(field);
      corrected[field] = answer.value;
    }
    const base =
      op === "create"
        ? {}
        : Object.fromEntries(
            Object.entries(corrected).map(([field, value]) => [
              field,
              (Object.is(value, fields[field])
                ? refusal.base[field]
                : record?.field_versions[field]) ?? 0,
            ]),
          );
    onAction({ ...change, op, fields: corrected, base, resends: change_id });
  };
  return (
    <article className="inbox-sheet-body">
      {headless ? null : (
        <SheetHead
          crumbs={[
            copy.title,
            copy.notAppliedYours,
            record?.code ?? refusalName(refusal),
          ]}
        />
      )}
      <div className="inbox-record">
        <span className="inbox-record-tile" aria-hidden="true">
          <Icon id={table_name === "location" ? "pin" : "cube"} size={22} />
        </span>
        <span className="inbox-record-text">
          <span className="inbox-record-name">
            {record?.code ? (
              <span className="hum-tag-id">{record.code}</span>
            ) : null}
            <span className="inbox-name">{refusalName(refusal)}</span>
          </span>
          {record ? (
            <button
              type="button"
              className="inbox-link"
              onClick={() => onOpenRecord(table_name, record_id)}
            >
              {copy.openRecord(copy.noun(table_name))}
            </button>
          ) : null}
        </span>
      </div>
      <NeedsReviewPill />
      <SheetTitle pushed={headless}>
        {op === "create"
          ? copy.wasntAdded(copy.noun(table_name))
          : copy.wasntChanged}
      </SheetTitle>
      <p className="inbox-who-line">{refusalReason(refusal)}</p>
      <section className="inbox-entered">
        <h3 className="inbox-section-title">{copy.whatYouEntered}</h3>
        <dl className="inbox-kv">
          {Object.entries(fields).map(([field, value]) => (
            <div key={field}>
              <dt>{conflictFieldLabel(table_name, field)}</dt>
              <dd>{show(value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {table_name === "asset" && op === "create" ? (
        <p className="inbox-note is-amber">
          <Icon id="printer" size={18} />
          <span>{copy.printedLabel}</span>
        </p>
      ) : null}
      {online && edit ? (
        <form
          className="inbox-correct"
          onSubmit={(event) => {
            event.preventDefault();
            resend();
          }}
        >
          {editable.map((field) => (
            <label
              key={field}
              className="hum-field"
              htmlFor={`refusal-${change_id}-${field}`}
            >
              <span>{conflictFieldLabel(table_name, field)}</span>
              {correctionFor(table_name, field) === "location" ? (
                <select
                  id={`refusal-${change_id}-${field}`}
                  className="hum-input"
                  value={edit[field] ?? ""}
                  aria-invalid={problem === field}
                  onChange={(event) => {
                    setEdit({ ...edit, [field]: event.target.value });
                    setProblem(null);
                  }}
                >
                  <option value="" disabled>
                    {copy.choosePlace}
                  </option>
                  {places.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`refusal-${change_id}-${field}`}
                  className="hum-input"
                  value={edit[field] ?? ""}
                  aria-invalid={problem === field}
                  placeholder={
                    correctionFor(table_name, field) === "date"
                      ? t("web.conflicts.RefusalSheet.RefusalSheet.placeholder")
                      : undefined
                  }
                  onChange={(event) => {
                    setEdit({ ...edit, [field]: event.target.value });
                    setProblem(null);
                  }}
                />
              )}
            </label>
          ))}
          {problem ? (
            <p className="inbox-problem">
              {correctionFor(table_name, problem) === "location"
                ? copy.choosePlace
                : copy.correctedProblem}
            </p>
          ) : null}
          <SaveProblem text={unsaved} />
          <div className="inbox-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setEdit(null)}
            >
              {copy.cancel}
            </button>
            <button type="submit" className="hum-btn">
              {copy.resend}
            </button>
          </div>
        </form>
      ) : null}
      {online && edit ? null : <SaveProblem text={unsaved} />}
      {online && !edit ? (
        <div className="inbox-inline-actions">
          {mayCorrect ? (
            <div className="inbox-inline-action">
              <span>{copy.correctionHelp}</span>
              <button
                type="button"
                className="hum-btn"
                onClick={() =>
                  setEdit(
                    Object.fromEntries(
                      editable.map((field) => [field, startValue(field)]),
                    ),
                  )
                }
              >
                {copy.correctAndResend}
              </button>
            </div>
          ) : null}
          <div className="inbox-inline-action">
            <span>{copy.discardHelp}</span>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() =>
                onAction({
                  ...change,
                  op: "discard",
                  fields: { change_id },
                  base: {},
                })
              }
            >
              {copy.discard}
            </button>
          </div>
        </div>
      ) : null}
      <p className="inbox-footer">
        <Icon id="lock" size={14} />
        {copy.refusalFooter}
      </p>
    </article>
  );
}
