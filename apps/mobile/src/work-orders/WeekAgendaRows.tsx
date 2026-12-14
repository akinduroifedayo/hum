import { t } from "@hum/i18n/mobile";
import {
  type WeekGroupedPmTile,
  type WeekSingleTile,
  weekPmGroupLines,
  weekPmKind,
  weekPmKindText,
  weekPmLines,
  weekPmSharedText,
  workTypeLabels,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { codeOf, unbroken } from "./model.ts";
import { BreakInMarker } from "./WeekParts";
import { KindLine, NotReadyLine, PmReading } from "./WeekPmParts";
import { groupRowName, rowName } from "./week-pm-phone.ts";

// The day agenda's rows (#150, #533): each row names its kind and estimate,
// the title, the ID, then a PM's on-time reading, with a chevron.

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
  const { colors } = useShell();
  const { order, pm } = tile;
  const kind = pm
    ? weekPmKindText(weekPmKind(pm))
    : workTypeLabels[order.work_type];
  const lines = pm ? weekPmLines(pm, day, { weekStart }) : null;
  return (
    <Press
      label={rowName({
        kind,
        title: order.title,
        code: codeOf(order),
        hours: tile.hours,
        status: lines?.status ?? null,
        reason: lines?.reason ?? null,
        more: [
          ...(tile.ready
            ? []
            : [
                t("mobile.week-pm.notReadySpoken", {
                  join: tile.unmetLabels.join(", "),
                }),
              ]),
          ...(breakIn ? [t("mobile.week-pm.breakInSpoken")] : []),
        ],
      })}
      onPress={onOpen}
      style={[
        styles.row,
        {
          backgroundColor: tile.ready ? colors.surfaceSubtle : colors.amberBg,
          borderColor: tile.ready ? colors.hairline : colors.amber,
        },
      ]}
    >
      <View style={styles.content}>
        <KindLine kind={kind} pm={pm !== null} hours={tile.hours} />
        <HumText type="body" color={colors.textPrimary} style={styles.bold}>
          {order.title}
        </HumText>
        <HumText type="meta" mono color={colors.textSecondary}>
          {unbroken(codeOf(order))}
        </HumText>
        {breakIn ? <BreakInMarker /> : null}
        {lines ? <PmReading {...lines} /> : null}
        {!tile.ready ? <NotReadyLine labels={tile.unmetLabels} /> : null}
      </View>
      <Chevron />
    </Press>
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
  const { colors } = useShell();
  const kind = weekPmKindText("group", tile.orders.length, true);
  const group = weekPmGroupLines(tile.pms, tile.shared, day, { weekStart });
  const reason = group?.reason ?? weekPmSharedText(tile.shared, { weekStart });
  return (
    <Press
      label={groupRowName({
        kind,
        asset: tile.assetName,
        hours: tile.hours,
        status: group?.status ?? null,
        reason,
      })}
      onPress={onOpen}
      style={[
        styles.row,
        {
          backgroundColor: colors.surfaceSubtle,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <View style={styles.content}>
        <KindLine kind={kind} pm hours={tile.hours} />
        <HumText type="body" color={colors.textPrimary} style={styles.bold}>
          {tile.assetName}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {tile.orders.map((o) => o.title).join(" · ")}
        </HumText>
        <PmReading
          reading={group?.reading ?? null}
          status={group?.status ?? null}
          reason={reason}
          noForecast={false}
        />
        {!tile.ready ? <NotReadyLine labels={tile.unmetLabels} /> : null}
      </View>
      <Chevron />
    </Press>
  );
}

function Chevron() {
  const { colors } = useShell();
  return (
    <View style={styles.chevron}>
      <Icon
        name="chevron-right"
        size={iconSize.compact}
        color={colors.textMuted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    minHeight: 48,
  },
  content: { flex: 1, gap: 4 },
  bold: { fontWeight: "600" },
  chevron: { alignSelf: "center" },
});
