import {
  usageBarHeight,
  type usageBars,
  usageColumns,
  usageScale,
} from "@hum/session";
import type { CSSProperties } from "react";
import { nameSpot } from "../charts/marks.ts";
import { rateText } from "../meters-copy.ts";
import { overviewTicks } from "../reports/overview/overview-model.ts";

/** `usageColumns` lays its columns out over this width. */
const DRAWN_OVER = 465;

const across = (part: number) => `${(100 * part) / DRAWN_OVER}%`;
const upTo = (value: number, top: number) =>
  ({ "--at": value / top }) as CSSProperties;

/**
 * What each reading says the machine did a day. A counted one is solid and one
 * to check has an outline only. The average judges nothing, so it is a quiet
 * line with its name on it.
 */
export function UsePlot({
  label,
  bars,
  average,
  averageName,
  dates,
  chosen,
  onChoose,
}: {
  label: string;
  bars: ReturnType<typeof usageBars>;
  average: number;
  averageName: string;
  dates: readonly string[];
  chosen: string | undefined;
  onChoose: (id: string) => void;
}) {
  const level = Math.max(0, average);
  const ticks = overviewTicks(usageScale(bars, level));
  const top = ticks.at(-1) ?? 1;
  const columns = usageColumns(bars);
  const highest: number[] = Array(31).fill(0);
  for (const { day, rate } of bars)
    highest[day] = Math.max(highest[day] ?? 0, Math.min(rate, top));
  return (
    <div className="meter-plot">
      <div className="meter-ticks" aria-hidden="true">
        {ticks.toReversed().map((at) => (
          <span key={at}>{rateText(at)}</span>
        ))}
      </div>
      <div className="meter-days" role="img" aria-label={label}>
        {ticks.map((at) => (
          <i key={at} className="meter-gridline" style={upTo(at, top)} />
        ))}
        {columns.map((bar) => {
          const { height, capped } = usageBarHeight(bar, top, 100);
          return (
            <span
              key={bar.id}
              className="meter-day"
              data-chosen={bar.id === chosen || undefined}
              style={{ left: across(bar.left), width: across(bar.slot) }}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") onChoose(bar.id);
              }}
              onPointerUp={() => onChoose(bar.id)}
            >
              <b
                className="meter-use"
                data-flagged={bar.flagged || undefined}
                style={{ height: `${height}%` }}
              />
              {capped ? <i className="meter-break" /> : null}
            </span>
          );
        })}
        <span className="meter-average" style={upTo(level, top)}>
          <span data-spot={nameSpot(level, [highest], top, true)}>
            {averageName}
          </span>
        </span>
      </div>
      <div className="meter-axis" aria-hidden="true">
        {dates.map((date) => (
          <span key={date}>{date}</span>
        ))}
      </div>
    </div>
  );
}
