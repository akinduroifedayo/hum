import { currentRole, currentSite, type Session } from "@hum/session";
import {
  disabledOpacity,
  type HumColors,
  humTheme,
  type NativePlatform,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import { type ReactNode, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  comingLater,
  emptyAssets,
  emptyInbox,
  header,
  syncError,
  toast,
} from "./copy.ts";
import { Icon, type IconName } from "./icons";
import {
  chip,
  fabSize,
  headerGap,
  headerLayout,
  messageLayout,
  messagePad,
  pill,
  screenMargin,
  tabLabelMaxScale,
  touchTarget,
} from "./layout.ts";
import { SiteSheet } from "./SiteSheet";
import { shortName } from "./session.ts";
import { type ShellStatus, syncPill, type Tone } from "./sync.ts";
import {
  addButton,
  defaultTab,
  hasAddButton,
  type TabId,
  tabById,
  tabs,
} from "./tabs.ts";
import { HumText, inverse, Press, ShellProvider, useShell } from "./ui";

const tabIcons: Record<TabId, IconName> = {
  today: "today",
  assets: "assets",
  parts: "parts",
  inbox: "inbox",
};

const messageDuration = 4000;

function toneColors(colors: HumColors, tone: Tone) {
  switch (tone) {
    case "amber":
      return { dot: colors.amber, text: colors.amberText, bg: colors.amberBg };
    case "focus":
      return { dot: colors.focus, text: colors.focus, bg: colors.focusBg };
    case "clear":
      return { dot: colors.clear, text: colors.clearText, bg: colors.clearBg };
    case "redline":
      return {
        dot: colors.redline,
        text: colors.redlineText,
        bg: colors.redlineBg,
      };
  }
}

function SyncPill({ status }: { status: ShellStatus }) {
  const { colors, platform, fontScale } = useShell();
  const p = syncPill(status.sync);
  const c = toneColors(colors, p.tone);
  const borderRadius = platform === "ios" ? radius.pill : radius.md;
  return (
    <View
      accessible
      accessibilityLabel={p.spokenLabel}
      style={[
        styles.pill,
        { backgroundColor: c.bg, borderRadius, gap: pill.gap * fontScale },
      ]}
    >
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.pillBorder,
          { borderColor: c.dot, borderRadius },
        ]}
      />
      <View style={[styles.pillDot, { backgroundColor: c.dot }]} />
      <HumText type="meta" mono color={c.text} style={styles.shrink}>
        {p.label}
      </HumText>
    </View>
  );
}

function Header({
  session,
  status,
  title,
  onOpenSheet,
  onMessage,
}: {
  session: Session;
  status: ShellStatus;
  title: string;
  onOpenSheet: () => void;
  onMessage: (message: string) => void;
}) {
  const { colors, scheme, platform, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const site = currentSite(session);
  const layout = headerLayout({
    platform,
    fontScale,
    windowWidth: width,
    siteCode: site.code,
    pillLabel: syncPill(status.sync).label,
  });
  const target = touchTarget[platform];
  const dark = scheme === "dark";
  const subtitle = `${site.name} · ${shortName(session.person.name)}`;
  return (
    <View style={styles.header}>
      <View style={styles.topRow}>
        <Press
          label={header.siteChip(site.name)}
          onPress={onOpenSheet}
          hitSlop={(target.size - chip.height) / 2}
          style={[
            styles.chip,
            {
              backgroundColor: dark ? colors.canvas : colors.surface,
              borderColor: dark ? colors.hairlineStrong : colors.hairline,
            },
          ]}
        >
          <View
            style={[styles.avatar, { backgroundColor: colors.ctaPrimaryBg }]}
          >
            <HumText type="meta" color={colors.ctaPrimaryFg} maxScale={1}>
              {session.person.initials}
            </HumText>
          </View>
          <HumText
            type="telemetry"
            color={colors.textPrimary}
            style={styles.chipCode}
          >
            {site.code}
          </HumText>
          <Icon
            name="chevron-down"
            size={chip.chevron[platform]}
            color={colors.textSecondary}
          />
        </Press>
        <View style={styles.topRowEnd}>
          {layout.pill === "top-row" ? <SyncPill status={status} /> : null}
          <Press
            label={header.scan}
            onPress={() => onMessage(comingLater.scan)}
            style={[
              styles.scan,
              { width: target.size, height: target.size },
              platform === "ios" && {
                backgroundColor: colors.surface,
                borderColor: dark ? colors.hairlineStrong : colors.hairline,
                borderWidth: StyleSheet.hairlineWidth,
                boxShadow: dark ? undefined : shadows.light.sheet,
              },
            ]}
          >
            <Icon name="scan" color={colors.textPrimary} />
          </Press>
        </View>
      </View>
      <HumText
        type="large-title"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      {layout.pill === "own-row" ? (
        <View style={styles.ownRow}>
          <SyncPill status={status} />
        </View>
      ) : null}
      <View style={styles.subtitleRow}>
        <HumText type="body" color={colors.textSecondary}>
          {subtitle}
        </HumText>
        {status.connection === "offline" ? (
          <View accessible style={styles.offline}>
            <Icon name="no-connection" size={18} color={colors.textMuted} />
            <HumText type="body" color={colors.textSecondary}>
              {header.noConnection}
            </HumText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  action: { label: string; onPress: () => void } | null;
}) {
  const { colors, scheme, platform } = useShell();
  const dark = scheme === "dark";
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.empty,
        {
          backgroundColor: colors.surface,
          borderColor: dark || !ios ? colors.hairline : "transparent",
          boxShadow: dark ? undefined : shadows.light.sheet,
        },
      ]}
    >
      <View
        style={[
          styles.emptyTile,
          {
            backgroundColor: dark
              ? colors.surfaceElevated
              : colors.surfaceSubtle,
            borderColor: ios ? colors.hairline : "transparent",
            borderRadius: ios ? radius.sheet : 16,
          },
        ]}
      >
        <Icon
          name={icon}
          size={30}
          color={colors.textPrimary}
          mutedColor={colors.textMuted}
        />
      </View>
      <HumText
        type={ios ? "title-section" : "title-page"}
        color={colors.textPrimary}
        accessibilityRole="header"
        style={styles.center}
      >
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.center}>
        {body}
      </HumText>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[
            styles.tonal,
            {
              minHeight: touchTarget[platform].size,
              borderRadius: ios ? radius.lg : radius.pill,
              backgroundColor: dark
                ? colors.surfaceElevated
                : colors.surfaceSubtle,
            },
          ]}
        >
          <HumText
            type="body"
            color={colors.textPrimary}
            style={styles.tonalText}
          >
            {action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

function TabBody({
  tab,
  session,
  onMessage,
}: {
  tab: TabId;
  session: Session;
  onMessage: (message: string) => void;
}) {
  if (tab === "inbox") {
    return (
      <EmptyState
        icon="inbox"
        title={emptyInbox.title}
        body={emptyInbox.body}
        action={null}
      />
    );
  }
  const site = currentSite(session).name;
  const canAdd = addButton("assets", currentRole(session)) !== null;
  return (
    <EmptyState
      icon="assets-tile"
      title={emptyAssets.title}
      body={canAdd ? emptyAssets.canAdd(site) : emptyAssets.readOnly(site)}
      action={
        canAdd
          ? {
              label: emptyAssets.addLocation,
              onPress: () => onMessage(comingLater.addLocation),
            }
          : null
      }
    />
  );
}

function TabItems({
  active,
  onSelect,
  onMessage,
}: {
  active: TabId;
  onSelect: (tab: TabId) => void;
  onMessage: (message: string) => void;
}) {
  const { colors, scheme, platform } = useShell();
  const ios = platform === "ios";
  const dark = scheme === "dark";
  const indicator = ios
    ? dark
      ? colors.surfaceElevated
      : colors.surfaceSubtle
    : dark
      ? colors.hairlineStrong
      : colors.hairline;
  return (
    <View accessibilityRole="tablist" style={styles.tabItems}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        const color = selected ? colors.textPrimary : colors.textSecondary;
        return (
          <Press
            key={tab.id}
            role="tab"
            label={tab.label}
            hint={tab.built ? undefined : tab.message}
            state={{ selected }}
            largeContentTitle={ios ? tab.label : undefined}
            onPress={() =>
              tab.built ? onSelect(tab.id) : onMessage(tab.message)
            }
            style={[
              ios ? styles.iosTab : styles.androidTab,
              { minHeight: touchTarget[platform].size },
              ios && selected && { backgroundColor: indicator },
              !tab.built && { opacity: disabledOpacity },
            ]}
          >
            <View
              style={[
                !ios && styles.androidIndicator,
                !ios && selected && { backgroundColor: indicator },
              ]}
            >
              <Icon name={tabIcons[tab.id]} color={color} />
            </View>
            <HumText
              type="meta"
              color={color}
              maxScale={tabLabelMaxScale[platform]}
              style={[styles.center, selected && styles.selectedLabel]}
            >
              {tab.label}
            </HumText>
          </Press>
        );
      })}
    </View>
  );
}

function Fab({
  message,
  onMessage,
}: {
  message: string;
  onMessage: (m: string) => void;
}) {
  const { colors, scheme, platform } = useShell();
  const fill = inverse(colors, scheme);
  const dark = scheme === "dark";
  return (
    <Press
      label={header.add}
      onPress={() => onMessage(message)}
      style={[
        styles.fab,
        {
          backgroundColor: fill.bg,
          borderRadius: platform === "ios" ? radius.pill : 16,
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon name="plus" size={28} strokeWidth={2} color={fill.fg} />
    </Press>
  );
}

type Message =
  | { kind: "later"; text: string }
  | { kind: "sync-error"; queued: number };

function MessageCard({
  message,
  onAction,
}: {
  message: Message;
  onAction: () => void;
}) {
  const { colors, scheme, platform, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const ios = platform === "ios";
  const dark = scheme === "dark";
  const snack = dark ? humTheme.light : humTheme.dark;
  const look = ios
    ? {
        bg: colors.surface,
        text: colors.textPrimary,
        body: colors.textSecondary,
        action: colors.focus,
      }
    : {
        bg: dark ? snack.surfaceSubtle : snack.surfaceElevated,
        text: snack.textPrimary,
        body: snack.textSecondary,
        action: snack.focus,
      };
  const action = message.kind === "later" ? toast.ok : syncError.action;
  const target = touchTarget[platform].size;
  const bodyRole = ios ? "body" : "meta";
  const layout = messageLayout({
    platform,
    fontScale,
    windowWidth: width,
    text:
      message.kind === "later" ? message.text : syncError.body(message.queued),
    textRole: message.kind === "later" ? "body" : bodyRole,
    action,
  });
  const stacked = layout.action === "own-row";
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.message,
        stacked && styles.messageStacked,
        {
          backgroundColor: look.bg,
          borderRadius: ios ? radius.sheet : radius.md,
          borderColor: ios && dark ? colors.hairlineStrong : "transparent",
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <View style={[styles.messageText, !stacked && styles.fill]}>
        {message.kind === "later" ? (
          <HumText type="body" color={look.text}>
            {message.text}
          </HumText>
        ) : (
          <>
            <HumText type="body" color={look.text} style={styles.selectedLabel}>
              {syncError.title}
            </HumText>
            <HumText
              type={bodyRole}
              color={look.body}
              style={!ios && styles.regular}
            >
              {syncError.body(message.queued)}
            </HumText>
          </>
        )}
      </View>
      <Press
        label={action}
        onPress={onAction}
        style={[
          styles.messageAction,
          stacked && styles.messageActionStacked,
          { minWidth: target, minHeight: target },
        ]}
      >
        <HumText type="body" color={look.action} style={styles.selectedLabel}>
          {action}
        </HumText>
      </Press>
    </View>
  );
}

export interface PhoneShellProps {
  platform: NativePlatform;
  session: Session;
  status: ShellStatus;
  /** A message shown once when the shell opens, such as first run's done toast. */
  openingMessage?: string;
  /** Opens a site; false keeps the current one and the sheet open (the caller says why). */
  onSiteChange: (siteCode: string) => boolean;
  /** Manage › Sites. */
  onOpenSites: () => void;
  onSignOut: () => void;
  sheetFooter?: ReactNode;
}

export function PhoneShell(props: PhoneShellProps) {
  return (
    <ShellProvider platform={props.platform}>
      <Frame {...props} />
    </ShellProvider>
  );
}

function Frame({
  session: initial,
  status,
  openingMessage,
  onSiteChange,
  onOpenSites,
  onSignOut,
  sheetFooter,
}: PhoneShellProps) {
  const { colors, scheme, platform } = useShell();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<TabId>(defaultTab);
  const [siteCode, setSiteCode] = useState(initial.currentSiteCode);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [later, setLater] = useState<{ text: string } | null>(
    openingMessage ? { text: openingMessage } : null,
  );
  const [dismissedError, setDismissedError] =
    useState<ShellStatus["syncError"]>(null);
  const [barHeight, setBarHeight] = useState(0);

  const session = { ...initial, currentSiteCode: siteCode };
  const add = addButton(tab, currentRole(session));
  const centreBar = !hasAddButton(currentRole(session));
  const ios = platform === "ios";
  const dark = scheme === "dark";

  useEffect(() => {
    if (!later) return;
    AccessibilityInfo.announceForAccessibility(later.text);
    const timer = setTimeout(() => setLater(null), messageDuration);
    return () => clearTimeout(timer);
  }, [later]);

  const showMessage = (text: string) => {
    setSheetOpen(false);
    setLater({ text });
  };
  const selectTab = (id: TabId) => {
    setTab(id);
    setLater(null);
  };

  const error =
    status.syncError && status.syncError !== dismissedError
      ? status.syncError
      : null;

  const bottomInset = ios
    ? Math.max(insets.bottom - spacing.sm, spacing.lg)
    : insets.bottom;
  const fabBottom = ios ? bottomInset : barHeight + spacing.lg;
  const messagesBottom = ios
    ? barHeight + bottomInset + spacing.md
    : fabBottom + (add ? fabSize + spacing.lg : 0);

  return (
    <View
      style={[
        styles.fill,
        {
          backgroundColor: ios || dark ? colors.canvas : colors.surfaceElevated,
        },
      ]}
    >
      <View style={{ paddingTop: insets.top + spacing.sm }}>
        <Header
          session={session}
          status={status}
          title={tabById(tab).label}
          onOpenSheet={() => setSheetOpen(true)}
          onMessage={showMessage}
        />
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: messagesBottom + spacing["3xl"] },
        ]}
      >
        <TabBody tab={tab} session={session} onMessage={showMessage} />
      </ScrollView>

      <View style={[styles.messages, { bottom: messagesBottom }]}>
        {error ? (
          <MessageCard
            message={{ kind: "sync-error", queued: error.queued }}
            onAction={() => setDismissedError(error)}
          />
        ) : null}
        {later ? (
          <MessageCard
            message={{ kind: "later", text: later.text }}
            onAction={() => setLater(null)}
          />
        ) : null}
      </View>

      {ios ? (
        <View
          style={[styles.iosBottom, { bottom: bottomInset }]}
          onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
        >
          <View
            style={[
              styles.iosBar,
              centreBar && styles.iosBarCentred,
              {
                backgroundColor: colors.surface,
                borderColor: dark ? colors.hairlineStrong : colors.hairline,
                boxShadow: dark ? undefined : shadows.light.float,
              },
            ]}
          >
            <TabItems
              active={tab}
              onSelect={selectTab}
              onMessage={showMessage}
            />
          </View>
          {centreBar ? null : (
            <View style={styles.fabSlot}>
              {add ? (
                <Fab message={add.message} onMessage={showMessage} />
              ) : null}
            </View>
          )}
        </View>
      ) : (
        <>
          {add ? (
            <View style={[styles.androidFab, { bottom: fabBottom }]}>
              <Fab message={add.message} onMessage={showMessage} />
            </View>
          ) : null}
          <View
            style={[
              styles.androidBar,
              {
                paddingBottom: insets.bottom + spacing.md,
                backgroundColor: dark ? colors.surface : colors.surfaceSubtle,
              },
            ]}
            onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
          >
            <TabItems
              active={tab}
              onSelect={selectTab}
              onMessage={showMessage}
            />
          </View>
        </>
      )}

      <SiteSheet
        visible={sheetOpen}
        session={session}
        onClose={() => setSheetOpen(false)}
        onSelectSite={(code) => {
          if (!onSiteChange(code)) return;
          setSiteCode(code);
          setSheetOpen(false);
        }}
        onOpenSites={() => {
          setSheetOpen(false);
          onOpenSites();
        }}
        onMessage={showMessage}
        onSignOut={onSignOut}
        footer={sheetFooter}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  header: { paddingHorizontal: screenMargin, gap: spacing.unit },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: headerGap,
    marginBottom: spacing.md,
  },
  topRowEnd: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: headerGap,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: chip.gap,
    minHeight: chip.height,
    paddingLeft: chip.padStart,
    paddingRight: chip.padEnd,
    paddingVertical: spacing.unit,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  avatar: {
    width: chip.avatar,
    height: chip.avatar,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCode: { fontWeight: "600" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    minHeight: pill.height,
    paddingHorizontal: pill.padX,
    paddingVertical: spacing.unit,
  },
  pillBorder: { borderWidth: 1, opacity: 0.35 },
  pillDot: { width: pill.dot, height: pill.dot, borderRadius: radius.pill },
  scan: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  ownRow: { flexDirection: "row", marginVertical: spacing.sm },
  subtitleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
    rowGap: spacing.unit,
  },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit + 2,
  },
  body: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  empty: {
    alignItems: "center",
    gap: spacing.md,
    padding: spacing["2xl"],
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyTile: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    marginBottom: spacing.sm,
  },
  tonal: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
  tonalText: { fontWeight: "600", textAlign: "center" },
  tabItems: { flex: 1, flexDirection: "row" },
  iosTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: spacing.sm - 2,
    borderRadius: radius.pill,
  },
  androidTab: {
    flex: 1,
    alignItems: "center",
    gap: spacing.unit,
    paddingVertical: spacing.unit,
  },
  androidIndicator: {
    width: 64,
    height: 32,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedLabel: { fontWeight: "600" },
  regular: { fontWeight: "400" },
  iosBottom: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  iosBar: {
    flex: 1,
    padding: spacing.unit,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  iosBarCentred: { marginHorizontal: (fabSize + spacing.md) / 2 },
  fabSlot: { width: fabSize, height: fabSize },
  fab: {
    width: fabSize,
    height: fabSize,
    alignItems: "center",
    justifyContent: "center",
  },
  androidFab: { position: "absolute", right: screenMargin },
  androidBar: { paddingTop: spacing.md, paddingHorizontal: spacing.sm },
  messages: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    gap: spacing.sm,
  },
  message: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: messagePad.start,
    paddingRight: messagePad.end,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  messageStacked: { flexDirection: "column", alignItems: "stretch" },
  messageText: { gap: 2, paddingVertical: spacing.sm },
  messageAction: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: messagePad.action,
  },
  messageActionStacked: { alignSelf: "flex-end" },
});
