import { t as sessionText } from "@hum/i18n/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  type DatedWorkReport,
  dayCount,
  type WorkReportRead,
  workBarSize,
} from "@hum/session/work-report";
import {
  chosenRoom,
  type WorkBar,
  type WorkPoint,
  workChart,
} from "@hum/session/work-report-chart";
import { workAxisText, workFigure } from "@hum/session/work-report-words";

/** The Work report's chart at a phone's width, in the pixels it is drawn at. */

const LINE_PLOT = 110;
const BAR_PLOT = 36;
export const PLOT_LEFT = 16;

export interface PlotWord {
  text: string;
  left?: number;
  right?: number;
  top: number;
  strong: boolean;
}

export interface WorkPlot {
  height: number;
  right: number;
  guides: number[];
  zero: number;
  middle: number;
  line: string;
  /** Null when what is unfinished at the end isn't known. */
  last: { x: number; y: number } | null;
  came: string;
  went: string;
  /** The row whose jobs were opened last. */
  chosen: { x: number; width: number; top: number; foot: number } | null;
  scale: PlotWord[];
  readings: PlotWord[];
  labels: PlotWord[];
  gap: PlotWord | null;
  keys: { unfinished: number; came: number; went: number };
}

/** The dates alone. No quiet day is drawn on a phone, or counts to a scale. */
const withoutQuiet = (report: DatedWorkReport): DatedWorkReport => ({
  ...report,
  series: { ...report.series, quiet: null },
});

const at = (n: number) => Number(n.toFixed(1));

export function workPlot({
  read,
  report: asked,
  row,
  width,
  scale,
  large,
  today,
}: {
  read: Pick<WorkReportRead, "as_of" | "time_zone">;
  report: DatedWorkReport;
  row: ReportDays | null;
  width: number;
  /** How large the words are drawn. */
  scale: number;
  large: boolean;
  today: string;
}): WorkPlot {
  const report = withoutQuiet(asked);
  const chart = workChart(read, report);
  const size = workBarSize(dayCount(report));
  const right = width - 36 * scale;
  const room = (right - PLOT_LEFT) / chart.length;
  const x = (place: number) => PLOT_LEFT + place * room;
  const top = 26 * scale;
  const zero = top + LINE_PLOT;
  const most = chart.lineTicks.at(-1) ?? 1;
  const y = (value: number) => zero - (value * LINE_PLOT) / most;
  const middle = zero + 32 * scale + BAR_PLOT;
  const foot = middle + BAR_PLOT + 30 * scale;

  const points = (line: readonly WorkPoint[]) =>
    line
      .map(({ at: place, value }, n) =>
        value === null
          ? ""
          : `${n > 0 && line[n - 1]?.value !== null ? "L" : "M"}${at(x(place))} ${at(y(value))}`,
      )
      .join("");
  const bars = (figure: (bar: WorkBar) => number | null, way: 1 | -1) =>
    chart.bars
      .map((bar) => {
        const value = figure(bar);
        if (!value) return "";
        const space = (bar.to - bar.from) * room;
        const wide = Math.min(
          38,
          Math.max(2, space - Math.max(2, space * 0.32)),
        );
        const tall = (way * value * BAR_PLOT) / chart.barTop;
        return `M${at(x(bar.from) + (space - wide) / 2)} ${middle + way * 0.5}v${at(tall)}h${at(wide)}v${at(-tall)}z`;
      })
      .join("");

  const [first] = chart.line;
  const final = chart.line.at(-1);
  const last =
    final && final.value !== null
      ? { x: x(final.at), y: y(final.value) }
      : null;
  const beside = (value: number, middleAt: number): PlotWord => ({
    text: workFigure(value),
    left: right + 6,
    top: middleAt - 8 * scale,
    strong: false,
  });
  const chosen = row && chosenRoom(chart, row);
  return {
    height: foot + 28 * scale,
    right,
    guides: chart.lineTicks.map(y),
    zero,
    middle,
    line: points(chart.line),
    last,
    came: bars(({ came }) => came, -1),
    went: bars(({ went }) => went, 1),
    chosen: chosen && {
      x: x(chosen.from),
      width: (chosen.to - chosen.from) * room,
      top,
      foot,
    },
    scale: [
      ...(large ? [most] : chart.lineTicks).map((tick) =>
        beside(tick, y(tick)),
      ),
      beside(chart.barTop, middle - BAR_PLOT),
      beside(chart.barTop, middle + BAR_PLOT),
    ],
    readings: [
      ...(first && first.value !== null
        ? [
            {
              text: workFigure(first.value),
              left: x(first.at) + 6,
              top: y(first.value) - 25 * scale,
              strong: true,
            },
          ]
        : []),
      ...(last && final && final.value !== null
        ? [
            {
              text: workFigure(final.value),
              right: width - last.x + 6,
              top: last.y - 27 * scale,
              strong: true,
            },
          ]
        : []),
    ],
    labels: axisWords(),
    gap: chart.gap && {
      text: workFigure(null, "none"),
      left: x(chart.gap.from),
      top: zero - 24 * scale,
      strong: false,
    },
    keys: {
      unfinished: 0,
      came: zero + 7 * scale,
      went: middle + BAR_PLOT + 6 * scale,
    },
  };

  /** The first, the middle and the last day, week or month; at large text two. */
  function axisWords(): PlotWord[] {
    const { labels } = chart;
    const places =
      size === "day"
        ? labels.map(({ day }) => day).filter((day) => day !== report.to)
        : labels.map(({ day }) => day);
    const end = size === "day" ? report.to : places.at(-1);
    const before = places.filter((day) => day !== end);
    const start = before[0];
    const middleDay =
      large || before.length < 3
        ? undefined
        : before[Math.round((before.length - 1) / 2)];
    const words = (day: string) =>
      size === "day" && day === today && !report.ended
        ? sessionText("session.work-report.preset.today")
        : workAxisText(day, size, today);
    const place = (day: string) => x(chart.axis.startOf(day));
    return [
      ...[start, middleDay]
        .filter((day) => day !== undefined)
        .map((day) => ({
          text: words(day),
          left: place(day) + 2,
          top: foot + 5,
          strong: false,
        })),
      ...(end === undefined
        ? []
        : [
            {
              text: words(end),
              ...(start === undefined
                ? { left: place(end) + 2 }
                : // It ends where its day does, so it never leaves the card.
                  { right: Math.max(0, width - x(chart.length) - 8) }),
              top: foot + 5,
              strong: true,
            },
          ]),
    ];
  }
}
