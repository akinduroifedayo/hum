import {
  type NotificationFilter,
  notificationSettingsCopy,
  type Role,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SecondaryAction, Section, Segments } from "../asset-types/ui";
import { Chip } from "../audit/ui";
import type { RequestsInbox } from "../requests/model.ts";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { notificationCopy as copy } from "./copy.ts";
import type { Inbox } from "./model.ts";
import type { FeedState } from "./notification-feed.ts";
import {
  entryText,
  feedNotice,
  feedSections,
  filterRows,
  type RowTarget,
  rowTarget,
  rowText,
  showEmpty,
  showSkeleton,
  unreadCount,
  updatesHeading,
  type WaitingRowView,
  waitingRows,
} from "./notifications.ts";
import type { NotificationView } from "./notifications-api.ts";

/** What the Inbox tab needs from the person's feed (`useNotifications`, SignedIn). */
export interface PhoneNotifications {
  state: FeedState;
  waitedPastDelay: boolean;
  online: boolean;
  refresh: () => void;
  markRead: (ids: readonly string[]) => void;
  /** The record is in this phone's store. */
  recordOnPhone: (table: string, id: string) => boolean;
  /**
   * Asks Hum for what's missing. The sync engine has no fetch by id yet, so
   * this runs a sync; the fetching screen opens the record once it lands.
   */
  fetchRecord: () => void;
  openSettings?: () => void;
}

export type InboxList = "requests" | "conflicts";

/**
 * The Inbox tab's first screen (DESIGN.md "Notifications (#409)"): the
 * *Waiting for you* count rows, then the feed.
 */
export function InboxHome({
  held,
  inbox,
  requests,
  timeZone,
  feed,
  onList,
  onTarget,
}: {
  held: readonly Role[];
  inbox: Inbox;
  requests: RequestsInbox | null | undefined;
  timeZone: string;
  feed: PhoneNotifications | undefined;
  onList: (list: InboxList) => void;
  onTarget: (target: RowTarget) => void;
}) {
  const now = Date.now();
  const rows = waitingRows({ held, inbox, requests, now });
  return (
    <>
      {rows.length > 0 ? (
        <Section title={copy.waitingHeading}>
          {rows.map((row) => (
            <WaitingRow key={row.id} row={row} onOpen={() => onList(row.id)} />
          ))}
        </Section>
      ) : null}
      {feed ? (
        <Feed feed={feed} timeZone={timeZone} onTarget={onTarget} />
      ) : null}
    </>
  );
}

function WaitingRow({
  row,
  onOpen,
}: {
  row: WaitingRowView;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const crimson = row.tone === "crimson";
  return (
    <Press
      label={[row.label, row.sub].join(", ")}
      role="button"
      onPress={onOpen}
      style={[
        styles.waitingRow,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <View style={styles.waitingIcon}>
        <Icon name={row.icon} size={16} color={colors.textPrimary} />
      </View>
      <View style={styles.fill}>
        {/* At 200% and AX sizes the count stays on the label's line and the sub-line wraps under it. */}
        <View style={styles.waitingHead}>
          <HumText type="body" color={colors.textPrimary} style={styles.fill}>
            {row.label}
          </HumText>
          <View
            style={[
              styles.count,
              crimson && { backgroundColor: colors.redline },
            ]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            {crimson ? (
              <Icon name="alert" size={12} color={colors.textOnFill} />
            ) : null}
            <HumText
              type="meta"
              mono
              color={crimson ? colors.textOnFill : colors.textSecondary}
            >
              {row.count.toLocaleString("en-US")}
            </HumText>
          </View>
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        </View>
        <HumText
          type="meta"
          color={crimson ? colors.redlineText : colors.textSecondary}
        >
          {row.sub}
        </HumText>
      </View>
    </Press>
  );
}

const filterChoices: readonly { value: NotificationFilter; label: string }[] = [
  { value: "all", label: copy.filters.all },
  { value: "unread", label: copy.filters.unread },
  { value: "mentions", label: copy.filters.mentions },
];

function Feed({
  feed,
  timeZone,
  onTarget,
}: {
  feed: PhoneNotifications;
  timeZone: string;
  onTarget: (target: RowTarget) => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const { state } = feed;
  // Hum sends only the open site's rows and rows with no site.
  const here = state.saved?.rows ?? [];
  const shown = filterRows(here, filter);
  const now = new Date();
  const sections = feedSections(shown, now, timeZone);
  const unread = here.filter((r) => r.unread).map((r) => r.id);
  const hasSaved = state.saved !== null;
  const notice = feedNotice({
    online: feed.online,
    failed: state.failed,
    savedAt: state.saved?.savedAt ?? null,
    timeZone,
  });
  const skeleton = showSkeleton({
    online: feed.online,
    loading: state.loading,
    hasSaved,
    waitedMs: feed.waitedPastDelay ? Number.POSITIVE_INFINITY : 0,
  });
  const empty = showEmpty({
    rows: shown.length,
    online: feed.online,
    loading: state.loading,
    failed: state.failed,
    hasSaved,
  });
  const open = (row: NotificationView) => {
    feed.markRead([row.id]);
    onTarget(rowTarget(row, feed.recordOnPhone));
  };

  return (
    <View style={styles.feed}>
      <View
        style={[styles.feedHead, !ios && { paddingHorizontal: screenMargin }]}
      >
        <HumText
          type={ios ? "title-section" : "body-large"}
          color={colors.textPrimary}
          accessibilityRole="header"
          style={[styles.fill, styles.strong]}
        >
          {copy.feedHeading}
        </HumText>
        {unreadCount(here) > 0 ? (
          <Press
            label={copy.markAllRead}
            onPress={() => feed.markRead(unread)}
            style={styles.markAll}
          >
            <HumText type="body" color={colors.textPrimary}>
              {copy.markAllRead}
            </HumText>
          </Press>
        ) : null}
      </View>
      {ios ? (
        <Segments
          choices={filterChoices}
          value={filter}
          onChange={setFilter}
          label={copy.filterLabel}
          stackLarge
        />
      ) : (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={spokenText(copy.filterLabel)}
          style={[styles.chips, { paddingHorizontal: screenMargin }]}
        >
          {filterChoices.map((choice) => (
            <Chip
              key={choice.value}
              label={choice.label}
              chosen={filter === choice.value}
              radio
              onPress={() => setFilter(choice.value)}
            />
          ))}
        </View>
      )}
      {notice?.kind === "offline" ? (
        <View
          style={[styles.notice, !ios && { paddingHorizontal: screenMargin }]}
        >
          <Icon name="no-connection" size={16} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
            {notice.line}
          </HumText>
        </View>
      ) : null}
      {notice?.kind === "error" && ios ? (
        <ErrorCard onRetry={feed.refresh} />
      ) : null}
      {skeleton ? (
        <FeedSkeleton />
      ) : empty ? (
        <EmptyState
          art="inbox-tray"
          title={copy.emptyTitle}
          body={copy.emptyBody}
          action={
            feed.openSettings
              ? {
                  label: notificationSettingsCopy.choose,
                  onPress: feed.openSettings,
                  look: "tonal",
                }
              : null
          }
        />
      ) : (
        sections.map((section) => (
          <Section key={section.key} title={section.title}>
            {section.rows.map((row) => (
              <FeedRow
                key={row.id}
                row={row}
                now={now}
                timeZone={timeZone}
                onOpen={() => open(row)}
              />
            ))}
          </Section>
        ))
      )}
    </View>
  );
}

function ErrorCard({ onRetry }: { onRetry: () => void }) {
  const { colors, scheme } = useShell();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.errorCard,
        {
          backgroundColor: colors.surface,
          borderColor:
            scheme === "dark" ? colors.hairline : colors.hairlineStrong,
        },
      ]}
    >
      <View style={styles.errorHead}>
        <Icon name="warning" size={16} color={colors.textPrimary} />
        <HumText
          type="body"
          color={colors.textPrimary}
          style={[styles.fill, styles.strong]}
        >
          {copy.errorTitle}
        </HumText>
      </View>
      <HumText type="meta" color={colors.textSecondary}>
        {copy.errorBody}
      </HumText>
      <SecondaryAction label={copy.tryAgain} onPress={onRetry} />
    </View>
  );
}

/** Static rows while the first load runs past 300ms; no shimmer. */
function FeedSkeleton() {
  const { colors, scheme } = useShell();
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(copy.loading)}
      accessibilityState={{ busy: true }}
      style={styles.skeleton}
    >
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonRow}>
          <View style={[styles.skeletonIcon, { backgroundColor: fill }]} />
          <View style={styles.fill}>
            <View
              style={[
                styles.skeletonLine,
                { backgroundColor: fill, width: "40%" },
              ]}
            />
            <View
              style={[
                styles.skeletonLine,
                { backgroundColor: fill, width: "85%" },
              ]}
            />
            <View
              style={[
                styles.skeletonLine,
                { backgroundColor: fill, width: "55%" },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function FeedRow({
  row,
  now,
  timeZone,
  onOpen,
}: {
  row: NotificationView;
  now: Date;
  timeZone: string;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const [expanded, setExpanded] = useState(false);
  const text = rowText(row, now, timeZone);
  const grouped = row.update_count > 1 && row.items.length > 0;
  const pad = {
    paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin,
  };
  return (
    <View>
      <Press
        label={[
          text.code,
          text.title,
          text.what,
          `${text.who} · ${text.when}`,
          row.unread ? copy.unread : null,
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={onOpen}
        style={[styles.feedRow, pad]}
      >
        <View style={styles.lane}>
          <Icon name={text.icon} size={20} color={colors.textPrimary} />
        </View>
        <View style={styles.rowText}>
          {text.code ? (
            <View style={styles.tag}>
              <RecordTag code={text.code} />
            </View>
          ) : null}
          <HumText
            type="body-large"
            color={colors.textPrimary}
            // Titles clamp to one line in rows and wrap in full on the record (#409).
            lines={{ normal: 1, large: 1 }}
          >
            {text.title}
          </HumText>
          <HumText
            type="body"
            color={colors.textSecondary}
            // Up to two lines; at large sizes the row reflows and the words wrap.
            lines={{ normal: 2, large: "wrap" }}
          >
            {text.what}
          </HumText>
          <HumText type="meta" color={colors.textMuted}>
            {`${text.who} · `}
            <HumText type="meta" mono color={colors.textMuted}>
              {text.when}
            </HumText>
          </HumText>
        </View>
        <View style={styles.trailing}>
          {row.unread ? (
            <View
              style={[
                styles.unreadDot,
                { backgroundColor: colors.textPrimary },
              ]}
            />
          ) : null}
        </View>
      </Press>
      {grouped ? (
        <>
          <Press
            label={expanded ? copy.hideUpdates : copy.showUpdates}
            state={{ expanded }}
            onPress={() => setExpanded((open) => !open)}
            style={[styles.toggle, pad]}
          >
            <View style={styles.lane} />
            <HumText type="meta" color={colors.textPrimary} style={styles.fill}>
              {expanded ? updatesHeading(row) : copy.showUpdates}
            </HumText>
            <View style={expanded ? styles.flipped : undefined}>
              <Icon name="chevron-down" size={14} color={colors.textMuted} />
            </View>
          </Press>
          {expanded
            ? row.items.map((entry, i) => {
                const e = entryText(entry, now, timeZone);
                return (
                  <View key={i} style={[styles.entry, pad]}>
                    <View style={styles.lane}>
                      <Icon
                        name={e.icon}
                        size={16}
                        color={colors.textSecondary}
                      />
                    </View>
                    <HumText
                      type="meta"
                      color={colors.textSecondary}
                      style={styles.fill}
                    >
                      {e.what}
                    </HumText>
                    <HumText type="meta" mono color={colors.textMuted}>
                      {e.when}
                    </HumText>
                  </View>
                );
              })
            : null}
        </>
      ) : null}
    </View>
  );
}

/**
 * The record a notification names isn't on this phone yet (#409 rule 9):
 * it opens by itself when it arrives.
 */
export function FetchingRecord({
  code,
  onBack,
}: {
  code: string;
  onBack: () => void;
}) {
  return (
    <EmptyState
      icon="sync"
      title={copy.fetchingTitle(code)}
      body={copy.fetchingBody}
      action={{ label: copy.backToInbox, onPress: onBack, look: "tonal" }}
    />
  );
}

/**
 * A list pushed over the Inbox with the platform's own transition: iOS
 * slides in from the trailing edge, Android rises a little and fades in,
 * and Reduce Motion fades only.
 */
export function PushIn({ children }: { children: ReactNode }) {
  const { platform, motion } = useShell();
  const { width } = useWindowDimensions();
  const fade = motion.stackAnimation === "fade";
  const ios = platform === "ios";
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: fade ? motion.fadeDuration : ios ? 350 : 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress, fade, ios, motion.fadeDuration]);
  const from = fade ? 0 : ios ? width : 30;
  const offset = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [from, 0],
  });
  return (
    <Animated.View
      style={{
        opacity: ios && !fade ? 1 : progress,
        transform: ios ? [{ translateX: offset }] : [{ translateY: offset }],
      }}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  waitingRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  waitingIcon: { width: 20, alignItems: "center", paddingTop: 2 },
  waitingHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  count: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit / 2,
    minWidth: 22,
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: radius.pill,
  },
  feed: { gap: spacing.sm, marginTop: spacing.lg },
  feedHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  markAll: { minHeight: 44, justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.unit,
  },
  errorCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  errorHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  feedRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  lane: { width: 20, alignItems: "center" },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  tag: { flexDirection: "row", flexShrink: 0 },
  trailing: { width: 7, paddingTop: spacing.sm },
  unreadDot: { width: 7, height: 7, borderRadius: 3.5 },
  toggle: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  flipped: { transform: [{ rotate: "180deg" }] },
  entry: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  skeleton: { gap: spacing.lg, paddingVertical: spacing.md },
  skeletonRow: { flexDirection: "row", gap: spacing.md },
  skeletonIcon: { width: 20, height: 20, borderRadius: radius.sm },
  skeletonLine: { height: 10, borderRadius: 5, marginBottom: spacing.sm },
});
