import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  columnExamples,
  type DateOrder,
  dateHints,
  type ImportTable,
  importDate,
  importTokens,
  isChoiceField,
  maySplit,
  type Separator,
  separators,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { importCopy as words } from "../import-copy.ts";
import { answerOf, coveredRecords, type Matching } from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { ChoiceQuestion } from "./ImportParts.tsx";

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
  onClose: () => void;
  onConfirm: (rule: ColumnRule) => void;
}

/** What a column's own values mean, asked the way its field needs. */
export function ValueQuestion(props: Question) {
  const { table, matching, column, onClose, onConfirm } = props;
  if (answerOf(matching, column) === "separator")
    return <SplitQuestion {...props} />;
  const field = matching.columns[column];
  if (!isChoiceField(field)) return <TextQuestion {...props} />;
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

const splitNames = {
  ";": () => t("web.import.split.semicolon"),
  ",": () => t("web.import.split.comma"),
  "/": () => t("web.import.split.slash"),
  "\n": () => t("web.import.split.line"),
  none: () => t("web.import.split.none"),
} as const satisfies Record<Separator, () => string>;

/** Where a cell that names several people splits, with three real cells to show it. */
function SplitQuestion({
  table,
  matching,
  column,
  onClose,
  onConfirm,
}: Question) {
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => title.current?.focus(), []);
  const rule = matching.rules?.find((r) => r.column === column);
  const [separator, setSeparator] = useState<Separator | null>(
    rule && "separator" in rule ? rule.separator : null,
  );
  const cells = [
    ...new Set(table.rows.map((r) => (r.cells[column] ?? "").trim())),
  ].filter(Boolean);
  const examples = [
    ...cells.filter(maySplit),
    ...cells.filter((cell) => !maySplit(cell)),
  ].slice(0, 3);
  return (
    <form
      className="import-question"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (separator) onConfirm({ column, separator });
      }}
    >
      <header>
        <h2 id={id} ref={title} tabIndex={-1}>
          {words.columnName(table.headers, column)} · {t("web.import.splitAt")}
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
      <div className="import-question-body">
        <RadioGroup
          aria-label={t("web.import.splitAt")}
          value={separator}
          onChange={(value) =>
            setSeparator(separators.find((s) => s === value) ?? null)
          }
        >
          {separators.map((s) => (
            <Radio key={s} value={s}>
              {splitNames[s]()}
            </Radio>
          ))}
        </RadioGroup>
        <table className="import-table import-values">
          <thead>
            <tr>
              <th scope="col">{t("web.import.inFile")}</th>
              <th scope="col">{t("web.import.kind.person")}</th>
            </tr>
          </thead>
          <tbody>
            {examples.map((cell) => (
              <tr key={cell}>
                <td className="import-file">{cell}</td>
                <td>
                  {separator
                    ? importTokens(cell, { multiple: true, separator })?.join(
                        " · ",
                      )
                    : t("web.import.notChosen")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer>
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!separator}
        >
          {words.confirmValues(
            matching.kind,
            coveredRecords(table, column, matching.identify),
          )}
        </button>
      </footer>
    </form>
  );
}

function TextQuestion({
  table,
  matching,
  column,
  onClose,
  onConfirm,
}: Question) {
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => title.current?.focus(), []);
  const dates = answerOf(matching, column) === "order";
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
              from === to ? keepOriginalValue : to,
            ])
          : [],
      ),
  );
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
  return (
    <form
      className="import-question"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready)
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
      }}
    >
      <header>
        <h2 id={id} ref={title} tabIndex={-1}>
          {words.columnName(table.headers, column)} ·{" "}
          {t(dates ? "web.import.dates" : "web.import.values")}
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
      <div className="import-question-body">
        <table className="import-table import-values">
          <thead>
            <tr>
              <th>{t("web.import.inFile")}</th>
              <th>{t("web.import.records")}</th>
              <th>{t("web.import.target")}</th>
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
                                  : "",
                            )
                          }
                        >
                          <option value="" disabled>
                            {t("web.import.noMatch")}
                          </option>
                          <option value="keep">
                            {t("web.import.keepValue")}
                          </option>
                          <option value="replace">
                            {t("web.import.replaceValue")}
                          </option>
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
      <footer>
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!ready}
        >
          {words.confirmValues(matching.kind, count)}
        </button>
      </footer>
    </form>
  );
}
