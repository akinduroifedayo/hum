import { t } from "@hum/i18n/web";
import {
  type CombinedAnswerCredit,
  type CombinedAnswerFigures,
  type CombinedRecordList,
  creditMethodText,
  type ReportCombination,
  type ReportCombinationAnswer,
  reportCoverageText,
  uncreditedText,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { TryAgain } from "../../shell/States.tsx";
import { AuthorChart } from "../builder/AuthorChart.tsx";
import { inOrder, SelectField } from "../builder/fields.tsx";
import { canRetry, type Loaded } from "./combined-loader.ts";
import {
  cautionTexts,
  creditText,
  figureText,
  groupFigureText,
  measurePlot,
  missingText,
  recordScopes,
  scopeTexts,
} from "./combined-words.ts";

const LIST_STEP = 10;

type Available = Extract<CombinedAnswerFigures, { state: "available" }>;

function Totals({
  figures,
  measures,
}: {
  figures: Available;
  measures: readonly string[];
}) {
  return (
    <dl className="rc-totals">
      {inOrder(figures.totals).map(({ item: figure, at, key }) => {
        const missing = missingText(figure);
        return (
          <div key={key}>
            <dt>{measures[at]}</dt>
            <dd>
              <strong>{figureText(figure)}</strong>
              {missing ? <span>{missing}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function GroupTable({
  figures,
  words: { group, measures },
  caption,
}: {
  figures: Available;
  words: ReportCombinationAnswer["words"];
  caption: string;
}) {
  return (
    <div className="rb-table-scroll">
      <table className="hum-data-table rc-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{group}</th>
            {inOrder(measures).map(({ item, key }) => (
              <th scope="col" key={key}>
                {item}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inOrder(figures.groups).map(({ item, key }) => (
            <tr key={key}>
              <th scope="row">{item.label}</th>
              {inOrder(item.figures).map((figure) => (
                <td key={figure.key}>{groupFigureText(figure.item)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Groups({
  chart,
  answer: { words },
  figures,
  name,
}: {
  chart: ReportCombination["chart"];
  answer: ReportCombinationAnswer;
  figures: Available;
  name: string;
}) {
  if (words.group === null || chart === "headline") return null;
  if (figures.groups.length === 0)
    return <p className="rb-note">{t("web.report-builder.preview.empty")}</p>;
  if (chart === "table")
    return <GroupTable figures={figures} words={words} caption={name} />;
  return (
    <div className="rc-plots">
      {inOrder(words.measures).map(({ item: measure, at, key }) => (
        <section key={key}>
          <h4 className="hum-type-row-title">{measure}</h4>
          <AuthorChart
            plot={measurePlot(measure, at, figures.groups)}
            caption={t("web.report-combined.byGroup", {
              measures: measure,
              group: words.group ?? "",
            })}
          />
        </section>
      ))}
    </div>
  );
}

function Credit({ credit }: { credit: CombinedAnswerCredit }) {
  const method = creditMethodText(credit.method);
  const caption = t("web.report-combined.credit.by", { method });
  return (
    <section className="rc-credit">
      <h4 className="hum-type-row-title">{caption}</h4>
      <p className="rb-note">
        {t("web.report-combined.credit.covered", {
          credited: credit.credited.toLocaleString(),
          total: credit.work_orders.toLocaleString(),
        })}
      </p>
      {credit.people.length > 0 ? (
        <div className="rb-table-scroll">
          <table className="hum-data-table rc-table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col">{t("web.report-combined.credit.person")}</th>
                <th scope="col">{t("web.report-combined.credit.credit")}</th>
              </tr>
            </thead>
            <tbody>
              {credit.people.map((person) => (
                <tr key={person.id}>
                  <th scope="row">{person.name}</th>
                  <td>{creditText(person.credit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {credit.uncredited.count > 0 ? (
        <p className="rb-note">
          {t("web.report-combined.credit.uncredited", {
            reason: uncreditedText(credit.method),
            count: credit.uncredited.count,
          })}
        </p>
      ) : null}
      {credit.overlaps ? (
        <p className="rb-note">{t("web.report-combined.credit.overlap")}</p>
      ) : null}
      {credit.running > 0 ? (
        <p className="rb-note">
          {t("web.report-combined.credit.running", { count: credit.running })}
        </p>
      ) : null}
    </section>
  );
}

function RecordList({
  title,
  records,
  onOpen,
}: {
  title: string;
  records: CombinedRecordList;
  onOpen?: (id: string) => void;
}) {
  const [limit, setLimit] = useState(LIST_STEP);
  const list = useRef<HTMLUListElement>(null);
  const shown = records.rows.slice(0, limit);
  const next = Math.min(LIST_STEP, records.rows.length - shown.length);
  const notListed = records.count - records.rows.length;
  useEffect(() => {
    if (limit === LIST_STEP) return;
    const first = list.current?.children.item(limit - LIST_STEP);
    if (first instanceof HTMLElement) first.focus();
  }, [limit]);
  return (
    <section>
      <h4 className="hum-type-row-title">
        {title} ({records.count.toLocaleString()})
      </h4>
      <ul className="rc-records" ref={list}>
        {shown.map(({ id, code, name }) => (
          <li key={id} tabIndex={-1}>
            {onOpen ? (
              <button
                type="button"
                className="rb-text-btn"
                onClick={() => onOpen(id)}
              >
                {code} {name}
              </button>
            ) : (
              <span>
                {code} {name}
              </span>
            )}
          </li>
        ))}
      </ul>
      {next > 0 ? (
        <button
          type="button"
          className="rb-text-btn"
          onClick={() => setLimit(limit + LIST_STEP)}
        >
          {t("web.report-combined.records.showMore", {
            list: title,
            count: next,
          })}
        </button>
      ) : null}
      {notListed > 0 ? (
        <p className="rb-note">
          {t("web.report-combined.records.notListed", { count: notListed })}
        </p>
      ) : null}
    </section>
  );
}

function Records({
  answer,
  onOpenOrder,
}: {
  answer: ReportCombinationAnswer;
  onOpenOrder?: (id: string) => void;
}) {
  const [picked, setPicked] = useState(0);
  const scopes = recordScopes(answer);
  const at = picked < scopes.length ? picked : 0;
  const scope = scopes[at];
  if (!scope) return null;
  return (
    <details className="rb-more">
      <summary>{t("web.report-combined.records.show")}</summary>
      <div className="rc-scope">
        {scopes.length > 1 ? (
          <SelectField
            label={t("web.report-combined.records.of")}
            value={String(at)}
            choices={scopes.map(({ label }, index) => ({
              value: String(index),
              label,
            }))}
            onChange={(choice) => setPicked(Number(choice))}
          />
        ) : null}
        {scope.assets ? (
          <RecordList
            key={`assets:${at}`}
            title={t("web.report-combined.records.assets")}
            records={scope.assets}
          />
        ) : null}
        <RecordList
          key={`orders:${at}`}
          title={t("web.report-combined.records.workOrders")}
          records={scope.work_orders}
          onOpen={onOpenOrder}
        />
      </div>
    </details>
  );
}

function Answer({
  item,
  answer,
  name,
  timeZone,
  onOpenOrder,
}: {
  item: ReportCombination;
  answer: ReportCombinationAnswer;
  name: string;
  timeZone: string;
  onOpenOrder?: (id: string) => void;
}) {
  const { figures, words, credit } = answer;
  const coverage = reportCoverageText(figures.coverage);
  return (
    <>
      <ul className="rb-facts">
        {inOrder(scopeTexts(item, answer, timeZone)).map(
          ({ item: text, key }) => (
            <li key={key}>{text}</li>
          ),
        )}
      </ul>
      {coverage ? <p className="rb-notice">{coverage}</p> : null}
      {figures.state === "available" ? (
        <>
          <Totals figures={figures} measures={words.measures} />
          <Groups
            chart={item.chart}
            answer={answer}
            figures={figures}
            name={name}
          />
          {inOrder(cautionTexts(words, figures)).map(({ item: text, key }) => (
            <p className="rb-note" key={key}>
              {text}
            </p>
          ))}
          {credit ? <Credit credit={credit} /> : null}
          <Records answer={answer} onOpenOrder={onOpenOrder} />
        </>
      ) : null}
    </>
  );
}

/** One combination's figures, or what stands in the way of them. */
export function CombinedResult({
  item,
  name,
  now: { value, loading, problem },
  timeZone,
  onRetry,
  onOpenOrder,
}: {
  item: ReportCombination;
  name: string;
  timeZone: string;
  now: Loaded<ReportCombinationAnswer>;
  onRetry: () => void;
  onOpenOrder?: (id: string) => void;
}) {
  return (
    <div className="rc-result" aria-busy={loading}>
      {problem ? (
        <div className="rb-notice is-problem" role="alert">
          <p>
            {t(`web.report-combined.problem.${problem}`)}
            {value ? ` ${t("web.report-combined.problem.earlier")}` : null}
          </p>
          {canRetry(problem) ? <TryAgain onClick={onRetry} /> : null}
        </div>
      ) : null}
      {loading ? (
        <p className="rb-note" role="status">
          {value
            ? t("web.report-combined.updating")
            : t("web.report-combined.loading")}
        </p>
      ) : null}
      {value ? (
        <Answer
          item={item}
          answer={value}
          name={name}
          timeZone={timeZone}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </div>
  );
}
