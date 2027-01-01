import { t } from "@hum/i18n/mobile";
import { humMarkTiles, spokenText } from "@hum/session";
import {
  iconSize,
  nativeFontFamilies,
  nativeMonoFallback,
  phoneSizes,
  radius,
  spacing,
} from "@hum/tokens";
import {
  Children,
  createContext,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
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
import { choiceLook, segmentsStack } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { header as shellCopy } from "../shell/copy.ts";
import { RevealField } from "../shell/focus-reveal.ts";
import { Screen, useSafeWidth } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, tipClose, touchTarget } from "../shell/layout.ts";
import { HumMarkTile } from "../shell/mark";
import {
  PinnedActionBar,
  PinnedBarScope,
  useKeyboardShown,
} from "../shell/pinned-bar";
import { pinnedBar } from "../shell/pinned-bar-surface.ts";
import { TextScaleOverride } from "../shell/textScale.ts";
import { HumText, Press, useSegmentStack, useShell } from "../shell/ui";
import { Notice, Panel, PanelRow } from "../work-orders/blocks";
import { firstRun, server as serverCopy, signIn } from "./copy.ts";
import { datesSideBySide } from "./date-field.ts";
import {
  fieldBox,
  fieldGap,
  fieldPadding,
  fieldWraps,
  formLook,
  inputLineHeight,
  look,
  noteLines,
  revealDelta,
} from "./look.ts";

const FormBusy = createContext(false);
export const useFormLook = () => formLook(useContext(FormBusy));

export const BusyForm = FormBusy.Provider;

/** Below the status bar: room for a native navigation bar above the mark tile. */
const markTop = spacing["3xl"] + spacing.xl;

/** The ground every page sits on, on both phones. */
export function useBackground(): string {
  return useShell().colors.canvas;
}

/** `decorative` where a screen reader should pass it by for the words below. */
export function Mark({ decorative = false }: { decorative?: boolean }) {
  const { platform } = useShell();
  const tile = humMarkTiles.auth[platform];
  return (
    <HumMarkTile
      size={tile.tile}
      radius={tile.radius}
      mark={tile.mark}
      label={decorative ? undefined : shellCopy.hum}
    />
  );
}

export function PrimaryButton({
  label,
  leading,
  loadingLabel,
  loading = false,
  disabled = false,
  tone = "primary",
  onPress,
  onPressIn,
  onPressOut,
}: {
  label: string;
  leading?: ReactNode;
  loadingLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  /**
   * `destructive` is the redline fill for an action that ends something;
   * `secondary` is the standard secondary, which AI confirms use.
   */
  tone?: "primary" | "secondary" | "destructive";
  onPress: () => void;
  /** The finger's part of a press. A screen reader or key has neither. */
  onPressIn?: (() => void) | undefined;
  onPressOut?: (() => void) | undefined;
}) {
  const shown = loading && loadingLabel ? loadingLabel : label;
  return (
    <ActionButton
      label={shown}
      leading={leading}
      tone={tone}
      disabled={disabled}
      busy={loading}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
    />
  );
}

/**
 * An action drawn as words alone: blue, or quiet for `Back`. Every text button
 * on the phones is this one.
 */
export function TextButton({
  label,
  onPress,
  align = "center",
  tone = "link",
  icon,
  busy = false,
  accessibilityLabel = label,
  disabled = false,
  ref,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  accessibilityLabel?: string;
  disabled?: boolean;
  busy?: boolean;
  ref?: Ref<HostInstance>;
  /**
   * `stretch` fills the width, under a filled button. `row` takes the place
   * its row gives it, such as beside a heading.
   */
  align?: "center" | "start" | "end" | "stretch" | "row";
  /** `neutral` for `Back`, which leaves rather than acts. */
  tone?: "link" | "neutral";
}) {
  const { colors, platform } = useShell();
  const form = useFormLook();
  const fg = tone === "neutral" || disabled ? colors.textMuted : colors.link;
  const off = disabled || busy;
  const centred = align === "center" || align === "stretch";
  const place = {
    center: styles.middle,
    start: styles.start,
    end: styles.end,
    stretch: styles.stretch,
    row: null,
  }[align];
  return (
    <Press
      label={accessibilityLabel}
      ref={ref}
      state={off ? { disabled: true, busy } : undefined}
      onPress={form.pressable && !off ? onPress : undefined}
      style={[
        styles.textButton,
        centred && styles.centred,
        {
          minHeight: touchTarget[platform].size,
          opacity: form.opacity,
        },
        place,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Icon name={icon} size={18} color={fg} />
      ) : null}
      <HumText
        type="body"
        color={fg}
        style={[
          styles.shrink,
          tone !== "neutral" && styles.medium,
          centred && styles.center,
        ]}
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
  help?: string;
  children: ReactNode;
  primary: ReactNode;
  below?: ReactNode;
  footnote?: ReactNode;
  /** A request is running: the form dims and takes no press. */
  busy?: boolean;
}) {
  const { platform, fontScale, reduceMotion } = useShell();
  const background = useBackground();
  const size = look[platform];
  const large = fontScale >= largeTextScale;
  const showMark = !header && !large;
  // With the keyboard up the bar keeps only the primary, so the form keeps
  // the room; the footnote scrolls with the form, as at large text.
  const keyboard = useKeyboardShown();
  const footnoteScrolls = large || keyboard;
  const viewport = useRef<ViewInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  // The pinned bar and its fade float over the viewport's end.
  const clear = useRef(0);
  const focused = useRef<ViewInstance | null>(null);
  // A focused input must stay above the pinned bar when the keyboard resizes the form.
  const reveal = useCallback(() => {
    const target = focused.current;
    const frame = viewport.current;
    if (!target || !frame) return;
    frame.measureInWindow((_x, top, _w, height) =>
      target.measureInWindow((_fx, y, _fw, h) => {
        if (focused.current !== target) return;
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
      }),
    );
  }, [reduceMotion]);
  const onFocusChange = useCallback(
    (field: ViewInstance, on: boolean) => {
      if (on) focused.current = field;
      else if (focused.current === field) focused.current = null;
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
                      <AuthTitle title={title} help={help} />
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

/** The large title of a page before Hum opens, with the sentence under it. */
export function AuthTitle({ title, help }: { title: string; help?: string }) {
  const { colors, platform, type } = useShell();
  return (
    <View
      style={[styles.titleBlock, { marginBottom: look[platform].afterTitle }]}
    >
      <HumText
        type="large-title"
        text={type.recordTitle}
        color={colors.textPrimary}
        accessibilityRole="header"
        maxScale={largeTextScale}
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
  );
}

/**
 * What a phone shows while Hum is asked why its session ended: sign-in's mark
 * and title, still, with nothing to press until there is an answer.
 */
export function CheckingSignIn() {
  const { platform, fontScale } = useShell();
  const background = useBackground();
  const size = look[platform];
  const large = fontScale >= largeTextScale;
  const status = useRef<ViewInstance>(null);
  // TalkBack focuses the only stop and reads it, so a live region here would say
  // it twice. VoiceOver doesn't go there by itself, so Hum moves its focus.
  // The mark stays decorative: as a stop of its own, it kept that focus.
  useEffect(() => {
    if (platform === "ios" && status.current)
      AccessibilityInfo.sendAccessibilityEvent(status.current, "focus");
  }, [platform]);
  return (
    <Screen style={[styles.fill, { backgroundColor: background }]}>
      <View
        style={[
          styles.scroll,
          {
            paddingTop: large ? size.headerTop : markTop,
            paddingHorizontal: size.margin,
          },
        ]}
      >
        {large ? null : <Mark decorative />}
        <View
          ref={status}
          accessible
          accessibilityLabel={spokenText(signIn.checking)}
          accessibilityState={{ busy: true }}
        >
          <AuthTitle title={signIn.checking} />
        </View>
      </View>
    </Screen>
  );
}

/** Quiet words under a form, or from the `start` edge under a group of rows. */
export function Footnote({
  align = "center",
  children,
}: {
  align?: "center" | "start";
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <HumText
      type="body"
      color={colors.textMuted}
      style={align === "center" ? styles.center : undefined}
    >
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
  const { colors, platform } = useShell();
  return (
    <Notice
      icon={icon}
      color={
        {
          neutral: colors.textPrimary,
          redline: colors.redlineText,
          amber: colors.amberText,
        }[tone]
      }
      chip={chip}
      title={title}
      body={body}
      action={action}
      side={
        close ? (
          <Press
            label={close.label}
            onPress={close.onPress}
            hitSlop={(touchTarget[platform].size - tipClose) / 2}
            style={styles.noteClose}
          >
            <Icon name="close" size={16} color={colors.textSecondary} />
          </Press>
        ) : undefined
      }
    />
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
                  i <= step ? colors.link : colors.hairlineStrong,
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

interface FieldMessages {
  /** Shown under the field after the alert icon. */
  error?: string;
  /** Marks the field as wrong without a message of its own. */
  invalid?: boolean;
  help?: string;
}

/** A field's error, after the alert icon, or its help. */
export function Message({ error, help }: FieldMessages) {
  const { colors, type } = useShell();
  if (!error)
    return help ? (
      <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
        {help}
      </HumText>
    ) : null;
  return (
    <View style={styles.error} accessible accessibilityLiveRegion="polite">
      <View style={styles.errorIcon}>
        <Icon name="alert" size={16} color={colors.redlineText} />
      </View>
      <HumText
        type="meta"
        text={type.rowMeta}
        color={colors.redlineText}
        style={styles.fill}
      >
        {error}
      </HumText>
    </View>
  );
}

/** A label, the control under it, then its error or help: every field's layout. */
export function FieldFrame({
  ref,
  label,
  named = true,
  error,
  help,
  highlighted = false,
  onLayout,
  children,
}: Omit<FieldMessages, "invalid"> & {
  ref?: Ref<ViewInstance>;
  label: string;
  /** The control says the label itself, so a screen reader skips the words above it. */
  named?: boolean;
  highlighted?: boolean;
  onLayout?: () => void;
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  const form = useFormLook();
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={onLayout}
      style={[styles.field, { opacity: form.opacity }]}
    >
      <HumText
        type="meta"
        text={type.rowMeta}
        color={highlighted ? colors.link : colors.textPrimary}
        style={styles.strong}
        accessible={!named}
        accessibilityElementsHidden={named}
        importantForAccessibility={named ? "no-hide-descendants" : "auto"}
      >
        {label}
      </HumText>
      {children}
      <Message error={error} help={help} />
    </View>
  );
}

/** Fields one under another. */
export function FieldGroup({ children }: { children: ReactNode }) {
  return <View style={styles.fields}>{children}</View>;
}

/**
 * Two short fields in one row, one under the other at large text. A date needs
 * more room than a number: `dated` also stacks them where its words don't fit
 * whole (DESIGN.md, Two dates).
 */
export function FieldPair({
  dated = false,
  children,
}: {
  dated?: boolean;
  children: ReactNode;
}) {
  const width = useSafeWidth();
  const { fontScale, type } = useShell();
  const stack = dated
    ? !datesSideBySide({ width, size: type.fact.fontSize, fontScale })
    : fontScale >= largeTextScale;
  return (
    <View style={stack ? styles.fields : styles.pair}>
      {Children.toArray(children).map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a pair keeps its order
        <View key={i} style={stack ? undefined : styles.fill}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** A value nobody can change here: its label and the words, with no box. */
export function PlainField({
  label,
  spoken = label,
  value,
  mono,
  help,
}: {
  label: string;
  spoken?: string;
  value: string;
  mono?: boolean;
  help?: string;
}) {
  const { colors, type } = useShell();
  return (
    <FieldFrame label={label} help={help}>
      <HumText
        type="body-large"
        text={type.fact}
        mono={mono}
        color={colors.textPrimary}
        accessibilityLabel={spokenText(`${spoken}, ${value}`)}
      >
        {value}
      </HumText>
    </FieldFrame>
  );
}

type FieldProps = FieldMessages &
  Omit<TextInputProps, "style" | "ref"> & {
    ref?: Ref<TextInputInstance>;
    label: string;
    /** The full name read aloud when `label` is a short one, as `Interval`. */
    spoken?: string;
    /** What the number counts, in quiet text at the field's end, as `days`. */
    unit?: string;
    /** Typed in mono, as every site code. */
    mono?: boolean;
    /** A note's tallest box, where less than its eight lines fit. */
    most?: number;
    /** Wrap at every text size, on Android or on both platforms. */
    wraps?: boolean | "always";
    /** A button at the field's end, as `Show password`. */
    trailing?: ReactNode;
    /** The selected nameplate box points to this field. */
    highlighted?: boolean;
  };

/** One typed value. Without `onChangeText` and not `editable`, it is a `PlainField`. */
export function Field(props: FieldProps) {
  if (props.editable === false && !props.onChangeText)
    return (
      <PlainField
        label={props.label}
        spoken={props.spoken}
        value={props.value || props.placeholder || ""}
        mono={props.mono}
        help={props.help}
      />
    );
  return <TypedField {...props} />;
}

function TypedField({
  ref,
  label,
  unit,
  spoken = unit ? `${label}, ${unit}` : label,
  error,
  invalid,
  help,
  mono,
  wraps,
  most,
  trailing,
  highlighted = false,
  editable = true,
  multiline: note = false,
  ...input
}: FieldProps) {
  const { colors, platform, fontScale, type } = useShell();
  const [focused, setFocused] = useState(false);
  const form = useFormLook();
  const view = useRef<ViewInstance>(null);
  const reveal = useContext(RevealField);
  const wrap = fieldWraps({
    platform,
    fontScale,
    secure: Boolean(input.secureTextEntry),
    wrapsOnAndroid: Boolean(wraps),
    wrapsOnIos: wraps === "always",
  });
  const scale = useContext(TextScaleOverride) ?? 1;
  const box = fieldBox(colors, platform, {
    focused,
    picked: highlighted,
    wrong: Boolean(error) || Boolean(invalid),
  });
  const pad = fieldPadding(platform, box.borderWidth);
  const lineHeight = inputLineHeight({ platform, wraps: wrap || note });
  const line = type.fact.lineHeight * fontScale;
  const tall = (lines: number) => lines * line + 2 * pad.paddingVertical;
  const limit = Math.min(
    tall(noteLines.most),
    Math.max(most ?? Number.POSITIVE_INFINITY, tall(1)),
  );
  return (
    <FieldFrame
      ref={view}
      label={label}
      error={error}
      help={help}
      highlighted={highlighted}
      onLayout={() => {
        if (focused && view.current) reveal(view.current, true);
      }}
    >
      <View style={[styles.box, box]}>
        <TextInput
          {...input}
          ref={ref}
          editable={form.pressable && editable}
          multiline={wrap || note}
          submitBehavior={
            wrap && !note
              ? (input.submitBehavior ?? "blurAndSubmit")
              : input.submitBehavior
          }
          accessibilityLabel={spokenText(spoken)}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.focus}
          onFocus={(e) => {
            setFocused(true);
            if (view.current) reveal(view.current, true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            if (view.current) reveal(view.current, false);
            input.onBlur?.(e);
          }}
          style={[
            styles.input,
            pad,
            note && {
              minHeight: Math.min(tall(noteLines.least), limit),
              maxHeight: limit,
              textAlignVertical: "top",
            },
            {
              fontSize: type.fact.fontSize * scale,
              fontWeight: type.fact.fontWeight,
              fontFamily: mono
                ? nativeMonoFallback[platform]
                : nativeFontFamilies.sans,
              color: editable ? colors.textPrimary : colors.textSecondary,
            },
            (mono || unit) && { fontVariant: ["tabular-nums"] },
            lineHeight !== undefined && { lineHeight: lineHeight * scale },
          ]}
        />
        {unit ? (
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.unit,
              {
                // `days before` keeps its line; large digits keep half the box.
                maxWidth: fontScale >= largeTextScale ? "50%" : "66%",
                paddingRight: pad.paddingHorizontal,
              },
            ]}
          >
            {unit}
          </HumText>
        ) : null}
        {trailing}
      </View>
    </FieldFrame>
  );
}

/** Finds rows in a list: a magnifier, the words, and a button that clears them. */
export function SearchField({
  ref,
  label,
  value,
  onChangeText,
  placeholder = label,
  spellCheck = false,
  close,
  ...input
}: Pick<
  TextInputProps,
  "autoFocus" | "maxLength" | "onBlur" | "onFocus" | "placeholder"
> & {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  /** Only where the words typed can be kept as the answer. */
  spellCheck?: boolean;
  /** Where the search opens and closes: with nothing typed, the button closes it. */
  close?: { label: string; onPress: () => void };
  ref?: Ref<TextInputInstance>;
}) {
  const { colors, platform, type } = useShell();
  const [focused, setFocused] = useState(false);
  const form = useFormLook();
  const scale = useContext(TextScaleOverride) ?? 1;
  const target = touchTarget[platform].size;
  const { borderWidth, ...box } = fieldBox(colors, platform, { focused });
  const end = value
    ? { label: t("mobile.option.clear"), onPress: () => onChangeText("") }
    : close;
  return (
    <View
      style={[
        styles.box,
        box,
        {
          borderWidth,
          minHeight: target,
          paddingLeft: spacing.md - borderWidth,
          opacity: form.opacity,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textSecondary} />
      <TextInput
        {...input}
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        editable={form.pressable}
        accessibilityLabel={spokenText(label)}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.focus}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={spellCheck}
        clearButtonMode="never"
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          styles.input,
          {
            paddingHorizontal: spacing.sm,
            fontSize: type.fact.fontSize * scale,
            fontWeight: type.fact.fontWeight,
            fontFamily: nativeFontFamilies.sans,
            color: colors.textPrimary,
          },
        ]}
      />
      {end && form.pressable ? (
        <Press
          label={end.label}
          onPress={end.onPress}
          style={[
            styles.clear,
            { width: target, height: target, margin: -borderWidth },
          ]}
        >
          <Icon name="close" color={colors.textSecondary} size={18} />
        </Press>
      ) : null}
    </View>
  );
}

/** The same box over a list that is searched on its own page: a press opens it. */
export function SearchButton({
  label,
  placeholder,
  onPress,
}: {
  label: string;
  placeholder: string;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  const { borderWidth, ...box } = fieldBox(colors, platform, {});
  return (
    <Press
      label={label}
      role="search"
      onPress={onPress}
      style={[
        styles.box,
        styles.searchButton,
        box,
        {
          borderWidth,
          minHeight: touchTarget[platform].size,
          paddingHorizontal: spacing.md - borderWidth,
        },
      ]}
    >
      <Icon name="search" size={18} color={colors.textSecondary} />
      <HumText
        type="body-large"
        text={type.fact}
        color={colors.textMuted}
        style={styles.shrink}
      >
        {placeholder}
      </HumText>
    </Press>
  );
}

/** A field that opens a list. */
export function ChoiceField({
  ref,
  label,
  value,
  error,
  help,
  highlighted = false,
  onPress,
}: Omit<FieldMessages, "invalid"> & {
  /** The row itself, to move a screen reader's focus to. */
  ref?: Ref<HostInstance>;
  label: string;
  value: string;
  highlighted?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  const form = useFormLook();
  const box = fieldBox(colors, platform, {
    picked: highlighted,
    wrong: Boolean(error),
  });
  return (
    <FieldFrame
      label={label}
      error={error}
      help={help}
      highlighted={highlighted}
    >
      <Press
        ref={ref}
        label={`${label}, ${value}`}
        onPress={form.pressable ? onPress : undefined}
        style={[
          styles.box,
          box,
          fieldPadding(platform, box.borderWidth),
          styles.choice,
        ]}
      >
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textPrimary}
          style={styles.fill}
        >
          {value}
        </HumText>
        <Icon
          name="chevron-down"
          size={iconSize.standard}
          color={colors.textSecondary}
        />
      </Press>
    </FieldFrame>
  );
}

/**
 * One of two or three short words, such as `US | Metric`: a row of equal
 * buttons. A word that can't fit its button stacks them, never splits (#803).
 */
export function SegmentedField<T extends string>({
  label,
  choices,
  value,
  onChange,
  error,
  help,
}: Omit<FieldMessages, "invalid"> & {
  label: string;
  choices: readonly { value: T; label: string }[];
  /** `null` until one is chosen. */
  value: T | null;
  onChange: (value: T) => void;
}) {
  const { colors, type } = useShell();
  const form = useFormLook();
  const fit = useSegmentStack({
    labels: choices.map((choice) => choice.label),
    type: "body-large",
    text: type.fact,
    style: styles.strong,
    stacks: (track, widest) =>
      segmentsStack({
        track,
        widest,
        count: choices.length,
        look: { padding: 0, borderWidth: 0 },
        gap: spacing.sm,
        padX: spacing.md,
      }),
  });
  return (
    <FieldFrame label={label} named={false} error={error} help={help}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(label)}
        onLayout={fit.onTrackLayout}
        style={[styles.equal, fit.stacked && styles.equalStacked]}
      >
        {choices.map((choice) => {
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
                styles.equalButton,
                !fit.stacked && styles.fill,
                choiceLook(colors, chosen, { x: spacing.md, y: spacing.sm }),
              ]}
            >
              <HumText
                type="body-large"
                text={type.fact}
                color={chosen ? colors.link : colors.textPrimary}
                style={[styles.center, chosen ? styles.strong : styles.medium]}
              >
                {choice.label}
              </HumText>
            </Press>
          );
        })}
        {fit.measure}
      </View>
    </FieldFrame>
  );
}

/** `Server`, `Hum Cloud`, `Change`: one row in a card of its own. */
export function ServerRow({
  name,
  onChange,
}: {
  name: string;
  onChange: () => void;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const form = useFormLook();
  return (
    <Panel style={{ opacity: form.opacity }}>
      <PanelRow
        label={serverCopy.spokenRow(name)}
        onPress={form.pressable ? onChange : undefined}
        style={{ minHeight: touchTarget[platform].size }}
      >
        <View
          style={[styles.fill, fontScale < largeTextScale && styles.server]}
        >
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
          >
            {serverCopy.label}
          </HumText>
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {name}
          </HumText>
        </View>
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.link}
          style={styles.strong}
        >
          {serverCopy.change}
        </HumText>
      </PanelRow>
    </Panel>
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
  shrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  /** Laid out as one line of text; the touch target reaches into the gaps around it. */
  middle: { alignSelf: "center", marginVertical: -spacing.md },
  start: { alignSelf: "flex-start", marginLeft: -spacing.sm },
  end: { alignSelf: "flex-end", marginRight: -spacing.sm },
  stretch: { alignSelf: "stretch" },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  scroll: { paddingBottom: spacing["2xl"], gap: spacing.md },
  titleBlock: { gap: spacing.sm },
  bar: { gap: spacing.md },
  textButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
  },
  centred: { justifyContent: "center" },
  noteClose: {
    alignSelf: "flex-start",
    width: tipClose,
    height: tipClose,
    alignItems: "center",
    justifyContent: "center",
  },
  steps: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  bars: { flex: 1, flexDirection: "row", gap: spacing.unit + 2 },
  bar3: { flex: 1, borderRadius: radius.pill },
  field: { gap: fieldGap },
  fields: { gap: spacing.lg },
  pair: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  error: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  errorIcon: { paddingTop: 1 },
  box: { flexDirection: "row", alignItems: "center" },
  input: { flex: 1, minWidth: 0, alignSelf: "stretch" },
  unit: { flexShrink: 1, fontVariant: ["tabular-nums"] },
  clear: { alignItems: "center", justifyContent: "center" },
  searchButton: { gap: spacing.sm, paddingVertical: spacing.sm },
  choice: { gap: spacing.sm },
  equal: { flexDirection: "row", gap: spacing.sm },
  equalStacked: { flexDirection: "column" },
  equalButton: {
    minHeight: phoneSizes.check.buttonHeight,
    alignItems: "center",
    justifyContent: "center",
  },
  server: { flexDirection: "row", gap: spacing.md },
  eye: { alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
});
