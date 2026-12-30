import { t } from "@hum/i18n/mobile";
import {
  conflictWord,
  creditedWords,
  type DayAgendaCrew,
  type JobConflict,
  type WeekGroupedPmTile,
  type WeekSingleTile,
  weekPmGroupLines,
  weekPmKind,
  weekPmKindText,
  weekPmLines,
  weekPmSharedText,
  workTypeLabels,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { approvalStateOf } from "./approval.ts";
import { Panel, PanelRow, StatusLine } from "./blocks";
import type { RowState } from "./list.ts";
import { codeOf, unbroken } from "./model.ts";
import { ConflictMark, RowConflicts } from "./WeekConflicts";
import { BreakInMarker } from "./WeekParts";
import { KindLine, NotReadyLine, PmReading } from "./WeekPmParts";
import { capacityText, excessText } from "./week-hours.ts";
import { groupRowName, rowName } from "./week-pm-phone.ts";
import {
  readingBeside,
  stoppedApprovalOf,
  type WeekRowMark,
  weekRowMark,
} from "./week-row-mark.ts";

// The day agenda's rows (#150, #533): each row names its kind and estimate,
// the title, the ID, then a PM's on-time reading.

/**
 * A crew on shift: its name, whole, its shift and its hours, then a row for
 * each piece of work, with lines inset to the text.
 */
export function CrewCard({
  crew,
  children,
}: {
  crew: DayAgendaCrew;
  children: ReactNode;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <Panel>
      <View>
        <PanelRow style={[styles.crewHead, large && styles.stacked]}>
          <View style={large ? undefined : styles.crewName}>
            <HumText
              type="body"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {crew.name}
            </HumText>
            <HumText
              type="meta"
              text={type.rowMeta}
              tabular
              color={colors.textSecondary}
            >
              {crew.shiftLabel}
              {crew.hoursLabel ? ` · ${crew.hoursLabel}` : ""}
            </HumText>
          </View>
          <View style={large ? undefined : styles.crewHours}>
            <HumText
              type="meta"
              text={type.rowMeta}
              tabular
              color={crew.overloaded ? colors.amberText : colors.textPrimary}
            >
              {capacityText(crew.plannedHours, crew.availableHours)}
            </HumText>
            {crew.overloaded ? (
              <StatusLine
                icon="warning"
                label={excessText(crew.excessHours)}
                color={colors.amberText}
                size="row"
              />
            ) : null}
          </View>
        </PanelRow>
        {Children.toArray(children)
          .filter(isValidElement)
          .map((row, i) => (
            <Fragment key={row.key ?? i}>
              <View
                style={[styles.line, { backgroundColor: colors.hairline }]}
              />
              {row}
            </Fragment>
          ))}
      </View>
    </Panel>
  );
}

/** One work order on the agenda; a PM carries the reading for `day`. */
export function AgendaRow({
  tile,
  day,
  weekStart,
  breakIn,
  conflicts = [],
  onOpenOrder,
  onOpen,
}: {
  tile: WeekSingleTile;
  day: string;
  weekStart: string;
  breakIn: boolean;
  /** Everything it clashes with this week (#1704). */
  conflicts?: readonly JobConflict[];
  /** Opens an affected job. */
  onOpenOrder: (id: string) => void;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const { order, pm } = tile;
  const kind = pm
    ? weekPmKindText(weekPmKind(pm))
    : workTypeLabels[order.work_type];
  const lines = pm ? weekPmLines(pm, day, { weekStart }) : null;
  const approval = approvalStateOf(order);
  const mark = weekRowMark({
    breakIn,
    approval,
    ready: tile.ready,
    conflict: conflicts[0]?.kind,
    status: lines?.noForecast ? lines.reason : lines?.status,
  });
  return (
    <View>
      <WeekRow
        label={rowName({
          kind,
          title: creditedWords(order.title, order.title_by),
          code: codeOf(order),
          hours: tile.hours,
          status: lines?.status ?? null,
          reason: lines?.reason ?? null,
          more: [
            ...(approval ? [approval.label] : []),
            ...notReadySpoken(tile),
            ...(breakIn ? [t("mobile.week-pm.breakInSpoken")] : []),
            ...conflictWordsOf(conflicts),
          ],
        })}
        onPress={onOpen}
      >
        <KindLine kind={kind} pm={pm !== null} hours={tile.hours} />
        <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
          {order.title}
        </HumText>
        <WordsBy by={order.title_by} />
        <HumText
          type="meta"
          text={type.rowMeta}
          mono
          color={colors.textSecondary}
        >
          {unbroken(codeOf(order))}
        </HumText>
        {mark === "break-in" ? <BreakInMarker /> : null}
        <RowMark mark={mark} approval={approval} tile={tile} of={conflicts} />
        {lines ? <PmReading {...readingBeside(mark, lines)} /> : null}
      </WeekRow>
      <RowConflicts
        name={codeOf(order)}
        conflicts={conflicts}
        onOpenOrder={onOpenOrder}
      />
    </View>
  );
}

/**
 * PMs on one asset placed together: `2 PMs on one asset`, the asset, the
 * member titles, and the group's reading. It opens the group sheet.
 */
export function AgendaGroupRow({
  tile,
  day,
  weekStart,
  conflicts = [],
  onOpenOrder,
  onOpen,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  weekStart: string;
  /** Everything its members clash with this week (#1704). */
  conflicts?: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const kind = weekPmKindText("group", tile.orders.length, true);
  const group = weekPmGroupLines(tile.pms, tile.shared, day, { weekStart });
  const reason = group?.reason ?? weekPmSharedText(tile.shared, { weekStart });
  const approval = stoppedApprovalOf(tile.orders);
  const mark = weekRowMark({
    breakIn: false,
    approval,
    ready: tile.ready,
    conflict: conflicts[0]?.kind,
    status: group?.status,
  });
  return (
    <View>
      <WeekRow
        label={groupRowName({
          kind,
          asset: tile.assetName,
          hours: tile.hours,
          status: group?.status ?? null,
          reason,
          more: [
            ...(approval ? [approval.label] : []),
            ...notReadySpoken(tile),
            ...conflictWordsOf(conflicts),
          ],
        })}
        onPress={onOpen}
      >
        <KindLine kind={kind} pm hours={tile.hours} />
        <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
          {tile.assetName}
        </HumText>
        <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
          {tile.orders.map((o) => o.title).join(" · ")}
        </HumText>
        <RowMark mark={mark} approval={approval} tile={tile} of={conflicts} />
        <PmReading
          {...readingBeside(mark, {
            reading: group?.reading ?? null,
            status: group?.status ?? null,
            reason,
            noForecast: false,
          })}
        />
      </WeekRow>
      <RowConflicts
        name={tile.assetName}
        conflicts={conflicts}
        onOpenOrder={onOpenOrder}
      />
    </View>
  );
}

/** The row's one mark, unless that is its break-in or its PM reading. */
function RowMark({
  mark,
  approval,
  tile,
  of,
}: {
  mark: WeekRowMark;
  approval: RowState | null;
  tile: WeekSingleTile | WeekGroupedPmTile;
  of: readonly JobConflict[];
}) {
  const { colors } = useShell();
  if (mark === "approval" && approval)
    return (
      <StatusLine
        icon={approval.icon}
        label={approval.label}
        color={
          approval.tone === "amber" ? colors.amberText : colors.textSecondary
        }
        size="row"
      />
    );
  if (mark === "not-ready") return <NotReadyLine labels={tile.unmetLabels} />;
  return mark === "conflict" && of[0] ? (
    <ConflictMark kind={of[0].kind} />
  ) : null;
}

/** Each kind of conflict once, for the row's label, whatever mark it draws. */
const conflictWordsOf = (of: readonly JobConflict[]) => [
  ...new Set(of.map(({ kind }) => conflictWord(kind))),
];

/** What isn't ready, for the row's label. */
function notReadySpoken(tile: WeekSingleTile | WeekGroupedPmTile): string[] {
  return tile.ready
    ? []
    : [
        t("mobile.week-pm.notReadySpoken", {
          join: tile.unmetLabels.join(", "),
        }),
      ];
}

/** One piece of work on a card: a tap opens it, with iPhone's chevron. */
export function WeekRow({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  return (
    <PanelRow label={label} onPress={onPress}>
      <View style={styles.content}>{children}</View>
      {platform === "ios" ? (
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.textMuted}
        />
      ) : null}
    </PanelRow>
  );
}

const styles = StyleSheet.create({
  crewHead: { alignItems: "flex-start" },
  crewName: { flex: 1 },
  crewHours: { alignItems: "flex-end" },
  stacked: { flexDirection: "column", gap: spacing.unit },
  line: { height: 1, marginLeft: phoneSizes.panel.padding },
  content: { flex: 1, gap: spacing.unit },
});
