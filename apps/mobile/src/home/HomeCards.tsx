// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/mobile";
import {
  type Backlog,
  backlogCopy,
  backlogJudgement,
  backlogLabourText,
  backlogMissingText,
  backlogPriorityText,
  backlogShown,
  backlogTargetLines,
  backlogTargetText,
  type PmComplianceAnswer,
  type Priority,
  spokenText,
} from "@hum/session";
import { nativeLift, radius, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Segments } from "../asset-types/ui";
import {
  complianceCopy,
  homeDetail,
  rateText,
  targetText,
} from "../pm-compliance/copy.ts";
import { StateLine } from "../pm-compliance/PmComplianceScreens";
import { Icon, type IconName } from "../shell/icons";
import {
  largeTextScale,
  recordTextMaxScale,
  touchTarget,
} from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { unbroken } from "../work-orders/model.ts";
import {
  AGE_BARS,
  type AgedJob,
  type BacklogAges,
  backlogLevels,
  barShare,
  complianceTiles,
  isUrgent,
  OLDEST_SHOWN,
  tileRows,
} from "./backlog-ages.ts";
import type { ReviewRow } from "./role-today.ts";

const BAR_AREA = 112;
const TILES_ACROSS = 10;

export function HomeCard({
  title,
  count,
  lifted = false,
  children,
}: {
  title: string;
  count?: number;
  lifted?: boolean;
  children?: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
        lifted && nativeLift(platform, scheme),
      ]}
    >
      <View style={styles.heading}>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
          accessibilityLabel={spokenText(
            count === undefined ? undefined : `${title}, ${count}`,
          )}
          style={styles.shrink}
        >
          {title}
        </HumText>
        {count === undefined ? null : (
          <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={[styles.count, { backgroundColor: colors.focus }]}
          >
            <HumText
              type="pill"
              color={scheme === "dark" ? colors.canvas : colors.textOnFill}
              accessible={false}
            >
              {String(count)}
            </HumText>
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

export function HomeLink({
  label,
  spoken = label,
  icon,
  expanded,
  onPress,
}: {
  label: string;
  /** The accessible name, where the words shown need their row's. */
  spoken?: string;
  icon?: IconName | undefined;
  expanded?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={spoken}
      state={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={[styles.link, { minHeight: touchTarget[platform].size }]}
    >
      {icon ? <Icon name={icon} size={16} color={colors.focus} /> : null}
      <HumText
        type="body"
        color={colors.focus}
        style={[styles.strong, styles.shrink]}
      >
        {label}
      </HumText>
      {icon || expanded !== undefined ? null : (
        <Icon name="chevron-right" size={14} color={colors.focus} />
      )}
    </Press>
  );
}

function Definition({ measure, text }: { measure: string; text: string }) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <HomeLink
        label={backlogCopy.howCounted}
        spoken={`${measure}, ${backlogCopy.howCounted}`}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <HumText type="body" color={colors.textSecondary}>
          {text}
        </HumText>
      ) : null}
    </View>
  );
}

/** A work order's code in its bordered tag. */
export function CodeTag({ code }: { code: string }) {
  const { colors } = useShell();
  return (
    <View style={[styles.tag, { borderColor: colors.hairlineStrong }]}>
      <View style={[styles.dot, { backgroundColor: colors.textMuted }]} />
      <HumText
        type="meta"
        mono
        color={colors.textPrimary}
        maxScale={recordTextMaxScale}
        style={styles.shrink}
      >
        {unbroken(code)}
      </HumText>
    </View>
  );
}

function Reading({ value, text }: { value: string; text: string }) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(`${value} ${text}`)}
      style={styles.reading}
    >
      <HumText
        type="large-title"
        color={colors.textPrimary}
        style={styles.tabular}
      >
        {value}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.shrink}>
        {text}
      </HumText>
    </View>
  );
}

export function ReviewCard({
  rows,
  lifted,
  onOpen,
}: {
  rows: readonly ReviewRow[];
  lifted: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <HomeCard
      title={t("mobile.home.m5.review.title")}
      count={rows.length}
      lifted={lifted}
    >
      <View>
        {rows.map((row, index) => (
          <ReviewItem
            key={row.id}
            row={row}
            first={index === 0}
            onOpen={onOpen}
          />
        ))}
      </View>
    </HomeCard>
  );
}

function ReviewItem({
  row,
  first,
  onOpen,
}: {
  row: ReviewRow;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const facts = [
    row.reason,
    backlogPriorityText(row.priority),
    row.estimatedHours === null
      ? null
      : t("mobile.home.m5.hours", { hours: row.estimatedHours }),
  ]
    .filter(Boolean)
    .join(", ");
  const spoken = [row.code, row.title, row.place, row.owner, facts]
    .filter(Boolean)
    .join(", ");
  return (
    <Press
      label={t("mobile.home.m5.review.spoken", { job: spoken })}
      onPress={() => onOpen(row.id)}
      style={[
        styles.review,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <HumText type="row-title" color={colors.textPrimary}>
        {unbroken(row.title)}
      </HumText>
      <View style={styles.meta}>
        <CodeTag code={row.code} />
        {row.place ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {row.place}
          </HumText>
        ) : null}
      </View>
      <View style={styles.reviewFoot}>
        <View style={styles.reviewFacts}>
          {row.owner ? (
            <HumText type="meta" color={colors.textPrimary}>
              {row.owner}
            </HumText>
          ) : null}
          <HumText type="meta" color={colors.textSecondary}>
            {facts}
          </HumText>
        </View>
        <View style={[styles.reviewGo, { backgroundColor: colors.focusBg }]}>
          <HumText type="body" color={colors.focus} style={styles.strong}>
            {t("mobile.home.m5.review.action")}
          </HumText>
          <Icon name="chevron-right" size={14} color={colors.focus} />
        </View>
      </View>
    </Press>
  );
}

export function ComplianceCard({
  site,
  definition,
  period,
  tone,
  lifted,
  onOpen,
  notes,
}: {
  site: PmComplianceAnswer["site"];
  definition: PmComplianceAnswer["definition"];
  period: string | null;
  tone: "amber" | "clear" | null;
  lifted: boolean;
  onOpen: () => void;
  notes: ReactNode;
}) {
  const { colors } = useShell();
  const onTime = site.counts.on_time;
  return (
    <HomeCard title={complianceCopy.title} lifted={lifted}>
      {site.rate === null ? (
        <HumText type="body" color={colors.textSecondary}>
          {complianceCopy.nothingDue}
        </HumText>
      ) : (
        <>
          <Reading value={rateText(site.rate)} text={homeDetail(site)} />
          <Tiles onTime={onTime} due={site.due} />
          <View style={styles.key}>
            <KeyItem
              met
              text={t("mobile.home.m5.pm.onTime", { count: onTime })}
            />
            <KeyItem
              met={false}
              text={t("mobile.home.m5.pm.notOnTime", {
                count: site.due - onTime,
              })}
            />
          </View>
        </>
      )}
      {period ? (
        <HumText type="meta" color={colors.textSecondary}>
          {period}
        </HumText>
      ) : null}
      {site.target === null ? null : (
        <HumText type="body" color={colors.textSecondary}>
          {targetText(site.target)}
        </HumText>
      )}
      <StateLine state={site.state} tone={tone} />
      <Definition
        measure={complianceCopy.title}
        text={[definition.metric, definition.target, definition.route]
          .filter(Boolean)
          .join(" ")}
      />
      <HomeLink label={complianceCopy.openReport} onPress={onOpen} />
      {notes}
    </HomeCard>
  );
}

/** The counts are said in words beside it, so a screen reader skips the drawing. */
function Tiles({ onTime, due }: { onTime: number; due: number }) {
  const { colors } = useShell();
  const tiles = complianceTiles(onTime, due);
  const on = { backgroundColor: colors.focus, borderColor: colors.focus };
  const off = { borderColor: colors.textMuted };
  const rows = tiles && tileRows(tiles, TILES_ACROSS);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.tiles}
    >
      {rows ? (
        rows.map((row) => (
          <View key={row.id} style={styles.tileRow}>
            {row.cells.map(({ id, met }) => (
              <View
                key={id}
                style={[
                  styles.tile,
                  met === null ? styles.noTile : met ? on : off,
                ]}
              />
            ))}
          </View>
        ))
      ) : (
        <View style={styles.tileRow}>
          {onTime > 0 ? (
            <View style={[styles.tile, on, { flexGrow: onTime }]} />
          ) : null}
          {due > onTime ? (
            <View style={[styles.tile, off, { flexGrow: due - onTime }]} />
          ) : null}
        </View>
      )}
    </View>
  );
}

function KeyItem({ met, text }: { met: boolean; text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.keyItem}>
      <Icon
        name={met ? "check" : "clock"}
        size={16}
        color={met ? colors.focus : colors.textSecondary}
      />
      <HumText type="meta" color={colors.textSecondary} style={styles.shrink}>
        {text}
      </HumText>
    </View>
  );
}

export function BacklogCard({
  answer,
  ages,
  before = null,
  lifted = false,
  neutral = false,
  onOpenWorkOrder,
  onOpenBacklog,
  onAsk,
  notes,
}: {
  answer: Backlog;
  ages: BacklogAges;
  /** The count Hum recorded for the date it compares with, when it has one. */
  before?: number | null;
  lifted?: boolean;
  /** A miss without its amber: something else leads. */
  neutral?: boolean;
  onOpenWorkOrder: (id: string) => void;
  onOpenBacklog: () => void;
  onAsk?: (() => void) | undefined;
  notes: ReactNode;
}) {
  const { colors, fontScale } = useShell();
  const [level, setLevel] = useState<Priority | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { orders, limits } = answer;
  const levels = backlogLevels(orders);
  const filter = levels.some((each) => each.level === level) ? level : null;
  const jobs = ages.jobs.filter(
    ({ priority }) => filter === null || priority === filter,
  );
  const shown = all ? jobs : jobs.slice(0, OLDEST_SHOWN);
  const count = orders.length;
  const change =
    before === null
      ? null
      : before === count
        ? t("mobile.home.m5.backlog.same", { before })
        : before < count
          ? t("mobile.home.m5.backlog.up", { before })
          : t("mobile.home.m5.backlog.down", { before });
  return (
    <HomeCard title={t("mobile.home.m5.backlog.title")} lifted={lifted}>
      <Reading
        value={String(count)}
        text={[t("mobile.home.m5.backlog.open", { count }), change]
          .filter(Boolean)
          .join(", ")}
      />
      <BacklogLimits orders={orders} limits={limits} neutral={neutral} />
      <Definition
        measure={t("mobile.home.m5.backlog.title")}
        text={answer.definition}
      />
      {levels.length > 1 ? (
        <Segments
          label={t("mobile.home.m5.backlog.filter")}
          choices={[
            {
              value: "all",
              label: t("mobile.home.m5.backlog.all", { count }),
            },
            ...levels.map((each) => ({
              value: String(each.level),
              label: t("mobile.home.m5.backlog.level", {
                level: backlogPriorityText(each.level),
                count: each.count,
              }),
            })),
          ]}
          value={filter === null ? "all" : String(filter)}
          onChange={(value) => {
            setLevel(
              levels.find((each) => String(each.level) === value)?.level ??
                null,
            );
            setSelected(null);
            setAll(false);
          }}
          stackLarge
        />
      ) : null}
      {jobs.length > 0 && fontScale < largeTextScale ? (
        <AgeBars
          jobs={jobs}
          selected={selected}
          onSelect={(id) => setSelected(id === selected ? null : id)}
          onOpen={onOpenWorkOrder}
        />
      ) : null}
      {ages.unknown > 0 ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.home.m5.backlog.unknown", { count: ages.unknown })}
        </HumText>
      ) : null}
      {jobs.length > 0 ? (
        <View>
          <HumText
            type="row-title"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {t("mobile.home.m5.backlog.oldest")}
          </HumText>
          {shown.map((job, index) => (
            <AgedRow
              key={job.id}
              job={job}
              first={index === 0}
              onOpen={onOpenWorkOrder}
            />
          ))}
          {jobs.length > OLDEST_SHOWN ? (
            <HomeLink
              label={
                all
                  ? t("mobile.home.m5.backlog.fewer")
                  : t("mobile.home.m5.backlog.showAll", { count: jobs.length })
              }
              expanded={all}
              onPress={() => setAll(!all)}
            />
          ) : null}
        </View>
      ) : null}
      <View>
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
      </View>
      {notes}
    </HomeCard>
  );
}

/** Both limits and their states, whatever is filtered below them. */
function BacklogLimits({
  orders,
  limits,
  neutral,
}: Pick<Backlog, "orders" | "limits"> & { neutral: boolean }) {
  const { colors } = useShell();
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
      {lines.map((line) => (
        <View key={line.measure} style={styles.keyItem}>
          {line.tone ? (
            <Icon
              name={line.tone === "amber" ? "warning" : "check"}
              size={16}
              color={
                line.tone !== "amber"
                  ? colors.clearText
                  : neutral
                    ? colors.textSecondary
                    : colors.amberText
              }
            />
          ) : null}
          <HumText
            type="body"
            color={
              line.tone === "amber" && !neutral
                ? colors.amberText
                : colors.textSecondary
            }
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
      ))}
    </View>
  );
}

function AgeBars({
  jobs,
  selected,
  onSelect,
  onOpen,
}: {
  jobs: readonly AgedJob[];
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const bars = jobs.slice(0, AGE_BARS);
  const oldest = bars[0]?.days ?? 0;
  const newest = bars.at(-1)?.days ?? 0;
  const active = bars.find(({ id }) => id === selected);
  const target = touchTarget[platform].size;
  return (
    <View style={styles.ages}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={spokenText(t("mobile.home.m5.backlog.chart"))}
        contentContainerStyle={styles.bars}
      >
        {bars.map((job) => {
          const chosen = job.id === active?.id;
          return (
            <Press
              key={job.id}
              label={[
                job.code,
                job.title,
                backlogPriorityText(job.priority),
                t("mobile.home.m5.backlog.openFor", { count: job.days }),
              ].join(", ")}
              state={{ selected: chosen }}
              onPress={() => onSelect(job.id)}
              style={[styles.barPress, { width: target, height: BAR_AREA }]}
            >
              <View
                style={[
                  styles.bar,
                  {
                    height: Math.round(BAR_AREA * barShare(job.days, oldest)),
                    backgroundColor: isUrgent(job.priority)
                      ? colors.focus
                      : colors.focusBg,
                    borderColor: colors.focus,
                    opacity: active && !chosen ? 0.35 : 1,
                  },
                ]}
              />
            </Press>
          );
        })}
      </ScrollView>
      {active ? (
        <Press
          label={t("mobile.home.m5.backlog.openJob", {
            job: `${active.code}, ${active.title}`,
          })}
          onPress={() => onOpen(active.id)}
          style={[
            styles.readout,
            { minHeight: target, backgroundColor: colors.focusBg },
          ]}
        >
          <HumText type="body" color={colors.focus} style={styles.strong}>
            {t("mobile.home.m5.days", { count: active.days })}
          </HumText>
          <HumText type="body" color={colors.textPrimary} style={styles.fill}>
            {unbroken(active.title)}
          </HumText>
          <Icon name="chevron-right" size={14} color={colors.focus} />
        </Press>
      ) : (
        <View style={styles.range}>
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.home.m5.backlog.openFor", { count: oldest })}
          </HumText>
          {bars.length > 1 ? (
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.home.m5.backlog.openFor", { count: newest })}
            </HumText>
          ) : null}
        </View>
      )}
      <View style={styles.key}>
        <Swatch urgent text={t("mobile.home.m5.backlog.urgent")} />
        <Swatch urgent={false} text={t("mobile.home.m5.backlog.normal")} />
      </View>
      {jobs.length > bars.length ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.home.m5.backlog.barsShown", {
            shown: bars.length,
            total: jobs.length,
          })}
        </HumText>
      ) : null}
    </View>
  );
}

function Swatch({ urgent, text }: { urgent: boolean; text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.keyItem}>
      <View
        style={[
          styles.swatch,
          {
            borderColor: colors.focus,
            backgroundColor: urgent ? colors.focus : colors.focusBg,
          },
        ]}
      />
      <HumText type="meta" color={colors.textSecondary} style={styles.shrink}>
        {text}
      </HumText>
    </View>
  );
}

function AgedRow({
  job,
  first,
  onOpen,
}: {
  job: AgedJob;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const age = t("mobile.home.m5.days", { count: job.days });
  return (
    <Press
      label={[job.code, job.title, job.asset, age].filter(Boolean).join(", ")}
      onPress={() => onOpen(job.id)}
      style={[
        styles.aged,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.agedText}>
        <HumText type="row-title" color={colors.textPrimary}>
          {unbroken(job.title)}
        </HumText>
        <View style={styles.meta}>
          <CodeTag code={job.code} />
          {job.asset ? (
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={styles.shrink}
            >
              {job.asset}
            </HumText>
          ) : null}
        </View>
      </View>
      <HumText type="meta" color={colors.textSecondary} style={styles.tabular}>
        {age}
      </HumText>
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  card: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heading: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  count: {
    minWidth: 22,
    minHeight: 22,
    paddingHorizontal: spacing.unit,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.sm,
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: spacing.unit,
    borderWidth: 1,
    borderRadius: radius.tag,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  dot: { width: 5, height: 5, borderRadius: radius.pill },
  reading: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    columnGap: spacing.sm,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  review: { gap: spacing.sm, paddingVertical: spacing.md },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  reviewFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  reviewFacts: { flexShrink: 1, gap: 2 },
  reviewGo: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  tiles: { gap: 5 },
  tileRow: { flexDirection: "row", gap: 5 },
  tile: {
    flexGrow: 1,
    flexShrink: 1,
    width: 1,
    height: 24,
    borderWidth: 1.5,
    borderRadius: radius.tag,
  },
  noTile: { opacity: 0 },
  key: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
    rowGap: spacing.unit,
  },
  keyItem: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: spacing.unit,
  },
  limits: { gap: spacing.unit },
  ages: { gap: spacing.sm },
  bars: { alignItems: "flex-end" },
  barPress: { alignItems: "center", justifyContent: "flex-end" },
  bar: {
    width: 28,
    borderWidth: 1,
    borderRadius: radius.xs,
  },
  range: { flexDirection: "row", justifyContent: "space-between" },
  readout: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  swatch: {
    width: 12,
    height: 12,
    borderWidth: 1,
    borderRadius: radius.xs,
  },
  aged: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 60,
    paddingVertical: spacing.md,
  },
  agedText: { flex: 1, gap: spacing.unit },
});
