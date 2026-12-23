import { t } from "@hum/i18n/mobile";
import { humMarkTiles, spokenText } from "@hum/session";
import {
  controlHeight,
  disabledOpacity,
  iconSize,
  nativeMonoFallback,
  nativeTextStyle,
  radius,
  spacing,
} from "@hum/tokens";
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  type HostInstance,
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
  type ViewInstance,
} from "react-native";
import { buttonLook, segmentedLook, segmentsStack } from "../primitives.ts";
import { header as shellCopy } from "../shell/copy.ts";
import { Screen } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, tipClose, touchTarget } from "../shell/layout.ts";
import { HumMarkTile } from "../shell/mark";
import { NextButton } from "../shell/next-button";
import {
  PinnedActionBar,
  PinnedBarScope,
  useKeyboardShown,
} from "../shell/pinned-bar";
import { pinnedBar } from "../shell/pinned-bar-surface.ts";
import { TextScaleOverride } from "../shell/textScale.ts";
import { HumText, Press, useSegmentStack, useShell } from "../shell/ui";
import { firstRun, server as serverCopy, signIn } from "./copy.ts";
import {
  fieldWraps,
  formLook,
  inputLineHeight,
  look,
  noteBorder,
  revealDelta,
} from "./look.ts";

const FormBusy = createContext(false);
const useFormLook = () => formLook(useContext(FormBusy));

export const BusyForm = FormBusy.Provider;

/** The focused field, and its iOS group, that the form keeps in view. */
type Focused = { field: ViewInstance; group: ViewInstance | null };
const RevealField = createContext<(field: Focused, on: boolean) => void>(
  () => {},
);
/** iOS: the inset group a field sits in, shown whole when it fits. */
const GroupView = createContext<RefObject<ViewInstance | null> | null>(null);

/** Below the status bar: room for a native navigation bar above the mark tile. */
const markTop = spacing["3xl"] + spacing.xl;

/** The auth screens' background: iOS grouped canvas, Android elevated surface (dark: canvas). */
export function useBackground(): string {
  const { colors, platform, scheme } = useShell();
  if (scheme === "dark" || platform === "ios") return colors.canvas;
  return colors.surfaceElevated;
}

export function Mark() {
  const { platform } = useShell();
  const tile = humMarkTiles.auth[platform];
  return (
    <HumMarkTile
      size={tile.tile}
      radius={tile.radius}
      mark={tile.mark}
      label={shellCopy.hum}
    />
  );
}

export function PrimaryButton({
  label,
  leading,
  loadingLabel,
  loading = false,
  disabled = false,
  gloved = false,
  tone = "primary",
  onPress,
}: {
  label: string;
  leading?: ReactNode;
  loadingLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  gloved?: boolean;
  /**
   * `destructive` is the redline fill for an action that ends something;
   * `secondary` is the standard secondary, which AI confirms use.
   */
  tone?: "primary" | "secondary" | "destructive";
  onPress: () => void;
}) {
  const { colors, platform, scheme, motion, look: drawn } = useShell();
  const ios = platform === "ios";
  const shown = loading && loadingLabel ? loadingLabel : label;
  if (drawn === "next")
    return (
      <NextButton
        label={shown}
        leading={leading}
        tone={tone}
        disabled={disabled}
        busy={loading}
        onPress={onPress}
      />
    );
  const destructive = tone === "destructive";
  const secondary = buttonLook(colors, scheme, "secondary", "default", motion);
  const fg =
    tone === "secondary"
      ? secondary.color
      : !destructive
        ? colors.ctaPrimaryFg
        : scheme === "dark"
          ? colors.inverseBg
          : colors.textOnFill;
  return (
    <Press
      label={shown}
      state={{ disabled: disabled || loading, busy: loading }}
      onPress={disabled || loading ? undefined : onPress}
      style={[
        styles.primary,
        {
          minHeight: gloved
            ? controlHeight.native.button
            : look[platform].primary,
          borderRadius: ios ? radius.lg : radius.pill,
          backgroundColor: destructive
            ? colors.redline
            : tone === "secondary"
              ? secondary.backgroundColor
              : colors.ctaPrimaryBg,
          opacity: disabled ? disabledOpacity : 1,
        },
        tone === "secondary"
          ? {
              borderColor: secondary.borderColor,
              borderWidth: secondary.borderWidth,
            }
          : null,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : leading}
      <HumText type="body-large" color={fg} style={styles.strong}>
        {shown}
      </HumText>
    </Press>
  );
}

export function TextButton({
  label,
  onPress,
  align = "center",
  tone = "link",
  accessibilityLabel = label,
  disabled = false,
  ref,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  ref?: Ref<HostInstance>;
  align?: "center" | "start" | "end";
  /** `neutral` for `Back`, which leaves rather than acts. */
  tone?: "link" | "neutral";
}) {
  const { colors, platform, look: drawn } = useShell();
  const form = useFormLook();
  const next = drawn === "next";
  const fg =
    tone === "neutral" || (next && disabled)
      ? colors.textMuted
      : drawn === "next"
        ? colors.link
        : colors.textPrimary;
  return (
    <Press
      label={accessibilityLabel}
      ref={ref}
      state={disabled ? { disabled: true } : undefined}
      onPress={form.pressable && !disabled ? onPress : undefined}
      style={[
        styles.textButton,
        {
          minHeight: touchTarget[platform].size,
          opacity: disabled && !next ? disabledOpacity : form.opacity,
        },
        align === "center"
          ? styles.middle
          : align === "start"
            ? styles.start
            : styles.end,
      ]}
    >
      <HumText
        type="body"
        color={fg}
        style={tone === "neutral" ? undefined : styles.medium}
      >
        {label}
      </HumText>
    </Press>
  );
}

/** One screen of sign-in or first run: mark, title, help, then the form, with the primary pinned. */
export function AuthFrame({
  header,
  title,
  help,
  children,
  primary,
  below,
  footnote,
  busy = false,
}: {
  header?: ReactNode;
  title: string;
  help?: string | null;
  children: ReactNode;
  primary: ReactNode;
  below?: ReactNode;
  footnote?: ReactNode;
  /** A request is running: the form dims and takes no press. */
  busy?: boolean;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const background = useBackground();
  const size = look[platform];
  const large = fontScale >= largeTextScale;
  const showMark = !header && !large;
  const titleScale = Math.min(
    useContext(TextScaleOverride) ?? 1,
    largeTextScale,
  );
  // With the keyboard up the bar keeps only the primary, so the form keeps
  // the room; the footnote scrolls with the form, as at large text.
  const keyboard = useKeyboardShown();
  const footnoteScrolls = large || keyboard;
  const viewport = useRef<ViewInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  // The pinned bar and its fade float over the viewport's end.
  const clear = useRef(0);
  const focused = useRef<Focused | null>(null);
  // A focused input must stay above the pinned bar when the keyboard resizes the form.
  const reveal = useCallback(() => {
    const target = focused.current;
    const frame = viewport.current;
    if (!target || !frame) return;
    frame.measureInWindow((_x, top, _w, height) => {
      const fit = (y: number, h: number) => {
        if (focused.current?.field !== target.field) return;
        const delta = revealDelta(
          { top, height: height - clear.current },
          { top: y, height: h },
          spacing.lg,
        );
        if (delta !== 0)
          scroll.current?.scrollTo({
            y: Math.max(0, offset.current + delta),
            animated: !reduceMotion,
          });
      };
      const field = () =>
        target.field.measureInWindow((_fx, y, _fw, h) => fit(y, h));
      if (!target.group) return field();
      target.group.measureInWindow((_gx, y, _gw, h) =>
        h + 2 * spacing.lg <= height - clear.current ? fit(y, h) : field(),
      );
    });
  }, [reduceMotion]);
  const onFocusChange = useCallback(
    (field: Focused, on: boolean) => {
      if (on) focused.current = field;
      else if (focused.current?.field === field.field) focused.current = null;
      if (on) reveal();
    },
    [reveal],
  );
  return (
    <FormBusy.Provider value={busy}>
      <RevealField.Provider value={onFocusChange}>
        <Screen style={[styles.fill, { backgroundColor: background }]}>
          <KeyboardAvoidingView behavior="padding" style={styles.fill}>
            <PinnedBarScope
              bar={
                <PinnedActionBar
                  background={background}
                  style={[
                    styles.bar,
                    {
                      // The bar's content lines up with the form's margin.
                      paddingHorizontal:
                        size.margin - pinnedBar.paddingHorizontal,
                    },
                  ]}
                >
                  {primary}
                  {below}
                  {footnoteScrolls ? null : footnote}
                </PinnedActionBar>
              }
            >
              {(clearance) => {
                clear.current = clearance ?? 0;
                return (
                  <View
                    ref={viewport}
                    collapsable={false}
                    style={styles.fill}
                    onLayout={reveal}
                  >
                    <ScrollView
                      ref={scroll}
                      style={styles.fill}
                      keyboardShouldPersistTaps="handled"
                      scrollEventThrottle={16}
                      onScroll={(e) => {
                        offset.current = e.nativeEvent.contentOffset.y;
                      }}
                      contentContainerStyle={[
                        styles.scroll,
                        {
                          paddingTop: showMark ? markTop : size.headerTop,
                          paddingHorizontal: size.margin,
                        },
                        clearance === null
                          ? null
                          : { paddingBottom: clearance },
                      ]}
                    >
                      {header ? (
                        <View style={{ marginBottom: size.afterHeader }}>
                          {header}
                        </View>
                      ) : null}
                      {showMark ? <Mark /> : null}
                      <View
                        style={[
                          styles.titleBlock,
                          { marginBottom: size.afterTitle },
                        ]}
                      >
                        <HumText
                          type="large-title"
                          color={colors.textPrimary}
                          accessibilityRole="header"
                          maxScale={largeTextScale}
                          style={{
                            fontSize: size.title * titleScale,
                            lineHeight: size.titleLine * titleScale,
                            fontWeight: size.titleWeight,
                          }}
                        >
                          {title}
                        </HumText>
                        {help ? (
                          <HumText
                            type={platform === "ios" ? "body" : "body-large"}
                            color={colors.textSecondary}
                          >
                            {help}
                          </HumText>
                        ) : null}
                      </View>
                      {children}
                      {footnoteScrolls ? footnote : null}
                    </ScrollView>
                  </View>
                );
              }}
            </PinnedBarScope>
          </KeyboardAvoidingView>
        </Screen>
      </RevealField.Provider>
    </FormBusy.Provider>
  );
}

export function Footnote({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textMuted} style={styles.center}>
      {children}
    </HumText>
  );
}

export type NoteTone = "neutral" | "redline" | "amber";

/**
 * A note above the fields: neutral for no connection, redline for paused,
 * amber for queued. `close` puts a close at its top right, with a full touch
 * target (the flag tip's note, #979).
 */
export function Note({
  tone,
  icon,
  title,
  chip,
  body,
  action,
  close,
}: {
  tone: NoteTone;
  icon?: IconName;
  title?: string;
  chip?: string;
  body: string;
  action?: ReactNode;
  close?: { label: string; onPress: () => void };
}) {
  const { colors, scheme, platform, fontScale } = useShell();
  const stack = close !== undefined && fontScale >= 2;
  const fill = {
    neutral: {
      bg: scheme === "dark" ? colors.surfaceElevated : colors.hairline,
      title: colors.textPrimary,
      border: colors.hairline,
    },
    redline: {
      bg: colors.redlineBg,
      title: colors.redlineText,
      border: noteBorder(colors.redline),
    },
    amber: {
      bg: colors.amberBg,
      title: colors.amberText,
      border: colors.interlockBlockedBorder,
    },
  }[tone];
  const mark = icon ? <Icon name={icon} size={18} color={fill.title} /> : null;
  return (
    <View
      accessible={action === undefined && close === undefined}
      accessibilityLiveRegion="polite"
      style={[
        styles.note,
        stack && styles.noteStack,
        { backgroundColor: fill.bg, borderColor: fill.border },
      ]}
    >
      {stack ? <View style={styles.noteTop}>{mark}</View> : mark}
      <View style={styles.noteText}>
        {chip ? (
          <HumText type="meta" mono color={fill.title} style={styles.strong}>
            {chip}
          </HumText>
        ) : null}
        {title ? (
          <HumText type="body" color={fill.title} style={styles.strong}>
            {title}
          </HumText>
        ) : null}
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
        {action}
      </View>
      {close ? (
        <Press
          label={close.label}
          onPress={close.onPress}
          hitSlop={(touchTarget[platform].size - tipClose) / 2}
          style={[styles.noteClose, stack && styles.noteCloseTop]}
        >
          <Icon name="close" size={16} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

export function StepHeader({ step }: { step: number }) {
  const { colors, platform } = useShell();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spokenText(firstRun.stepOf(step + 1))}
      accessibilityValue={{ min: 1, max: 3, now: step + 1 }}
      style={styles.steps}
    >
      <HumText type="meta" color={colors.textMuted}>
        {firstRun.stepOf(step + 1)}
      </HumText>
      <View style={styles.bars}>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={[
              styles.bar3,
              {
                height: platform === "ios" ? 3 : 4,
                backgroundColor:
                  i <= step ? colors.focus : colors.hairlineStrong,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

interface FieldMessages {
  /** Shown in redline under the field (Android) or under the group (iOS). */
  error?: string;
  /** Marks the field in redline without a message of its own. */
  invalid?: boolean;
  help?: string;
}

type FieldProps = FieldMessages &
  Omit<TextInputProps, "style" | "ref"> & {
    ref?: Ref<TextInputInstance>;
    label: string;
    /** The full name read aloud when `label` is a short one, as `Interval`. */
    spoken?: string;
    /** iOS: a small secondary label above the value, as for `Organisation name`. */
    stacked?: boolean;
    /** Android: an icon before the value, as the globe on the server address. */
    leading?: ReactNode;
    /** Typed in mono, as every site code. */
    mono?: boolean;
    /** Wrap at every text size, on Android or on both platforms. */
    wraps?: boolean | "always";
    trailing?: ReactNode;
    /** The selected nameplate box points to this field. */
    highlighted?: boolean;
    /**
     * iOS: the label, with the help under it, takes the free width and the
     * value sits on the right, as a meter reading (#517).
     */
    split?: boolean;
    /** Android: an icon inside the label, as a meter's kind (#517). */
    labelIcon?: ReactNode;
    /** Android: the label stays on the outline, so the placeholder shows while the field is empty. */
    labelUp?: boolean;
  };

/** A field's error, after the redline `!` icon, or its help. */
function Message({ error, help }: FieldMessages) {
  const { colors, platform } = useShell();
  const type = platform === "ios" ? "body" : "meta";
  if (!error)
    return help ? (
      <HumText type={type} color={colors.textSecondary}>
        {help}
      </HumText>
    ) : null;
  return (
    <View style={styles.error} accessible accessibilityLiveRegion="polite">
      <View style={styles.errorIcon}>
        <Icon name="alert" size={16} color={colors.redline} />
      </View>
      <HumText type={type} color={colors.redlineText} style={styles.fill}>
        {error}
      </HumText>
    </View>
  );
}

/**
 * iOS: one inset group, rows split by hairlines, errors and help under the
 * group. Android: the fields stacked, each with its own messages.
 */
export function FieldGroup({
  children,
  aside,
}: {
  children: ReactNode;
  /** iOS: an action at the end of the messages under the group, as `Use Hum Cloud`. */
  aside?: ReactNode;
}) {
  const { colors, platform, scheme, look: drawn } = useShell();
  const next = drawn === "next";
  const wrap = useRef<ViewInstance>(null);
  const rows = Children.toArray(children).filter(isValidElement);
  if (platform === "android")
    return <View style={styles.androidFields}>{rows}</View>;
  const messages = rows
    .map(
      (row) => (row as ReactElement<FieldMessages & { split?: boolean }>).props,
    )
    .map((m) => (m.split ? { error: m.error } : m))
    .filter((m) => m.error || m.help);
  const invalid = messages.some((m) => m.error);
  return (
    <GroupView.Provider value={wrap}>
      <View ref={wrap} collapsable={false} style={styles.groupWrap}>
        <View
          style={[
            styles.group,
            {
              backgroundColor: colors.surface,
              borderColor: invalid
                ? colors.redline
                : next
                  ? colors.controlLine
                  : scheme === "dark"
                    ? colors.hairline
                    : "transparent",
              borderWidth: invalid || next ? 1 : StyleSheet.hairlineWidth,
            },
          ]}
        >
          {rows.map((row, i) => (
            <Fragment key={row.key ?? i}>
              {i > 0 ? (
                <View
                  style={[styles.divider, { backgroundColor: colors.hairline }]}
                />
              ) : null}
              {row}
            </Fragment>
          ))}
        </View>
        {messages.length > 0 || aside ? (
          <View style={styles.groupFoot}>
            <View style={styles.groupMessages}>
              {messages.map((m, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: messages follow their fields' order
                <Message key={i} error={m.error} help={m.help} />
              ))}
            </View>
            {aside ? <View style={styles.aside}>{aside}</View> : null}
          </View>
        ) : null}
      </View>
    </GroupView.Provider>
  );
}

const lineHeightAt = (lineHeight: number | undefined, scale: number) =>
  lineHeight === undefined ? undefined : lineHeight * scale;

const inputText = (
  platform: "ios" | "android",
  scale: number,
  mono: boolean | undefined,
) => {
  const base = nativeTextStyle(platform, "body-large");
  return {
    fontSize: base.fontSize * scale,
    fontWeight: base.fontWeight,
    fontFamily: mono ? nativeMonoFallback[platform] : base.fontFamily,
    ...(mono && {
      fontVariant: ["tabular-nums" as const],
    }),
  };
};

export function Field({
  ref,
  label,
  spoken,
  error,
  invalid,
  help,
  stacked,
  leading,
  mono,
  wraps,
  trailing,
  highlighted = false,
  split = false,
  labelIcon,
  labelUp = false,
  editable,
  ...input
}: FieldProps) {
  const { colors, platform, fontScale, look: drawn } = useShell();
  const next = drawn === "next";
  const outline = next ? colors.controlLine : colors.hairlineStrong;
  const [focused, setFocused] = useState(false);
  const red = Boolean(error) || Boolean(invalid);
  const form = useFormLook();
  const row = useRef<ViewInstance>(null);
  const group = useContext(GroupView);
  const reveal = useContext(RevealField);
  const wrap = fieldWraps({
    platform,
    fontScale,
    secure: Boolean(input.secureTextEntry),
    wrapsOnAndroid: Boolean(wraps),
    wrapsOnIos: wraps === "always",
  });
  const scale = useContext(TextScaleOverride) ?? 1;
  const common = {
    ref,
    editable: form.pressable && editable !== false,
    multiline: wrap,
    submitBehavior: wrap
      ? (input.submitBehavior ?? "blurAndSubmit")
      : input.submitBehavior,
    accessibilityLabel: spokenText(spoken ?? label),
    placeholderTextColor: colors.textMuted,
    selectionColor: colors.focus,
    onFocus: (e: Parameters<NonNullable<TextInputProps["onFocus"]>>[0]) => {
      setFocused(true);
      if (row.current)
        reveal({ field: row.current, group: group?.current ?? null }, true);
      input.onFocus?.(e);
    },
    onBlur: (e: Parameters<NonNullable<TextInputProps["onBlur"]>>[0]) => {
      setFocused(false);
      if (row.current) reveal({ field: row.current, group: null }, false);
      input.onBlur?.(e);
    },
  };

  if (input.returnKeyType === "search" && !input.secureTextEntry && !trailing) {
    return (
      <View
        ref={row}
        collapsable={false}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          minHeight: touchTarget[platform].size,
          borderRadius: radius.md,
          borderWidth: focused || next ? 1 : StyleSheet.hairlineWidth,
          borderColor: focused
            ? colors.focus
            : next
              ? colors.controlLine
              : colors.hairline,
          backgroundColor: colors.surface,
          opacity: form.opacity,
        }}
      >
        <Icon name="search" size={18} color={colors.textSecondary} />
        <TextInput
          {...input}
          {...common}
          placeholder={input.placeholder ?? label}
          clearButtonMode="never"
          style={[
            inputText(platform, scale, mono),
            { flex: 1, color: colors.textPrimary, paddingVertical: spacing.sm },
          ]}
        />
        {input.value && input.onChangeText && common.editable ? (
          <Press
            label={t("mobile.option.clear")}
            onPress={() => input.onChangeText?.("")}
            style={{
              minWidth: touchTarget[platform].size,
              minHeight: touchTarget[platform].size,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="close" color={colors.textSecondary} size={17} />
          </Press>
        ) : null}
      </View>
    );
  }
  if (platform === "ios" && split) {
    const stack = fontScale >= largeTextScale;
    return (
      <View
        ref={row}
        collapsable={false}
        style={[
          styles.iosRow,
          stack && styles.iosRowStacked,
          { minHeight: look.ios.row, opacity: form.opacity },
        ]}
      >
        <View style={stack ? undefined : styles.fill}>
          <HumText
            type="body-large"
            color={highlighted ? colors.focus : colors.textPrimary}
          >
            {label}
          </HumText>
          {help ? (
            <HumText type="meta" color={colors.textSecondary}>
              {help}
            </HumText>
          ) : null}
        </View>
        <View style={stack ? styles.iosInputLine : styles.splitValue}>
          <TextInput
            {...input}
            {...common}
            style={[
              styles.iosInput,
              !stack && styles.splitInput,
              inputText("ios", scale, mono),
              { color: colors.textPrimary },
            ]}
          />
          {trailing}
        </View>
      </View>
    );
  }

  if (platform === "ios") {
    const stack = stacked || fontScale >= largeTextScale;
    return (
      <View
        ref={row}
        collapsable={false}
        style={[
          styles.iosRow,
          stack && styles.iosRowStacked,
          { minHeight: look.ios.row, opacity: form.opacity },
        ]}
      >
        <HumText
          type={stacked ? "meta" : "body-large"}
          color={
            highlighted
              ? colors.focus
              : stacked
                ? colors.textSecondary
                : colors.textPrimary
          }
          style={stack ? undefined : { width: look.ios.label }}
        >
          {label}
        </HumText>
        <View style={styles.iosInputLine}>
          <TextInput
            {...input}
            {...common}
            style={[
              styles.iosInput,
              stack && styles.iosInputStacked,
              inputText("ios", scale, mono),
              { color: colors.textPrimary },
            ]}
          />
          {trailing}
        </View>
      </View>
    );
  }

  const staticLabel = fontScale >= largeTextScale;
  const floated =
    labelUp || focused || Boolean(input.value) || editable === false;
  const borderColor = red
    ? colors.redline
    : focused || highlighted
      ? colors.focus
      : outline;
  return (
    <View ref={row} collapsable={false} style={{ opacity: form.opacity }}>
      {staticLabel ? <StaticFieldLabel label={label} /> : null}
      <View
        style={[
          styles.outlined,
          {
            minHeight: look.android.row,
            borderColor,
            borderWidth: focused || highlighted || red ? 2 : 1,
            backgroundColor: colors.surface,
            // A trailing button's target reaches the outline; its icon keeps the inset.
            paddingRight: trailing ? 0 : spacing.unit,
          },
        ]}
      >
        {leading ? <View style={styles.leading}>{leading}</View> : null}
        <TextInput
          {...input}
          {...common}
          placeholder={staticLabel || floated ? input.placeholder : undefined}
          style={[
            styles.androidInput,
            staticLabel && styles.largeFieldPadding,
            inputText("android", scale, mono),
            {
              color: colors.textPrimary,
              lineHeight: lineHeightAt(
                inputLineHeight({ platform, wraps: wrap }),
                scale,
              ),
            },
          ]}
        />
        {trailing}
        {staticLabel ? null : (
          <View
            pointerEvents="none"
            style={[
              styles.floatLabel,
              floated
                ? styles.floatLabelUp
                : [styles.floatLabelIn, leading ? styles.afterLeading : null],
            ]}
          >
            {floated ? <Notch /> : null}
            <View style={styles.labelLine}>
              {labelIcon}
              <HumText
                type={floated ? "meta" : "body-large"}
                color={
                  red
                    ? colors.redlineText
                    : focused
                      ? colors.focus
                      : colors.textSecondary
                }
              >
                {label}
              </HumText>
            </View>
          </View>
        )}
      </View>
      {error || help ? (
        <View style={styles.androidMessage}>
          <Message error={error} help={help} />
        </View>
      ) : null}
    </View>
  );
}

function StaticFieldLabel({ label }: { label: string }) {
  const { colors } = useShell();
  return (
    <HumText
      type="body"
      color={colors.textSecondary}
      importantForAccessibility="no"
      style={styles.staticFieldLabel}
    >
      {label}
    </HumText>
  );
}

/** Behind a floating label on the outline: the screen above the line, the field below it. */
function Notch() {
  const { colors } = useShell();
  const background = useBackground();
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[styles.fill, { backgroundColor: background }]} />
      <View style={[styles.fill, { backgroundColor: colors.surface }]} />
    </View>
  );
}

/**
 * A row that opens a list: iOS chevron row, Android exposed dropdown.
 * `stacked`: on iOS, the label above the value, as in a group of stacked fields.
 */
export function ChoiceField({
  ref,
  label,
  value,
  error,
  help,
  highlighted = false,
  stacked = false,
  onPress,
}: FieldMessages & {
  /** The row itself, to move a screen reader's focus to. */
  ref?: Ref<HostInstance>;
  label: string;
  value: string;
  stacked?: boolean;
  highlighted?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, fontScale, look: drawn } = useShell();
  const form = useFormLook();
  const press = form.pressable ? onPress : undefined;
  if (platform === "ios" && stacked)
    return (
      <Press
        ref={ref}
        label={`${label}, ${value}`}
        onPress={press}
        style={[
          styles.iosRow,
          { minHeight: look.ios.row, opacity: form.opacity },
        ]}
      >
        <View style={[styles.fill, styles.stackedChoice]}>
          <HumText type="meta" color={colors.textSecondary}>
            {label}
          </HumText>
          <HumText type="body-large" color={colors.textPrimary}>
            {value}
          </HumText>
        </View>
        <Icon
          name="chevron-up-down"
          size={iconSize.small}
          color={colors.textSecondary}
        />
      </Press>
    );
  if (platform === "ios") {
    const stack = fontScale >= largeTextScale;
    return (
      <Press
        ref={ref}
        label={`${label}, ${value}`}
        onPress={press}
        style={[
          styles.iosRow,
          stack && styles.iosRowStacked,
          { minHeight: look.ios.row, opacity: form.opacity },
        ]}
      >
        <HumText
          type="body-large"
          color={
            error
              ? colors.redlineText
              : highlighted
                ? colors.focus
                : colors.textPrimary
          }
          style={stack ? undefined : styles.fill}
        >
          {label}
        </HumText>
        <View style={styles.choiceValue}>
          <HumText
            type="body-large"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {value}
          </HumText>
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        </View>
      </Press>
    );
  }
  const staticLabel = fontScale >= largeTextScale;
  return (
    <View style={{ opacity: form.opacity }}>
      {staticLabel ? <StaticFieldLabel label={label} /> : null}
      <Press
        ref={ref}
        label={`${label}, ${value}`}
        onPress={press}
        style={[
          styles.outlined,
          styles.dropdown,
          staticLabel && styles.largeFieldPadding,
          {
            minHeight: look.android.row,
            borderColor: error
              ? colors.redline
              : highlighted
                ? colors.focus
                : drawn === "next"
                  ? colors.controlLine
                  : colors.hairlineStrong,
            borderWidth: error || highlighted ? 2 : 1,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.fill}
        >
          {value}
        </HumText>
        <Icon name="chevron-down" size={18} color={colors.textSecondary} />
        {staticLabel ? null : (
          <View
            pointerEvents="none"
            style={[styles.floatLabel, styles.floatLabelUp]}
          >
            <Notch />
            <HumText
              type="meta"
              color={error ? colors.redlineText : colors.textSecondary}
            >
              {label}
            </HumText>
          </View>
        )}
      </Press>
      {error || help ? (
        <View style={styles.androidMessage}>
          <Message error={error} help={help} />
        </View>
      ) : null}
    </View>
  );
}

/** A label, then segments such as `US | Metric`, then help. The look is `segmentedLook`'s. */
export function SegmentedField<T extends string>({
  label,
  choices,
  value,
  onChange,
  error,
  help,
}: FieldMessages & {
  label: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors, platform, scheme, look: drawn } = useShell();
  const seg = segmentedLook(colors, scheme, platform, drawn);
  const ios = platform === "ios";
  const form = useFormLook();
  const fit = useSegmentStack({
    labels: choices.map((choice) => choice.label),
    type: "body-large",
    style: styles.strong,
    stacks: (track, widest) =>
      segmentsStack({
        track,
        widest,
        count: choices.length,
        look: seg,
        padX: spacing.md,
        mark: 18 + spacing.sm,
      }),
  });
  // #803: a word that can't fit its segment stacks the list, never splits.
  const stacked = fit.stacked;
  return (
    <View style={[styles.segmentedField, { opacity: form.opacity }]}>
      <HumText
        type={ios ? "body" : "meta"}
        color={colors.textSecondary}
        style={ios ? styles.segmentedLabelIos : styles.segmentedLabelAndroid}
      >
        {label}
      </HumText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(label)}
        onLayout={fit.onTrackLayout}
        style={[
          styles.track,
          stacked && styles.trackStacked,
          {
            minHeight: seg.minHeight,
            padding: seg.padding,
            borderRadius:
              stacked && seg.material ? radius.md : seg.borderRadius,
            borderWidth: seg.borderWidth,
            borderColor: seg.borderColor,
            backgroundColor: seg.trackColor,
          },
        ]}
      >
        {choices.map((choice, i) => {
          const chosen = choice.value === value;
          return (
            <Press
              key={choice.value}
              label={choice.label}
              role="radio"
              state={{ checked: chosen }}
              onPress={
                form.pressable ? () => onChange(choice.value) : undefined
              }
              style={[
                styles.segment,
                stacked && [
                  styles.segmentStacked,
                  { minHeight: seg.minHeight },
                ],
                {
                  borderRadius: seg.segmentRadius,
                  backgroundColor: chosen ? seg.chosenColor : undefined,
                  boxShadow: chosen ? seg.chosenShadow : undefined,
                },
                seg.material && i > 0
                  ? stacked
                    ? { borderTopWidth: 1, borderTopColor: seg.borderColor }
                    : { borderLeftWidth: 1, borderLeftColor: seg.borderColor }
                  : null,
              ]}
            >
              {seg.material && chosen ? (
                <Icon name="check" size={18} color={colors.textPrimary} />
              ) : null}
              <HumText
                type="body-large"
                color={chosen ? colors.textPrimary : colors.textSecondary}
                style={[
                  styles.segmentText,
                  stacked && styles.segmentTextStacked,
                  ios && chosen ? styles.strong : styles.medium,
                ]}
              >
                {choice.label}
              </HumText>
            </Press>
          );
        })}
        {fit.measure}
      </View>
      <View style={ios ? styles.groupFoot : styles.androidMessage}>
        <Message error={error} help={help} />
      </View>
    </View>
  );
}

/** `Server · Hum Cloud · Change`: iOS a group row, Android a tonal row with a globe. */
export function ServerRow({
  name,
  onChange,
}: {
  name: string;
  onChange: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const form = useFormLook();
  const press = form.pressable ? onChange : undefined;
  const change = (
    <HumText type="body" color={colors.textPrimary} style={styles.medium}>
      {serverCopy.change}
    </HumText>
  );
  if (platform === "ios")
    return (
      <Press
        label={serverCopy.spokenRow(name)}
        onPress={press}
        style={[
          styles.iosRow,
          { minHeight: look.ios.row, opacity: form.opacity },
        ]}
      >
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={{ width: look.ios.label }}
        >
          {serverCopy.label}
        </HumText>
        <HumText
          type="body-large"
          color={colors.textSecondary}
          style={styles.fill}
        >
          {name}
        </HumText>
        {change}
      </Press>
    );
  return (
    <Press
      label={serverCopy.spokenRow(name)}
      onPress={press}
      style={[
        styles.tonalRow,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          opacity: form.opacity,
        },
      ]}
    >
      <Icon name="globe" size={20} color={colors.textSecondary} />
      <HumText type="body" color={colors.textSecondary} style={styles.fill}>
        {serverCopy.androidRow(name)}
      </HumText>
      {change}
    </Press>
  );
}

export function EyeButton({
  shown,
  onPress,
}: {
  shown: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const icon: IconName = shown ? "eye-off" : "eye";
  const form = useFormLook();
  return (
    <Press
      label={signIn.showPassword}
      role="switch"
      state={{ checked: shown }}
      onPress={form.pressable ? onPress : undefined}
      style={[styles.eye, { minWidth: touchTarget[platform].size }]}
    >
      <Icon
        name={icon}
        size={look[platform].eyeIcon}
        color={colors.textSecondary}
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1, textAlign: "right" },
  center: { textAlign: "center" },
  /** Laid out as one line of text; the touch target reaches into the gaps around it. */
  middle: { alignSelf: "center", marginVertical: -spacing.md },
  start: { alignSelf: "flex-start", marginLeft: -spacing.sm },
  end: { alignSelf: "flex-end", marginRight: -spacing.sm },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  scroll: { paddingBottom: spacing["2xl"], gap: spacing.md },
  titleBlock: { gap: spacing.sm },
  bar: { gap: spacing.md },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  textButton: {
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noteText: { flex: 1, gap: spacing.unit },
  noteStack: { flexDirection: "column", alignItems: "stretch" },
  noteTop: { minHeight: tipClose },
  noteClose: {
    width: tipClose,
    height: tipClose,
    alignItems: "center",
    justifyContent: "center",
  },
  noteCloseTop: {
    position: "absolute",
    top: spacing.lg,
    right: spacing.lg,
  },
  steps: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  bars: { flex: 1, flexDirection: "row", gap: spacing.unit + 2 },
  bar3: { flex: 1, borderRadius: radius.pill },
  groupWrap: { gap: spacing.sm },
  group: { borderRadius: radius.sheet, overflow: "hidden" },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  groupFoot: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingLeft: spacing.lg,
  },
  groupMessages: { flex: 1, gap: spacing.sm },
  aside: { marginTop: -spacing.md },
  error: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  errorIcon: { paddingTop: 2 },
  iosRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  stackedChoice: { gap: spacing.unit / 2 },
  iosRowStacked: { flexDirection: "column", alignItems: "stretch", gap: 2 },
  iosInputLine: { flex: 1, flexDirection: "row", alignItems: "center" },
  iosInput: { flex: 1, minWidth: 0, paddingVertical: spacing.sm },
  iosInputStacked: { paddingTop: 0 },
  splitValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    flexShrink: 0,
    maxWidth: "50%",
  },
  splitInput: { flex: 0, minWidth: 64, textAlign: "right" },
  labelLine: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  choiceValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexShrink: 1,
  },
  androidFields: { gap: spacing.lg },
  outlined: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.xs,
    paddingLeft: spacing.lg,
    paddingRight: spacing.unit,
  },
  dropdown: { paddingRight: spacing.md, gap: spacing.sm },
  androidInput: { flex: 1, minWidth: 0, paddingVertical: spacing.md },
  largeFieldPadding: { paddingVertical: spacing.lg },
  staticFieldLabel: { marginBottom: spacing.unit },
  floatLabel: { position: "absolute", left: spacing.md - 2 },
  floatLabelUp: { top: -9, paddingHorizontal: spacing.unit },
  floatLabelIn: { top: 0, bottom: 0, justifyContent: "center", paddingLeft: 2 },
  leading: { marginRight: spacing.sm },
  afterLeading: { paddingLeft: spacing["3xl"] + 2 },
  androidMessage: { paddingHorizontal: spacing.lg, paddingTop: spacing.unit },
  segmentedField: { gap: spacing.sm, marginTop: spacing.sm },
  segmentedLabelIos: { paddingLeft: spacing.lg },
  segmentedLabelAndroid: { paddingLeft: spacing.unit },
  track: { flexDirection: "row", overflow: "hidden" },
  segment: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.unit,
  },
  segmentText: { flexShrink: 1, textAlign: "center" },
  trackStacked: { flexDirection: "column" },
  segmentStacked: {
    flex: 0,
    justifyContent: "flex-start",
    paddingHorizontal: spacing.md,
  },
  segmentTextStacked: { textAlign: "auto" },
  tonalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingLeft: spacing.md,
    paddingRight: spacing.lg,
    borderRadius: radius.md,
  },
  eye: { alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
});
