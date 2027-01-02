import {
  countUnread,
  creditedWords,
  filterNotifications,
  type NotificationFilter,
  notificationSettingsCopy,
  type Role,
  type UpgradeOrder,
  type WaitingRow as WaitingCount,
  withNotificationsRead,
} from "@hum/session";
import { iconSize, motion, phoneSizes, spacing } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  type HostInstance,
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
import { WordsBy } from "../agents/WordsBy";
import { showMenu } from "../asset-types/menu";
import {
  OptionSheet,
  Section,
  Segments,
  SkeletonRows,
} from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import type { RequestsInbox } from "../requests/model.ts";
import { landingOf } from "../shell/gestures.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, rowMark, touchTarget } from "../shell/layout.ts";
import { EmptyState } from "../shell/parts";
import { LoadFailedNote } from "../shell/states";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { bar } from "../sites/copy.ts";
import { ListRow, Notice, StatusLine } from "../work-orders/blocks";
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
  summaryRows,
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
import type { UpgradeList, upgradeJourney } from "./upgrade-orders.ts";

/** What the Inbox tab needs from the person's feed (`useNotifications`, SignedIn). */
export interface PhoneNotifications {
  heading?: RefObject<HostInstance | null>;
  place?: (node: HostInstance, stillWanted?: () => boolean) => void;
  upgrades?: {
    journey: ReturnType<typeof upgradeJourney>;
    store: UpgradeList;
    list: ReturnType<UpgradeList["snapshot"]>;
  };
  state: FeedState;
  waitedPastDelay: boolean;
  online: boolean;
  /** What waits for this person's approval here, as Hum counts it. */
  approvals: WaitingCount | null;
  /** The person opened the feed, or asked for it again while it shows. */
  open: () => void;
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

export type InboxList = WaitingRowView["id"];

/**
 * The Inbox tab's first screen (DESIGN.md "Notifications (#409)"): the
 * *Waiting for you* count rows, then the feed.
 */
export function InboxHome({
  sections,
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
  sections?: import("react").ReactNode;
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
  const rows = waitingRows({
    held,
    inbox,
    requests,
    approvals: feed?.approvals,
    agentProposals,
    now,
  });
  return (
    <>
      {rows.length > 0 ? (
        <Section flush title={copy.waitingHeading}>
          {rows.map((row) => (
            <WaitingRow key={row.id} row={row} onOpen={() => onList(row.id)} />
          ))}
        </Section>
      ) : null}
      {sections}
      {feed ? (
        <Feed
          feed={feed}
          onApprovals={() => onList("approvals")}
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
  const { colors, type } = useShell();
  const crimson = row.tone === "crimson";
  // An empty Agent proposals row reads `Nothing to review` with no count (#572).
  const counted =
    (row.id !== "agent_proposals" && row.id !== "approvals") || row.count > 0;
  return (
    <ListRow
      leading={
        <Icon
          name={row.icon}
          size={iconSize.prominent}
          color={colors.textSecondary}
        />
      }
      title={row.label}
      titleLines={2}
      figure={counted ? row.count.toLocaleString("en-US") : undefined}
      figureColor={crimson ? colors.redlineText : undefined}
      label={[row.label, row.sub].join(", ")}
      onPress={onOpen}
    >
      {crimson ? (
        <StatusLine
          icon="alert"
          label={row.sub}
          color={colors.redlineText}
          size="row"
        />
      ) : (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {row.sub}
        </HumText>
      )}
    </ListRow>
  );
}

const noneHeld: ReadonlySet<string> = new Set();

function Feed({
  feed,
  onApprovals,
  swipeRead,
  timeZone,
  onTarget,
}: {
  feed: PhoneNotifications;
  onApprovals: () => void;
  swipeRead: SwipeRead | undefined;
  timeZone: string;
  onTarget: (target: RowTarget) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const { state } = feed;
  // Hum sends only the open site's rows and rows with no site. A row swiped
  // read shows read at once, while its Undo shows (#824 G2).
  const here = withNotificationsRead(
    state.saved?.rows ?? [],
    swipeRead?.held ?? noneHeld,
  );
  const visible = summaryRows(here, feed.upgrades);
  const heading = feed.heading;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (
      previous.current &&
      !visible.some((r) => r.id === previous.current) &&
      heading?.current
    )
      feed.place?.(heading.current);
    const list = feed.upgrades?.list;
    previous.current =
      list && list.state !== "gone" && list.state !== "folded" ? list.id : null;
  });
  const shown = filterNotifications(visible, filter);
  const now = new Date();
  const sections = feedSections(shown, now, timeZone);
  const unread = visible.filter((r) => r.unread).map((r) => r.id);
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
    if (row.kind === "approval_upgrade_summary") onApprovals();
    else onTarget(rowTarget(row, feed.recordOnPhone));
  };

  return (
    <View style={styles.feed}>
      <View style={[styles.feedHead, large && styles.feedHeadStacked]}>
        <HumText
          ref={heading}
          type={ios ? "title-section" : "body-large"}
          color={colors.textPrimary}
          accessibilityRole="header"
          style={[!large && styles.fill, styles.strong]}
        >
          {copy.feedHeading}
        </HumText>
        {countUnread(visible) > 0 ? (
          <TextButton
            align={large ? "start" : "row"}
            label={copy.markAllRead}
            onPress={() => feed.markRead(unread)}
          />
        ) : null}
      </View>
      <Segments
        choices={[
          { value: "all", label: copy.filters.all },
          { value: "unread", label: copy.filters.unread },
          { value: "mentions", label: copy.filters.mentions },
        ]}
        value={filter}
        onChange={setFilter}
        label={copy.filterLabel}
        stackLarge
      />
      {notice?.kind === "offline" ? (
        <Notice
          icon="no-connection"
          color={colors.textSecondary}
          body={notice.line}
        />
      ) : null}
      {notice?.kind === "error" && ios ? (
        <LoadFailedNote
          title={copy.errorTitle}
          body={copy.errorBody}
          action={{ label: copy.tryAgain, onPress: feed.open }}
        />
      ) : null}
      {skeleton ? (
        <SkeletonRows rows={4} label={copy.loading} flush />
      ) : empty && filter !== "all" ? (
        <EmptyState
          tray
          title={filter === "mentions" ? copy.emptyMentions : copy.noUnread}
          body={filter === "mentions" ? copy.mentionsHint : copy.readHint}
          action={{
            label: copy.showAll,
            onPress: () => setFilter("all"),
          }}
        />
      ) : empty ? (
        <EmptyState
          tray
          title={copy.emptyTitle}
          body={copy.emptyBody}
          action={
            feed.openSettings
              ? {
                  label: notificationSettingsCopy.choose,
                  onPress: feed.openSettings,
                }
              : null
          }
        />
      ) : (
        sections.map((section) => (
          <Section
            foldable
            flush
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
                upgrades={
                  row.kind === "approval_upgrade_summary"
                    ? feed.upgrades
                    : undefined
                }
                place={feed.place}
                onOrder={(order) => {
                  const target = feed.upgrades?.store.target(
                    order,
                    feed.recordOnPhone,
                  );
                  if (!target) return;
                  if (filter !== "all") setFilter("all");
                  feed.markRead([row.id]);
                  onTarget(target);
                }}
                onRead={swipeRead ? () => swipeRead.mark(row.id) : undefined}
              />
            ))}
          </Section>
        ))
      )}
    </View>
  );
}

function FeedRow({
  row,
  upgrades,
  place,
  onOrder,
  now,
  timeZone,
  onOpen,
  onRead,
}: {
  row: NotificationView;
  upgrades: PhoneNotifications["upgrades"];
  place: PhoneNotifications["place"];
  onOrder: (order: UpgradeOrder) => void;
  now: Date;
  timeZone: string;
  onOpen: () => void;
  /** Marks the row read with Undo. */
  onRead?: (() => void) | undefined;
}) {
  const { colors, platform, type } = useShell();
  const target = { minHeight: touchTarget[platform].size };
  const [updatesOpen, setExpanded] = useState(false);
  const list =
    upgrades?.list && upgrades.list.id === row.id ? upgrades.list : null;
  const destination = useRef<HostInstance>(null);
  const focus = list?.focus;
  const waitForLayout = platform === "android" && focus?.back;
  function placeTarget() {
    const node = destination.current;
    if (focus && node && upgrades?.store.wantsFocus(focus))
      place?.(
        node,
        () => destination.current === node && upgrades.store.wantsFocus(focus),
      );
  }
  useEffect(() => {
    if (!waitForLayout) placeTarget();
  }, [focus]);
  // Android clamps a scroll sent before the expanded content has mounted.
  // Only the destination's spacer remounts, even for an unchanged count button.
  const afterLayout = useMemo(() => {
    if (!waitForLayout) return;
    let scheduled = false;
    return () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(placeTarget);
    };
  }, [focus]);
  function lane(order: string | null) {
    const onLayout = focus?.order === order ? afterLayout : undefined;
    return (
      <View
        key={onLayout ? "back" : "lane"}
        style={styles.lane}
        onLayout={onLayout}
      />
    );
  }
  const expanded = upgrades ? !!list && list.state !== "folded" : updatesOpen;
  const label = upgrades
    ? copy.orderCount(row.what.params.count ?? 0)
    : expanded
      ? copy.hideUpdates
      : copy.showUpdates;
  const [menu, setMenu] = useState(false);
  const text = rowText(row, now, timeZone);
  const byline = [text.who, text.when].filter(Boolean).join(" · ");
  const grouped = row.update_count > 1 && row.items.length > 0;
  // #824 G2: only an unread row swipes, and its ⋯ menu and long-press are
  // the button backups.
  const readable = row.unread && onRead !== undefined;
  const markRead = () => onRead?.();
  const readActions = [{ id: "read", label: copy.markRead }];
  const openMenu = () => {
    if (
      !showMenu(
        creditedWords(text.title, text.by),
        readActions,
        inboxCopy.cancel,
        markRead,
      )
    )
      setMenu(true);
  };
  return (
    <View>
      <SwipeToRead enabled={readable} onRead={markRead}>
        <Press
          label={[
            text.code,
            creditedWords(text.title, text.by),
            text.what,
            byline,
            row.unread ? copy.unread : null,
          ]
            .filter(Boolean)
            .join(", ")}
          onPress={onOpen}
          onLongPress={readable ? openMenu : undefined}
          style={[styles.feedRow, styles.fill, readable && styles.noEnd]}
          pressedStyle={{ backgroundColor: colors.surfaceElevated }}
        >
          <View style={styles.lane}>
            <Icon
              name={text.icon}
              size={iconSize.prominent}
              color={colors.textSecondary}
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
              text={{
                ...type.rowTitle,
                fontWeight: row.unread ? type.rowTitle.fontWeight : "400",
              }}
              color={colors.textPrimary}
              // One line in rows (#409); at large sizes nothing is cut.
              lines={{ normal: 1, large: "wrap" }}
            >
              {text.title}
            </HumText>
            <WordsBy by={text.by} />
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
              // Up to two lines; at large sizes the row reflows and the words wrap.
              // Why Hum paused a rule comes after its name, so it is never cut.
              lines={
                upgrades || row.kind === "automation_rule_paused"
                  ? undefined
                  : { normal: 2, large: "wrap" }
              }
            >
              {text.what}
            </HumText>
            <HumText
              type="body"
              text={type.rowMeta}
              tabular
              color={colors.textSecondary}
            >
              {row.unread ? (
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {copy.unread}
                </HumText>
              ) : null}
              {`${row.unread ? " · " : ""}${byline}`}
            </HumText>
          </View>
        </Press>
        {readable ? (
          <Press
            label={copy.rowMenu(creditedWords(text.title, text.by))}
            onPress={openMenu}
            style={[
              styles.rowMenu,
              target,
              { width: touchTarget[platform].size },
            ]}
          >
            <Icon
              name="more-horizontal"
              size={iconSize.prominent}
              color={colors.textSecondary}
            />
          </Press>
        ) : null}
      </SwipeToRead>
      {menu ? (
        <OptionSheet
          title={creditedWords(text.title, text.by)}
          options={readActions}
          onPick={() => {
            setMenu(false);
            markRead();
          }}
          onClose={() => setMenu(false)}
        />
      ) : null}
      {upgrades || grouped ? (
        <>
          <Press
            ref={
              focus?.order === null && !focus.retry ? destination : undefined
            }
            label={label}
            state={{ expanded }}
            onPress={
              upgrades
                ? () => upgrades.store.toggle(row)
                : () => setExpanded((open) => !open)
            }
            style={[styles.toggle, target]}
          >
            {lane(null)}
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textPrimary}
              style={styles.fill}
            >
              {!upgrades && expanded ? updatesHeading(row) : label}
            </HumText>
            <View style={expanded ? styles.flipped : undefined}>
              <Icon
                name="chevron-down"
                size={iconSize.compact}
                color={colors.textSecondary}
              />
            </View>
          </Press>
          {upgrades && expanded && list ? (
            <>
              {list.orders.map((order) => {
                const name = [order.code || inboxCopy.noCode, order.title].join(
                  ", ",
                );
                return (
                  <Press
                    key={order.id}
                    ref={focus?.order === order.id ? destination : undefined}
                    onFocusChange={(on) => upgrades.store.focus(order.id, on)}
                    label={creditedWords(name, order.title_by)}
                    onPress={() => onOrder(order)}
                    style={[styles.toggle, target, styles.order]}
                    pressedStyle={{ backgroundColor: colors.surfaceElevated }}
                  >
                    {lane(order.id)}
                    <View style={styles.fill}>
                      <HumText type="body" color={colors.textPrimary}>
                        {name}
                      </HumText>
                      <WordsBy by={order.title_by} />
                    </View>
                  </Press>
                );
              })}
              {list.state === "loading" || list.state === "failed" ? (
                <HumText
                  type="body"
                  color={colors.textSecondary}
                  style={styles.entry}
                >
                  {list.state === "loading" ? copy.loading : copy.errorTitle}
                </HumText>
              ) : null}
              {list.state === "failed" ||
              (list.state === "ready" && list.next !== null) ? (
                <TextButton
                  ref={focus?.retry ? destination : undefined}
                  label={
                    list.state === "failed" ? copy.tryAgain : copy.moreOrders
                  }
                  onPress={upgrades.store.more}
                />
              ) : null}
            </>
          ) : !upgrades && expanded ? (
            row.items.map((entry, i) => {
              const e = entryText(entry, now, timeZone);
              return (
                <View key={i} style={styles.entry}>
                  <View style={styles.lane}>
                    <Icon
                      name={e.icon}
                      size={iconSize.compact}
                      color={colors.textSecondary}
                    />
                  </View>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                    style={styles.fill}
                  >
                    {e.what}
                  </HumText>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    tabular
                    color={colors.textSecondary}
                  >
                    {e.when}
                  </HumText>
                </View>
              );
            })
          ) : null}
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
  const { colors, reduceMotion } = useShell();
  const { width: screen } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const shown = useSharedValue(1);
  const reveal = useSharedValue(reduceMotion ? 0 : 1);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  const locked = useSharedValue(false);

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
      {/* The row covers its reveal with the card it sits in. */}
      <GestureDetector gesture={pan}>
        <Reanimated.View
          style={[styles.swipeRow, { backgroundColor: colors.surface }, row]}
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
  back,
  code,
  onBack,
}: {
  back?: string | undefined;
  code: string;
  onBack: () => void;
}) {
  return (
    <EmptyState
      title={copy.fetchingTitle(code)}
      body={copy.fetchingBody}
      action={{
        label: back ? bar.backTo(back) : copy.backToInbox,
        onPress: onBack,
      }}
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
  feed: { gap: spacing.sm, marginTop: spacing.lg },
  feedHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  feedHeadStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 0,
  },
  feedRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  lane: { width: rowMark, alignItems: "center" },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  tag: { flexDirection: "row", flexShrink: 0 },
  noEnd: { paddingRight: 0 },
  rowMenu: {
    marginRight: spacing.unit,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeRow: { flexDirection: "row", alignItems: "flex-start" },
  reveal: {
    alignItems: "flex-end",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  order: { paddingVertical: spacing.sm },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
  },
  flipped: { transform: [{ rotate: "180deg" }] },
  entry: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.sm,
  },
});
