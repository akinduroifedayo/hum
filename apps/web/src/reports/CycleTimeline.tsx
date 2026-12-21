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
import { pmComplianceRateText } from "../pm-compliance-copy.ts";
import { pmDayText, pmRangeText } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";

const Plot = memo(
  lazy(() => import("./CyclePlot.tsx").catch(() => ({ default: PlainPlot }))),
);

export type PlotProps = {
  rows: (PmCompliancePeriod & { missed: number })[];
  ceiling: number;
};

function dates(p: PmCompliancePeriod) {
  return p.from === p.to
    ? pmDayText(p.from)
    : pmRangeText(p.from, p.to, p.from.slice(0, 4) !== p.to.slice(0, 4));
}
function result(p: PmCompliancePeriod) {
  return t("web.pmHistory.compare", { onTime: p.on_time, due: p.due });
}
function label(p: PmCompliancePeriod) {
  return t("web.pmHistory.open", { date: dates(p), summary: result(p) });
}

function PlainPlot({ rows, ceiling }: PlotProps) {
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
      <div className="pmc-basic-plot" aria-hidden="true">
        {rows.map((p) => (
          <div key={p.from}>
            <span
              className="pmc-missed"
              style={{ height: `${(100 * p.missed) / ceiling}%` }}
            />
            <span
              className="pmc-met"
              style={{ height: `${(100 * p.on_time) / ceiling}%` }}
            />
          </div>
        ))}
      </div>
    </>
  );
}

export function CycleTimeline({
  periods,
  open,
}: {
  periods: PmCompliancePeriod[];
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
                aria-label={label(row)}
                onClick={() => open(row)}
              >
                <ItemContent>
                  <ItemTitle>{dates(row)}</ItemTitle>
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
          aria-description={selected.due ? label(selected) : undefined}
        >
          <strong>{dates(selected)}</strong>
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
        <Suspense fallback={<PlainPlot rows={rows} ceiling={ceiling} />}>
          <Plot rows={rows} ceiling={ceiling} />
        </Suspense>
        <div className="pmc-axis" aria-hidden="true">
          <span>{ceiling}</span>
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
            aria-valuetext={`${dates(selected)}, ${selected.due ? result(selected) : t("web.pmHistory.noDue")}`}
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
          <span>{pmDayText(end.to)}</span>
        </div>
      </div>
    </section>
  );
}
