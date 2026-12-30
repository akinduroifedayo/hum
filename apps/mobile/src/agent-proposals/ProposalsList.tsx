import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { AgentMark } from "../agents/ui";
import { Section, Tag } from "../asset-types/ui";
import { EmptyState } from "../shell/parts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, LargeTitle, RecordTag, useShell } from "../shell/ui";
import { ListRow } from "../work-orders/blocks";
import { queueCopy } from "./copy.ts";
import {
  type QueueRowView,
  type QueueTarget,
  queueRowView,
  shownQueue,
} from "./model.ts";
import type { AgentProposals } from "./useAgentProposals";

/**
 * The pushed `Agent proposals` list (DESIGN *Outside agents › Phones*): one
 * card of rows under iOS's large title or Android's top app bar, which names
 * the list. Rows carry no dot.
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
  const { colors, platform, type } = useShell();
  const ios = platform === "ios";
  const { state } = proposals;
  const now = Date.now();
  const rows = shownQueue(state).map((row) => queueRowView(row, now));
  const loaded = state.rows !== null;
  return (
    <View style={styles.page}>
      <View style={styles.head}>
        {ios ? <LargeTitle text={queueCopy.title} kind="root" /> : null}
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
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
          title={queueCopy.emptyTitle}
          body={queueCopy.emptyBody}
          action={null}
        />
      ) : (
        <Section flush>
          {rows.map((row) => (
            <QueueRow
              key={row.id}
              row={row}
              onOpen={() => onOpen(row.target)}
            />
          ))}
        </Section>
      )}
    </View>
  );
}

function QueueRow({ row, onOpen }: { row: QueueRowView; onOpen: () => void }) {
  const { colors, type } = useShell();
  return (
    <ListRow
      leading={<AgentMark kind={row.kind} />}
      title={row.title}
      by={row.title_by}
      titleLines={2}
      under={
        row.code ? (
          <RecordTag code={row.code} />
        ) : row.newChip ? (
          <Tag label={queueCopy.newChip} />
        ) : undefined
      }
      label={row.label}
      onPress={onOpen}
    >
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {row.what}
      </HumText>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {row.meta}
      </HumText>
    </ListRow>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  head: { gap: spacing.sm },
});
