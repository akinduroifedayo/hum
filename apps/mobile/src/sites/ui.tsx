import { spokenText } from "@hum/session";
import {
  disabledOpacity,
  humTheme,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import { useState } from "react";
import {
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { TextButton } from "../auth/ui";
import { useSafeWidth, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import {
  androidTopBar,
  backBar,
  barText,
  chevronOnly,
  frostedBack,
  largeTextScale,
  screenBarPillLayout,
  syncPillChrome,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill, BarText } from "../shell/parts";
import { syncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { type BackStep, backBarFit, backFace } from "./back-step.ts";
import { bar, noConnection } from "./copy.ts";

export function BarButton({
  label,
  icon,
  strong = false,
  disabled = false,
  align = "start",
  onPress,
}: {
  label: string;
  icon?: IconName;
  strong?: boolean;
  disabled?: boolean;
  align?: "start" | "end";
  onPress: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const back = icon === "chevron-left" && chevronOnly(platform, fontScale);
  return (
    <Press
      label={back ? bar.backTo(label) : label}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.barButton,
        align === "end" ? styles.toEnd : styles.toStart,
        {
          minHeight: touchTarget[platform].size,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={colors.textPrimary} /> : null}
      {back ? null : (
        <HumText
          type="body-large"
          color={colors.textPrimary}
          maxScale={barText.maxScale[platform]}
          style={strong && styles.strong}
        >
          {label}
        </HumText>
      )}
    </Press>
  );
}

/**
 * A pushed screen's way back (WO-1039, #672, #673). iOS: the frosted pill,
 * chevron and the parent's name in ink on the fill of the round More. Short
 * of room it steps to `Back`, then the chevron alone (`step`, from
 * `useBackStep`); from AX1 it is always the chevron alone. Every step is read
 * as Back to the parent, and a long press shows the parent's name. Android:
 * the Material 3 top app bar's back arrow.
 */
export function BackControl({
  label,
  step = "parent",
  disabled = false,
  onPress,
}: {
  /** The parent screen's name. */
  label: string;
  step?: BackStep;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, fontScale, scheme } = useShell();
  if (platform !== "ios")
    return (
      <BarIcon
        label={bar.backTo(label)}
        icon="arrow-left"
        disabled={disabled}
        onPress={onPress}
      />
    );
  const face = backFace(
    chevronOnly(platform, fontScale) ? "chevron" : step,
    label,
  );
  return (
    <Press
      label={face.spoken}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      hitSlop={(frostedBack.hit - frostedBack.height) / 2}
      largeContentTitle={label}
      style={[
        face.shown === null ? styles.round : styles.frosted,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surface,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      <Icon
        name="chevron-left"
        size={frostedBack.chevron}
        color={colors.textPrimary}
      />
      {face.shown === null ? null : (
        // A bar item at its 1× cap, never clamped: it steps down instead.
        <HumText
          type="body-large"
          color={colors.textPrimary}
          maxScale={barText.maxScale.ios}
          style={styles.backLabel}
        >
          {face.shown}
        </HumText>
      )}
    </Press>
  );
}

/**
 * The iOS back pill's step and the sync pill's fit for one bar (#717), from
 * what the bar measures (`backBarFit`): put `onBar` on the bar row (whose
 * horizontal padding is `inset`), `onTrailing` on a view around the control
 * after the sync pill (More, an action; `trailing` says whether there is
 * one), and `measure` anywhere in the row; hand `step` to `BackControl` and
 * `pill` to `BarPill`. The bar must be laid out as back, title (or a fill),
 * then an end slot of the sync pill and the trailing control. `title` is the
 * title as the bar shows it, or null; `lead` and `endMin` are the leading and
 * end slots' minimum widths.
 *
 * No step is chosen from a guess. Every word the fit reads (the parent's
 * name, `Back`, the title, the pill with and without its suffix) is measured
 * in hidden text, keyed by the words and the text size, so a new parent or a
 * translated pill measures afresh. Until all of them are measured for the
 * current words, the bar draws its always-safe form: the chevron alone and
 * the pill's state word. VoiceOver says Back to the parent on every frame.
 * `pill` is null on Android, whose bars keep their own fit.
 */
export function useBackStep({
  parent,
  title,
  inset,
  sync,
  trailing,
  lead = 0,
  endMin = 0,
}: {
  parent: string | undefined;
  title: string | null;
  inset: number;
  /** The sync pill's words, with and without the suffix; null for none. */
  sync: { label: string; word: string } | null;
  trailing: boolean;
  lead?: number;
  endMin?: number;
}) {
  const { colors, platform, fontScale } = useShell();
  const [seen, setSeen] = useState<Readonly<Record<string, number>>>({});
  if (platform !== "ios" || parent === undefined)
    return {
      step: "parent" as BackStep,
      pill: null,
      onBar: undefined,
      onTrailing: undefined,
      measure: null,
    };
  const on =
    (key: string, less = 0) =>
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width - less;
      setSeen((old) => (old[key] === width ? old : { ...old, [key]: width }));
    };
  // Words are keyed by what they say and the size they're drawn at.
  const words = (slot: string, said: string) =>
    `${slot}\u0000${fontScale}\u0000${said}`;
  const keys = {
    parent: words("parent", parent),
    back: words("back", bar.back),
    title: title === null ? null : words("title", title),
    full: sync ? words("pill", sync.label) : null,
    word: sync ? words("pill", sync.word) : null,
  };
  const width = (key: string | null) =>
    key === null ? 0 : (seen[key] ?? Number.NaN);
  const chrome = syncPillChrome(platform, fontScale);
  const measured = {
    bar: seen.bar ?? Number.NaN,
    trailing: trailing ? (seen.trailing ?? Number.NaN) : 0,
    parent: width(keys.parent),
    back: width(keys.back),
    title: width(keys.title),
    full: sync ? chrome + width(keys.full) : 0,
    word: sync ? chrome + width(keys.word) : 0,
  };
  const fit = Object.values(measured).some(Number.isNaN)
    ? { step: "chevron" as const, pill: "word" as const }
    : backBarFit({
        bar: measured.bar,
        title: measured.title,
        parent: measured.parent,
        back: measured.back,
        pill: { full: measured.full, word: measured.word },
        trailing: measured.trailing,
        endMin,
        lead,
        alone: chevronOnly(platform, fontScale),
      });
  // The words at their natural width, unseen and unread. Each is keyed by
  // its words, so a change mounts it afresh and it reports its width.
  const label = (key: string, said: string) => (
    <HumText
      key={key}
      type="body-large"
      color={colors.textPrimary}
      maxScale={barText.maxScale.ios}
      onLayout={on(key)}
    >
      {said}
    </HumText>
  );
  const pillWords = (key: string | null, said: string | undefined) =>
    key === null || said === undefined ? null : (
      <View key={key} onLayout={on(key)}>
        {/* i18n-ignore: "pill" names a bar label style, not words */}
        <BarText label="pill" color={colors.textPrimary}>
          {said}
        </BarText>
      </View>
    );
  const measure = (
    <View
      style={styles.measure}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {label(keys.parent, parent)}
      {label(keys.back, bar.back)}
      {keys.title === null || title === null ? null : (
        <HumText
          key={keys.title}
          type="title-section"
          color={colors.textPrimary}
          maxScale={1}
          onLayout={on(keys.title)}
        >
          {title}
        </HumText>
      )}
      {pillWords(keys.full, sync?.label)}
      {keys.word === keys.full ? null : pillWords(keys.word, sync?.word)}
    </View>
  );
  return {
    step: fit.step,
    pill: fit.pill,
    onBar: on("bar", inset),
    onTrailing: on("trailing"),
    measure,
  };
}

/**
 * A pushed screen's More (WO-1039): the frosted round control on iOS, 40pt
 * with a 48pt hit area; the overflow icon on Android.
 */
export function MoreControl({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  if (platform !== "ios")
    return <BarIcon label={label} icon="more-vertical" onPress={onPress} />;
  return (
    <Press
      label={label}
      onPress={onPress}
      hitSlop={(frostedBack.hit - frostedBack.height) / 2}
      style={[
        styles.round,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surface,
        },
      ]}
    >
      <Icon
        name="more-horizontal"
        size={frostedBack.chevron}
        color={colors.textPrimary}
      />
    </Press>
  );
}

/**
 * A sheet's way out (Core Primitives › Phone sheet headers, #655): the
 * `Cancel` label on iOS, the leading `×` of an Android full-screen dialog.
 */
export function SheetDismiss({
  cancel,
  close,
  disabled = false,
  onPress,
}: {
  cancel: string;
  close: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { platform } = useShell();
  return platform === "ios" ? (
    <BarButton label={cancel} disabled={disabled} onPress={onPress} />
  ) : (
    <BarIcon label={close} icon="close" disabled={disabled} onPress={onPress} />
  );
}

export function BarIcon({
  label,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={label}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[styles.barIcon, disabled && { opacity: disabledOpacity }]}
    >
      <Icon name={icon} color={colors.textPrimary} />
    </Press>
  );
}

/**
 * The bar of a screen or a sheet. A `screen` (anything full screen) always
 * shows the sync pill beside its end action; a `sheet` never does.
 */
export function ScreenBar(props: ScreenBarProps) {
  return props.kind === "screen" ? (
    <PillBar {...props} />
  ) : (
    <Bar {...props} layout={null} />
  );
}

type ScreenBarProps = {
  kind: "screen" | "sheet";
  title: string | null;
  placeholder?: string;
  trailing?: React.ReactNode;
  action?: Parameters<typeof BarButton>[0];
} & (
  | { leading: React.ReactNode; back?: never; dismiss?: never }
  | {
      /** Back to `label`: the frosted pill on iOS, the arrow on Android. */
      back: { label: string; disabled?: boolean; onPress: () => void };
      leading?: never;
      dismiss?: never;
    }
  | {
      /** A sheet's way out: `Cancel` on iOS, `×` on Android. */
      dismiss: Parameters<typeof SheetDismiss>[0];
      leading?: never;
      back?: never;
    }
);

function PillBar(props: ScreenBarProps) {
  const { platform, fontScale } = useShell();
  const status = useShellStatus();
  const safeWidth = useSafeWidth();
  const pill = syncPill(status.sync);
  const layout = screenBarPillLayout({
    platform,
    fontScale,
    windowWidth: safeWidth,
    action: props.action?.label ?? "",
    trailing: props.trailing !== undefined,
    pillLabel: pill.label,
    pillWord: pill.word,
    back: props.back?.label,
    title: props.title,
  });
  return <Bar {...props} layout={layout} />;
}

function Bar({
  kind,
  title,
  placeholder,
  leading,
  back,
  dismiss,
  trailing,
  action,
  layout,
}: ScreenBarProps & {
  layout: ReturnType<typeof screenBarPillLayout> | null;
}) {
  const { colors, platform } = useShell();
  const status = useShellStatus();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const shown = title && (!layout || layout.title) ? title : null;
  // The sync pill's suffix gives way first, then the back pill steps down,
  // and the title last (#717).
  const fit = useBackStep({
    parent: back?.label,
    title: shown,
    inset: spacing.lg * 2, // styles.iosBar's padding
    sync: layout ? syncPill(status.sync) : null,
    trailing: Boolean(action ?? trailing),
    lead: backBar.lead.minWidth,
    endMin: backBar.side.minWidth,
  });
  const start = back ? (
    <BackControl {...back} step={fit.step} />
  ) : dismiss ? (
    <SheetDismiss {...dismiss} />
  ) : (
    leading
  );
  // A sheet's title is `title-section` on both platforms (#655); a screen's
  // Android title is the top app bar's.
  const sheet = kind === "sheet";
  const end = action ? (
    <View style={[styles.actionSlot, layout && { minWidth: layout.action }]}>
      <BarButton {...action} />
    </View>
  ) : (
    trailing
  );
  return (
    <View
      style={[
        ios ? styles.iosBar : styles.androidBar,
        { paddingTop: topInset + (ios ? 0 : spacing.sm) },
      ]}
      onLayout={fit.onBar}
    >
      <View style={ios ? styles.iosLead : null}>{start}</View>
      {shown ? (
        <HumText
          type={ios || sheet ? "title-section" : "title-page"}
          color={placeholder ? colors.textMuted : colors.textPrimary}
          accessibilityRole="header"
          accessibilityLabel={spokenText(placeholder)}
          lines={{ normal: 1, large: 1 }}
          maxScale={ios ? 1 : undefined}
          style={[
            styles.titleFill,
            ios
              ? styles.centre
              : sheet
                ? styles.sheetTitle
                : styles.androidTitle,
          ]}
        >
          {shown}
        </HumText>
      ) : (
        <View style={styles.titleFill} />
      )}
      <View
        style={[
          ios ? [styles.iosSide, styles.end] : styles.androidEnd,
          layout && styles.inlineStatus,
        ]}
      >
        {layout ? <BarPill fit={fit.pill ?? layout.pill} /> : null}
        {fit.onTrailing && end ? (
          <View onLayout={fit.onTrailing}>{end}</View>
        ) : (
          end
        )}
      </View>
      {fit.measure}
    </View>
  );
}

/**
 * The header of a sheet whose primary is pinned at the bottom (Core
 * Primitives › Phone sheet headers, #631, #655): the `title-section` title
 * leading and `Cancel` trailing. At large text `Cancel` sits on its own line
 * above the title, still trailing, so it stays on screen (#502); the title
 * still comes first to the screen reader. A `fullScreen` sheet on Android is
 * a full-screen dialog: its leading `×`, then the title.
 */
export function SheetHeader({
  title,
  cancel,
  close = cancel,
  fullScreen = false,
  style,
  onClose,
}: {
  title: string;
  cancel: string;
  /** The Android `×`'s spoken label. */
  close?: string;
  fullScreen?: boolean;
  style?: StyleProp<ViewStyle>;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const android = fullScreen && platform !== "ios";
  const large = !android && fontScale >= largeTextScale;
  // One row centres the title on its control. Stacked, the title takes the
  // full width under Cancel; stretching it in a row would draw it at the top.
  const heading = (
    <HumText
      type="title-section"
      accessibilityRole="header"
      color={colors.textPrimary}
      style={[styles.sheetHeaderTitle, large && styles.sheetHeaderTitleStacked]}
    >
      {title}
    </HumText>
  );
  if (android)
    return (
      <View style={[styles.sheetHeader, style, styles.sheetHeaderAndroid]}>
        <SheetDismiss cancel={cancel} close={close} onPress={onClose} />
        {heading}
      </View>
    );
  return (
    <View
      style={[styles.sheetHeader, large && styles.sheetHeaderStacked, style]}
    >
      {heading}
      <TextButton
        label={cancel}
        onPress={onClose}
        align={large ? "end" : "center"}
      />
    </View>
  );
}

/**
 * A neutral note: full width under the bar, or `inset` as a rounded card in an
 * iOS list, under its large title. `action` is a text button at its end.
 * `stacked` puts the lead on its own line above the body.
 */
export function Banner({
  icon,
  lead,
  body,
  inset = false,
  stacked = false,
  action,
}: {
  icon: IconName;
  lead: string;
  body: string;
  inset?: boolean;
  stacked?: boolean;
  action?: { label: string; onPress: () => void };
}) {
  const { colors, scheme, platform } = useShell();
  const leadText = `${lead} `;
  const text = stacked ? (
    <View style={styles.fill}>
      <HumText type="body" color={colors.textPrimary} style={styles.strong}>
        {lead}
      </HumText>
      {body ? (
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      ) : null}
    </View>
  ) : (
    <HumText type="body" color={colors.textSecondary} style={styles.fill}>
      <HumText type="body" color={colors.textPrimary} style={styles.strong}>
        {leadText}
      </HumText>
      {body}
    </HumText>
  );
  return (
    <View
      style={[
        styles.banner,
        inset ? styles.insetBanner : styles.fullBanner,
        {
          backgroundColor:
            scheme === "dark" ? colors.surface : colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View
        accessible
        accessibilityLiveRegion="polite"
        style={[styles.row, styles.fill, stacked && styles.top]}
      >
        <Icon name={icon} size={18} color={colors.textSecondary} />
        {text}
      </View>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[
            styles.bannerAction,
            { minHeight: touchTarget[platform].size },
          ]}
        >
          <HumText type="body" color={colors.textPrimary} style={styles.strong}>
            {action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

/** No connection, then what waits for one: the sites line unless `body` says otherwise. */
export function NoConnectionBanner({
  inset = false,
  body = noConnection.body,
  action,
}: {
  inset?: boolean;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <Banner
      icon="no-connection"
      lead={noConnection.title}
      body={body}
      inset={inset}
      action={action}
    />
  );
}

/**
 * An Android Snackbar that stays until its action or the state behind it
 * ends. With no action it only tells, and its owner takes it away.
 */
export function Snackbar({
  text,
  action,
  bottom,
}: {
  text: string;
  action?: { label: string; onPress: () => void };
  bottom: number;
}) {
  const { scheme } = useShell();
  const dark = scheme === "dark";
  const snack = dark ? humTheme.light : humTheme.dark;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.snackbar,
        !action && styles.snackbarTold,
        {
          bottom,
          backgroundColor: dark ? snack.surfaceSubtle : snack.surfaceElevated,
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <HumText type="body" color={snack.textPrimary} style={styles.fill}>
        {text}
      </HumText>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[styles.bannerAction, { minHeight: touchTarget.android.size }]}
        >
          <HumText type="body" color={snack.focus} style={styles.strong}>
            {action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  toStart: { alignSelf: "flex-start" },
  toEnd: { alignSelf: "flex-end" },
  end: { alignItems: "flex-end" },
  androidEnd: { paddingRight: spacing.md },
  actionSlot: { flexShrink: 0, alignItems: "flex-end" },
  inlineStatus: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  barButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: spacing.sm,
    marginHorizontal: -spacing.sm,
  },
  frosted: { ...backBar.pill, borderRadius: radius.pill },
  backLabel: backBar.label,
  round: {
    width: frostedBack.height,
    height: frostedBack.height,
    borderRadius: frostedBack.height / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  barIcon: {
    width: androidTopBar.target,
    height: androidTopBar.target,
    alignItems: "center",
    justifyContent: "center",
  },
  measure: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 4096,
    alignItems: "flex-start",
    opacity: 0,
  },
  iosBar: {
    ...backBar.row,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  iosSide: backBar.side,
  iosLead: backBar.lead,
  titleFill: backBar.fill,
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.unit,
    paddingBottom: spacing.sm,
    minHeight: 64,
  },
  androidTitle: { paddingHorizontal: spacing.sm, fontWeight: "400" },
  sheetTitle: { paddingHorizontal: spacing.sm },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sheetHeaderStacked: {
    flexDirection: "column-reverse",
    alignItems: "flex-end",
    gap: 0,
  },
  sheetHeaderAndroid: {
    justifyContent: "flex-start",
    paddingLeft: androidTopBar.edge,
    gap: androidTopBar.keyline - androidTopBar.edge - androidTopBar.target,
  },
  sheetHeaderTitle: { flexShrink: 1 },
  sheetHeaderTitleStacked: { alignSelf: "stretch" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  top: { alignItems: "flex-start" },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  fullBanner: { borderBottomWidth: StyleSheet.hairlineWidth },
  insetBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sheet,
  },
  snackbar: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.unit,
    borderRadius: radius.md,
  },
  snackbarTold: { paddingVertical: spacing.md, paddingRight: spacing.lg },
  bannerAction: { justifyContent: "center", paddingHorizontal: spacing.unit },
});
