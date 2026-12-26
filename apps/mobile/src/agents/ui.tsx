import type { AgentRow } from "@hum/session";
import { iconSize, peopleStyle, radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Tag } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { ListRow } from "../work-orders/blocks";
import { agentRow, agentsEmpty } from "./copy.ts";
import { agentRowRoles, agentRowSubLine, rowKey, rowMeta } from "./model.ts";

type Kind = AgentRow["kind"];

const programIcon = (kind: Kind) =>
  kind === "integration" ? "source-integration" : "source-agent";

/** A program's mark: the source glyph, never initials or a photo. */
export function AgentMark({ kind }: { kind?: Kind }) {
  const { colors } = useShell();
  return (
    <Icon
      name={programIcon(kind)}
      size={iconSize.prominent}
      color={colors.textSecondary}
    />
  );
}

/** The mark on the agent's own page: a square where a person has a circle. */
export function AgentPlate({ kind }: { kind: Kind }) {
  const { colors } = useShell();
  return (
    <View
      accessible={false}
      style={[
        styles.plate,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <Icon
        name={programIcon(kind)}
        size={iconSize.large}
        color={colors.textSecondary}
      />
    </View>
  );
}

/** The word `Agent` or `Integration`, then the name, which wraps. */
export function AgentName({ kind, name }: { kind: Kind; name: string }) {
  const { colors, fontScale } = useShell();
  return (
    <View
      style={[styles.name, fontScale >= largeTextScale && styles.nameStack]}
    >
      <Tag label={agentRow.badge(kind)} />
      <HumText
        type="body-large"
        color={colors.textPrimary}
        style={styles.strong}
      >
        {name}
      </HumText>
    </View>
  );
}

/** An agent in People: its name, who it acts for, its roles, its key. */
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
  const { colors } = useShell();
  const sub = agentRowSubLine(row, timeZone);
  const roles = agentRowRoles(row);
  const key = rowKey(row);
  const meta = rowMeta(row);
  return (
    <ListRow
      leading={<AgentMark kind={row.kind} />}
      title={row.name}
      under={<Tag label={[agentRow.badge(row.kind), sub].join(" · ")} />}
      label={[
        agentRow.badge(row.kind),
        row.name,
        sub,
        roles,
        meta?.label,
        key.revoked ? null : key.ending,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
    >
      {roles ? <Tag label={roles} /> : null}
      <View style={styles.key}>
        {meta ? (
          <Tag
            label={meta.label}
            icon={meta.kind === "pill" ? meta.icon : undefined}
          />
        ) : null}
        <HumText
          type="meta"
          mono
          color={colors.textSecondary}
          // A key ending is mono and never wraps (DESIGN *Long text*).
          lines={{ normal: 1, large: 1 }}
        >
          {key.ending}
        </HumText>
      </View>
    </ListRow>
  );
}

/** No agents at the site yet: phones add none, so the web guard line. */
export function AgentsEmpty() {
  const { colors } = useShell();
  return (
    <View style={styles.empty}>
      <AgentMark />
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
  plate: {
    alignItems: "center",
    justifyContent: "center",
    width: peopleStyle.native.avatar.detail,
    height: peopleStyle.native.avatar.detail,
    borderRadius: radius.sheet,
    borderWidth: 1,
  },
  strong: { flexShrink: 1, fontWeight: "600" },
  name: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  nameStack: { flexDirection: "column", alignItems: "flex-start", gap: 0 },
  key: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
  },
  empty: { gap: spacing.sm, alignItems: "flex-start" },
});
