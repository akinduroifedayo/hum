import {
  backlogReportCopy,
  type PmComplianceState,
  type PmCoverageAnswer,
  type PmDueFacts,
  pmBarText,
  pmCoverageBars,
  pmDoughnut,
  pmLevelText,
  pmPageText,
  pmSplitText,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, Path, Pattern, Rect } from "react-native-svg";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { complianceCopy, nothingDueText, rateText, stateText } from "./copy.ts";
import { look } from "./model.ts";
import {
  PmCard,
  PmCardFoot,
  PmIconLine,
  PmLink,
  PmQuiet,
  pmLayoutKey,
} from "./PmPageParts";

/** The hatch of work not done on time. */
function PmHatch({ id }: { id: string }) {
  const { colors } = useShell();
  return (
    <Defs>
      <Pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse">
        <Rect width={6} height={6} fill={colors.amberText} />
        <Path
          d="M0 6L6 0"
          stroke={colors.surface}
          strokeOpacity={0.52}
          strokeWidth={1.3}
        />
      </Pattern>
    </Defs>
  );
}

/** DESIGN.md's one doughnut, for this card alone. The rows beside it say the same. */
function PmDoughnutRing({ facts }: { facts: PmDueFacts }) {
  const { colors, type } = useShell();
  const size = 136;
  const { due, counts } = facts.totals;
  const drawn = pmDoughnut({ on_time: counts.on_time, due, size, ring: 16 });
  if (!drawn) return null;
  return (
    <View
      style={[styles.ring, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.ringDrawn}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <PmHatch id="pm-missed" />
          {drawn.on_time ? (
            <Path
              d={drawn.on_time}
              fill={colors.clearText}
              fillRule="evenodd"
            />
          ) : null}
          {drawn.missed ? (
            <Path d={drawn.missed} fill="url(#pm-missed)" fillRule="evenodd" />
          ) : null}
          {drawn.gaps ? (
            <Path d={drawn.gaps} stroke={colors.surface} strokeWidth={2} />
          ) : null}
        </Svg>
      </View>
      {/* It stands inside the ring, which doesn't grow. */}
      <HumText
        type="title-section"
        text={{ ...type.recordTitle, fontSize: 26, lineHeight: 28 }}
        tabular
        maxScale={1.2}
        color={colors.textPrimary}
        style={styles.semi}
      >
        {due}
      </HumText>
      <HumText
        type="meta"
        text={{ ...type.rowMeta, fontSize: 13, lineHeight: 16 }}
        maxScale={1.2}
        color={colors.textSecondary}
      >
        {pmPageText.cyclesUnder(due)}
      </HumText>
    </View>
  );
}

function PmSlice({
  hatched,
  label,
  count,
}: {
  hatched: boolean;
  label: string;
  count: number;
}) {
  const { colors, type } = useShell();
  return (
    <View style={[styles.slice, { borderTopColor: colors.hairline }]}>
      <Svg width={10} height={10} viewBox="0 0 10 10">
        {hatched ? <PmHatch id="pm-missed-key" /> : null}
        <Rect
          width={10}
          height={10}
          fill={hatched ? "url(#pm-missed-key)" : colors.clearText}
        />
      </Svg>
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textPrimary}
        style={styles.fill}
      >
        {label}
      </HumText>
      <HumText
        type="body"
        text={type.rowMeta}
        tabular
        color={colors.textPrimary}
        style={styles.semi}
      >
        {count}
      </HumText>
    </View>
  );
}

function PmFigure({ value, beside }: { value: string; beside: string }) {
  const { colors, type } = useShell();
  return (
    <View style={styles.figure}>
      <HumText
        type="title-page"
        text={{
          ...type.recordTitle,
          fontSize: 38,
          lineHeight: 42,
          letterSpacing: -1.33,
        }}
        tabular
        color={colors.textPrimary}
      >
        {value}
      </HumText>
      <HumText
        type="body"
        text={type.status}
        tabular
        color={colors.textSecondary}
        style={styles.shrink}
      >
        {beside}
      </HumText>
    </View>
  );
}

function PmJudged({
  state,
  fresh,
}: {
  state: PmComplianceState;
  fresh: boolean;
}) {
  const { colors } = useShell();
  const words = stateText(state);
  const { tone } = look(state, fresh);
  if (words === null) return null;
  if (tone === null) return <PmQuiet>{words}</PmQuiet>;
  return (
    <PmIconLine
      icon={tone === "amber" ? "warning" : "check"}
      color={tone === "amber" ? colors.amberText : colors.clearText}
      strong
    >
      {words}
    </PmIconLine>
  );
}

/** Due work done on time. Its own filters sit inside it, since they go no further. */
export function PmDueCard({
  facts,
  range,
  part,
  fresh,
  dates,
  notice,
  controls,
  onShow,
}: {
  facts: PmDueFacts;
  range: { from: string; to: string };
  /** Filters keep only part of the site, which has no target. */
  part: boolean;
  fresh: boolean;
  dates: string;
  /** With no connection: that, and when this was saved. */
  notice: ReactNode;
  controls: ReactNode;
  /** Null when the rows aren't on this phone. */
  onShow: (() => void) | null;
}) {
  const { fontScale } = useShell();
  const { totals, missed, target, state } = facts;
  const judged = part ? (
    <PmQuiet>{backlogReportCopy.targetSubset}</PmQuiet>
  ) : (
    <>
      <PmJudged state={state} fresh={fresh} />
      {target === null ? null : <PmQuiet>{pmPageText.target(target)}</PmQuiet>}
    </>
  );
  const foot = missed > 0 ? pmSplitText(facts, true) : pmPageText.noneMissed();
  return (
    <PmCard title={pmPageText.dueTitle()} note={dates}>
      {notice ? <View style={styles.notice}>{notice}</View> : null}
      {totals.rate === null ? (
        <View style={[styles.block, styles.lines]}>
          <PmWords>{complianceCopy.nothingDue}</PmWords>
          <PmQuiet>{nothingDueText(totals, range)}</PmQuiet>
          {judged}
        </View>
      ) : (
        <View
          style={[
            styles.body,
            fontScale >= largeTextScale && styles.bodyStacked,
          ]}
        >
          <PmDoughnutRing facts={facts} />
          <View
            key={pmLayoutKey(fontScale >= largeTextScale)}
            style={fontScale >= largeTextScale ? null : styles.fill}
          >
            <View
              accessible
              accessibilityLabel={spokenText(
                [
                  pmPageText.summary(facts),
                  ...(part
                    ? [`${backlogReportCopy.targetSubset}.`]
                    : [stateText(state), target && pmPageText.target(target)]
                        .filter(Boolean)
                        .map((words) => `${words}.`)),
                ].join(" "),
              )}
              style={styles.judged}
            >
              <PmFigure
                value={rateText(totals.rate)}
                beside={pmPageText.onTimeBeside()}
              />
              {judged}
            </View>
            <PmSlice
              hatched={false}
              label={pmPageText.onTime()}
              count={totals.counts.on_time}
            />
            <PmSlice hatched label={pmPageText.notOnTime()} count={missed} />
          </View>
        </View>
      )}
      {controls ? <View style={styles.controls}>{controls}</View> : null}
      {totals.rate === null || foot === "" ? null : (
        <PmCardFoot text={foot}>
          {missed > 0 && onShow ? (
            <PmLink
              icon="eye"
              label={pmPageText.showMissed(missed)}
              onPress={onShow}
            />
          ) : null}
        </PmCardFoot>
      )}
    </PmCard>
  );
}

function PmWords({ children }: { children: string }) {
  const { colors, type } = useShell();
  return (
    <HumText type="row-title" text={type.rowTitle} color={colors.textPrimary}>
      {children}
    </HumText>
  );
}

/** Machines with no active PM, now. */
export function PmCoverCard({
  shown,
  site,
  onShow,
}: {
  /** Coverage inside Assets and Locations. */
  shown: PmCoverageAnswer;
  site: PmCoverageAnswer;
  onShow: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const { counts } = shown;
  const bars = pmCoverageBars(shown, site);
  const critical = bars.find((bar) => bar.level === "A")?.gaps ?? 0;
  // A label stands over its bar where both don't fit, and keeps its words.
  const large = fontScale >= largeTextScale;
  return (
    <PmCard title={pmPageText.coverTitle()} note={pmPageText.coverNow(shown)}>
      <View style={[styles.block, styles.lines]}>
        <PmFigure
          value={String(counts.gaps)}
          beside={pmPageText.ofInService(counts.in_service)}
        />
        {critical > 0 ? (
          <PmIconLine icon="warning" color={colors.amberText} strong>
            {pmPageText.atA(critical)}
          </PmIconLine>
        ) : counts.gaps > 0 ? null : counts.in_service > 0 ? (
          <PmIconLine icon="check" color={colors.textSecondary}>
            {pmPageText.allCovered()}
          </PmIconLine>
        ) : (
          <PmQuiet>{pmPageText.noMachines()}</PmQuiet>
        )}
      </View>
      {counts.gaps > 0 ? (
        <View style={styles.bars}>
          {bars.map(({ level, gaps, share }) => (
            <View
              key={level ?? "none"}
              accessible
              accessibilityLabel={spokenText(pmBarText(level, gaps))}
              style={large ? styles.barStacked : styles.bar}
            >
              <HumText
                type="body"
                text={type.rowMeta}
                color={
                  level === null ? colors.textSecondary : colors.textPrimary
                }
                style={[
                  large ? null : styles.barName,
                  level === "A" && styles.semi,
                ]}
              >
                {pmLevelText(level)}
              </HumText>
              <View
                key={pmLayoutKey(large)}
                style={[
                  large ? styles.axisStacked : styles.axis,
                  {
                    borderLeftColor: colors.hairlineStrong,
                    paddingRight: 38 * fontScale,
                  },
                ]}
              >
                <View
                  style={{
                    width: `${share * 100}%`,
                    height: 14,
                    backgroundColor: colors.dataSeries1,
                  }}
                />
                <HumText
                  type="body"
                  text={type.rowMeta}
                  tabular
                  color={colors.textPrimary}
                  style={[styles.semi, styles.barCount]}
                >
                  {gaps}
                </HumText>
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <PmCardFoot text={pmPageText.coverFoot(shown)}>
        {counts.gaps > 0 ? (
          <PmLink
            icon="eye"
            label={pmPageText.showGaps(counts.gaps)}
            spoken={`${pmPageText.showGaps(counts.gaps)}, ${pmPageText.coverTitle()}`}
            onPress={onShow}
          />
        ) : null}
      </PmCardFoot>
    </PmCard>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  semi: { fontWeight: "600" },
  ring: { alignItems: "center", justifyContent: "center" },
  ringDrawn: { position: "absolute", left: 0, top: 0 },
  notice: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  body: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: 14,
  },
  bodyStacked: { flexDirection: "column", alignItems: "stretch" },
  judged: { gap: 2, paddingBottom: 10 },
  figure: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: 6,
  },
  slice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 26,
    borderTopWidth: 1,
  },
  controls: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
  },
  block: {
    paddingHorizontal: spacing.lg,
    paddingTop: 14,
    paddingBottom: spacing.md,
  },
  lines: { gap: spacing.unit },
  bars: { paddingHorizontal: spacing.lg, paddingBottom: 14 },
  bar: { flexDirection: "row", alignItems: "center" },
  barName: { width: 94, paddingRight: 10 },
  barStacked: { paddingTop: spacing.sm },
  axis: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    minHeight: 28,
    borderLeftWidth: 1,
  },
  axisStacked: {
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 1,
  },
  barCount: { flexShrink: 0, marginLeft: 10 },
});
