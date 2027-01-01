import { t } from "@hum/i18n/web";
import { type ReportResult, stopStart } from "@hum/session";
import { useState, useSyncExternalStore } from "react";
import { WordsBy } from "../../people/WordsBy.tsx";
import { WeekSheet } from "../../planner/WeekSheet.tsx";
import { SkeletonLines, TryAgain } from "../../shell/States.tsx";
import { ReportedStop } from "../../work-orders/AssetStops.tsx";
import { currencyOf } from "../builder/plot-model.ts";
import { type RecordStop, recordRows } from "./record-rows.ts";
import type { RecordsReader } from "./records-reader.ts";

/** The records behind the figure a person opened, each with its work order. */
export function RecordsSheet({
  records,
  title,
  results,
  timeZone,
  onOpenOrder,
}: {
  records: RecordsReader;
  /** The chart's name, from its id. */
  title: (chart: string) => string;
  /** The charts' results, for the currency of a cost's records. */
  results: readonly ReportResult[] | null;
  timeZone: string;
  onOpenOrder?: (id: string) => void;
}) {
  const state = useSyncExternalStore(
    records.subscribe,
    records.current,
    records.current,
  );
  const [stop, setStop] = useState<(RecordStop & { name: string }) | null>(
    null,
  );
  if (!state) return null;
  const shown = results?.find(({ chart }) => chart.id === state.ask.chart);
  const currency = shown ? currencyOf(shown) : null;
  const rows = state.pages.flatMap((page) =>
    recordRows(page, timeZone, currency),
  );
  return (
    <WeekSheet
      labelledBy="report-records-title"
      busy={state.loading}
      title={t("web.report-viewer.records.title")}
      subtitle={title(state.ask.chart)}
      onClose={records.close}
    >
      {rows.length > 0 ? (
        <ul className="rvw-records">
          {rows.map((row) => (
            <li key={row.key}>
              <div>
                <p className="hum-type-row-title">{row.title}</p>
                <WordsBy by={row.by} />
                <p className="pmc-note">{row.facts.join(" · ")}</p>
              </div>
              {onOpenOrder
                ? row.orders.map(({ id, code }) => (
                    <button
                      key={id}
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={t("web.report-viewer.records.openOrder", {
                        code,
                      })}
                      onClick={() => onOpenOrder(id)}
                    >
                      {code}
                    </button>
                  ))
                : null}
              {row.stops?.map((each) => (
                <button
                  key={each.id}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  aria-label={t("web.stops.openStop", {
                    start: stopStart(each, timeZone),
                  })}
                  onClick={() => setStop({ ...each, name: row.title })}
                >
                  {t("web.stops.open")}
                </button>
              ))}
            </li>
          ))}
        </ul>
      ) : state.loading ? (
        <SkeletonLines label={t("web.report-viewer.records.loading")} />
      ) : state.problem ? null : (
        <p>{t("web.report-viewer.records.none")}</p>
      )}
      {state.problem ? (
        <div className="rvw-notice" role="alert">
          <p>
            {state.problem === "offline"
              ? t("web.report-viewer.records.failedOffline")
              : t("web.report-viewer.records.failed")}
          </p>
          <TryAgain onClick={() => void records.more()} />
        </div>
      ) : state.next !== null && rows.length > 0 ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={state.loading}
          aria-busy={state.loading || undefined}
          onClick={() => void records.more()}
        >
          {t("web.report-viewer.records.more")}
        </button>
      ) : null}
      {stop ? (
        <ReportedStop
          assetId={stop.asset_id}
          stopId={stop.id}
          name={stop.name}
          timeZone={timeZone}
          onOpenOrder={onOpenOrder}
          onClose={() => setStop(null)}
        />
      ) : null}
    </WeekSheet>
  );
}
