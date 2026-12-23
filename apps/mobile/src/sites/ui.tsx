import { spokenText } from "@hum/session";
import {
  disabledOpacity,
  humTheme,
  nextPhoneSizes,
  nextPhoneType,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import { type Ref, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  type HostInstance,
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { TextButton } from "../auth/ui";
import { useSafeWidth, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import {
  androidScreenBar,
  androidTopBar,
  backBar,
  barText,
  chevronOnly,
  frostedBack,
  largeTextScale,
  screenBarPillLayout,
  syncPillChrome,
  titleFirstPill,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill, BarText } from "../shell/parts";
import { offlineGlyph } from "../shell/states-model.ts";
import { shellSyncPill } from "../shell/sync.ts";
import { HumText, Inert, Press, useShell, useShellStatus } from "../shell/ui";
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
  const { colors, platform, fontScale, look } = useShell();
  const next = look === "next";
  const fg = next && disabled ? colors.textMuted : colors.textPrimary;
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
          opacity: disabled && !next ? disabledOpacity : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={fg} /> : null}
      {back ? null : (
        <HumText
          type="body-large"
          color={fg}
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
 * the Material 3 top app bar's back arrow. The new look outlines it.
 */
export function BackControl({
  label,
  step = "parent",
  showLabelOnAndroid = false,
  disabled = false,
  onPress,
}: {
  /** The parent screen's name. */
  label: string;
  step?: BackStep;
  showLabelOnAndroid?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, fontScale, scheme, look } = useShell();
  if (platform !== "ios")
    return showLabelOnAndroid ? (
      <BarButton
        label={bar.backTo(label)}
        icon="arrow-left"
        disabled={disabled}
        onPress={onPress}
      />
    ) : (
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
        look === "next" && { borderWidth: 1, borderColor: colors.hairline },
        {
          backgroundColor:
            scheme === "dark" && look === "today"
              ? colors.surfaceElevated
              : colors.surface,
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
 * Widths a bar measures, each keyed by everything it depends on, so no fit
 * reads a width measured for other inputs (#717). Text is keyed by its words,
 * the text size and the window width; it is drawn hidden with that key as its
 * React key, so new inputs mount it afresh and it reports again. The row is
 * keyed by the window width, which changes in the render after a resize,
 * before the row has reported its new width. A control (`slot`) is measured
 * through a hidden, inert copy keyed by the window width and text size, so
 * the copy, never the live control, remounts on either: the control a
 * screen reader or keyboard has focus on keeps its identity for the life of
 * the bar. A width not yet measured for its key is NaN.
 */
function useMeasured() {
  const { fontScale } = useShell();
  const { width: window } = useWindowDimensions();
  const [seen, setSeen] = useState<Readonly<Record<string, number>>>({});
  const on =
    (key: string, less = 0) =>
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width - less;
      setSeen((old) => (old[key] === width ? old : { ...old, [key]: width }));
    };
  const words = (slot: string, said: string) =>
    `${slot}\u0000${window}\u0000${fontScale}\u0000${said}`;
  const width = (key: string | null) =>
    key === null ? 0 : (seen[key] ?? Number.NaN);
  // i18n-ignore: a measurement key, not words
  const row = `row\u0000${window}`;
  /** A control's width, from `copy`: put the copy in a `MeasureLayer`. */
  const slot = (name: string) => {
    const key = words(name, "");
    return {
      width: width(key),
      copy: (control: React.ReactNode) =>
        control ? (
          <View key={key} onLayout={on(key)}>
            {control}
          </View>
        ) : null,
    };
  };
  return {
    words,
    width,
    on,
    slot,
    row: (inset: number) => ({ width: width(row), onLayout: on(row, inset) }),
  };
}

/**
 * A bar's measuring layer: hidden, unread text and inert copies of its
 * controls, each at its natural width, that nothing can tap or focus.
 */
function MeasureLayer({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={styles.measure}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Inert>{children}</Inert>
    </View>
  );
}

/** The sync pill's words, hidden and measured under `words`' keys. */
function pillMeasures(
  m: ReturnType<typeof useMeasured>,
  color: string,
  sync: { label: string; word: string } | null,
) {
  if (!sync) return { full: 0, word: 0, nodes: null };
  const keys = {
    full: m.words("pill", sync.label),
    word: m.words("pill", sync.word),
  };
  const node = (key: string, said: string) => (
    <View key={key} onLayout={m.on(key)}>
      {/* i18n-ignore: "pill" names a bar label style, not words */}
      <BarText label="pill" color={color}>
        {said}
      </BarText>
    </View>
  );
  return {
    full: m.width(keys.full),
    word: m.width(keys.word),
    nodes: [
      node(keys.full, sync.label),
      keys.word === keys.full ? null : node(keys.word, sync.word),
    ],
  };
}

/**
 * The iOS back pill's step and the sync pill's fit for one bar (#717), from
 * what the bar measures (`backBarFit`): spread `row` on the bar row (whose
 * horizontal padding is `inset`) and put `measure` anywhere in the row; hand
 * `step` to `BackControl` and `pill` to `BarPill`. The bar must be laid out
 * as back, title (or a fill), then an end slot of the sync pill and the
 * trailing control. `title` is the title as the bar shows it, or null; `lead`
 * and `endMin` are the leading and end slots' minimum widths; `trailing` is
 * the control after the sync pill (More, an action), drawn as the bar draws
 * it: it is measured through an inert copy, and the bar draws the live one.
 *
 * No step is chosen from a guess. Every width the fit reads (the row, the
 * trailing control, the parent's name, `Back`, the title, the pill with and
 * without its suffix) is measured for the current inputs (`useMeasured`), so
 * a new parent, a translated pill or a resized window measures afresh. Until
 * all of them are, the bar draws its always-safe form: the chevron alone and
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
  trailing: React.ReactNode;
  lead?: number;
  endMin?: number;
}) {
  const { colors, platform, fontScale } = useShell();
  const m = useMeasured();
  if (platform !== "ios" || parent === undefined)
    return {
      step: "parent" as BackStep,
      pill: null,
      row: { onLayout: undefined },
      measure: null,
    };
  const end = m.slot("trailing");
  const row = m.row(inset);
  const keys = {
    parent: m.words("parent", parent),
    back: m.words("back", bar.back),
    title: title === null ? null : m.words("title", title),
  };
  const pills = pillMeasures(m, colors.textPrimary, sync);
  const chrome = sync ? syncPillChrome(platform, fontScale) : 0;
  const measured = {
    bar: row.width,
    trailing: trailing ? end.width : 0,
    parent: m.width(keys.parent),
    back: m.width(keys.back),
    title: m.width(keys.title),
    full: chrome + pills.full,
    word: chrome + pills.word,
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
  const label = (key: string, said: string) => (
    <HumText
      key={key}
      type="body-large"
      color={colors.textPrimary}
      maxScale={barText.maxScale.ios}
      onLayout={m.on(key)}
    >
      {said}
    </HumText>
  );
  const measure = (
    <MeasureLayer>
      {label(keys.parent, parent)}
      {label(keys.back, bar.back)}
      {keys.title === null || title === null ? null : (
        <HumText
          key={keys.title}
          type="title-section"
          color={colors.textPrimary}
          maxScale={1}
          onLayout={m.on(keys.title)}
        >
          {title}
        </HumText>
      )}
      {pills.nodes}
      {end.copy(trailing)}
    </MeasureLayer>
  );
  return {
    step: fit.step,
    pill: fit.pill,
    row: { onLayout: row.onLayout },
    measure,
  };
}

/**
 * The sync pill's fit in an Android screen bar (#673 #717): the title comes
 * first. The pill keeps its full label only where the title keeps its
 * measured width beside it; otherwise it drops its suffix, and if the title
 * still doesn't fit beside the state word, the title truncates. The pill
 * never goes icon-only (DESIGN.md › Sync pill at accessibility text sizes).
 * Spread `row` on the bar row (padding `inset`) and put `measure` in the
 * row; `lead` and `trailing` are the bar's controls, measured through inert
 * copies while the bar draws the live ones.
 * Until every width is measured for the current inputs (`useMeasured`), the
 * pill shows its state word. `pill` is null off Android, or with no pill.
 */
export function useTitleFirst({
  title,
  inset,
  sync,
  lead,
  trailing,
}: {
  title: string | null;
  inset: number;
  sync: { label: string; word: string } | null;
  lead: React.ReactNode;
  trailing: React.ReactNode;
}) {
  const { colors, platform, fontScale, look } = useShell();
  const m = useMeasured();
  if (platform !== "android" || sync === null)
    return {
      pill: null,
      row: { onLayout: undefined },
      measure: null,
    };
  const start = m.slot("lead");
  const end = m.slot("trailing");
  const row = m.row(inset);
  const key = title === null ? null : m.words("title", title);
  const pills = pillMeasures(m, colors.textPrimary, sync);
  const chrome = syncPillChrome(platform, fontScale);
  const widths = {
    row: row.width,
    lead: lead ? start.width : 0,
    title: m.width(key),
    full: chrome + pills.full,
    word: chrome + pills.word,
    trailing: trailing ? end.width : 0,
  };
  const pill = Object.values(widths).some(Number.isNaN)
    ? ("word" as const)
    : titleFirstPill({
        ...widths,
        pill: { full: widths.full, word: widths.word },
      });
  return {
    pill,
    row: { onLayout: row.onLayout },
    measure: (
      <MeasureLayer>
        {key === null || title === null ? null : (
          <HumText
            key={key}
            type="title-page"
            color={colors.textPrimary}
            style={[
              styles.androidTitle,
              look === "next" && styles.nextAndroidTitle,
            ]}
            onLayout={m.on(key)}
          >
            {title}
          </HumText>
        )}
        {pills.nodes}
        {start.copy(lead)}
        {end.copy(trailing)}
      </MeasureLayer>
    ),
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
  const { colors, platform, scheme, look } = useShell();
  if (platform !== "ios")
    return <BarIcon label={label} icon="more-vertical" onPress={onPress} />;
  return (
    <Press
      label={label}
      onPress={onPress}
      hitSlop={(frostedBack.hit - frostedBack.height) / 2}
      style={[
        styles.round,
        look === "next" && { borderWidth: 1, borderColor: colors.hairline },
        {
          backgroundColor:
            scheme === "dark" && look === "today"
              ? colors.surfaceElevated
              : colors.surface,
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
  const { colors, look } = useShell();
  const next = look === "next";
  return (
    <Press
      label={label}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.barIcon,
        disabled && !next && { opacity: disabledOpacity },
      ]}
    >
      <Icon
        name={icon}
        color={next && disabled ? colors.textMuted : colors.textPrimary}
      />
    </Press>
  );
}

/**
 * A pushed screen's page title in its content (#717): the screen's heading,
 * on both platforms. On an Android pushed screen with a sync pill (Planner
 * week, both Documents flows) the bar holds no title, so this heading names
 * the screen. Its screen moves TalkBack's focus here with `useArrivalFocus`.
 */
export function PageTitle({
  children,
  maxScale,
  ref,
}: {
  children: string;
  maxScale?: number;
  ref?: Ref<HostInstance>;
}) {
  const { colors, look, platform } = useShell();
  return (
    <HumText
      ref={ref}
      type="title-page"
      text={look === "next" ? nextPhoneType[platform].recordTitle : undefined}
      color={colors.textPrimary}
      maxScale={maxScale}
      accessibilityRole="header"
    >
      {children}
    </HumText>
  );
}

/**
 * TalkBack's focus on a pushed screen's PageTitle, once per route visit
 * (#754). React Native has no pane-title prop, so the screen moves focus to
 * its heading when the person arrives and the heading is ready.
 *
 * `visit` is the route on top, by identity: a push, a back or a replace
 * makes a new visit, and nothing else does. `waiting` is read only at the
 * visit's first commit: false when the heading is already final there (a
 * constant title, a form, the record in hand, offline with nothing loaded),
 * true when it waits for its record. `settledFor` is the visit whose load
 * last settled (with the record, a failure or no connection), as the screen
 * tagged it when the load started. A waiting visit is ready only on an
 * outcome tagged with itself, so the last record's error, a load from an
 * earlier visit of the same record, or anything screen-wide never counts.
 * An outcome more than 2 s after arrival moves no focus, so it never jumps
 * late. Kept on the screen, outside any keyed subtree, so a remount can't
 * reset it.
 *
 * Returns the title's ref; `pending`, true while the visit still waits for
 * its own outcome (the screen shows its fallback heading then, and its state
 * title once it settled without a record); and `skip()`, which marks the
 * next visit arrived without moving focus, for a route that changes under
 * an open alert.
 */
export function useArrivalFocus(
  visit: unknown,
  waiting: boolean,
  settledFor: unknown,
) {
  const { platform } = useShell();
  const title = useRef<HostInstance>(null);
  const seen = useRef({
    visit: undefined as unknown,
    since: 0,
    waiting: false,
    done: true,
  });
  const skipNext = useRef(false);
  useEffect(() => {
    let now = seen.current;
    if (now.visit !== visit) {
      now = seen.current = {
        visit,
        since: Date.now(),
        waiting,
        done: skipNext.current || visit === undefined,
      };
      skipNext.current = false;
    }
    if (now.done) return;
    if (now.waiting) {
      if (settledFor !== visit) return;
      now.waiting = false;
    }
    // Never late: nothing moves focus more than 2 s after arrival, however
    // the visit got ready.
    if (Date.now() - now.since > 2000) now.done = true;
    if (now.done || platform !== "android") return;
    const node = findNodeHandle(title.current);
    // No heading drawn yet: try again on the next commit.
    if (!node) return;
    now.done = true;
    AccessibilityInfo.setAccessibilityFocus(node);
  });
  const now = seen.current;
  return {
    title,
    pending:
      (now.visit === visit ? now.waiting : waiting) && settledFor !== visit,
    skip: () => {
      skipNext.current = true;
    },
  };
}

/**
 * The bar of a screen or a sheet. A `screen` (anything full screen) shows the
 * sync pill beside its end action whenever sync needs attention, and keeps
 * its screen layout when there is none (#821); a `sheet` never shows it.
 */
export function ScreenBar(props: ScreenBarProps) {
  return props.kind === "screen" ? (
    <PillBar {...props} />
  ) : (
    <Bar {...props} layout={null} pill={null} />
  );
}

type ScreenBarProps = {
  kind: "screen" | "sheet";
  title: string | null;
  /** Keep the navigation label visible when the content already has a heading. */
  titleIsLabel?: boolean;
  placeholder?: string;
  trailing?: React.ReactNode;
  action?: Parameters<typeof BarButton>[0];
} & (
  | { leading: React.ReactNode; back?: never; dismiss?: never }
  | {
      /** Back to `label`: the frosted pill on iOS, the arrow on Android. */
      back: Omit<Parameters<typeof BackControl>[0], "step">;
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
  const pill = shellSyncPill(status.sync);
  const layout = screenBarPillLayout({
    platform,
    fontScale,
    windowWidth: safeWidth,
    action: props.action?.label ?? "",
    trailing: props.trailing !== undefined,
    pillLabel: pill?.label ?? null,
    pillWord: pill?.word ?? null,
    back: props.back?.label,
    title: props.title,
  });
  return <Bar {...props} layout={layout} pill={pill} />;
}

function Bar({
  kind,
  title,
  titleIsLabel,
  placeholder,
  leading,
  back,
  dismiss,
  trailing,
  action,
  layout,
  pill: sync,
}: ScreenBarProps & {
  layout: ReturnType<typeof screenBarPillLayout> | null;
  /** The screen's pill, as `layout` was fitted for it; null for none. */
  pill: ReturnType<typeof shellSyncPill>;
}) {
  const { colors, platform, look } = useShell();
  const next = look === "next";
  const topInset = useTopInset();
  const ios = platform === "ios";
  const shown = title && (!layout || layout.title) ? title : null;
  // The sync pill's suffix gives way first, then the back pill steps down,
  // and the title last (#717).
  const end = action ? (
    <View style={[styles.actionSlot, layout && { minWidth: layout.action }]}>
      <BarButton {...action} />
    </View>
  ) : (
    trailing
  );
  const fit = useBackStep({
    parent: back?.label,
    title: shown,
    inset: spacing.lg * 2, // styles.iosBar's padding
    sync,
    trailing: end,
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
  // Android: the title before the pill's suffix (#673).
  const android = useTitleFirst({
    title: shown,
    inset: androidScreenBar.padX * 2,
    sync,
    lead: start,
    trailing: end,
  });
  // A sheet's title is `title-section` on both platforms (#655); a screen's
  // Android title is the top app bar's.
  const sheet = kind === "sheet";
  return (
    <View
      style={[
        ios ? styles.iosBar : styles.androidBar,
        next
          ? {
              paddingTop: topInset + (ios ? 0 : spacing.unit),
              paddingBottom: ios ? 0 : spacing.unit,
              minHeight: topInset + nextPhoneSizes.recordBar[platform],
            }
          : { paddingTop: topInset + (ios ? 0 : spacing.sm) },
      ]}
      onLayout={fit.row.onLayout ?? android.row.onLayout}
    >
      <View style={ios ? styles.iosLead : null}>{start}</View>
      {shown ? (
        <HumText
          type={ios || sheet ? "title-section" : "title-page"}
          color={placeholder ? colors.textMuted : colors.textPrimary}
          accessibilityRole={titleIsLabel ? undefined : "header"}
          accessibilityLabel={spokenText(placeholder)}
          lines={{ normal: 1, large: 1 }}
          maxScale={ios ? 1 : undefined}
          style={[
            styles.titleFill,
            ios
              ? styles.centre
              : sheet
                ? styles.sheetTitle
                : [styles.androidTitle, next && styles.nextAndroidTitle],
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
        {layout && sync ? (
          <BarPill fit={fit.pill ?? android.pill ?? layout.pill} pill={sync} />
        ) : null}
        {end}
      </View>
      {fit.measure}
      {android.measure}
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
  titleRef,
  cancel,
  close = cancel,
  fullScreen = false,
  style,
  onClose,
}: {
  title: string;
  titleRef?: Ref<HostInstance>;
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
 * iOS list, under its large title. `action` is a text button at its end, or
 * from the large-text threshold on its own line under the text, lined up with
 * it, so the words keep the note's width (#734.1). `stacked` puts the lead on
 * its own line above the body.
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
  const { colors, scheme, platform, fontScale, look } = useShell();
  const nextCard = look === "next" && inset;
  const below = action !== undefined && fontScale >= largeTextScale;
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
        below && styles.bannerStacked,
        inset ? styles.insetBanner : styles.fullBanner,
        {
          backgroundColor:
            scheme === "dark" || nextCard
              ? colors.surface
              : colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
        nextCard && styles.nextBanner,
      ]}
    >
      <View
        accessible
        accessibilityLiveRegion="polite"
        style={[
          styles.row,
          below ? styles.stretch : styles.fill,
          stacked && styles.top,
        ]}
      >
        <Icon
          name={icon}
          size={18}
          color={
            icon === "no-connection"
              ? colors[offlineGlyph(scheme)]
              : colors.textSecondary
          }
        />
        {text}
      </View>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[
            styles.bannerAction,
            below && styles.bannerActionBelow,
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

/**
 * The one offline note: the amber glyph, `No connection` above what waits
 * for one (the sites line unless `body` says otherwise). `action` is for one
 * that works offline, such as checking again; leave out a Try again that only
 * the connection can answer.
 */
export function NoConnectionBanner({
  inset = false,
  body = noConnection.body,
  stacked = true,
  action,
}: {
  inset?: boolean;
  body?: string;
  stacked?: boolean;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <Banner
      icon="no-connection"
      lead={noConnection.title}
      body={body}
      inset={inset}
      stacked={stacked}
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
  androidEnd: { paddingRight: androidScreenBar.endPad },
  actionSlot: { flexShrink: 0, alignItems: "flex-end" },
  inlineStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: androidScreenBar.endGap,
  },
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
    gap: androidScreenBar.gap,
    paddingHorizontal: androidScreenBar.padX,
    paddingBottom: spacing.sm,
    minHeight: 64,
  },
  androidTitle: { paddingHorizontal: spacing.sm, fontWeight: "400" },
  nextAndroidTitle: { fontWeight: "600" },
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
  nextBanner: {
    borderRadius: nextPhoneSizes.card.radius,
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
  bannerStacked: { flexDirection: "column", alignItems: "stretch", gap: 0 },
  // Under the text, its words starting where the message does: past the
  // 18pt icon and the row's gap, less the button's own padding.
  bannerActionBelow: {
    alignSelf: "flex-start",
    marginLeft: 18 + spacing.md - spacing.unit,
  },
  stretch: { alignSelf: "stretch" },
});
