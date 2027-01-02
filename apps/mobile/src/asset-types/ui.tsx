import { t } from "@hum/i18n/mobile";
import {
  type CriticalityLevel,
  creditedWords,
  type WordsBy as Program,
  spokenText,
} from "@hum/session";
import {
  disabledOpacity,
  iconSize,
  nativeType,
  phoneSizes,
  phoneType,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  type HostInstance,
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WordsBy } from "../agents/WordsBy";
import { Note, SearchField, TextButton, useFormLook } from "../auth/ui";
import { choiceLook, segmentedLook, segmentsStack } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { filterOptions } from "../shell/filter-options.ts";
import {
  AndroidModalFrame,
  Screen,
  useBottomInset,
  useTopInset,
} from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import {
  type Lines,
  largeTextScale,
  rowMark,
  screenMargin,
  touchTarget,
  wholeWordScale,
} from "../shell/layout.ts";
import { useKeyboardShown } from "../shell/pinned-bar";
import { ChosenMark } from "../shell/SiteSheet";
import {
  SheetCard,
  type SheetMotion,
  SheetScrim,
  useSheetMotion,
} from "../shell/sheet-motion";
import { HumText, Press, useSegmentStack, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import { Modal } from "../shell/window";
import { BackControl, SheetDismiss } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
import { fieldForm, saveError, typePage, typesScreen } from "./copy.ts";

/** A quiet word about a thing: its kind, its role, where it came from. No box. */
export function Tag({
  label,
  icon,
  strong = false,
}: {
  label: string;
  icon?: IconName;
  /** A word people act on, such as `Safety procedure`: full ink and weight. */
  strong?: boolean;
}) {
  const { colors, type, fontScale } = useShell();
  const color = strong ? colors.textPrimary : colors.textSecondary;
  const words = (
    <HumText
      type="meta"
      text={type.rowMeta}
      color={color}
      style={[styles.shrink, strong && styles.strong]}
    >
      {label}
    </HumText>
  );
  if (!icon) return words;
  return (
    <View style={styles.tag}>
      <View
        style={[
          styles.tagIcon,
          { height: type.rowMeta.lineHeight * fontScale },
        ]}
      >
        <Icon name={icon} size={iconSize.compact} color={color} />
      </View>
      {words}
    </View>
  );
}

/** `Crit B`, or `Not scored` with its mark. */
export function CritChip({ level }: { level: CriticalityLevel | null }) {
  return level ? (
    <Tag label={typesScreen.crit(level)} />
  ) : (
    <Tag label={typesScreen.notScored} icon="not-scored" />
  );
}

/** A `Section` whose title opens and closes it. */
function ReferenceGroup({
  title,
  count,
  flush,
  children,
}: {
  title: string;
  count?: number;
  flush: boolean;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const [expanded, setExpanded] = useState(true);
  const opacity = useDisclosure(expanded);
  return (
    <View>
      <Press
        label={count === undefined ? title : `${title}, ${count}`}
        state={{ expanded }}
        onPress={() => setExpanded((v) => !v)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: touchTarget[platform].size,
          gap: spacing.sm,
          // The card below stands this far in, so the name starts with it.
          paddingHorizontal: platform === "android" && !flush ? spacing.lg : 0,
        }}
      >
        <SectionTitle title={title} count={count} style={styles.fill} />
        <Icon
          name={expanded ? "chevron-down" : "chevron-right"}
          size={16}
          color={colors.textSecondary}
        />
      </Press>
      <Animated.View style={{ opacity, display: expanded ? "flex" : "none" }}>
        {children}
      </Animated.View>
    </View>
  );
}

/** The name over a grouped card, and how many it holds. */
export function SectionTitle({
  title,
  count,
  style,
}: {
  title: string;
  /** Left off until it is known. */
  count?: number;
  style?: StyleProp<TextStyle>;
}) {
  const { colors, platform } = useShell();
  return (
    <HumText
      type="body-large"
      text={phoneType[platform].rowTitle}
      color={colors.textPrimary}
      accessibilityRole="header"
      tabular
      style={style}
    >
      {count === undefined
        ? title
        : `${title} · ${count.toLocaleString("en-US")}`}
    </HumText>
  );
}

function CardSection({
  title,
  count,
  note,
  action,
  foot,
  flush,
  rows,
}: {
  title?: string;
  count?: number;
  note?: string;
  action?: { label: string; icon?: IconName; onPress: () => void };
  foot?: string;
  flush: boolean;
  rows: readonly ReactElement[];
}) {
  const { colors, platform, fontScale } = useShell();
  const stackAction = action && fontScale >= largeTextScale;
  return (
    <View
      style={[
        styles.section,
        platform === "android" && !flush && styles.insetSection,
      ]}
    >
      {title || action || note ? (
        <View
          style={[
            styles.cardHead,
            action && styles.actionHead,
            stackAction && styles.stackAction,
          ]}
        >
          {title ? (
            <SectionTitle
              title={title}
              count={count}
              style={!stackAction && styles.fill}
            />
          ) : (
            <View style={styles.fill} />
          )}
          {note ? (
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={!stackAction && styles.headNote}
            >
              {note}
            </HumText>
          ) : null}
          {action ? <TextAction {...action} /> : null}
        </View>
      ) : null}
      {rows.length > 0 ? <Panel>{rows}</Panel> : null}
      {foot ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          style={styles.cardFoot}
        >
          {foot}
        </HumText>
      ) : null}
    </View>
  );
}

/**
 * A grouped card under its name: a quiet `note` or one action at the name's
 * end, a line between its rows, and help in `foot`.
 */
export function Section({
  foldable = false,
  title,
  count,
  note,
  action,
  foot,
  flush = false,
  children,
}: {
  foldable?: boolean;
  title?: string;
  count?: number;
  /** A few words at the head's end: `Also on 2 routes`. */
  note?: string;
  action?: { label: string; icon?: IconName; onPress: () => void };
  foot?: string;
  /** Android: the page around it already keeps the side margins. */
  flush?: boolean;
  children?: ReactNode;
}) {
  const rows = Children.toArray(children).filter(isValidElement);
  if (foldable && title && !action && !note && rows.length > 0) {
    return (
      <ReferenceGroup key={title} title={title} count={count} flush={flush}>
        <Section flush={flush} foot={foot}>
          {children}
        </Section>
      </ReferenceGroup>
    );
  }
  return (
    <CardSection
      title={title}
      count={count}
      note={note}
      action={action}
      foot={foot}
      flush={flush}
      rows={rows}
    />
  );
}

/** The text button beside a heading or in a row, such as `Edit`. */
export function TextAction({
  label,
  spoken,
  icon,
  onPress,
}: {
  label: string;
  spoken?: string;
  icon?: IconName;
  onPress: () => void;
}) {
  return (
    <TextButton
      align="row"
      label={label}
      accessibilityLabel={spokenText(spoken ?? label)}
      icon={icon}
      onPress={onPress}
    />
  );
}

/** An outlined button in the content: `Mark met`, `Try again`. */
export function SecondaryAction({
  label,
  spoken,
  onPress,
  align = "start",
}: {
  label: string;
  spoken?: string;
  onPress: () => void;
  align?: "start" | "center" | "stretch";
}) {
  return (
    <ActionButton
      label={label}
      spoken={spoken}
      tone="secondary"
      size="list"
      style={{
        marginTop: spacing.sm,
        alignSelf:
          align === "stretch"
            ? "stretch"
            : align === "center"
              ? "center"
              : "flex-start",
      }}
      onPress={onPress}
    />
  );
}

/** A search with no hits (#822): words only, then its reset. */
export function SearchEmpty({
  title,
  body,
  reset,
  children,
}: {
  title: string;
  body: string | null;
  reset: { label: string; onPress: () => void };
  /** A further offer under the reset, such as flagging the words. */
  children?: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.searchEmpty}>
      <HumText type="title-section" color={colors.textPrimary}>
        {title}
      </HumText>
      {body ? (
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      ) : null}
      <SecondaryAction label={reset.label} onPress={reset.onPress} />
      {children}
    </View>
  );
}

/** A plain row: label and detail on the left, a value on the right. */
export function InfoRow({
  label,
  by,
  detail,
  value,
  trailing,
  menu,
  spoken,
  onPress,
  onLongPress,
  actions,
  labelLines,
  chosen,
  plain = false,
  mono = false,
  pressRef,
}: {
  label: string;
  /** The program whose words the label is. */
  by?: Program | undefined;
  detail?: string;
  value?: string;
  /** The value is a code or an ID, like a serial number. */
  mono?: boolean;
  /** For moving a screen reader's focus to a row that opens something. */
  pressRef?: ComponentProps<typeof Press>["ref"];
  trailing?: ReactNode;
  /** Android: a ⋮ button at the end opening the row's actions. */
  menu?: { label: string; onPress: () => void };
  spoken?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  actions?: ComponentProps<typeof Press>["actions"];
  labelLines?: Lines;
  /** One of a set to choose from; undefined for any other row. */
  chosen?: boolean;
  /**
   * Text only (#304): no press state and no button for VoiceOver or
   * TalkBack, read as its label and value. For a row nothing can act on.
   */
  plain?: boolean;
}) {
  const { colors, platform, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const form = useFormLook();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const fact = phoneType[platform].fact;
  const { minHeight, tappable } = phoneSizes.fact;
  const acts = onPress ?? onLongPress ?? menu;
  const height = acts ? tappable[platform] : minHeight;
  const body = (
    <>
      <View style={styles.fill}>
        <HumText
          type="body-large"
          text={fact}
          color={colors.textPrimary}
          lines={labelLines}
          maxScale={wholeWordScale(
            label,
            fact.fontSize,
            width - (screenMargin + spacing.lg) * 2 - spacing.md - 14,
          )}
        >
          {label}
        </HumText>
        <WordsBy by={by} />
        {detail ? (
          <HumText type="body" color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
        {large && value ? (
          <HumText
            type="body-large"
            text={fact}
            mono={mono}
            tabular
            color={colors.textSecondary}
          >
            {value}
          </HumText>
        ) : null}
      </View>
      {!large && value ? (
        <HumText
          type="body-large"
          text={fact}
          mono={mono}
          tabular
          color={colors.textSecondary}
        >
          {value}
        </HumText>
      ) : null}
      {trailing}
      {ios && onPress ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </>
  );
  const label_ =
    spoken ??
    [creditedWords(label, by), detail, value].filter(Boolean).join(", ");
  if (plain)
    return (
      <View style={styles.rowWrap}>
        <View
          accessible
          accessibilityLabel={spokenText(label_)}
          accessibilityRole="text"
          style={[
            styles.row,
            styles.fill,
            { minHeight: height, paddingRight: spacing.lg },
          ]}
        >
          {body}
        </View>
      </View>
    );
  return (
    <View style={[styles.rowWrap, acts && { opacity: form.opacity }]}>
      <Press
        ref={pressRef}
        label={label_}
        role={chosen === undefined ? undefined : "radio"}
        state={chosen === undefined ? undefined : { checked: chosen }}
        onPress={form.pressable ? onPress : undefined}
        onLongPress={form.pressable ? onLongPress : undefined}
        actions={actions}
        style={[
          styles.row,
          styles.fill,
          {
            minHeight: height,
            paddingRight: menu ? 0 : spacing.lg,
          },
        ]}
        pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      >
        {body}
      </Press>
      {menu ? (
        <Press
          label={menu.label}
          onPress={form.pressable ? menu.onPress : undefined}
          style={styles.menuButton}
        >
          <Icon name="more-vertical" size={20} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

interface Choices<T extends string> {
  choices: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
}

/**
 * Two or three views of one thing. A page's tabs (`tablist`) are a segmented
 * control on both phones; any other choice is one on iPhone and a row of
 * chips on Android.
 */
export function Segments<T extends string>({
  stackLarge = false,
  tablist = false,
  ...choice
}: Choices<T> & {
  /** At accessibility sizes, one option per full row: no word breaks. */
  stackLarge?: boolean;
  tablist?: boolean;
}) {
  const { platform, fontScale } = useShell();
  const stack = stackLarge && fontScale >= largeTextScale;
  return tablist || platform === "ios" ? (
    <SegmentTray {...choice} stack={stack} />
  ) : (
    <ViewChips {...choice} stack={stack} />
  );
}

function choiceWords({ label, count }: { label: string; count?: number }) {
  return count === undefined ? [label] : [label, count.toLocaleString("en-US")];
}

function ViewChips<T extends string>({
  choices,
  value,
  onChange,
  label,
  stack,
}: Choices<T> & { stack: boolean }) {
  const { colors, platform } = useShell();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={spokenText(label)}
      style={[styles.chips, stack && styles.trackStacked]}
    >
      {choices.map((choice) => {
        const chosen = choice.value === value;
        const [name, count] = choiceWords(choice);
        const words = (picked: boolean) => (
          <HumText
            type="body"
            color={picked ? colors.link : colors.textPrimary}
            style={[styles.shrink, picked ? styles.strong : styles.medium]}
          >
            {name}
            {count === undefined ? null : (
              <HumText type="body" tabular color={colors.textSecondary}>
                {` ${count}`}
              </HumText>
            )}
          </HumText>
        );
        return (
          <Press
            key={choice.value}
            label={choiceWords(choice).join(", ")}
            role="radio"
            state={{ checked: chosen }}
            onPress={() => onChange(choice.value)}
            style={[
              styles.viewChip,
              !stack && styles.viewChipMiddle,
              { minHeight: phoneSizes.tabs.height[platform] },
              choiceLook(colors, chosen, { x: spacing.lg, y: spacing.sm }),
            ]}
          >
            {words(chosen)}
            {/* The bolder words hold the width, so choosing moves nothing. */}
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.widthOnly}
            >
              {words(true)}
            </View>
          </Press>
        );
      })}
    </View>
  );
}

/** One tray with a raised choice: `All 35 | Starter 34 | Custom 1`. */
function SegmentTray<T extends string>({
  choices,
  value,
  onChange,
  label,
  stack,
}: Choices<T> & { stack: boolean }) {
  const { colors, platform } = useShell();
  const seg = segmentedLook(colors, platform);
  const fit = useSegmentStack({
    labels: choices.map((choice) => choiceWords(choice).join(" ")),
    type: "body",
    style: styles.strong,
    stacks: (track, widest) =>
      segmentsStack({
        track,
        widest,
        count: choices.length,
        look: seg,
        padX: spacing.sm,
      }),
  });
  // #803: a word that can't fit its segment stacks the list, never splits.
  const stacked = stack || fit.stacked;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={spokenText(label)}
      onLayout={fit.onTrackLayout}
      style={[
        styles.track,
        stacked && styles.trackStacked,
        {
          minHeight: seg.minHeight,
          padding: seg.padding,
          borderWidth: seg.borderWidth,
          borderColor: seg.trackLine,
          borderRadius: seg.borderRadius,
          backgroundColor: seg.trackColor,
        },
      ]}
    >
      {choices.map((choice) => {
        const chosen = choice.value === value;
        const [name, count] = choiceWords(choice);
        return (
          <Press
            key={choice.value}
            label={choiceWords(choice).join(", ")}
            role="tab"
            state={{ selected: chosen }}
            onPress={() => onChange(choice.value)}
            style={[
              styles.segment,
              stacked && [styles.segmentStacked, { minHeight: seg.minHeight }],
              {
                borderWidth: seg.borderWidth,
                borderColor: chosen ? seg.chosenLine : "transparent",
                borderRadius: seg.segmentRadius,
                backgroundColor: chosen ? seg.chosenColor : undefined,
              },
            ]}
          >
            <HumText
              type="body"
              color={chosen ? colors.textPrimary : colors.textSecondary}
              style={[
                styles.segmentText,
                stacked && styles.segmentTextStacked,
                chosen ? styles.strong : styles.medium,
              ]}
            >
              {name}
              {count === undefined ? null : (
                <HumText type="body" tabular color={colors.textSecondary}>
                  {` ${count}`}
                </HumText>
              )}
            </HumText>
          </Press>
        );
      })}
      {fit.measure}
    </View>
  );
}

/** Rows on their way: the card and lanes they will have, without words. */
export function SkeletonRows({
  rows = 8,
  label = typesScreen.loading,
  flush,
}: {
  rows?: number;
  label?: string;
  flush?: boolean;
}) {
  const { colors } = useShell();
  const fill = { backgroundColor: colors.skeleton };
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spokenText(label)}
      accessibilityState={{ busy: true }}
    >
      <Section flush={flush}>
        {Array.from({ length: rows }, (_, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity
            key={i}
            style={[styles.row, styles.boneRow]}
          >
            <View style={[styles.boneMark, fill]} />
            <View style={[styles.fill, styles.boneText]}>
              <View
                style={[
                  styles.bone,
                  { width: `${45 + ((i * 17) % 35)}%` },
                  fill,
                ]}
              />
              <View style={[styles.bone, styles.boneShort, fill]} />
            </View>
          </View>
        ))}
      </Section>
    </View>
  );
}

export const fabHeight = touchTarget.android.size + spacing.sm;

/** Android Extended FAB. */
export function Fab({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
}) {
  const { colors, scheme } = useShell();
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.fab,
        {
          minHeight: fabHeight,
          backgroundColor: colors.ctaPrimaryBg,
          boxShadow: scheme === "dark" ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon name={icon} size={24} strokeWidth={2} color={colors.ctaPrimaryFg} />
      <HumText
        type="body-large"
        color={colors.ctaPrimaryFg}
        style={styles.strong}
      >
        {label}
      </HumText>
    </Press>
  );
}

/**
 * One of several places or assets to pick, in a card: the phone's own mark,
 * the name in full, then what tells two of the same name apart.
 */
export function PickRow({
  label,
  hint,
  title,
  tag,
  code,
  detail,
  figure,
  leading,
  chosen,
  many = false,
  disabled = false,
  onPress,
}: {
  /** What a screen reader says for the whole row. */
  label: string;
  hint?: string;
  title: string;
  /** Quiet words after the name, as `Now here`. */
  tag?: string;
  /** In the code font, before the detail. */
  code?: string;
  detail?: string;
  /** How many are inside, at the row's end. */
  figure?: string;
  leading?: ReactNode;
  chosen: boolean;
  /** Ticked on its own, not one of several. */
  many?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  const ios = platform === "ios";
  const quiet = disabled ? colors.textMuted : colors.textSecondary;
  const mark = (
    <View style={styles.pickMark}>
      <ChosenMark chosen={chosen} many={many} />
    </View>
  );
  return (
    <Press
      label={label}
      hint={hint}
      role={many ? "checkbox" : "radio"}
      state={{ checked: chosen, disabled }}
      onPress={disabled ? undefined : onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={[styles.pick, { minHeight: phoneSizes.fact.tappable[platform] }]}
    >
      {ios ? null : mark}
      {leading}
      <View style={styles.fill}>
        <View style={styles.pickName}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={disabled ? colors.textMuted : colors.textPrimary}
            style={styles.shrink}
          >
            {title}
          </HumText>
          {tag ? <Tag label={tag} /> : null}
        </View>
        {code || detail ? (
          <HumText type="body" text={type.rowMeta} color={quiet}>
            {code ? (
              <HumText type="body" text={type.rowMeta} mono color={quiet}>
                {code}
              </HumText>
            ) : null}
            {code && detail ? ` · ${detail}` : detail}
          </HumText>
        ) : null}
      </View>
      {figure ? (
        <HumText type="body" text={type.rowMeta} tabular color={quiet}>
          {figure}
        </HumText>
      ) : null}
      {ios ? mark : null}
    </Press>
  );
}

/** From `useWindowLeave`, for a window that makes way for another. */
type LeavingModal = Pick<
  ComponentProps<typeof Modal>,
  "visible" | "onShow" | "onDismiss" | "window"
>;

export interface SheetOption {
  id: string;
  label: string;
  detail?: string;
  leading?: ReactNode;
}

/**
 * Short lists sit at thumb height. Longer lists keep the native page sheet
 * on iOS and the scrollable bottom sheet on Android.
 */
export function OptionSheet({
  title,
  options,
  selected,
  onPick,
  onClose,
}: {
  title: string;
  options: readonly SheetOption[];
  selected?: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const [query, setQuery] = useState("");
  const { height, width } = useWindowDimensions();
  const motion = useSheetMotion();
  const close = () => motion.leave(onClose);
  const searchable = options.length > 7;
  const visible = filterOptions(options, searchable ? query : "", (o) =>
    [o.label, o.detail].join(" "),
  );
  const list = (
    <View style={{ flexShrink: 1 }}>
      {searchable ? (
        <View style={styles.optionSearch}>
          <SearchField
            label={t("mobile.option.search", { title })}
            placeholder={t("mobile.option.find")}
            value={query}
            onChangeText={setQuery}
          />
          {query && visible.length > 0 ? (
            <HumText
              type="meta"
              tabular
              accessibilityLiveRegion="polite"
              color={colors.textSecondary}
            >
              {visible.length} / {options.length}
            </HumText>
          ) : null}
        </View>
      ) : null}
      <ScrollView
        key={searchable ? query : undefined}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={ios}
        contentContainerStyle={
          ios ? undefined : { paddingBottom: bottomInset + spacing.lg }
        }
      >
        {visible.length === 0 ? (
          <HumText
            accessibilityLiveRegion="polite"
            type="body"
            color={colors.textSecondary}
            style={styles.bottomTitle}
          >
            {t("mobile.option.empty")}
          </HumText>
        ) : null}
        {visible.map((option, i) => (
          <Press
            key={option.id}
            label={
              option.detail ? `${option.label}, ${option.detail}` : option.label
            }
            role={
              ios ? "button" : selected === undefined ? "menuitem" : "radio"
            }
            state={
              selected === undefined
                ? undefined
                : ios
                  ? { selected: option.id === selected }
                  : { checked: option.id === selected }
            }
            onPress={() => onPick(option.id)}
            pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
            style={[
              styles.row,
              {
                minHeight: ios ? 52 : 56,
                borderTopWidth: i > 0 && ios ? 1 : 0,
                borderTopColor: colors.hairline,
              },
            ]}
          >
            {option.leading}
            <View style={styles.fill}>
              <HumText
                type="body-large"
                // Clear of the row's own icon and its tick or chevron.
                maxScale={wholeWordScale(
                  option.label,
                  nativeType[platform]["body-large"].size,
                  width -
                    (screenMargin + 1 + spacing.lg) * 2 -
                    (option.leading ? 32 : 0) -
                    (option.leading || selected !== undefined ? 32 : 0),
                )}
                color={colors.textPrimary}
              >
                {option.label}
              </HumText>
              {option.detail ? (
                <HumText type="body" color={colors.textSecondary}>
                  {option.detail}
                </HumText>
              ) : null}
            </View>
            {selected !== undefined ? (
              <ChosenMark chosen={option.id === selected} />
            ) : option.leading ? (
              <Icon name="chevron-right" size={16} color={colors.textMuted} />
            ) : null}
          </Press>
        ))}
      </ScrollView>
    </View>
  );
  if (ios && options.length <= 5)
    return (
      <Modal visible transparent {...motion.modal} onRequestClose={close}>
        <View style={styles.shortSheet}>
          <SheetScrim motion={motion} onPress={close} />
          <SheetCard
            motion={motion}
            below={bottomInset + spacing.sm}
            onAccessibilityEscape={close}
            style={[
              styles.shortOptions,
              {
                maxHeight: height * 0.85,
                marginBottom: bottomInset + spacing.sm,
              },
            ]}
          >
            <View
              style={[
                styles.shortList,
                { backgroundColor: colors.surfaceElevated },
              ]}
            >
              <HumText
                type="row-title"
                color={colors.textSecondary}
                accessibilityRole="header"
                style={styles.bottomTitle}
              >
                {title}
              </HumText>
              {list}
            </View>
            <ActionButton
              label={typePage.cancel}
              tone="secondary"
              onPress={close}
            />
          </SheetCard>
        </View>
      </Modal>
    );
  if (ios)
    return (
      <Modal
        visible
        animationType={reduceMotion ? "fade" : "slide"}
        presentationStyle="pageSheet"
        onRequestClose={onClose}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.fill,
            {
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.canvas,
            },
          ]}
        >
          <SheetBar title={title} cancel={onClose} />
          <View
            style={[
              styles.sheetList,
              {
                marginBottom: bottomInset + spacing.lg,
                backgroundColor: colors.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            {list}
          </View>
        </View>
      </Modal>
    );
  return (
    <Modal
      visible
      transparent
      {...motion.modal}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={styles.fill}
        behavior="height"
        enabled={searchable}
      >
        <SheetScrim motion={motion} onPress={close} />
        <SheetCard
          motion={motion}
          style={[
            styles.bottomSheet,
            {
              maxHeight: "80%",
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.surfaceElevated,
            },
          ]}
        >
          <View
            style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
          />
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.bottomTitle}
          >
            {title}
          </HumText>
          {list}
        </SheetCard>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SheetBar({
  title,
  titleRef,
  cancel,
  dismiss,
  confirm,
}: {
  title: string | null;
  titleRef?: Ref<HostInstance>;
  cancel: () => void;
  dismiss?: SheetDismissal;
  confirm?: {
    label: string;
    disabled: boolean;
    busy: boolean;
    onPress: () => void;
  };
}) {
  const { colors } = useShell();
  return (
    <>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
      />
      <View style={[styles.sheetBar, { borderBottomColor: colors.hairline }]}>
        <View style={styles.barSide}>
          {dismiss?.back ? (
            <BackControl label={dismiss.label} onPress={cancel} />
          ) : (
            <SheetDismiss
              cancel={dismiss?.label ?? typePage.cancel}
              close={dismiss?.label ?? fieldForm.close}
              onPress={cancel}
            />
          )}
        </View>
        {title === null ? (
          <View style={styles.fill} />
        ) : (
          <HumText
            {...(titleRef ? { ref: titleRef } : {})}
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            // A bar title stays at native size on one line.
            lines={{ normal: 1, large: 1 }}
            maxScale={1}
            style={[styles.fill, styles.centre]}
          >
            {title}
          </HumText>
        )}
        <View style={[styles.barSide, styles.end]}>
          {confirm ? (
            confirm.busy ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <Press
                label={confirm.label}
                state={{ disabled: confirm.disabled }}
                onPress={confirm.disabled ? undefined : confirm.onPress}
                style={{ opacity: confirm.disabled ? disabledOpacity : 1 }}
              >
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  maxScale={1}
                  style={styles.strong}
                >
                  {confirm.label}
                </HumText>
              </Press>
            )
          ) : null}
        </View>
      </View>
    </>
  );
}

export type SheetDismissal = { label: string; back?: boolean };
/**
 * The No connection note inside an open form (DESIGN.md Actions that need a
 * connection): the primary stays at 45% disabled and what was typed stays.
 */
export function OfflineFormNote() {
  return (
    <Note tone="neutral" icon="no-connection" body={saveError.noConnection} />
  );
}

/** Quiet words about the form, on the ground. */
export function FormHint({ children }: { children: string }) {
  const { colors, type } = useShell();
  return (
    <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
      {children}
    </HumText>
  );
}

/** Past this a phone's height can't hold a whole title, a field and a keyboard. */
const pinnedTitleScale = 2;

/**
 * A form over the type page. iOS: a form sheet with Cancel, title and the
 * confirm in its bar. Android: a full-screen dialog (close, title, filled
 * confirm), or with `bottom` a modal bottom sheet whose buttons sit below.
 */
export function FormSheet({
  title,
  titleRef,
  titleInBody = false,
  wholeTitle = false,
  confirm,
  confirmLook = "filled",
  dismiss,
  onClose,
  bottom,
  fullScreenOnIOS = false,
  androidSystemInsets = false,
  scrollBody = true,
  scroll,
  scrollY,
  footer,
  modal = { visible: true },
  children,
}: {
  title: string;
  /** For moving screen reader focus to the title in the bar. */
  titleRef?: Ref<HostInstance>;
  titleInBody?: boolean;
  /**
   * Shows the title whole, with a step number a bar would cut. An iPhone has
   * it at the top of the body. Android gives it the bar and puts the confirm
   * below, as every form does at large text. Above `pinnedTitleScale` both
   * scroll with the body, or a keyboard would leave the field no room.
   */
  wholeTitle?: boolean;
  /** Omit when the buttons are in `footer`. */
  confirm?: {
    label: string;
    disabled: boolean;
    busy: boolean;
    onPress: () => void;
  };
  confirmLook?: "filled" | "text";
  dismiss?: SheetDismissal;
  onClose: () => void;
  bottom?: SheetMotion;
  fullScreenOnIOS?: boolean;
  androidSystemInsets?: boolean;
  /** A full-screen Android list relies on the modal's native keyboard resize. */
  scrollBody?: boolean;
  /** The body, for a form that goes to its first wrong field. */
  scroll?: Ref<ScrollViewInstance>;
  scrollY?: { current: number };
  footer?: ReactNode;
  modal?: LeavingModal;
  children: ReactNode;
}) {
  const { colors, platform, scheme, reduceMotion, fontScale } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const keyboard = useKeyboardShown();
  const ios = platform === "ios";
  const androidBottom = !ios && bottom !== undefined;
  // The keyboard covers what the body and its bar keep clear of.
  const bodyInset =
    keyboard || androidBottom || (!ios && androidSystemInsets)
      ? 0
      : bottomInset;
  const text = confirmLook === "text";
  const confirmInk = text ? colors.textPrimary : colors.ctaPrimaryFg;
  useBack(onClose);
  const [initialScrollY] = useState(() => scrollY?.current ?? 0);
  const wholeOnAndroid = wholeTitle && !ios && !bottom;
  const headScrolls =
    wholeOnAndroid && scrollBody && fontScale > pinnedTitleScale;
  const headInBody = wholeTitle && (!wholeOnAndroid || headScrolls);
  // Beside a long confirm, a large title has no room for a whole word.
  const confirmBelow = wholeOnAndroid || fontScale >= largeTextScale;
  const confirmButton = confirm ? (
    <Press
      label={confirm.label}
      state={{
        disabled: confirm.disabled || confirm.busy,
        busy: confirm.busy,
      }}
      onPress={confirm.disabled || confirm.busy ? undefined : confirm.onPress}
      style={[
        styles.androidConfirm,
        confirmBelow && !headScrolls && styles.androidConfirmBelow,
        {
          backgroundColor: text ? undefined : colors.ctaPrimaryBg,
          opacity: confirm.disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {confirm.busy ? (
        <ActivityIndicator size="small" color={confirmInk} />
      ) : (
        <HumText type="body" color={confirmInk} style={styles.strong}>
          {confirm.label}
        </HumText>
      )}
    </Press>
  ) : null;
  const body = (
    <KeyboardRoom
      enabled={ios || (scrollBody && !androidBottom)}
      style={androidBottom ? styles.bottomFormBody : styles.fill}
    >
      {scrollBody ? (
        <SheetScrollView
          ref={scroll}
          style={androidBottom ? styles.bottomFormScroll : undefined}
          keyboardShouldPersistTaps="handled"
          contentOffset={
            initialScrollY ? { x: 0, y: initialScrollY } : undefined
          }
          onScroll={
            scrollY
              ? (event) => {
                  scrollY.current = event.nativeEvent.contentOffset.y;
                }
              : undefined
          }
          contentContainerStyle={[
            styles.formBody,
            {
              paddingBottom: (footer ? spacing.lg : bodyInset) + spacing["2xl"],
            },
          ]}
        >
          {headInBody ? (
            <HumText
              type="title-section"
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {title}
            </HumText>
          ) : null}
          {headScrolls ? confirmButton : null}
          {children}
        </SheetScrollView>
      ) : (
        children
      )}
      {footer ? (
        <View
          style={[
            styles.formFooter,
            {
              paddingBottom: Math.max(bodyInset, spacing.lg),
              backgroundColor: colors.surface,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardRoom>
  );
  if (ios)
    return (
      <Modal
        {...modal}
        animationType={reduceMotion ? "fade" : "slide"}
        presentationStyle={fullScreenOnIOS ? "fullScreen" : "formSheet"}
        onRequestClose={onClose}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.fill,
            {
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.canvas,
              paddingTop: fullScreenOnIOS ? topInset : 0,
            },
          ]}
        >
          <SheetBar
            title={titleInBody || wholeTitle ? null : title}
            titleRef={titleRef}
            cancel={onClose}
            dismiss={dismiss}
            confirm={confirm}
          />
          {body}
        </View>
      </Modal>
    );
  if (bottom)
    return (
      <Modal
        visible
        transparent
        {...bottom.modal}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={onClose}
      >
        <SafeAreaProvider>
          <SheetScrim motion={bottom} onPress={onClose} />
          {/* The whole sheet rises, so the keyboard never covers its field. */}
          <KeyboardAvoidingView
            behavior="padding"
            pointerEvents="box-none"
            style={styles.bottomFormRoom}
          >
            <SheetCard
              motion={bottom}
              style={[
                styles.bottomSheet,
                styles.bottomFormSheet,
                {
                  backgroundColor:
                    scheme === "dark" ? colors.surface : colors.surfaceElevated,
                },
              ]}
            >
              <SafeAreaView
                edges={["bottom", "left", "right"]}
                style={styles.bottomFormBody}
              >
                <View
                  style={[
                    styles.handle,
                    { backgroundColor: colors.hairlineStrong },
                  ]}
                />
                {body}
              </SafeAreaView>
            </SheetCard>
          </KeyboardAvoidingView>
        </SafeAreaProvider>
      </Modal>
    );
  const page = (
    <Screen
      accessibilityViewIsModal
      style={[
        styles.fill,
        {
          backgroundColor: colors.canvas,
        },
      ]}
    >
      <View style={styles.androidBar}>
        {dismiss?.back ? (
          <BackControl label={dismiss.label} onPress={onClose} />
        ) : (
          <SheetDismiss
            cancel={dismiss?.label ?? typePage.cancel}
            close={dismiss?.label ?? fieldForm.close}
            onPress={onClose}
          />
        )}
        {headScrolls ? (
          <View style={styles.fill} />
        ) : (
          <HumText
            {...(titleRef ? { ref: titleRef } : {})}
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            lines={wholeTitle ? undefined : { normal: 2, large: "wrap" }}
            style={[styles.fill, styles.androidTitle]}
          >
            {title}
          </HumText>
        )}
        {confirmBelow ? null : confirmButton}
      </View>
      {confirmBelow && !headScrolls ? confirmButton : null}
      {body}
    </Screen>
  );
  return (
    <Modal
      visible
      animationType={reduceMotion ? "fade" : "slide"}
      statusBarTranslucent={androidSystemInsets || !scrollBody}
      navigationBarTranslucent={androidSystemInsets}
      onRequestClose={onClose}
    >
      {androidSystemInsets ? (
        <AndroidModalFrame style={{ backgroundColor: colors.canvas }}>
          {page}
        </AndroidModalFrame>
      ) : (
        page
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  end: { alignItems: "flex-end" },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  shrink: { flexShrink: 1 },
  tag: { flexDirection: "row", gap: spacing.sm - 2, flexShrink: 1 },
  tagIcon: { justifyContent: "center" },
  section: { gap: spacing.sm },
  insetSection: { marginHorizontal: spacing.lg, paddingVertical: spacing.sm },
  actionHead: { alignItems: "center", paddingRight: spacing.sm },
  stackAction: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  // Its words wrap before they push the name out of the line.
  headNote: { flexShrink: 1, maxWidth: "48%" },
  cardFoot: { paddingHorizontal: spacing.unit },
  searchEmpty: { gap: spacing.unit },
  rowWrap: { flexDirection: "row", alignItems: "stretch" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pick: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  // Kept free on iPhone too, so a name doesn't move when it is chosen.
  pickMark: { minWidth: iconSize.prominent, alignItems: "center" },
  pickName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  menuButton: {
    width: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  viewChip: { justifyContent: "center" },
  viewChipMiddle: { alignItems: "center" },
  widthOnly: { height: 0, overflow: "hidden" },
  track: { flexDirection: "row", overflow: "hidden" },
  segment: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.unit,
  },
  segmentText: { flexShrink: 1, textAlign: "center" },
  trackStacked: { flexDirection: "column", flexWrap: "nowrap" },
  segmentStacked: {
    flex: 0,
    justifyContent: "flex-start",
    paddingHorizontal: spacing.md,
  },
  segmentTextStacked: { textAlign: "auto" },
  bone: { height: 12, borderRadius: radius.sm },
  boneShort: { width: "40%", height: 10 },
  boneText: { gap: spacing.sm },
  boneRow: { paddingVertical: phoneSizes.row.paddingVertical },
  boneMark: { width: rowMark, height: rowMark, borderRadius: radius.lg },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xl,
    borderRadius: 16,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    marginTop: spacing.unit,
  },
  sheetBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
  },
  barSide: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  optionSearch: { margin: spacing.md, gap: spacing.sm },
  shortSheet: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: spacing.md,
  },
  shortOptions: { gap: spacing.sm },
  shortList: {
    flexShrink: 1,
    borderRadius: phoneSizes.card.radius,
    overflow: "hidden",
  },
  sheetList: {
    flexShrink: 1,
    margin: spacing.lg,
    overflow: "hidden",
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
  },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: phoneSizes.card.radius,
    borderTopRightRadius: phoneSizes.card.radius,
  },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  bottomTitle: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  bottomFormRoom: { flex: 1, justifyContent: "flex-end" },
  bottomFormSheet: {
    position: "relative",
    maxHeight: "92%",
    overflow: "hidden",
  },
  bottomFormBody: { flexShrink: 1, minHeight: 0 },
  bottomFormScroll: { flexGrow: 0 },
  formBody: { gap: spacing.xl, padding: spacing.lg },
  formFooter: {
    flexShrink: 0,
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.unit,
    paddingRight: spacing.lg,
    minHeight: 64,
  },
  androidTitle: { paddingHorizontal: spacing.sm },
  androidConfirmBelow: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  androidConfirm: {
    minHeight: phoneSizes.check.buttonHeight,
    minWidth: 64,
    paddingHorizontal: spacing.lg,
    borderRadius: phoneSizes.check.buttonRadius,
    alignItems: "center",
    justifyContent: "center",
  },
});
