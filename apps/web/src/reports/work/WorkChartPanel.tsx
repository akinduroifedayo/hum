import { t } from "@hum/i18n/session";
import { daysBetween } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  type DatedWorkReport,
  drawnDays,
  endDay,
  moveWorkEnd,
  type WorkBucketRead,
  type WorkEnd,
  type WorkReportRead,
  workEndKey,
  workEndLimits,
  workEndMenu,
} from "@hum/session/work-report";
import {
  chosenRoom,
  labelsThatFit,
  workChart,
} from "@hum/session/work-report-chart";
import {
  type WorkDaysAt,
  workAxisText,
  workDay,
  workEndTip,
  workEndTitle,
  workFigure,
} from "@hum/session/work-report-words";
import {
  type CSSProperties,
  lazy,
  memo,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChartEnds } from "@/chart-ends.tsx";
import { MenuItem } from "@/menu.tsx";
import type { WorkMarksProps } from "./WorkMarks.tsx";
import { workPlot } from "./work-plot.ts";

const NoMarks = (_: WorkMarksProps) => <></>;
const Marks = memo(
  lazy(() =>
    // Without the chart's code the figures under it still say everything.
    import("./WorkMarks.tsx").catch(() => ({ default: NoMarks })),
  ),
);

const ARROWS = {
  day_earlier: "←",
  day_later: "→",
  week_earlier: "⇧ ←",
  week_later: "⇧ →",
} as const;

/** How long after the last key the figures are asked for. */
const KEY_WAIT = 400;

function useRoom() {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box) return;
    const measure = () => setWidth(box.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  return [setBox, width] as const;
}

/**
 * Unfinished work as a line over what came in and went out. Both ends drag,
 * take keys and open a menu; every other figure waits until one is let go.
 */
export function WorkChartPanel({
  read,
  report,
  row,
  at,
  dates,
  moving,
  onMove,
  onDates,
  onChoose,
}: {
  read: WorkReportRead;
  report: DatedWorkReport;
  row: WorkBucketRead | null;
  at: WorkDaysAt;
  /** The dates asked for, or being moved. */
  dates: ReportDays;
  moving: boolean;
  /** Where an end is now; null puts the asked dates back. */
  onMove: (dates: ReportDays | null) => void;
  onDates: (dates: ReportDays) => void;
  onChoose: (end: WorkEnd) => void;
}) {
  const [box, width] = useRoom();
  const chart = useMemo(() => workChart(read, report), [read, report]);
  const plot = useMemo(() => workPlot(chart, width), [chart, width]);
  const { x, y, slot, top, mid, foot, narrow } = plot;
  const drawn = drawnDays(report);
  // Dates asked for elsewhere may be off this chart until their own arrives.
  const shown =
    dates.from >= drawn.from && dates.to <= drawn.to ? dates : report;
  const limits = workEndLimits({
    dates: shown,
    drawn,
    recorded: at.recorded,
    today: at.today,
  });
  const latest = useRef({ shown, limits, onDates });
  latest.current = { shown, limits, onDates };

  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);

  const end = (side: WorkEnd) => {
    const day = endDay(shown, side);
    const { min, max } = limits[side];
    return {
      name: t(`session.work-report.${side}`),
      x: x(side === "start" ? chart.axis.startOf(day) : chart.axis.endOf(day)),
      value: daysBetween(drawn.from, day),
      min: daysBetween(drawn.from, min),
      max: daysBetween(drawn.from, max),
      valueText: workDay(day, at.today),
      tip: workEndTip(side, shown, at.today),
      menuTitle: workEndTitle(side, shown, at.today),
      menu: (
        <>
          {workEndMenu(day, limits[side]).map((step) => (
            <MenuItem
              key={step.id}
              id={step.id}
              isDisabled={step.off}
              trailing={{ keys: ARROWS[step.id] }}
              onAction={() =>
                onDates(moveWorkEnd(shown, side, step.day, limits))
              }
            >
              {t(`session.work-report.step.${step.id}`)}
            </MenuItem>
          ))}
          <MenuItem
            id="choose"
            trailing={{ icon: "chevron-right" }}
            onAction={() => onChoose(side)}
          >
            {t("session.work-report.chooseDate")}
          </MenuItem>
        </>
      ),
    };
  };

  const labels = labelsThatFit(
    chart.labels,
    slot,
    chart.labels[0]?.size === "month" ? 34 : 52,
  );
  const chosen = row && chosenRoom(chart, row);
  const last = chart.line.findLast(({ value }) => value !== null);
  const opening = chart.line[0]?.value ?? null;
  /** On a day or two the words at each end would print over each other. */
  const endsMeet = last !== undefined && x(last.at) - x(chart.start) < 76;
  const scale = (value: number, middle: number, id: string) => (
    <span
      key={id}
      className="wkr-scale"
      style={
        narrow
          ? { left: x(chart.length) + 6, top: middle - 8 }
          : { top: middle - 8 }
      }
    >
      {workFigure(value)}
    </span>
  );
  return (
    <section
      className="wkr-chart"
      aria-label={t("session.work-report.chart")}
      data-narrow={narrow || undefined}
    >
      <p className="wkr-key" data-of="line" style={narrow ? {} : { top: 97 }}>
        <i />
        {t("session.work-report.unfinished")}
      </p>
      <div
        className="wkr-plot"
        ref={box}
        style={{ height: plot.height } as CSSProperties}
      >
        {width > 0 ? (
          <>
            {chosen ? (
              <div
                className="wkr-chosen"
                style={{
                  left: x(chosen.from),
                  top,
                  width: x(chosen.to) - x(chosen.from),
                  height: foot - top + 26,
                }}
              />
            ) : null}
            <div className="wkr-marks">
              <Suspense fallback={null}>
                <Marks chart={chart} plot={plot} />
              </Suspense>
            </div>
            {chart.lineTicks.map((tick) => scale(tick, y(tick), `line${tick}`))}
            {scale(chart.barTop, mid - 44, "came")}
            {scale(chart.barTop, mid + 44, "went")}
            <p
              className="wkr-key"
              data-of="came"
              style={{ top: narrow ? top + 147 : mid - 31 }}
            >
              <i />
              {t("session.work-report.cameIn")}
            </p>
            <p
              className="wkr-key"
              data-of="went"
              style={{ top: narrow ? mid + 50 : mid + 13 }}
            >
              <i />
              {t("session.work-report.wentOut")}
            </p>
            {opening !== null && !endsMeet ? (
              <span
                className="wkr-word"
                style={{ left: x(chart.start) + 6, top: y(opening) - 25 }}
              >
                {workFigure(opening)}
              </span>
            ) : null}
            {last && last.value !== null && last !== chart.line[0] ? (
              <span
                className="wkr-word is-end"
                style={{ left: x(last.at) - 60, top: y(last.value) - 27 }}
              >
                {workFigure(last.value)}
              </span>
            ) : null}
            {chart.gap ? (
              <span
                className="wkr-gap"
                style={{ left: x(chart.gap.from) + 8, top: y(0) - 24 }}
              >
                {t("session.work-report.noRecord")}
              </span>
            ) : null}
            {labels.map((label) => (
              <span
                key={label.day}
                className="wkr-label"
                data-strong={
                  label.latest || label.day === row?.from || undefined
                }
                style={{ left: x(label.at) + 2, top: foot + 5 }}
              >
                {workAxisText(label.day, label.size, at.today)}
              </span>
            ))}
            <ChartEnds
              width={width}
              height={foot}
              start={end("start")}
              end={end("end")}
              onDrag={(side, to) => {
                clearTimeout(wait.current);
                onMove(
                  moveWorkEnd(
                    shown,
                    side,
                    chart.axis.dayAt(side, plot.at(to)),
                    limits,
                  ),
                );
              }}
              onDrop={() => onDates(latest.current.shown)}
              onCancel={() => onMove(null)}
              onKey={(side, event) => {
                if (event.altKey || event.ctrlKey || event.metaKey)
                  return false;
                if (event.key === "Escape" && moving) {
                  clearTimeout(wait.current);
                  onMove(null);
                  return true;
                }
                const day = workEndKey(
                  event.key,
                  event.shiftKey,
                  endDay(shown, side),
                  limits[side],
                );
                if (day === null) return false;
                onMove(moveWorkEnd(shown, side, day, limits));
                clearTimeout(wait.current);
                wait.current = setTimeout(
                  () => latest.current.onDates(latest.current.shown),
                  KEY_WAIT,
                );
                return true;
              }}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
