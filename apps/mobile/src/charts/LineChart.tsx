import {
  type Box,
  currentDots,
  previousDots,
  type Reading,
  splitLine,
} from "@hum/session/chart-marks";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { ChartControls, ChartLegend, ChartPlot, LineKey } from "./ChartPlot";
import {
  heightOf,
  linePath,
  type Point,
  placeOf,
  placeWords,
  plotHeight,
  strongAxisText,
  uprightPath,
} from "./plot.ts";

const EARLIER = "5 4";
const SO_FAR = "2 3";

/**
 * One line of readings, with the period before dashed under it. A drag, a tap,
 * the buttons or a screen reader picks a date.
 */
export function LineChart({
  label,
  names,
  days,
  current,
  previous = null,
  ticks,
  tickText,
  level = null,
  last,
  unfinished = false,
  picked,
  onPick,
  sayAt,
  steps,
}: {
  label: string;
  names: { current: string; previous: string };
  /** One for each reading. The last is said in full, as in `6 Dec so far`. */
  days: readonly string[];
  current: readonly Reading[];
  previous?: readonly Reading[] | null;
  /** Highest first, down to zero. */
  ticks: readonly number[];
  tickText?: (value: number) => string;
  level?: { kind: "limit" | "target"; at: number; name: string } | null;
  /** The last reading in words, beside its dot. */
  last: string | null;
  /** The last place's dates include today. */
  unfinished?: boolean;
  picked: number;
  onPick: (at: number) => void;
  /** A place in words, the current line first. */
  sayAt: (at: number) => string[];
  steps: { earlier: string; later: string };
}) {
  const { colors, fontScale, type } = useShell();
  const large = fontScale >= largeTextScale;
  const count = days.length;
  const yOf = heightOf(ticks[0] ?? 1, fontScale);
  const pointsOf = (readings: readonly Reading[], width: number) =>
    readings.map((reading, at): Point | null =>
      reading === null
        ? null
        : { x: placeOf(at, count, width), y: yOf(reading) },
    );
  const wordsIn = (width: number) =>
    placeWords({
      lines: [current, ...(previous ? [previous] : [])].map((readings) =>
        pointsOf(readings, width),
      ),
      grid: ticks.map(yOf),
      last,
      level: level && { y: yOf(level.at), name: level.name },
      width,
      floor: yOf(0),
      scale: fontScale,
    });
  const levelLook =
    level?.kind === "limit"
      ? { stroke: colors.dataLimit, width: 1.5, words: colors.amberText }
      : { stroke: colors.textPrimary, width: 1, words: colors.textPrimary };
  const { firm, tail } = splitLine(current, unfinished);
  const said = sayAt(picked);
  const step = (name: string, to: number) => ({
    label: days[to] === undefined ? name : [name, sayAt(to)[0]].join(" · "),
    onStep: days[to] === undefined ? undefined : () => onPick(to),
  });
  return (
    <View style={styles.chart}>
      {previous ? (
        <ChartLegend
          items={[
            {
              label: names.current,
              mark: <LineKey color={colors.dataSeries1} />,
            },
            {
              label: names.previous,
              mark: <LineKey color={colors.dataLastPeriod} dash={EARLIER} />,
            },
          ]}
        />
      ) : null}
      <ChartPlot
        label={label}
        said={said.join(", ")}
        ticks={ticks}
        tickText={tickText}
        count={count}
        picked={picked}
        onPick={onPick}
        names={(width) => {
          const middle = Math.floor(count / 2);
          const places =
            count < 3 || large ? [count - 1, 0] : [count - 1, 0, middle];
          return [...new Set(places)].map((at) => ({
            x: placeOf(at, count, width),
            text: days[at] ?? "",
            weight: at === count - 1 ? "strong" : "plain",
          }));
        }}
        foot={(width) =>
          level && !wordsIn(width).level ? (
            <View style={styles.named}>
              <LineKey color={levelLook.stroke} width={levelLook.width} />
              <HumText
                type="meta"
                text={strongAxisText}
                color={levelLook.words}
                style={styles.shrink}
              >
                {level.name}
              </HumText>
            </View>
          ) : null
        }
      >
        {(width) => {
          const now = pointsOf(current, width);
          const then = previous && pointsOf(previous, width);
          const words = wordsIn(width);
          const x = placeOf(picked, count, width);
          const small = currentDots(current);
          const quiet = previousDots(previous ?? []);
          const line = (readings: readonly Reading[]) =>
            linePath(pointsOf(readings, width));
          const dots = [
            ...(then ?? []).map((point, at) => ({
              key: `previous:${at}`,
              point,
              color: colors.dataLastPeriod,
              shown: quiet[at],
              on: at === picked,
            })),
            ...now.map((point, at) => ({
              key: `current:${at}`,
              point,
              color: colors.dataSeries1,
              shown: small[at],
              on: at === picked,
            })),
          ];
          return (
            <>
              <Svg width={width} height={plotHeight} pointerEvents="none">
                {level ? (
                  <Path
                    d={`M0 ${yOf(level.at)}L${width} ${yOf(level.at)}`}
                    stroke={levelLook.stroke}
                    strokeWidth={levelLook.width}
                  />
                ) : null}
                <Path
                  d={uprightPath(x, yOf(ticks[0] ?? 1), yOf(0), [
                    words.last,
                    words.level,
                  ])}
                  stroke={colors.hairlineStrong}
                  strokeWidth={1}
                />
                {then ? (
                  <Path
                    d={linePath(then)}
                    fill="none"
                    stroke={colors.dataLastPeriod}
                    strokeWidth={1.75}
                    strokeDasharray={EARLIER}
                  />
                ) : null}
                <Path
                  d={line(firm)}
                  fill="none"
                  stroke={colors.dataSeries1}
                  strokeWidth={1.75}
                />
                {tail ? (
                  <Path
                    d={line(tail)}
                    fill="none"
                    stroke={colors.dataSeries1}
                    strokeWidth={1.75}
                    strokeDasharray={SO_FAR}
                  />
                ) : null}
                {dots.map(({ key, point, color, shown, on }) =>
                  point && (shown || on) ? (
                    <Circle
                      key={key}
                      cx={point.x}
                      cy={point.y}
                      r={on ? 4 : 3}
                      fill={color}
                      {...(on && { stroke: colors.surface, strokeWidth: 2 })}
                    />
                  ) : null,
                )}
              </Svg>
              {words.last && last !== null ? (
                <PlotWords
                  box={words.last}
                  width={width}
                  color={colors.textPrimary}
                  text={last}
                />
              ) : null}
              {words.level && level ? (
                <PlotWords
                  box={words.level}
                  width={width}
                  color={levelLook.words}
                  text={level.name}
                />
              ) : null}
            </>
          );
        }}
      </ChartPlot>
      <ChartControls
        earlier={step(steps.earlier, picked - 1)}
        later={step(steps.later, picked + 1)}
      >
        {said.map((words, at) => (
          <HumText
            key={words}
            type="meta"
            text={at === 0 ? type.rowTitle : type.rowMeta}
            tabular
            color={at === 0 ? colors.textPrimary : colors.textSecondary}
          >
            {words}
          </HumText>
        ))}
      </ChartControls>
    </View>
  );
}

/** Words that stand in the plot, where `placeWords` found room for them. */
export function PlotWords({
  box,
  width,
  color,
  text,
}: {
  box: Box;
  /** The plot's. */
  width: number;
  color: string;
  text: string;
}) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.words,
        { top: box.y },
        box.x > 0 ? { right: width - box.x - box.width } : { left: 0 },
      ]}
    >
      <HumText
        type="meta"
        text={strongAxisText}
        tabular
        lines={{ normal: 1, large: 1 }}
        color={color}
      >
        {text}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { gap: spacing.sm },
  words: { position: "absolute" },
  named: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shrink: { flexShrink: 1 },
});
