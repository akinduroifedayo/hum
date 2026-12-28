import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  type DayAgendaCrew,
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
import { codeOf, unbroken } from "./model.ts";
import { BreakInMarker } from "./WeekParts";
import { KindLine, NotReadyLine, PmReading } from "./WeekPmParts";
import { capacityText, excessText } from "./week-hours.ts";
import { groupRowName, rowName } from "./week-pm-phone.ts";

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
  onOpen,
}: {
  tile: WeekSingleTile;
  day: string;
  weekStart: string;
  breakIn: boolean;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const { order, pm } = tile;
  const kind = pm
    ? weekPmKindText(weekPmKind(pm))
    : workTypeLabels[order.work_type];
  const lines = pm ? weekPmLines(pm, day, { weekStart }) : null;
  const approval = approvalStateOf(order);
  return (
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
      {breakIn ? <BreakInMarker /> : null}
      {lines ? <PmReading {...lines} /> : null}
      {approval ? (
        <StatusLine
          icon={approval.icon}
          label={approval.label}
          color={
            approval.tone === "amber" ? colors.amberText : colors.textSecondary
          }
          size="row"
        />
      ) : null}
      {!tile.ready ? <NotReadyLine labels={tile.unmetLabels} /> : null}
    </WeekRow>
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
  onOpen,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  weekStart: string;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const kind = weekPmKindText("group", tile.orders.length, true);
  const group = weekPmGroupLines(tile.pms, tile.shared, day, { weekStart });
  const reason = group?.reason ?? weekPmSharedText(tile.shared, { weekStart });
  return (
    <WeekRow
      label={groupRowName({
        kind,
        asset: tile.assetName,
        hours: tile.hours,
        status: group?.status ?? null,
        reason,
        more: notReadySpoken(tile),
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
      <PmReading
        reading={group?.reading ?? null}
        status={group?.status ?? null}
        reason={reason}
        noForecast={false}
      />
      {!tile.ready ? <NotReadyLine labels={tile.unmetLabels} /> : null}
    </WeekRow>
  );
}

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
