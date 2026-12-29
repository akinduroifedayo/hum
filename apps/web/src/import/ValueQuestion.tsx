import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  columnExamples,
  type DateOrder,
  dateHints,
  type ImportTable,
  importChoices,
  importDate,
  isChoiceField,
  isDateField,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { importChoiceName, importCopy as words } from "../import-copy.ts";
import { coveredRecords, type Matching } from "../import-model.ts";
import type { ValueAsk } from "../import-proposals-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { ChoiceQuestion } from "./ImportParts.tsx";
import { AiReason } from "./ProposalNotes.tsx";
import {
  Answers,
  type AskPlace,
  askHeader,
  pressed,
} from "./ProposalQuestion.tsx";

const keepOriginalValue = Symbol("keepOriginalValue");
const format = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const display = (iso: string) => format.format(new Date(iso));

interface Question {
  table: ImportTable;
  matching: Matching;
  column: number;
  online: boolean;
  onClose: () => void;
  onConfirm: (rule: ColumnRule) => void;
}

/** What each word in a status, priority or work type column means in Hum. */
export function ChoiceValues({
  table,
  matching,
  column,
  onClose,
  onConfirm,
}: Question) {
  const field = matching.columns[column];
  if (!isChoiceField(field)) return null;
  const rule = matching.rules?.find((r) => r.column === column);
  return (
    <ChoiceQuestion
      title={`${words.columnName(table.headers, column)} · ${t("web.import.values")}`}
      field={field}
      values={columnExamples(table, column, matching.identify) ?? []}
      chosen={
        new Map(
          rule && "matches" in rule
            ? rule.matches.map(({ from, to }) => [from, to])
            : [],
        )
      }
      onClose={onClose}
      onConfirm={(matches) => onConfirm({ column, matches })}
    />
  );
}

export function ValueQuestion({
  table,
  matching,
  column,
  online,
  proposal,
  onClose,
  onConfirm,
}: {
  table: ImportTable;
  matching: Matching;
  column: number;
  online: boolean;
  /** What the AI says these values mean, until the person answers. */
  proposal?:
    | (Omit<AskPlace, "onClose"> & { ask: ValueAsk; onReject: () => void })
    | undefined;
  onClose: () => void;
  onConfirm: (rule: ColumnRule) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => title.current?.focus(), []);
  // `Confirm` can lose the connection while it has focus, which it can't keep.
  useEffect(() => {
    if (!online && document.activeElement?.matches(":disabled"))
      title.current?.focus();
  }, [online]);
  const field = matching.columns[column];
  const dates = isDateField(field);
  /** Hum's own words, for a field that takes no others. */
  const offered = isChoiceField(field)
    ? importChoices[field].map((value) => ({
        value,
        label: importChoiceName(field, value),
      }))
    : null;
  const rule = matching.rules?.find((r) => r.column === column);
  const [order, setOrder] = useState<DateOrder | null>(
    rule && "order" in rule ? rule.order : null,
  );
  const [targets, setTargets] = useState(
    () =>
      new Map<string, string | null | typeof keepOriginalValue>(
        rule && "matches" in rule
          ? rule.matches.map(({ from, to }) => [
              from,
              from === to && !offered ? keepOriginalValue : to,
            ])
          : [
              ...(offered ?? []).map(({ value }) => [value, value] as const),
              ...(proposal?.ask.to ?? []),
            ],
      ),
  );
  const [editing, setEditing] = useState(false);
  const looking = !!proposal && !editing;
  const [examples] = useState(
    () =>
      columnExamples(
        table,
        column,
        matching.identify,
        { multiple: false },
        dates,
      ) ?? [],
  );
  const ambiguous =
    dates && examples.some(({ value }) => importDate(value).day);
  const hints = ambiguous ? dateHints(table, column, matching.identify) : [];
  const count = coveredRecords(table, column, matching.identify);
  const ready = dates
    ? !ambiguous || order !== null
    : examples.every(({ value }) => {
        const target = targets.get(value);
        return (
          target === keepOriginalValue || target === null || !!target?.trim()
        );
      });
  const assign = (
    value: string,
    to: string | null | typeof keepOriginalValue,
  ) => setTargets(new Map(targets).set(value, to));
  const confirm = () => {
    if (!ready || !online) return;
    onConfirm(
      dates
        ? { column, order }
        : {
            column,
            matches: Array.from(targets, ([from, to]) => ({
              from,
              to: to === keepOriginalValue ? from : (to?.trim() ?? null),
            })),
          },
    );
  };
  const heading = `${words.columnName(table.headers, column)} · ${t(
    dates ? "web.import.dates" : "web.import.values",
  )}`;
  return (
    <form
      className={`import-question${proposal ? " import-ai" : ""}`}
      aria-labelledby={id}
      onKeyDown={(event) => {
        const key = pressed(event);
        if (key === "escape") onClose();
        else if (!proposal) return;
        else if (key === "c") confirm();
        else if (key === "e") setEditing(true);
        else if (key === "r") proposal.onReject();
        else return;
        event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
      }}
    >
      {proposal ? (
        askHeader({
          id,
          title,
          group: "needs_a_look",
          position: proposal.position,
          onMove: proposal.onMove,
          onClose,
          children: heading,
        })
      ) : (
        <header>
          <h2 id={id} ref={title} tabIndex={-1}>
            {heading}
          </h2>
          <button
            type="button"
            className="site-form-close"
            aria-label={t("web.import.close")}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        </header>
      )}
      <div className="import-question-body">
        {proposal?.ask.reasons.map((reason) => (
          <AiReason key={reason}>{reason}</AiReason>
        ))}
        <table
          className={`import-table import-values import-answers${dates ? " is-dates" : ""}`}
        >
          <thead>
            <tr>
              <th>{t("web.import.inFile")}</th>
              <th>{t("web.import.records")}</th>
              <th>
                {t(proposal ? "web.import.ai.proposed" : "web.import.target")}
              </th>
            </tr>
          </thead>
          <tbody>
            {examples.map(({ value, count }) => {
              const { day, month, iso } = importDate(value, order);
              const target = targets.get(value);
              const choice =
                target === undefined
                  ? ""
                  : target === null
                    ? "omit"
                    : offered && typeof target === "string"
                      ? target
                      : target === keepOriginalValue
                        ? "keep"
                        : "replace";
              return (
                <tr key={value}>
                  <td className="import-file">{value}</td>
                  <td className="is-count">{words.number(count)}</td>
                  <td className="import-value-target">
                    {dates ? (
                      day && month ? (
                        <>
                          <RadioGroup
                            aria-label={value}
                            value={order}
                            onChange={(v) =>
                              setOrder(v === "day" ? "day" : "month")
                            }
                          >
                            <Radio value="day">
                              {t("web.import.readDate", {
                                value,
                                date: display(day),
                              })}
                            </Radio>
                            <Radio value="month">
                              {t("web.import.readDate", {
                                value,
                                date: display(month),
                              })}
                            </Radio>
                          </RadioGroup>
                          {hints.map((hint) => (
                            <p key={hint.order}>
                              {words.dateHint(
                                hint.order,
                                hint.count,
                                hint.value,
                              )}
                            </p>
                          ))}
                        </>
                      ) : iso ? (
                        display(iso)
                      ) : (
                        t("web.import.noMatch")
                      )
                    ) : looking && proposal.ask.to.has(value) ? (
                      isChoiceField(field) ? (
                        importChoiceName(
                          field,
                          proposal.ask.to.get(value) ?? "",
                        )
                      ) : (
                        proposal.ask.to.get(value)
                      )
                    ) : (
                      <>
                        <Select
                          aria-label={value}
                          value={choice}
                          onChange={(event) =>
                            assign(
                              value,
                              event.target.value === "keep"
                                ? keepOriginalValue
                                : event.target.value === "omit"
                                  ? null
                                  : offered
                                    ? event.target.value
                                    : "",
                            )
                          }
                        >
                          <option value="" disabled>
                            {t(
                              rule ? "web.import.noMatch" : "web.import.choose",
                            )}
                          </option>
                          {offered?.map(({ value, label }) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          )) ?? (
                            <>
                              <option value="keep">
                                {t("web.import.keepValue")}
                              </option>
                              <option value="replace">
                                {t("web.import.replaceValue")}
                              </option>
                            </>
                          )}
                          <option value="omit">
                            {t("web.import.skipRecords")}
                          </option>
                        </Select>
                        {choice === "replace" ? (
                          <input
                            className="hum-input"
                            aria-label={value}
                            value={typeof target === "string" ? target : ""}
                            onChange={(event) =>
                              assign(value, event.target.value)
                            }
                          />
                        ) : null}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {proposal ? (
        <Answers
          confirm={words.confirmValues(matching.kind, count)}
          ready={ready && online}
          onEdit={
            looking
              ? () => {
                  // Edit goes away once pressed, so the focus moves off it first.
                  title.current?.focus({ preventScroll: true });
                  setEditing(true);
                }
              : undefined
          }
          onReject={proposal.onReject}
        />
      ) : (
        <footer>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!ready || !online}
          >
            {words.confirmValues(matching.kind, count)}
          </button>
        </footer>
      )}
    </form>
  );
}
