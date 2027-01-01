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
  type WorkAxisLabel,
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
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { ChartEnds } from "@/chart-ends.tsx";
import { MenuItem } from "@/menu.tsx";
import { useWordWidths, type Words } from "./useWordWidths.ts";
import type { WorkMarksProps } from "./WorkMarks.tsx";
import {
  type Box,
  besideTip,
  chartAtEnds,
  endFigures,
  figureBoxes,
  gapWords,
} from "./work-ends.ts";
import { lineNameTop, SCALE, tipRoom, workPlot } from "./work-plot.ts";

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
/** Between one date under the chart and the next. */
const LABEL_GAP = 8;
/** How far the newest can reach into the empty margin beside the chart. */
const BESIDE = 14;

function useRoom() {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // In the same turn as it is drawn, so its first width is its own.
  useLayoutEffect(() => {
    if (!box) return;
    const measure = () => setWidth(box.clientWidth);
    measure();
    // Before the new width shows, so nothing under the chart moves after it.
    const watch = new ResizeObserver(() => flushSync(measure));
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  return [setBox, width, box] as const;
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
  onSettle,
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
  /** Asks for where the end is now, `after` some rest. */
  onSettle: (after?: number) => void;
  onDates: (dates: ReportDays) => void;
  onChoose: (end: WorkEnd) => void;
}) {
  const [box, width, room] = useRoom();
  /** Where the date beside a grip is, while one is dragged. */
  const [tip, setTip] = useState<Box | null>(null);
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
  const { from, to } = shown;
  const ends = useMemo(
    () => chartAtEnds(chart, report, { from, to }, at.today),
    [chart, report, from, to, at.today],
  );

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

  const chosen = row && chosenRoom(chart, row);
  const noRecord = t("session.work-report.noRecord");
  const names = {
    line: t("session.work-report.unfinished"),
    came: t("session.work-report.cameIn"),
    went: t("session.work-report.wentOut"),
  };
  const axisWords = ({ day, size, latest }: WorkAxisLabel): Words => [
    latest || day === row?.from ? "wkr-label is-strong" : "wkr-label",
    workAxisText(day, size, at.today),
  ];
  const wide = useWordWidths(room, [
    ["wkr-gap", noRecord],
    ["wkr-key", names.line],
    ...chart.lineTicks.map((tick): Words => ["wkr-label", workFigure(tick)]),
    ...chart.labels.map(axisWords),
    ...[ends.opening, ends.closing].flatMap((value): Words[] =>
      value === null ? [] : [["wkr-word", workFigure(value)]],
    ),
  ]);
  const figureWide = (text: string) => wide("wkr-word", text);
  const least = chart.labels[0]?.size === "month" ? 34 : 52;
  // A day in another year has its year too, which takes twice the room. Days
  // of one year all take the widest one's, so they stay evenly apart.
  const newest = chart.labels.at(-1);
  // The newest always shows. With no room at its own day it ends where the
  // chart does, and any other it would run into is left out, never moved.
  const labelLeft = (label: WorkAxisLabel) => {
    const own = x(label.at) + 2;
    const words = wide(...axisWords(label));
    return label === newest && own + words > width + BESIDE
      ? Math.max(0, width - words)
      : own;
  };
  const labels = labelsThatFit(
    chart.labels,
    slot,
    ({ day }) =>
      Math.max(
        least,
        ...chart.labels
          .filter((other) => other.day.slice(0, 4) === day.slice(0, 4))
          .map((other) => wide(...axisWords(other)) + LABEL_GAP),
      ),
    newest && newest.at + (labelLeft(newest) - x(newest.at) - 2) / slot,
  );
  const placed = endFigures(plot, ends, workFigure, figureWide);
  const figures = besideTip(placed, tip, figureWide);
  const gap = gapWords(
    plot,
    ends,
    chart.gap,
    wide("wkr-gap", noRecord),
    placed,
    figureWide,
  );
  const name = (of: keyof typeof names, top?: number) => (
    <p key={`name-${of}`} className="wkr-key" data-of={of} style={{ top }}>
      <i />
      {names[of]}
    </p>
  );
  const scale = (value: number, middle: number, id: string) => (
    <span
      key={`scale-${id}`}
      className="wkr-scale"
      style={
        narrow
          ? { left: x(chart.length) + SCALE, top: middle - 8 }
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
      {narrow ? (
        <div className="wkr-keys">
          {name("line")}
          {name("came")}
          {name("went")}
        </div>
      ) : (
        name(
          "line",
          lineNameTop(plot, chart.lineTicks, {
            name: wide("wkr-key", names.line),
            tick: (value) => wide("wkr-label", workFigure(value)),
          }),
        )
      )}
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
                <Marks chart={chart} ends={ends} plot={plot} />
              </Suspense>
            </div>
            {chart.lineTicks.map((tick) =>
              scale(tick, y(tick), `line-${tick}`),
            )}
            {scale(chart.barTop, mid - 44, "came")}
            {scale(chart.barTop, mid + 44, "went")}
            {narrow ? null : name("came", mid - 31)}
            {narrow ? null : name("went", mid + 13)}
            {Object.entries(figures).map(([side, figure]) =>
              figure ? (
                <span
                  key={`figure-${side}`}
                  className="wkr-word"
                  style={{ left: figure.left, top: figure.top }}
                >
                  {figure.text}
                </span>
              ) : null,
            )}
            {gap ? (
              <span className="wkr-gap" style={gap}>
                {noRecord}
              </span>
            ) : null}
            {labels.map((label) => (
              <span
                key={`day-${label.day}`}
                className={axisWords(label)[0]}
                style={{ left: labelLeft(label), top: foot + 5 }}
              >
                {axisWords(label)[1]}
              </span>
            ))}
            <ChartEnds
              width={width}
              height={foot}
              start={end("start")}
              end={end("end")}
              clearOf={figureBoxes(placed, figureWide)}
              under={tipRoom(plot, chart.length)}
              onTip={setTip}
              onDrag={(side, to) =>
                onMove(
                  moveWorkEnd(
                    shown,
                    side,
                    chart.axis.dayAt(side, plot.at(to)),
                    limits,
                  ),
                )
              }
              onDrop={() => onSettle()}
              onCancel={() => onMove(null)}
              onKey={(side, event) => {
                if (event.altKey || event.ctrlKey || event.metaKey)
                  return false;
                if (event.key === "Escape" && moving) {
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
                onSettle(KEY_WAIT);
                return true;
              }}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
