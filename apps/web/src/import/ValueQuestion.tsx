import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  columnExamples,
  type DateOrder,
  dateHints,
  type ImportTable,
  importDate,
} from "@hum/session";
import { useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { importCopy as words } from "../import-copy.ts";
import { coveredRecords, type Matching } from "../import-model.ts";
import type { DateAsk } from "../import-review-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { AiReason } from "./ProposalNotes.tsx";
import { Answers, pressed } from "./ProposalQuestion.tsx";
import { useBeside } from "./useBeside.ts";

const keepOriginalValue = Symbol("keepOriginalValue");
const format = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const display = (iso: string) => format.format(new Date(iso));

export function ValueQuestion({
  table,
  matching,
  column,
  ask = null,
  narrow = false,
  onReject,
  onClose,
  onConfirm,
}: {
  table: ImportTable;
  matching: Matching;
  column: number;
  /** What the AI said about this column's dates. It never picks a radio. */
  ask?: DateAsk | null;
  narrow?: boolean;
  onReject?: () => void;
  onClose: () => void;
  onConfirm: (rule: ColumnRule) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  // Settled as it opens, so an answer that comes later moves nothing.
  const [beside] = useState(!narrow && ask !== null);
  const place = useBeside({ form, title, index: column, on: beside });
  const dates = matching.columns[column] === "installed_on";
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
  const proposal = ask?.state === "proposed" ? ask.proposed : null;
  const confirm = () => {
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
  };
  const reject = () => {
    // `Reject` goes away with the proposal, so the answer takes the focus.
    body.current?.querySelector<HTMLElement>("input[type=radio]")?.focus();
    onReject?.();
  };
  const assign = (
    value: string,
    to: string | null | typeof keepOriginalValue,
  ) => setTargets(new Map(targets).set(value, to));
  return (
    <form
      ref={form}
      className="import-question"
      style={place ?? undefined}
      aria-labelledby={id}
      onKeyDown={(event) => {
        const key = pressed(event);
        if (key === "escape") onClose();
        else if (key === "c" && proposal) confirm();
        else if (key === "r" && proposal) reject();
        else return;
        event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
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
      <div ref={body} className="import-question-body">
        {proposal ? (
          <>
            <p>
              {t(`web.import.ai.dates.${proposal.order}`)}{" "}
              {t("web.import.ai.dates.pick")}
            </p>
            <AiReason>{proposal.reason}</AiReason>
          </>
        ) : ask && ask.state !== "proposed" ? (
          <p>{t(`web.import.ai.dates.${ask.state}`)}</p>
        ) : null}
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
      <Answers
        confirm={words.confirmValues(matching.kind, count)}
        ready={ready}
        onReject={proposal ? reject : undefined}
      />
    </form>
  );
}
