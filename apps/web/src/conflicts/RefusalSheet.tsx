import {
  conflictFieldLabel,
  correctedValue,
  correctionFor,
} from "@hum/session";
import { useState } from "react";
import type { InboxChange, InboxRefusal } from "../conflicts-api.ts";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import { refusalName, refusalReason } from "../conflicts-model.ts";

export function RefusalSheet({
  refusal,
  online,
  show,
  onAction,
  onOpenRecord,
}: {
  refusal: InboxRefusal;
  online: boolean;
  show: (value: unknown) => string;
  onAction: (change: InboxChange) => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const { table_name, record_id, site_id, change_id, op, fields, record } =
    refusal;
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const editable = Object.keys(fields).filter((field) => {
    const kind = correctionFor(table_name, field);
    return kind === "text" || kind === "date";
  });
  const mayCorrect =
    refusal.reason === "invalid" &&
    (op === "create" || op === "update") &&
    editable.length > 0;
  const change = { table: table_name, record_id, site_id };
  const resend = () => {
    if (!edit || (op !== "create" && op !== "update")) return;
    const corrected = { ...fields };
    for (const [field, text] of Object.entries(edit)) {
      const answer = correctedValue(table_name, field, text);
      if (!answer) return setProblem(field);
      corrected[field] = answer.value;
    }
    const base =
      op === "create"
        ? {}
        : Object.fromEntries(
            Object.keys(corrected).map((field) => [
              field,
              record?.field_versions[field] ?? 0,
            ]),
          );
    onAction({ ...change, op, fields: corrected, base, resends: change_id });
  };
  return (
    <article className="inbox-sheet-body">
      <div className="inbox-record">
        <span className="inbox-record-text">
          {record?.code ? (
            <span className="inbox-code">{record.code}</span>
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
      </div>
      <span className="inbox-pill">{copy.needsReview}</span>
      <h2 className="inbox-sheet-title">
        {op === "create"
          ? copy.wasntAdded(copy.noun(table_name))
          : copy.wasntChanged}
      </h2>
      <p className="inbox-who-line">{refusalReason(refusal)}</p>
      {table_name === "asset" && op === "create" ? (
        <p className="inbox-offline">{copy.printedLabel}</p>
      ) : null}
      <section className="inbox-card">
        <h3 className="inbox-card-head">{copy.whatYouEntered}</h3>
        <dl>
          {Object.entries(fields).map(([field, value]) => (
            <div key={field} className="inbox-was">
              <dt>{conflictFieldLabel(table_name, field)}</dt>
              <dd>{show(value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {online && edit ? (
        <form
          className="inbox-correct"
          onSubmit={(event) => {
            event.preventDefault();
            resend();
          }}
        >
          {editable.map((field) => (
            <label key={field} className="hum-field">
              <span>{conflictFieldLabel(table_name, field)}</span>
              <input
                className="hum-input"
                value={edit[field] ?? ""}
                aria-invalid={problem === field}
                placeholder={
                  correctionFor(table_name, field) === "date"
                    ? "YYYY-MM-DD"
                    : undefined
                }
                onChange={(event) => {
                  setEdit({ ...edit, [field]: event.target.value });
                  setProblem(null);
                }}
              />
            </label>
          ))}
          {problem ? (
            <p className="inbox-problem">{copy.correctedProblem}</p>
          ) : null}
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
      {online && !edit ? (
        <div className="inbox-cards">
          {mayCorrect ? (
            <section className="inbox-card">
              <p>{copy.correctionHelp}</p>
              <button
                type="button"
                className="hum-btn"
                onClick={() =>
                  setEdit(
                    Object.fromEntries(
                      editable.map((field) => [
                        field,
                        typeof fields[field] === "string" ? fields[field] : "",
                      ]),
                    ),
                  )
                }
              >
                {copy.correctAndResend}
              </button>
            </section>
          ) : null}
          <section className="inbox-card">
            <p>{copy.discardHelp}</p>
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
          </section>
        </div>
      ) : null}
      <p className="inbox-footer">{copy.refusalFooter}</p>
    </article>
  );
}
