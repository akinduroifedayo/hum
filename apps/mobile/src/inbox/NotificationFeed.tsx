import {
  countUnread,
  filterNotifications,
  type NotificationFilter,
  notificationSettingsCopy,
  type Role,
  spokenText,
  withNotificationsRead,
} from "@hum/session";
import { motion, radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  usePanGesture,
} from "react-native-gesture-handler";
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { showMenu } from "../asset-types/menu";
import {
  OptionSheet,
  SecondaryAction,
  Section,
  Segments,
} from "../asset-types/ui";
import { Chip } from "../audit/ui";
import type { RequestsInbox } from "../requests/model.ts";
import { landingOf } from "../shell/gestures.ts";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { notificationCopy as copy, inboxCopy } from "./copy.ts";
import type { Inbox } from "./model.ts";
import type { FeedState } from "./notification-feed.ts";
import {
  entryText,
  feedNotice,
  feedSections,
  type RowTarget,
  rowTarget,
  rowText,
  showEmpty,
  showSkeleton,
  updatesHeading,
  type WaitingRowView,
  waitingRows,
} from "./notifications.ts";
import type { NotificationView } from "./notifications-api.ts";
import {
  inBackEdge,
  movedSideways,
  type SwipeRead,
  swipeIntentOf,
  swipeOffsetOf,
  swipeReleaseOf,
} from "./swipe-read.ts";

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

export type InboxList = "requests" | "conflicts" | "agent_proposals";

/**
 * The Inbox tab's first screen (DESIGN.md "Notifications (#409)"): the
 * *Waiting for you* count rows, then the feed.
 */
export function InboxHome({
  held,
  inbox,
  requests,
  agentProposals,
  timeZone,
  feed,
  swipeRead,
  onList,
  onTarget,
}: {
  held: readonly Role[];
  inbox: Inbox;
  requests: RequestsInbox | null | undefined;
  agentProposals?: { count: number; oldestAt: string | null } | null;
  timeZone: string;
  feed: PhoneNotifications | undefined;
  swipeRead?: SwipeRead | undefined;
  onList: (list: InboxList) => void;
  onTarget: (target: RowTarget) => void;
}) {
  const now = Date.now();
  const rows = waitingRows({ held, inbox, requests, agentProposals, now });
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
        <Feed
          feed={feed}
          swipeRead={swipeRead}
          timeZone={timeZone}
          onTarget={onTarget}
        />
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
  // An empty Agent proposals row reads `Nothing to review` with no count (#572).
  const counted = row.id !== "agent_proposals" || row.count > 0;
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
          {counted ? (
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
          ) : null}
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

const noneHeld: ReadonlySet<string> = new Set();

function Feed({
  feed,
  swipeRead,
  timeZone,
  onTarget,
}: {
  feed: PhoneNotifications;
  swipeRead: SwipeRead | undefined;
  timeZone: string;
  onTarget: (target: RowTarget) => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const { state } = feed;
  // Hum sends only the open site's rows and rows with no site. A row swiped
  // read shows read at once, while its Undo shows (#824 G2).
  const here = withNotificationsRead(
    state.saved?.rows ?? [],
    swipeRead?.held ?? noneHeld,
  );
  const shown = filterNotifications(here, filter);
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
        {countUnread(here) > 0 ? (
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
      ) : empty && filter !== "all" ? (
        <EmptyState
          art="inbox-tray"
          title={filter === "mentions" ? copy.emptyMentions : copy.noUnread}
          body={filter === "mentions" ? copy.mentionsHint : copy.readHint}
          action={{
            label: copy.showAll,
            onPress: () => setFilter("all"),
            look: "tonal",
          }}
        />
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
          <Section
            foldable
            key={section.key}
            title={section.title}
            count={section.rows.length}
          >
            {section.rows.map((row) => (
              <FeedRow
                key={row.id}
                row={row}
                now={now}
                timeZone={timeZone}
                onOpen={() => open(row)}
                onRead={swipeRead ? () => swipeRead.mark(row.id) : undefined}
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
  const { colors } = useShell();
  const fill = colors.skeleton;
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
  onRead,
}: {
  row: NotificationView;
  now: Date;
  timeZone: string;
  onOpen: () => void;
  /** Marks the row read with Undo. */
  onRead?: (() => void) | undefined;
}) {
  const { colors, platform } = useShell();
  const [expanded, setExpanded] = useState(false);
  const [menu, setMenu] = useState(false);
  const text = rowText(row, now, timeZone);
  const grouped = row.update_count > 1 && row.items.length > 0;
  const margin = platform === "ios" ? spacing.lg : screenMargin;
  const pad = { paddingHorizontal: margin };
  // #824 G2: only an unread row swipes, and its ⋯ menu and long-press are
  // the button backups.
  const readable = row.unread && onRead !== undefined;
  const markRead = () => onRead?.();
  const readActions = [{ id: "read", label: copy.markRead }];
  const openMenu = () => {
    if (!showMenu(text.title, readActions, inboxCopy.cancel, markRead))
      setMenu(true);
  };
  return (
    <View>
      <SwipeToRead enabled={readable} onRead={markRead}>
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
          onLongPress={readable ? openMenu : undefined}
          style={[styles.feedRow, pad, styles.fill, readable && styles.noEnd]}
        >
          <View style={styles.lane}>
            <Icon
              name={text.icon}
              size={20}
              color={row.unread ? colors.focus : colors.textSecondary}
            />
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
              style={{ fontWeight: row.unread ? "600" : "400" }}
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
                style={[styles.unreadDot, { backgroundColor: colors.focus }]}
              />
            ) : null}
          </View>
        </Press>
        {readable ? (
          <Press
            label={copy.rowMenu(text.title)}
            onPress={openMenu}
            style={[styles.rowMenu, { marginRight: margin - spacing.md }]}
          >
            <Icon
              name="more-horizontal"
              size={20}
              color={colors.textSecondary}
            />
          </Press>
        ) : null}
      </SwipeToRead>
      {menu ? (
        <OptionSheet
          title={text.title}
          options={readActions}
          onPick={() => {
            setMenu(false);
            markRead();
          }}
          onClose={() => setMenu(false)}
        />
      ) : null}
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
 * #824 G2 (DESIGN.md › Phone gestures): swipe an unread row left to mark it
 * read. The row follows the finger 1:1 once the drag is sideways (more than
 * twice as wide as tall, past 12pt) and never from the back edge; `Mark
 * read` shows behind its trailing edge. Released past 60% of its width it
 * marks read and shows Undo; either way it comes to rest, as nothing is
 * deleted. Under Reduce Motion it still tracks 1:1, and the reveal and the
 * change are a 150ms fade.
 */
function SwipeToRead({
  enabled,
  onRead,
  children,
}: {
  enabled: boolean;
  onRead: () => void;
  children: ReactNode;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const { width: screen } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const shown = useSharedValue(1);
  const reveal = useSharedValue(reduceMotion ? 0 : 1);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  const locked = useSharedValue(false);
  // The row covers its reveal with the ground it sits on: the iOS grouped
  // section, or the Android page.
  const ground =
    platform === "ios"
      ? colors.surface
      : scheme === "dark"
        ? colors.canvas
        : colors.surfaceElevated;

  const land = () => {
    "worklet";
    const landing = landingOf("settle", reduceMotion);
    if (landing.kind === "fade") {
      x.set(0);
      reveal.set(0);
      shown.set(0);
      shown.set(withTiming(1, { duration: landing.duration }));
    } else
      x.set(
        withSpring(0, {
          duration: landing.duration,
          dampingRatio: landing.dampingRatio,
          overshootClamping: landing.overshootClamping,
        }),
      );
  };

  const pan = usePanGesture({
    enabled,
    // Started by hand: sideways and clear of the back edge, or not at all.
    manualActivation: true,
    onTouchesDown: (e) => {
      const touch = e.allTouches[0];
      if (!touch) return;
      fromX.set(touch.absoluteX);
      fromY.set(touch.absoluteY);
      if (inBackEdge(touch.absoluteX, screen))
        GestureStateManager.fail(e.handlerTag);
    },
    onTouchesMove: (e) => {
      const touch = e.allTouches[0];
      if (!touch || locked.get()) return;
      const intent = swipeIntentOf(
        touch.absoluteX - fromX.get(),
        touch.absoluteY - fromY.get(),
      );
      if (intent === "sideways") GestureStateManager.activate(e.handlerTag);
      else if (intent === "other") GestureStateManager.fail(e.handlerTag);
    },
    onActivate: () => {
      locked.set(true);
      start.set(x.get());
      if (reduceMotion)
        reveal.set(withTiming(1, { duration: motion.tempo.label }));
    },
    onUpdate: (e) => {
      if (!locked.get()) return;
      x.set(swipeOffsetOf(start.get() + e.translationX, width));
    },
    onDeactivate: (e) => {
      if (!locked.get()) return;
      const release = swipeReleaseOf({
        dx: start.get() + e.translationX,
        width,
        canceled: e.canceled,
      });
      land();
      if (release === "read") scheduleOnRN(onRead);
    },
    onFinalize: () => {
      locked.set(false);
    },
  });
  const row = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateX: x.get() }],
  }));
  const behind = useAnimatedStyle(() => ({ opacity: reveal.get() }));
  const sideways = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
          movedSideways(dx, dy),
        // The list can still scroll under the same finger.
        onShouldBlockNativeResponder: () => false,
      }),
    [],
  );

  return (
    <View
      {...sideways.panHandlers}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {enabled ? (
        <Reanimated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            StyleSheet.absoluteFill,
            styles.reveal,
            { backgroundColor: colors.surfaceSubtle },
            behind,
          ]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {copy.markRead}
          </HumText>
        </Reanimated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Reanimated.View
          style={[styles.swipeRow, { backgroundColor: ground }, row]}
        >
          {children}
        </Reanimated.View>
      </GestureDetector>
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
  noEnd: { paddingRight: 0 },
  rowMenu: {
    width: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeRow: { flexDirection: "row", alignItems: "flex-start" },
  reveal: {
    alignItems: "flex-end",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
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
