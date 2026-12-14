import { radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { AgentTile } from "../agents/ui";
import { Section } from "../asset-types/ui";
import { Badge } from "../people/ui";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, LargeTitle, Press, RecordTag, useShell } from "../shell/ui";
import { queueCopy } from "./copy.ts";
import {
  type QueueRowView,
  type QueueTarget,
  queueRowView,
  shownQueue,
} from "./model.ts";
import type { AgentProposals } from "./useAgentProposals";

/**
 * The pushed `Agent proposals` list (DESIGN *Outside agents › Phones*): iOS
 * a large title over an inset group, Android outlined cards under the M3 top
 * app bar, which names the list. Rows carry no dot.
 */
export function ProposalsList({
  proposals,
  siteName,
  onOpen,
}: {
  proposals: AgentProposals;
  siteName: string;
  onOpen: (target: QueueTarget) => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const { state } = proposals;
  const now = Date.now();
  const rows = shownQueue(state).map((row) => queueRowView(row, now));
  const loaded = state.rows !== null;
  return (
    <View style={styles.page}>
      <View style={[styles.head, !ios && { paddingHorizontal: screenMargin }]}>
        {ios ? <LargeTitle text={queueCopy.title} kind="root" /> : null}
        <HumText type="body" color={colors.textSecondary}>
          {queueCopy.sub(siteName)}
        </HumText>
      </View>
      {/* Android's failed refresh over a list in hand is the shell's Snackbar. */}
      {state.failed && (ios || !loaded) ? (
        <LoadFailedNote
          title={queueCopy.failed}
          action={{ label: queueCopy.tryAgain, onPress: proposals.refresh }}
        />
      ) : null}
      {!loaded ? (
        state.loading && proposals.waitedPastDelay ? (
          <SkeletonBars shape="settings" label={queueCopy.title} />
        ) : null
      ) : rows.length === 0 ? (
        <EmptyState
          icon="status-approved"
          title={queueCopy.emptyTitle}
          body={queueCopy.emptyBody}
          action={null}
        />
      ) : ios ? (
        <Section>
          {rows.map((row) => (
            <QueueRow
              key={row.id}
              row={row}
              onOpen={() => onOpen(row.target)}
            />
          ))}
        </Section>
      ) : (
        <View style={[styles.cards, { paddingHorizontal: screenMargin }]}>
          {rows.map((row) => (
            <View
              key={row.id}
              style={[styles.card, { borderColor: colors.hairlineStrong }]}
            >
              <QueueRow row={row} onOpen={() => onOpen(row.target)} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function QueueRow({ row, onOpen }: { row: QueueRowView; onOpen: () => void }) {
  const { colors } = useShell();
  return (
    <Press label={row.label} onPress={onOpen} style={styles.row}>
      <AgentTile size={32} />
      <View style={styles.fill}>
        <View style={styles.chipLine}>
          {row.code ? (
            <RecordTag code={row.code} />
          ) : (
            <Badge label={queueCopy.newChip} />
          )}
        </View>
        <HumText type="body" color={colors.textPrimary} style={styles.strong}>
          {row.title}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {row.what}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {row.meta}
        </HumText>
      </View>
      <Icon name="chevron-right" size={14} color={colors.textMuted} />
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  page: { gap: spacing.lg },
  head: { gap: spacing.sm },
  cards: { gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.action, overflow: "hidden" },
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  chipLine: { flexDirection: "row", marginBottom: spacing.unit },
});
