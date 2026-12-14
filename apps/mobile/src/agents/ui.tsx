import type { AgentRow } from "@hum/session";
import { spokenText } from "@hum/session";
import { iconSize, peopleStyle, radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Chip } from "../audit/ui";
import { Badge } from "../people/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { agentRow, agentsEmpty, kindFilter } from "./copy.ts";
import {
  agentRowRoles,
  agentRowSubLine,
  type Kind,
  rowKey,
  rowMeta,
} from "./model.ts";

/** DESIGN: the agent tile is 36pt with an 8pt radius on phones. */
const TILE = 36;

/** The square agent tile: the #56 source glyph, never initials or an avatar. */
export function AgentTile({ size = TILE }: { size?: number } = {}) {
  const { colors, scheme } = useShell();
  return (
    <View
      style={[
        styles.tile,
        size !== TILE && { width: size, height: size },
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
      ]}
    >
      <Icon
        name="source-agent"
        size={iconSize.standard}
        color={colors.textSecondary}
      />
    </View>
  );
}

/** `Agent` badge, then the name. */
export function AgentName({
  name,
  type,
  wrap,
}: {
  name: string;
  type: "body-large" | "title-page";
  /** Names wrap everywhere but People rows, where they ellipsize. */
  wrap: boolean;
}) {
  const { colors, platform } = useShell();
  return (
    <View style={styles.nameLine}>
      <Badge label={agentRow.badge} />
      <HumText
        type={type}
        color={colors.textPrimary}
        accessibilityRole={type === "title-page" ? "header" : undefined}
        lines={wrap ? undefined : { normal: 1, large: "wrap" }}
        style={[styles.fill, platform === "ios" && styles.strong]}
      >
        {name}
      </HumText>
    </View>
  );
}

/** `People` | `Agents`, beside the filter, as the app's other kind chips. */
export function KindChips({
  value,
  onChange,
}: {
  value: Kind;
  onChange: (kind: Kind) => void;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={spokenText(kindFilter.label)}
      style={styles.chips}
    >
      {(["people", "agents"] as const).map((kind) => (
        <Chip
          key={kind}
          label={kindFilter[kind]}
          wrap
          chosen={value === kind}
          radio
          onPress={() => onChange(kind)}
        />
      ))}
    </View>
  );
}

/** An agent in People: tile, badge and name, who it acts for, roles, key. */
export function AgentRowView({
  row,
  timeZone,
  onPress,
}: {
  row: AgentRow;
  /** The listed site's, for the day access ended. */
  timeZone: string;
  onPress?: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const sub = agentRowSubLine(row, timeZone);
  const roles = agentRowRoles(row);
  const key = rowKey(row);
  const meta = rowMeta(row);
  // A pill or count beside the text would cut the name short, so it goes under it.
  const under = large || meta !== null;
  const trailing = (
    <>
      {meta?.kind === "pill" ? (
        <Badge icon={meta.icon} label={meta.label} />
      ) : meta ? (
        <HumText type="body" color={colors.textSecondary}>
          {meta.label}
        </HumText>
      ) : null}
      <HumText
        type="body"
        mono
        color={colors.textSecondary}
        // A key ending is mono and never wraps (DESIGN *Long text*).
        lines={{ normal: 1, large: 1 }}
      >
        {key.ending}
      </HumText>
    </>
  );
  return (
    <Press
      label={[
        agentRow.badge,
        row.name,
        sub,
        roles,
        meta?.label,
        key.revoked ? null : key.ending,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: peopleStyle.native.rowHeight[platform] },
        large && styles.rowTop,
      ]}
    >
      {large ? null : <AgentTile />}
      <View style={styles.rowText}>
        <AgentName name={row.name} type="body-large" wrap={false} />
        <HumText type="body" color={colors.textSecondary}>
          {sub}
        </HumText>
        {roles ? (
          <HumText type="body" color={colors.textSecondary}>
            {roles}
          </HumText>
        ) : null}
        {under ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>
      {under ? null : <View style={styles.trailing}>{trailing}</View>}
      {ios && onPress ? (
        <View style={styles.centred}>
          <Icon
            name="chevron-right"
            size={iconSize.compact}
            color={colors.textMuted}
          />
        </View>
      ) : null}
    </Press>
  );
}

/** No agents at the site yet: phones add none, so the web guard line. */
export function AgentsEmpty() {
  const { colors } = useShell();
  return (
    <View style={styles.empty}>
      <AgentTile />
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {agentsEmpty.title}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {agentsEmpty.body}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {agentsEmpty.web}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  centred: { alignSelf: "center" },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  nameLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  rowTop: { alignItems: "flex-start", paddingVertical: spacing.md },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  trailing: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  empty: { gap: spacing.sm, alignItems: "flex-start" },
});
