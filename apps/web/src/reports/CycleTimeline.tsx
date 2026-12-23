import { t } from "@hum/i18n/web";
import { type PmCompliancePeriod, pmComplianceShare } from "@hum/session";
import {
  type CSSProperties,
  lazy,
  memo,
  Suspense,
  useMemo,
  useState,
} from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/item.tsx";
import { lookIsNext } from "../look.ts";
import { pmComplianceRateText } from "../pm-compliance-copy.ts";
import { pmDayText, pmRangeText } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";

const Plot = memo(
  lazy(() => import("./CyclePlot.tsx").catch(() => ({ default: PlainPlot }))),
);

export type PlotProps = {
  rows: (PmCompliancePeriod & { missed: number })[];
  ceiling: number;
  /** New look: whether half the ceiling is a whole number worth a gridline. */
  halved: boolean;
  /** New look: the last period ends today, so more can still fall due in it. */
  unfinished: boolean;
};

function dates(p: PmCompliancePeriod) {
  return p.from === p.to
    ? pmDayText(p.from)
    : pmRangeText(p.from, p.to, p.from.slice(0, 4) !== p.to.slice(0, 4));
}
function result(p: PmCompliancePeriod) {
  return t("web.pmHistory.compare", { onTime: p.on_time, due: p.due });
}
function label(p: PmCompliancePeriod, date: string) {
  return t("web.pmHistory.open", { date, summary: result(p) });
}

function PlainPlot({ rows, ceiling, halved, unfinished }: PlotProps) {
  return (
    <>
      <ul className="hum-chart-legend">
        <li>
          <span className="pmc-met" />
          {t("web.pmHistory.onTime")}
        </li>
        <li>
          <span className="pmc-missed" />
          {t("web.pmHistory.missed")}
        </li>
      </ul>
      <div
        className="pmc-basic-plot"
        data-halved={halved || undefined}
        aria-hidden="true"
      >
        {rows.map((p, at) => {
          // An outline would still show around a part with nothing in it.
          const open = unfinished && at === rows.length - 1;
          return (
            <div key={p.from} className={open ? "is-unfinished" : undefined}>
              <span
                className="pmc-missed"
                hidden={open && p.missed === 0}
                style={{ height: `${(100 * p.missed) / ceiling}%` }}
              />
              <span
                className="pmc-met"
                hidden={open && p.on_time === 0}
                style={{ height: `${(100 * p.on_time) / ceiling}%` }}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

export function CycleTimeline({
  periods,
  today,
  open,
}: {
  periods: PmCompliancePeriod[];
  today: string;
  open: (period: PmCompliancePeriod) => void;
}) {
  const populated = periods.filter((row) => row.due > 0);
  const [day, setDay] = useState<string | null>(null);
  const rows = useMemo(
    () => periods.map((p) => ({ ...p, missed: p.due - p.on_time })),
    [periods],
  );
  const current = populated.at(-1);
  if (!current) return null;
  const selected = periods.find((p) => p.from === day) ?? current;
  const index = periods.indexOf(selected);
  const rate = pmComplianceShare(selected.on_time, selected.due);

  const ceiling = Math.max(...rows.map((p) => p.due));
  const start = rows[0];
  const end = rows.at(-1);
  if (!start || !end) return null;
  const next = lookIsNext();
  const unfinished = next && end.to === today;
  const when = (p: PmCompliancePeriod) =>
    unfinished && p.from === end.from
      ? t("web.charts.valueSoFar", { value: dates(p) })
      : dates(p);
  const halved = next && ceiling % 2 === 0;
  const plot = { rows, ceiling, halved, unfinished };
  if (populated.length <= 4)
    return (
      <section className="pmc-history is-sparse">
        <h2 className="hum-type-title-section">
          {t("web.pmHistory.controls")}
        </h2>
        <ItemGroup>
          {populated.map((row) => (
            <Item key={row.from} size="sm">
              <button
                type="button"
                aria-label={label(row, when(row))}
                onClick={() => open(row)}
              >
                <ItemContent>
                  <ItemTitle>{when(row)}</ItemTitle>
                </ItemContent>
                <ItemActions>
                  {result(row)} <Icon id="chevron-right" size={16} />
                </ItemActions>
              </button>
            </Item>
          ))}
        </ItemGroup>
      </section>
    );
  return (
    <section className="pmc-history">
      <div className="pmc-history-top">
        <h2 className="hum-type-title-section">{t("web.pmHistory.chart")}</h2>
        <button
          type="button"
          className="pmc-history-readout"
          disabled={!selected.due}
          onClick={() => open(selected)}
          aria-description={
            selected.due ? label(selected, when(selected)) : undefined
          }
        >
          <strong>{when(selected)}</strong>
          {rate !== null ? (
            <>
              <span>{result(selected)}</span>
              <strong>{pmComplianceRateText(rate)}</strong>
              <Icon id="chevron-right" size={15} />
            </>
          ) : (
            <span>{t("web.pmHistory.noDue")}</span>
          )}
        </button>
      </div>
      <div className="pmc-plot">
        <Suspense fallback={<PlainPlot {...plot} />}>
          <Plot {...plot} />
        </Suspense>
        <div className="pmc-axis" aria-hidden="true">
          <span>{ceiling}</span>
          {halved ? <span>{ceiling / 2}</span> : null}
          <span>0</span>
        </div>
        <div
          className="pmc-plot-actions"
          style={{ "--interval": `${100 / periods.length}%` } as CSSProperties}
        >
          <span
            className="pmc-cursor"
            aria-hidden="true"
            style={{ insetInlineStart: `${(index * 100) / periods.length}%` }}
          />
          <input
            type="range"
            min={0}
            max={periods.length - 1}
            value={index}
            aria-label={t("web.pmHistory.controls")}
            aria-valuetext={`${when(selected)}, ${selected.due ? result(selected) : t("web.pmHistory.noDue")}`}
            onChange={(e) =>
              setDay(periods[e.currentTarget.valueAsNumber]?.from ?? null)
            }
            onPointerMove={(e) => {
              if (
                e.pointerType !== "mouse" ||
                e.buttons ||
                document.activeElement === e.currentTarget
              )
                return;
              const rect = e.currentTarget.getBoundingClientRect();
              const at = Math.floor(
                ((e.clientX - rect.left) / rect.width) * periods.length,
              );
              if (periods[at]) setDay(periods[at].from);
            }}
            onKeyDown={(e) => {
              if (selected.due && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                open(selected);
              }
            }}
          />
        </div>
        <div className="pmc-dates" aria-hidden="true">
          <span>{pmDayText(start.from)}</span>
          <span>
            {pmDayText(
              rows[Math.floor(rows.length / 2)]?.from ?? selected.from,
            )}
          </span>
          <span>
            {unfinished
              ? t("web.charts.valueSoFar", { value: pmDayText(end.to) })
              : pmDayText(end.to)}
          </span>
        </div>
      </div>
      {next ? <PeriodTable rows={rows} when={when} open={open} /> : null}
    </section>
  );
}

const NEWEST = 12;

/** The chart's exact figures, newest first. */
function PeriodTable({
  rows,
  when,
  open,
}: {
  rows: PlotProps["rows"];
  when: (period: PmCompliancePeriod) => string;
  open: (period: PmCompliancePeriod) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <div className={all ? "pmc-periods is-all" : "pmc-periods"}>
      <table className="chart-figures">
        <caption className="sr-only">{t("web.pmHistory.controls")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("web.reports-overview.period")}</th>
            <th scope="col" className="is-number">
              {t("web.pmHistory.onTime")}
            </th>
            <th scope="col" className="is-number">
              {t("web.pmHistory.missed")}
            </th>
            <th scope="col" className="is-number">
              {t("web.reports-overview.due")}
            </th>
            <th scope="col" className="is-number">
              {t("web.charts.rate")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.toReversed().map((row, at) => {
            const rate = pmComplianceShare(row.on_time, row.due);
            return (
              <tr
                key={row.from}
                className={at < NEWEST ? undefined : "is-older"}
              >
                <th scope="row">
                  {row.due > 0 ? (
                    <button
                      type="button"
                      aria-label={label(row, when(row))}
                      onClick={() => open(row)}
                    >
                      {when(row)}
                    </button>
                  ) : (
                    when(row)
                  )}
                </th>
                <td className="is-number">{row.on_time}</td>
                <td className="is-number">{row.missed}</td>
                <td className="is-number">{row.due}</td>
                <td
                  className={rate === null ? "is-number is-words" : "is-number"}
                >
                  {rate === null
                    ? t("web.pmHistory.noDue")
                    : pmComplianceRateText(rate)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > NEWEST ? (
        <button
          type="button"
          className="pmc-periods-all"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all
            ? t("web.home.showFewer")
            : t("web.home.showAll", { count: rows.length })}
        </button>
      ) : null}
    </div>
  );
}
