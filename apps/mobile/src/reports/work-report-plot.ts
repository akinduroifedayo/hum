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
  /** What it says, whatever it reads now: its own among the chart's words. */
  id: string;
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

interface Box {
  left: number;
  right: number;
  top: number;
  foot: number;
}
interface Spot {
  x: number;
  y: number;
}

/** A digit's width on the chart: every figure there is in even digits. */
const DIGIT = 8.8;
/** A letter's, taken wide, so a word is never given too little room. */
const LETTER = 7.5;
/** Clear space kept between words and a mark. */
const CLEAR = 2;

/** How far a figure may be from its end and still be read as its own. */
const FAR = 24;
const STEP = 2;
/** Places for a figure, nearest its end first. */
const PLACES = [false, true]
  .flatMap((below) => {
    const steps = Array.from({ length: FAR / STEP + 1 }, (_, n) => n * STEP);
    return steps.flatMap((along) =>
      [...steps, ...steps.slice(1).map((by) => -by)].map((down) => ({
        below,
        along,
        down,
      })),
    );
  })
  .sort((a, b) => a.along + Math.abs(a.down) - (b.along + Math.abs(b.down)));

const meet = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.foot && b.top < a.foot;

/** Whether any stretch of the line comes into the box. */
function crossed(box: Box, line: readonly (Spot | null)[]): boolean {
  return line.some((to, n) => {
    const from = line[n - 1] ?? to;
    if (!from || !to) return false;
    const [a, b] = from.x <= to.x ? [from, to] : [to, from];
    const left = Math.max(a.x, box.left - CLEAR);
    const right = Math.min(b.x, box.right + CLEAR);
    if (left > right) return false;
    const y = (x: number) =>
      b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    const ends = b.x === a.x ? [a.y, b.y] : [y(left), y(right)];
    return (
      Math.min(...ends) < box.foot + CLEAR &&
      Math.max(...ends) > box.top - CLEAR
    );
  });
}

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
  const beside = (id: string, value: number, middleAt: number): PlotWord => ({
    id,
    text: workFigure(value),
    left: right + 6,
    top: middleAt - 8 * scale,
    strong: false,
  });
  const chosen = row && chosenRoom(chart, row);

  const spots = chart.line.map(({ at: place, value }) =>
    value === null ? null : { x: x(place), y: y(value) },
  );
  const key: Box = {
    left: PLOT_LEFT,
    right:
      PLOT_LEFT +
      18 +
      sessionText("session.work-report.unfinished").length * LETTER * scale,
    top: 0,
    // Where its letters end, not its line.
    foot: 15 * scale,
  };
  const begun = x(chart.start);
  const now = x(chart.end);
  /**
   * A figure just above its end of the line, else just below it, else in the
   * nearest clear place to either in its own half. Null where there is none.
   */
  const figure = (value: number, end: "start" | "end", other: Box | null) => {
    const text = workFigure(value);
    const wide = text.length * DIGIT * scale;
    const tall = 20 * scale;
    // Early in the day the ends are too near for a figure to keep its side.
    const spare = now - begun - 6 - wide;
    if (spare < 0) return null;
    for (const { below, along, down } of PLACES) {
      if (along > spare / 2) continue;
      const left = end === "start" ? begun + 6 + along : now - 6 - wide - along;
      const near = below ? 5 * scale : -(end === "start" ? 25 : 27) * scale;
      const high = y(value) + near + down;
      const box = { left, right: left + wide, top: high, foot: high + tall };
      if (
        box.top >= 0 &&
        box.foot <= zero &&
        !(other && box.right + CLEAR > other.left) &&
        !meet(box, key) &&
        !crossed(box, spots)
      )
        return { text, box };
    }
    return null;
  };
  // With room for one, the latest stays.
  const ended =
    final && final.value !== null ? figure(final.value, "end", null) : null;
  const started =
    first && first.value !== null
      ? figure(first.value, "start", ended?.box ?? null)
      : null;

  const gapText = workFigure(null, "none");
  const gapLeft = chart.gap && x(chart.gap.from);
  /** Low in the plot, or high in it when the line runs through there. */
  const gapTop =
    gapLeft === null
      ? undefined
      : [zero - 24 * scale, top + 4 * scale].find((high) => {
          const box = {
            left: gapLeft,
            right: gapLeft + gapText.length * LETTER * scale,
            top: high,
            foot: high + 18 * scale,
          };
          return (
            !crossed(box, spots) &&
            ![started, ended].some((each) => each && meet(each.box, box))
          );
        });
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
        beside(`tick:${tick}`, tick, y(tick)),
      ),
      beside("came", chart.barTop, middle - BAR_PLOT),
      beside("went", chart.barTop, middle + BAR_PLOT),
    ],
    readings: [
      ...(started
        ? [
            {
              id: "opening",
              text: started.text,
              left: started.box.left,
              top: started.box.top,
              strong: true,
            },
          ]
        : []),
      ...(ended
        ? [
            {
              id: "closing",
              text: ended.text,
              right: width - ended.box.right,
              top: ended.box.top,
              strong: true,
            },
          ]
        : []),
    ],
    labels: axisWords(),
    gap:
      gapLeft === null || gapTop === undefined
        ? null
        : {
            id: "gap",
            text: gapText,
            left: gapLeft,
            top: gapTop,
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
          id: day === start ? "first" : "middle",
          text: words(day),
          left: place(day) + 2,
          top: foot + 5,
          strong: false,
        })),
      ...(end === undefined
        ? []
        : [
            {
              id: "last",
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
