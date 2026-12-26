import { t } from "@hum/i18n/mobile";
import {
  type Backlog,
  backlogJudgement,
  backlogLabourText,
  backlogMissingText,
  backlogPriorityText,
  backlogShown,
  backlogTargetLines,
  backlogTargetText,
  creditedWords,
  type PmComplianceAnswer,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Segments } from "../asset-types/ui";
import { ChartLegend } from "../charts/ChartPlot";
import { CycleTimeline } from "../pm-compliance/CycleTimeline";
import {
  complianceCopy,
  homeDetail,
  rateText,
  targetText,
} from "../pm-compliance/copy.ts";
import { StateLine } from "../pm-compliance/PmComplianceScreens";
import { buttonLook } from "../primitives";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import { unbroken } from "../work-orders/model.ts";
import { ThirdItems } from "../work-orders/WorkOrderRow";
import {
  type AgeRow,
  ageRows,
  type BacklogAges,
  type BacklogSplit,
  type HomeAge,
  listedBacklog,
  OLDEST_SHOWN,
  splitBacklog,
} from "./backlog-ages.ts";
import {
  CardBody,
  Definition,
  Figure,
  HomeCard,
  HomeLink,
  HomeRow,
  HomeSection,
} from "./HomeParts";
import type { ReviewRow } from "./role-today.ts";

export function ReviewCard({
  rows,
  filled,
  onOpen,
}: {
  rows: readonly ReviewRow[];
  /** The first `Review` is Home's one filled button. */
  filled: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <HomeSection title={t("mobile.home.m5.review.title")} count={rows.length}>
      <Panel>
        {rows.map((row, at) => (
          <ReviewItem
            key={row.id}
            row={row}
            filled={filled && at === 0}
            onOpen={onOpen}
          />
        ))}
      </Panel>
    </HomeSection>
  );
}

/** The whole row is one button, so `Review` is only drawn on it. */
function ReviewItem({
  row,
  filled,
  onOpen,
}: {
  row: ReviewRow;
  filled: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors, type, fontScale, platform, scheme, motion } = useShell();
  const large = fontScale >= largeTextScale;
  const size = [
    backlogPriorityText(row.priority),
    row.estimatedHours === null
      ? null
      : t("mobile.home.m5.hours", { hours: row.estimatedHours }),
  ].filter((part): part is string => part !== null);
  const place = [row.code, row.place, row.owner].filter(Boolean);
  const spoken = [
    row.code,
    creditedWords(row.title, row.title_by),
    row.place,
    row.owner,
    row.reason,
    ...size,
  ].filter(Boolean);
  const { backgroundColor, borderColor, color } = buttonLook(
    colors,
    scheme,
    filled ? "primary" : "secondary",
    "default",
    motion,
  );
  return (
    <PanelRow
      label={t("mobile.home.m5.review.spoken", { job: spoken.join(", ") })}
      onPress={() => onOpen(row.id)}
      style={large ? styles.stacked : undefined}
    >
      <View style={large ? styles.words : [styles.words, styles.fill]}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {unbroken(row.title)}
        </HumText>
        <WordsBy by={row.title_by} />
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textSecondary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {place.join(" · ")}
        </HumText>
        <ThirdItems
          items={[
            {
              key: "check",
              icon: row.reasonIcon,
              label: row.reason,
              tone: "strong",
            },
            { key: "plan", label: size.join(" · "), tone: "quiet" },
          ]}
        />
      </View>
      <View
        style={[
          styles.review,
          {
            minHeight: touchTarget[platform].size,
            borderRadius: phoneSizes.check.buttonRadius,
            backgroundColor,
            borderColor,
          },
        ]}
      >
        <HumText type="body" text={type.barButton} color={color}>
          {t("mobile.home.m5.review.action")}
        </HumText>
      </View>
    </PanelRow>
  );
}

export function ComplianceCard({
  answer,
  period,
  tone,
  onOpen,
  notes,
}: {
  answer: PmComplianceAnswer;
  period: string | null;
  tone: "amber" | "clear" | null;
  onOpen: () => void;
  notes: ReactNode;
}) {
  const { colors, type } = useShell();
  const { site, definition, periods, range } = answer;
  return (
    <HomeCard title={complianceCopy.title}>
      {site.rate === null ? (
        <HumText type="body" color={colors.textSecondary}>
          {complianceCopy.nothingDue}
        </HumText>
      ) : (
        <Figure value={rateText(site.rate)} text={homeDetail(site)} />
      )}
      {period ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {period}
        </HumText>
      ) : null}
      {site.target === null ? null : (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {targetText(site.target)}
        </HumText>
      )}
      <StateLine state={site.state} tone={tone} />
      {periods && periods.length > 0 && site.due > 0 ? (
        <CycleTimeline periods={periods} today={range.today} open={onOpen} />
      ) : null}
      <View>
        <Definition
          measure={complianceCopy.title}
          text={[definition.metric, definition.target, definition.route]
            .filter(Boolean)
            .join(" ")}
        />
        <HomeLink label={complianceCopy.openReport} onPress={onOpen} />
      </View>
      {notes}
    </HomeCard>
  );
}

function ageText({ from, to }: AgeRow["age"]): string {
  if (to === null) return t("mobile.home.m5.age.over", { count: from - 1 });
  return from === 0
    ? t("mobile.home.m5.age.upTo", { count: to })
    : t("mobile.home.m5.age.between", { from, to });
}

export function BacklogCard({
  answer,
  ages,
  before = null,
  tinted = true,
  onOpenWorkOrder,
  onOpenBacklog,
  onAsk,
  notes,
}: {
  answer: Backlog;
  ages: BacklogAges;
  /** The count Hum recorded for the date it compares with, when it has one. */
  before?: number | null;
  /** False for figures read earlier: a limit's color needs a current read. */
  tinted?: boolean;
  onOpenWorkOrder: (id: string) => void;
  onOpenBacklog: () => void;
  onAsk?: (() => void) | undefined;
  notes: ReactNode;
}) {
  const { colors, type } = useShell();
  const [split, setSplit] = useState<BacklogSplit>("all");
  const [chosen, setChosen] = useState<HomeAge | null>(null);
  const [all, setAll] = useState(false);
  const { orders, limits } = answer;
  const count = orders.length;
  const high = splitBacklog(orders, "high").length;
  const rows = ages.jobs.length > 0 ? ageRows(ages.jobs, split) : [];
  const open = rows.find(({ age }) => age.id === chosen);
  const listed = listedBacklog(ages, split, open?.age.id ?? null);
  const shown = all ? listed : listed.slice(0, OLDEST_SHOWN);
  const unknown = splitBacklog(ages.unknown, split).length;
  const change =
    before === null
      ? null
      : before === count
        ? t("mobile.home.m5.backlog.same", { before })
        : before < count
          ? t("mobile.home.m5.backlog.up", { before })
          : t("mobile.home.m5.backlog.down", { before });
  return (
    <HomeSection title={t("mobile.home.m5.backlog.title")}>
      <Panel>
        <CardBody>
          <Figure
            value={String(count)}
            text={[t("mobile.home.m5.backlog.open", { count }), change]
              .filter(Boolean)
              .join(", ")}
          />
          <BacklogLimits orders={orders} limits={limits} tinted={tinted} />
          {count > 0 ? (
            <Segments
              label={t("mobile.home.m5.backlog.filter")}
              choices={[
                {
                  value: "all",
                  label: t("mobile.home.m5.backlog.all", { count }),
                },
                {
                  value: "high",
                  label: t("mobile.home.m5.backlog.high", { count: high }),
                },
                {
                  value: "other",
                  label: t("mobile.home.m5.backlog.other", {
                    count: count - high,
                  }),
                },
              ]}
              value={split}
              onChange={(next) => {
                setSplit(next);
                setAll(false);
              }}
              stackLarge
            />
          ) : null}
        </CardBody>
        {rows.length > 0 || unknown > 0 ? (
          <View style={styles.ages}>
            {rows.map((row) => (
              <AgeBar
                key={row.age.id}
                row={row}
                chosen={row === open}
                onPress={() => {
                  setChosen(row === open ? null : row.age.id);
                  setAll(false);
                }}
              />
            ))}
            {rows.length > 0 ? (
              <View style={styles.inset}>
                <ChartLegend
                  items={[
                    {
                      label: t("mobile.home.m5.backlog.keyHigh"),
                      mark: <Swatch color={colors.dataSeries1} />,
                    },
                    {
                      label: t("mobile.home.m5.backlog.keyOther"),
                      mark: <Swatch color={colors.dataLastPeriod} />,
                    },
                  ]}
                />
              </View>
            ) : null}
            {unknown > 0 ? (
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
                style={styles.inset}
              >
                {t("mobile.home.m5.backlog.unknown", { count: unknown })}
              </HumText>
            ) : null}
          </View>
        ) : null}
        {count > 0 ? (
          <View style={styles.listHead}>
            <HumText
              type="body"
              text={{ ...type.status, fontWeight: "600" }}
              color={colors.textSecondary}
              accessibilityRole="header"
            >
              {open ? ageText(open.age) : t("mobile.home.m5.backlog.oldest")}
            </HumText>
            {listed.length === 0 ? (
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {t("mobile.home.m5.backlog.none")}
              </HumText>
            ) : null}
          </View>
        ) : null}
        {shown.map((job) => {
          const age =
            job.days === null
              ? null
              : t("mobile.home.m5.days", { count: job.days });
          return (
            <HomeRow
              key={job.id}
              label={[
                job.code,
                creditedWords(job.title, job.title_by),
                job.asset,
                age,
              ]
                .filter(Boolean)
                .join(", ")}
              title={job.title}
              by={job.title_by}
              aside={age}
              where={[job.code, job.asset].filter(Boolean).join(" · ")}
              onPress={() => onOpenWorkOrder(job.id)}
            />
          );
        })}
        {listed.length > OLDEST_SHOWN ? (
          <View style={styles.inset}>
            <HomeLink
              label={
                all
                  ? t("mobile.home.m5.backlog.fewer")
                  : t("mobile.home.m5.backlog.showAll", {
                      count: listed.length,
                    })
              }
              expanded={all}
              onPress={() => setAll(!all)}
            />
          </View>
        ) : null}
        <View style={styles.links}>
          <Definition
            measure={t("mobile.home.m5.backlog.title")}
            text={answer.definition}
          />
          {onAsk ? (
            <HomeLink
              icon="comment"
              label={t("mobile.home.m5.backlog.ask")}
              onPress={onAsk}
            />
          ) : null}
          <HomeLink
            label={t("mobile.home.m5.backlog.report")}
            onPress={onOpenBacklog}
          />
          {notes}
        </View>
      </Panel>
    </HomeSection>
  );
}

/** Both limits and their states, whatever is filtered below them. */
export function BacklogLimits({
  orders,
  limits,
  tinted = true,
}: Pick<Backlog, "orders" | "limits"> & { tinted?: boolean }) {
  const { colors, type } = useShell();
  const missing = backlogShown(orders, true).length > 0;
  const hours = [
    backlogLabourText(orders),
    missing ? backlogMissingText(orders) : null,
  ];
  const lines = backlogTargetLines(
    backlogJudgement(orders, limits, "whole_site"),
  );
  return (
    <View style={styles.limits}>
      {lines.map((line) => {
        const amber = line.tone === "amber";
        const color = amber && tinted ? colors.amberText : colors.textSecondary;
        return (
          <View key={line.measure} style={styles.limit}>
            {line.tone ? (
              <Icon
                name={amber ? "warning" : "check"}
                size={iconSize.small}
                color={amber || !tinted ? color : colors.clearText}
              />
            ) : null}
            <HumText
              type="body"
              text={type.rowMeta}
              color={color}
              style={styles.shrink}
            >
              {[
                ...(line.measure === "hours" ? hours : [line.label]),
                backlogTargetText(line),
              ]
                .filter(Boolean)
                .join(" · ")}
            </HumText>
          </View>
        );
      })}
    </View>
  );
}

/** One age: its bar, its exact count, and a press that lists its work orders. */
function AgeBar({
  row: { age, jobs, highShare, otherShare },
  chosen,
  onPress,
}: {
  row: AgeRow;
  chosen: boolean;
  onPress: () => void;
}) {
  const { colors, type, fontScale, platform } = useShell();
  const large = fontScale >= largeTextScale;
  const name = ageText(age);
  const count = String(jobs.length);
  const bar = (
    <View style={large ? styles.barUnder : styles.bar}>
      {highShare > 0 ? (
        <View
          style={{
            width: `${highShare * 100}%`,
            backgroundColor: colors.dataSeries1,
          }}
        />
      ) : null}
      {otherShare > 0 ? (
        <View
          style={{
            width: `${otherShare * 100}%`,
            backgroundColor: colors.dataLastPeriod,
          }}
        />
      ) : null}
    </View>
  );
  return (
    <Press
      label={spokenText(
        `${name}, ${jobs.length} ${t("mobile.home.m5.backlog.open", {
          count: jobs.length,
        })}`,
      )}
      state={{ selected: chosen }}
      onPress={onPress}
      style={[
        styles.age,
        { minHeight: touchTarget[platform].size },
        chosen && { backgroundColor: colors.focusBg },
      ]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={styles.ageLine}>
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textPrimary}
          style={large ? styles.fill : styles.ageName}
        >
          {name}
        </HumText>
        {large ? null : bar}
        <HumText
          type="body"
          text={{ ...type.rowMeta, fontWeight: "600" }}
          tabular
          color={colors.textPrimary}
          style={styles.ageCount}
        >
          {count}
        </HumText>
      </View>
      {large ? bar : null}
    </Press>
  );
}

function Swatch({ color }: { color: string }) {
  return <View style={[styles.swatch, { backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  words: { gap: 2 },
  review: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  limits: { gap: spacing.unit },
  limit: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  ages: { paddingVertical: spacing.sm, gap: spacing.unit },
  inset: { paddingHorizontal: phoneSizes.panel.padding },
  age: {
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.sm,
  },
  ageLine: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  ageName: { width: "38%" },
  ageCount: { minWidth: 28, textAlign: "right" },
  bar: { flex: 1, flexDirection: "row", height: 8 },
  barUnder: { flexDirection: "row", height: 8 },
  swatch: { width: 10, height: 10 },
  listHead: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
  links: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.sm,
  },
});
