import {
  disabledOpacity,
  humTheme,
  nativeTextStyle,
  radius,
  spacing,
} from "@hum/tokens";
import {
  Children,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  useState,
} from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { firstRun, server as serverCopy, signIn } from "./copy.ts";

/** DESIGN.md "Phone auth screens": sizes that differ by platform. */
const look = {
  ios: { mark: 44, title: 32, titleLine: 38, row: 52, label: 84, primary: 50 },
  android: {
    mark: 48,
    title: 28,
    titleLine: 36,
    row: 56,
    label: 0,
    primary: 48,
  },
} as const;

/** The auth screens' background: iOS grouped canvas, Android surface (dark: canvas). */
function useBackground(): string {
  const { colors, platform, scheme } = useShell();
  return platform === "ios" || scheme === "dark"
    ? colors.canvas
    : colors.surface;
}

export function Mark() {
  const { platform } = useShell();
  const size = look[platform].mark;
  const tile = humTheme.dark;
  return (
    <View
      accessible={false}
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          backgroundColor: tile.surfaceElevated,
          borderRadius: platform === "ios" ? radius.lg : radius.sheet,
        },
      ]}
    >
      <Icon name="waveform" size={size * 0.55} color={tile.textPrimary} />
    </View>
  );
}

export function PrimaryButton({
  label,
  loadingLabel,
  loading = false,
  disabled = false,
  onPress,
}: {
  label: string;
  loadingLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const shown = loading && loadingLabel ? loadingLabel : label;
  return (
    <Press
      label={shown}
      state={{ disabled: disabled || loading, busy: loading }}
      onPress={disabled || loading ? undefined : onPress}
      style={[
        styles.primary,
        {
          minHeight: look[platform].primary,
          borderRadius: ios ? radius.lg : radius.pill,
          backgroundColor: colors.ctaPrimaryBg,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.ctaPrimaryFg} />
      ) : null}
      <HumText
        type="body-large"
        color={colors.ctaPrimaryFg}
        style={styles.strong}
      >
        {shown}
      </HumText>
    </Press>
  );
}

export function TextButton({
  label,
  onPress,
  align = "center",
}: {
  label: string;
  onPress: () => void;
  align?: "center" | "start" | "end";
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.textButton,
        {
          minHeight: touchTarget[platform].size,
          alignSelf:
            align === "center"
              ? "center"
              : align === "start"
                ? "flex-start"
                : "flex-end",
        },
      ]}
    >
      <HumText type="body-large" color={colors.focus} style={styles.strong}>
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
}: {
  header?: ReactNode;
  title: string;
  help?: string | null;
  children: ReactNode;
  primary: ReactNode;
  below?: ReactNode;
  footnote?: ReactNode;
}) {
  const { colors, platform } = useShell();
  const insets = useSafeAreaInsets();
  const background = useBackground();
  const size = look[platform];
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.fill, { backgroundColor: background }]}
    >
      <ScrollView
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + spacing["2xl"] },
        ]}
      >
        {header}
        <Mark />
        <View style={styles.titleBlock}>
          <HumText
            type="large-title"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={{
              fontSize: size.title,
              lineHeight: size.titleLine,
              fontWeight: "700",
            }}
          >
            {title}
          </HumText>
          {help ? (
            <HumText type="body-large" color={colors.textSecondary}>
              {help}
            </HumText>
          ) : null}
        </View>
        {children}
      </ScrollView>
      <View
        style={[
          styles.bar,
          {
            paddingBottom: Math.max(insets.bottom, spacing.lg),
            backgroundColor: background,
            borderTopColor: colors.hairline,
          },
        ]}
      >
        {primary}
        {below}
        {footnote}
      </View>
    </KeyboardAvoidingView>
  );
}

export function Footnote({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary} style={styles.center}>
      {children}
    </HumText>
  );
}

export type NoteTone = "neutral" | "redline" | "amber";

/** A note above the fields: neutral for no connection, redline for paused, amber for queued. */
export function Note({
  tone,
  title,
  chip,
  body,
}: {
  tone: NoteTone;
  title?: string;
  chip?: string;
  body: string;
}) {
  const { colors, scheme } = useShell();
  const fill = {
    neutral: {
      bg: scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
      title: colors.textPrimary,
      border: colors.hairline,
    },
    redline: {
      bg: colors.redlineBg,
      title: colors.redlineText,
      border: colors.redline,
    },
    amber: {
      bg: colors.amberBg,
      title: colors.amberText,
      border: colors.interlockBlockedBorder,
    },
  }[tone];
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      style={[
        styles.note,
        { backgroundColor: fill.bg, borderColor: fill.border },
      ]}
    >
      {chip ? (
        <HumText type="meta" mono color={fill.title} style={styles.strong}>
          {chip}
        </HumText>
      ) : null}
      {title ? (
        <HumText type="body-large" color={fill.title} style={styles.strong}>
          {title}
        </HumText>
      ) : null}
      <HumText type="body" color={colors.textSecondary}>
        {body}
      </HumText>
    </View>
  );
}

export function StepHeader({ step }: { step: number }) {
  const { colors, platform } = useShell();
  return (
    <View style={styles.steps}>
      <HumText type="meta" color={colors.textSecondary}>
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
                  i <= step ? colors.textPrimary : colors.hairlineStrong,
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
    /** iOS: label above the value, as for `Organisation name`. */
    stacked?: boolean;
    trailing?: ReactNode;
  };

function GroupMessages({ items }: { items: FieldMessages[] }) {
  const { colors } = useShell();
  return (
    <>
      {items.map((m, i) =>
        m.error || m.help ? (
          <HumText
            // biome-ignore lint/suspicious/noArrayIndexKey: messages follow their fields' order
            key={i}
            type="body"
            color={m.error ? colors.redlineText : colors.textSecondary}
            accessibilityLiveRegion={m.error ? "polite" : undefined}
            style={styles.groupMessage}
          >
            {m.error ?? m.help}
          </HumText>
        ) : null,
      )}
    </>
  );
}

/**
 * iOS: one inset group, rows split by hairlines, errors and help under the
 * group. Android: the fields stacked, each with its own messages.
 */
export function FieldGroup({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  const rows = Children.toArray(children).filter(isValidElement);
  if (platform === "android")
    return (
      <View style={styles.androidFields}>
        {rows}
        {footer}
      </View>
    );
  const messages = rows.map(
    (row) => (row as ReactElement<FieldMessages>).props,
  );
  const invalid = messages.some((m) => m.error || m.invalid);
  return (
    <View style={styles.groupWrap}>
      <View
        style={[
          styles.group,
          {
            backgroundColor: colors.surface,
            borderColor: invalid
              ? colors.redline
              : scheme === "dark"
                ? colors.hairline
                : "transparent",
            borderWidth: invalid ? 1 : StyleSheet.hairlineWidth,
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
      <GroupMessages items={messages} />
      {footer}
    </View>
  );
}

const inputText = (platform: "ios" | "android") => {
  const base = nativeTextStyle(platform, "body-large");
  return { fontSize: base.fontSize, fontWeight: base.fontWeight };
};

export function Field({
  ref,
  label,
  error,
  invalid,
  help,
  stacked,
  trailing,
  editable,
  ...input
}: FieldProps) {
  const { colors, platform, fontScale } = useShell();
  const background = useBackground();
  const [focused, setFocused] = useState(false);
  const red = Boolean(error) || Boolean(invalid);
  const dim = editable === false ? 0.6 : 1;
  const common = {
    ref,
    editable,
    accessibilityLabel: label,
    placeholderTextColor: colors.textMuted,
    selectionColor: colors.focus,
    onFocus: (e: Parameters<NonNullable<TextInputProps["onFocus"]>>[0]) => {
      setFocused(true);
      input.onFocus?.(e);
    },
    onBlur: (e: Parameters<NonNullable<TextInputProps["onBlur"]>>[0]) => {
      setFocused(false);
      input.onBlur?.(e);
    },
  };

  if (platform === "ios") {
    const stack = stacked || fontScale >= largeTextScale;
    return (
      <View
        style={[
          styles.iosRow,
          stack && styles.iosRowStacked,
          { minHeight: look.ios.row, opacity: dim },
        ]}
      >
        <HumText
          type="body-large"
          color={red ? colors.redlineText : colors.textPrimary}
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
              inputText("ios"),
              { color: colors.textPrimary },
            ]}
          />
          {trailing}
        </View>
      </View>
    );
  }

  const floated = focused || Boolean(input.value);
  const borderColor = red
    ? colors.redline
    : focused
      ? colors.focus
      : colors.hairlineStrong;
  return (
    <View style={{ opacity: dim }}>
      <View
        style={[
          styles.outlined,
          {
            minHeight: look.android.row,
            borderColor,
            borderWidth: focused || red ? 2 : 1,
          },
        ]}
      >
        <TextInput
          {...input}
          {...common}
          placeholder={floated ? input.placeholder : undefined}
          style={[
            styles.androidInput,
            inputText("android"),
            { color: colors.textPrimary },
          ]}
        />
        {trailing}
        <View
          pointerEvents="none"
          style={[
            styles.floatLabel,
            floated
              ? [styles.floatLabelUp, { backgroundColor: background }]
              : styles.floatLabelIn,
          ]}
        >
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
      {error || help ? (
        <HumText
          type="meta"
          color={error ? colors.redlineText : colors.textSecondary}
          accessibilityLiveRegion={error ? "polite" : undefined}
          style={styles.androidMessage}
        >
          {error ?? help}
        </HumText>
      ) : null}
    </View>
  );
}

/** A row that opens a list: iOS chevron row, Android exposed dropdown. */
export function ChoiceField({
  label,
  value,
  error,
  help,
  onPress,
}: FieldMessages & {
  label: string;
  value: string;
  onPress: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const background = useBackground();
  if (platform === "ios") {
    const stack = fontScale >= largeTextScale;
    return (
      <Press
        label={`${label}, ${value}`}
        onPress={onPress}
        style={[
          styles.iosRow,
          stack && styles.iosRowStacked,
          { minHeight: look.ios.row },
        ]}
      >
        <HumText
          type="body-large"
          color={error ? colors.redlineText : colors.textPrimary}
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
  return (
    <View>
      <Press
        label={`${label}, ${value}`}
        onPress={onPress}
        style={[
          styles.outlined,
          styles.dropdown,
          {
            minHeight: look.android.row,
            borderColor: error ? colors.redline : colors.hairlineStrong,
            borderWidth: error ? 2 : 1,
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
        <View
          pointerEvents="none"
          style={[
            styles.floatLabel,
            styles.floatLabelUp,
            { backgroundColor: background },
          ]}
        >
          <HumText type="meta" color={colors.textSecondary}>
            {label}
          </HumText>
        </View>
      </Press>
      {error || help ? (
        <HumText
          type="meta"
          color={error ? colors.redlineText : colors.textSecondary}
          style={styles.androidMessage}
        >
          {error ?? help}
        </HumText>
      ) : null}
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
  const change = (
    <HumText type="body-large" color={colors.focus} style={styles.strong}>
      {serverCopy.change}
    </HumText>
  );
  if (platform === "ios")
    return (
      <Press
        label={serverCopy.spokenRow(name)}
        onPress={onChange}
        style={[styles.iosRow, { minHeight: look.ios.row }]}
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
      onPress={onChange}
      style={[
        styles.tonalRow,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
        },
      ]}
    >
      <Icon name="globe" size={20} color={colors.textSecondary} />
      <HumText type="body-large" color={colors.textPrimary} style={styles.fill}>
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
  return (
    <Press
      label={signIn.showPassword}
      role="switch"
      state={{ checked: shown }}
      onPress={onPress}
      style={[styles.eye, { minWidth: touchTarget[platform].size }]}
    >
      <Icon name={icon} size={22} color={colors.textSecondary} />
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1, textAlign: "right" },
  center: { textAlign: "center" },
  strong: { fontWeight: "600" },
  scroll: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing["2xl"],
    gap: spacing.xl,
  },
  mark: { alignItems: "center", justifyContent: "center" },
  titleBlock: { gap: spacing.sm },
  bar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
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
    gap: spacing.unit,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  steps: { gap: spacing.sm },
  bars: { flexDirection: "row", gap: spacing.unit + 2 },
  bar3: { flex: 1, borderRadius: radius.pill },
  groupWrap: { gap: spacing.sm },
  group: { borderRadius: radius.sheet, overflow: "hidden" },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  groupMessage: { paddingHorizontal: spacing.lg },
  iosRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  iosRowStacked: { flexDirection: "column", alignItems: "stretch", gap: 2 },
  iosInputLine: { flex: 1, flexDirection: "row", alignItems: "center" },
  iosInput: { flex: 1, paddingVertical: spacing.sm },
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
  androidInput: { flex: 1, paddingVertical: spacing.md },
  floatLabel: { position: "absolute", left: spacing.md - 2 },
  floatLabelUp: { top: -9, paddingHorizontal: spacing.unit },
  floatLabelIn: { top: 0, bottom: 0, justifyContent: "center", paddingLeft: 2 },
  androidMessage: { paddingHorizontal: spacing.lg, paddingTop: spacing.unit },
  tonalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
  eye: { alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
});
