import { t } from "@hum/i18n/mobile";
import type { CriticalityLevel } from "@hum/session";
import { spokenText } from "@hum/session";
import {
  assetPicture,
  disabledOpacity,
  nextPhoneSizes,
  nextPhoneType,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import {
  Children,
  type ComponentProps,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { TypeIconSvg } from "../assets/picture";
import { Note } from "../auth/ui";
import { buttonLook, segmentedLook, segmentsStack } from "../primitives.ts";
import { useBack } from "../shell/back-handler.ts";
import { filterOptions } from "../shell/filter-options.ts";
import {
  AndroidModalFrame,
  Screen,
  useBottomInset,
  useTopInset,
} from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { type Lines, largeTextScale, touchTarget } from "../shell/layout.ts";
import { NextButton } from "../shell/next-button";
import { HumText, Press, useSegmentStack, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import { BackControl, SheetDismiss } from "../sites/ui";
import { fieldForm, saveError, typePage, typesScreen } from "./copy.ts";

export function TypeTile({
  drawing,
  size,
  muted = false,
}: {
  drawing: string | null;
  size: number;
  muted?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: size >= 36 ? radius.md : radius.sm,
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
          opacity: muted ? 0.6 : 1,
        },
      ]}
    >
      <TypeIconSvg
        drawing={drawing}
        size={Math.round(size * assetPicture.iconTileRatio)}
        color={muted ? colors.textMuted : colors.textSecondary}
      />
    </View>
  );
}

/** `Crit B` in mono, or the amber `Not scored`. */
export function CritChip({ level }: { level: CriticalityLevel | null }) {
  const { colors, scheme, look } = useShell();
  if (look === "next")
    return level ? (
      <HumText type="meta" mono color={colors.textPrimary}>
        {typesScreen.crit(level)}
      </HumText>
    ) : (
      <View style={styles.plainMark}>
        <Icon name="not-scored" size={14} color={colors.amberText} />
        <HumText type="meta" color={colors.amberText} style={styles.strong}>
          {typesScreen.notScored}
        </HumText>
      </View>
    );
  if (!level)
    return (
      <View
        style={[
          styles.chip,
          styles.iconChip,
          {
            backgroundColor: colors.amberBg,
            borderColor: colors.interlockBlockedBorder,
          },
        ]}
      >
        <Icon name="not-scored" size={14} color={colors.amberText} />
        <HumText type="meta" color={colors.amberText} style={styles.strong}>
          {typesScreen.notScored}
        </HumText>
      </View>
    );
  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <HumText
        type="meta"
        mono
        color={colors.textPrimary}
        style={styles.strong}
      >
        {typesScreen.crit(level)}
      </HumText>
    </View>
  );
}

export function Tag({ label }: { label: string }) {
  const { colors, scheme, look } = useShell();
  if (look === "next")
    return (
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
    );
  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
    </View>
  );
}

/**
 * A titled block. iOS: an uppercase header over an inset grouped card, rows
 * split by inset hairlines, then a footnote. Android: a flat section with a
 * sentence-case title, an optional text action and full-width hairlines.
 */
function ReferenceGroup({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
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
          paddingHorizontal: platform === "ios" ? spacing.unit : spacing.lg,
        }}
      >
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={{ flex: 1 }}
        >
          {title}
        </HumText>
        {count !== undefined ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {count.toLocaleString("en-US")}
          </HumText>
        ) : null}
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

/** The new look's `Section`: one grouped card on both platforms. */
function CardSection({
  title,
  count,
  note,
  action,
  foot,
  rows,
}: {
  title?: string;
  count?: number;
  note?: string;
  action?: { label: string; icon?: IconName; onPress: () => void };
  foot?: string;
  rows: readonly ReactElement[];
}) {
  const { colors, platform, fontScale } = useShell();
  const stackAction = action && fontScale >= largeTextScale;
  return (
    <View
      style={[styles.section, platform === "android" && styles.insetSection]}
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
            <HumText
              type="body-large"
              text={nextPhoneType[platform].rowTitle}
              color={colors.textPrimary}
              accessibilityRole="header"
              tabular
              style={!stackAction && styles.fill}
            >
              {count === undefined
                ? title
                : `${title} · ${count.toLocaleString("en-US")}`}
            </HumText>
          ) : (
            <View style={styles.fill} />
          )}
          {note ? (
            <HumText type="meta" color={colors.textSecondary}>
              {note}
            </HumText>
          ) : null}
          {action ? <TextAction {...action} /> : null}
        </View>
      ) : null}
      {rows.length > 0 ? (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {rows.map((row, i) => (
            <Fragment key={row.key ?? i}>
              {i > 0 ? (
                <View
                  style={[
                    styles.cardLine,
                    { backgroundColor: colors.hairline },
                  ]}
                />
              ) : null}
              {row}
            </Fragment>
          ))}
        </View>
      ) : null}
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

export function Section({
  foldable = false,
  title,
  count,
  note,
  action,
  foot,
  bare = false,
  inset = false,
  children,
}: {
  foldable?: boolean;
  title?: string;
  count?: number;
  /** A few words at the head's end: `Also on 2 routes`. */
  note?: string;
  action?: { label: string; icon?: IconName; onPress: () => void };
  foot?: string;
  /** Android: no hairline above (the first section under tabs). */
  bare?: boolean;
  inset?: boolean;
  children?: ReactNode;
}) {
  const { colors, platform, scheme, fontScale, look } = useShell();
  const rows = Children.toArray(children).filter(isValidElement);
  if (foldable && title && !action && !note && rows.length > 0) {
    return (
      <ReferenceGroup key={title} title={title} count={count}>
        <Section inset={inset} bare foot={foot}>
          {children}
        </Section>
      </ReferenceGroup>
    );
  }
  if (look === "next")
    return (
      <CardSection
        title={title}
        count={count}
        note={note}
        action={action}
        foot={foot}
        rows={rows}
      />
    );
  const stackAction = action && fontScale >= largeTextScale;
  const counted =
    count === undefined || !title
      ? title
      : `${title} · ${count.toLocaleString("en-US")}`;
  if (platform === "android" && !inset)
    return (
      <View
        style={[
          styles.flatSection,
          !bare && {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.hairlineStrong,
          },
        ]}
      >
        {title || action ? (
          <View style={[styles.flatHead, stackAction && styles.stackAction]}>
            {title ? (
              <HumText
                type="body-large"
                color={colors.textPrimary}
                accessibilityRole="header"
                style={[!stackAction && styles.fill, styles.strong]}
              >
                {count === undefined ? (
                  counted
                ) : (
                  <>
                    {title}{" "}
                    <HumText type="meta" color={colors.textSecondary}>
                      {" "}
                      {count.toLocaleString("en-US")}
                    </HumText>
                  </>
                )}
              </HumText>
            ) : (
              <View style={styles.fill} />
            )}
            {note ? (
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.headNote}
              >
                {note}
              </HumText>
            ) : null}
            {action ? <TextAction {...action} /> : null}
          </View>
        ) : null}
        {foot ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.flatFoot}
          >
            {foot}
          </HumText>
        ) : null}
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? (
              <View
                style={[styles.line, { backgroundColor: colors.hairline }]}
              />
            ) : null}
            {row}
          </Fragment>
        ))}
      </View>
    );
  const android = platform === "android";
  return (
    <View style={[styles.section, android && styles.insetSection]}>
      {title && android ? (
        <HumText
          type="body-large"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.strong}
        >
          {count === undefined
            ? title
            : `${title} · ${count.toLocaleString("en-US")}`}
        </HumText>
      ) : title ? (
        <View
          style={[
            styles.iosHead,
            action && styles.actionHead,
            stackAction && styles.stackAction,
          ]}
        >
          <HumText
            type="meta"
            color={colors.textMuted}
            accessibilityRole="header"
            accessibilityLabel={spokenText((action && counted) || title)}
            style={!stackAction && styles.fill}
          >
            {((action && counted) || title).toUpperCase()}
          </HumText>
          {action || count === undefined ? null : (
            <HumText type="meta" color={colors.textMuted}>
              {count.toLocaleString("en-US")}
            </HumText>
          )}
          {note ? (
            <HumText type="meta" color={colors.textSecondary}>
              {note}
            </HumText>
          ) : null}
          {action ? <TextAction {...action} /> : null}
        </View>
      ) : null}
      {rows.length > 0 ? (
        <View
          style={[
            styles.group,
            {
              backgroundColor: colors.surface,
              borderColor: scheme === "dark" ? colors.hairline : "transparent",
            },
          ]}
        >
          {rows.map((row, i) => (
            <Fragment key={row.key ?? i}>
              {i > 0 ? (
                <View
                  style={[
                    styles.line,
                    styles.inset,
                    { backgroundColor: colors.hairline },
                  ]}
                />
              ) : null}
              {row}
            </Fragment>
          ))}
        </View>
      ) : null}
      {foot ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          style={styles.iosFoot}
        >
          {foot}
        </HumText>
      ) : null}
    </View>
  );
}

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
  const { colors, platform, look } = useShell();
  const fg = look === "next" ? colors.link : colors.textPrimary;
  return (
    <Press
      label={spoken ?? label}
      onPress={onPress}
      style={[styles.textAction, { minHeight: touchTarget[platform].size }]}
    >
      {icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <HumText
        type="body"
        color={fg}
        style={[styles.strong, { flexShrink: 1 }]}
      >
        {label}
      </HumText>
    </Press>
  );
}

/**
 * The standard secondary at its `44pt` phone size (DESIGN.md: the secondary
 * fill with a 1px strong border, radius 8; `Mark met`, `Try again`).
 */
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
  const { colors, platform, scheme, motion, look: drawn } = useShell();
  if (drawn === "next")
    return (
      <NextButton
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
  const look = buttonLook(colors, scheme, "secondary", "default", motion);
  return (
    <Press
      label={spoken ?? label}
      onPress={onPress}
      style={[
        styles.secondaryAction,
        {
          alignSelf:
            align === "center"
              ? "center"
              : align === "stretch"
                ? "stretch"
                : "flex-start",
          minHeight: touchTarget[platform].size,
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
          borderWidth: look.borderWidth,
        },
      ]}
    >
      <HumText type="body" color={look.color} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

/**
 * A search with no hits (#822): text only on the wash, no panel or tile; the
 * title in the first-use title type, the scope hint as body in secondary,
 * then its reset as the standard secondary.
 */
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
  detail,
  value,
  trailing,
  menu,
  spoken,
  onPress,
  onLongPress,
  actions,
  labelLines,
  plain = false,
}: {
  label: string;
  detail?: string;
  value?: string;
  trailing?: ReactNode;
  /** Android: a ⋮ button at the end opening the row's actions. */
  menu?: { label: string; onPress: () => void };
  spoken?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  actions?: ComponentProps<typeof Press>["actions"];
  labelLines?: Lines;
  /**
   * Text only (#304): no press state and no button for VoiceOver or
   * TalkBack, read as its label and value. For a row nothing can act on.
   */
  plain?: boolean;
}) {
  const { colors, platform, fontScale, look } = useShell();
  const ios = platform === "ios";
  const next = look === "next";
  const large = fontScale >= largeTextScale;
  const fact = next ? nextPhoneType[platform].fact : undefined;
  const { minHeight, tappable } = nextPhoneSizes.fact;
  const acts = onPress ?? onLongPress ?? menu;
  const height = next ? (acts ? tappable[platform] : minHeight) : ios ? 56 : 66;
  const body = (
    <>
      <View style={styles.fill}>
        <HumText
          type="body-large"
          text={fact}
          color={colors.textPrimary}
          lines={labelLines}
        >
          {label}
        </HumText>
        {detail ? (
          <HumText type="body" color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
        {large && value ? (
          <HumText type="body" mono color={colors.textSecondary}>
            {value}
          </HumText>
        ) : null}
      </View>
      {!large && value ? (
        <HumText
          type="body-large"
          text={fact}
          tabular={next}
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
  const label_ = spoken ?? [label, detail, value].filter(Boolean).join(", ");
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
    <View style={styles.rowWrap}>
      <Press
        label={label_}
        onPress={onPress}
        onLongPress={onLongPress}
        actions={actions}
        style={[
          styles.row,
          styles.fill,
          {
            minHeight: height,
            paddingRight: menu ? 0 : spacing.lg,
          },
        ]}
        pressedStyle={
          next ? { backgroundColor: colors.surfaceElevated } : undefined
        }
      >
        {body}
      </Press>
      {menu ? (
        <Press
          label={menu.label}
          onPress={menu.onPress}
          style={styles.menuButton}
        >
          <Icon name="more-vertical" size={20} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

/** `Details | Activity · 8`: iOS segmented control, Android Material primary tabs. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors, platform, look } = useShell();
  if (look === "next")
    return (
      <Segments tablist choices={tabs} value={value} onChange={onChange} />
    );
  if (platform === "android")
    return (
      <View
        accessibilityRole="tablist"
        style={[
          styles.androidTabs,
          { borderBottomColor: colors.hairlineStrong },
        ]}
      >
        {tabs.map((tab) => {
          const chosen = tab.value === value;
          return (
            <Press
              key={tab.value}
              label={tab.label}
              role="tab"
              state={{ selected: chosen }}
              onPress={() => onChange(tab.value)}
              style={styles.androidTab}
            >
              <HumText
                type="body"
                color={chosen ? colors.textPrimary : colors.textSecondary}
                style={chosen ? styles.strong : styles.medium}
              >
                {tab.label}
              </HumText>
              <View
                style={[
                  styles.androidIndicator,
                  { backgroundColor: chosen ? colors.textPrimary : undefined },
                ]}
              />
            </Press>
          );
        })}
      </View>
    );
  return <Segments choices={tabs} value={value} onChange={onChange} />;
}

/** Segments in the look of `segmentedLook`: `All · 35 | Starter · 34 | Custom · 1`. */
export function Segments<T extends string>({
  choices,
  value,
  onChange,
  label,
  stackLarge = false,
  tablist = false,
}: {
  choices: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
  /** At accessibility sizes, one option per full row: no word breaks. */
  stackLarge?: boolean;
  /** Read as tabs on Android too, where a choice is otherwise a radio. */
  tablist?: boolean;
}) {
  const { colors, platform, scheme, fontScale, look } = useShell();
  const seg = segmentedLook(colors, scheme, platform, look);
  const asTabs = tablist || platform === "ios";
  const fit = useSegmentStack({
    labels: choices.map(({ label, count }) =>
      count === undefined ? label : `${label} ${count.toLocaleString("en-US")}`,
    ),
    type: "body",
    style: styles.strong,
    stacks: (track, widest) =>
      segmentsStack({
        track,
        widest,
        count: choices.length,
        look: seg,
        padX: spacing.sm,
        mark: 16 + spacing.unit,
      }),
  });
  // #803: a word that can't fit its segment stacks the list, never splits.
  const stacked = (stackLarge && fontScale >= largeTextScale) || fit.stacked;
  return (
    <View
      accessibilityRole={asTabs ? "tablist" : "radiogroup"}
      accessibilityLabel={spokenText(label)}
      onLayout={fit.onTrackLayout}
      style={[
        styles.track,
        stacked && styles.trackStacked,
        {
          minHeight: seg.minHeight,
          padding: seg.padding,
          borderRadius: stacked && seg.material ? radius.md : seg.borderRadius,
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
            label={
              choice.count === undefined
                ? choice.label
                : `${choice.label}, ${choice.count.toLocaleString("en-US")}`
            }
            role={asTabs ? "tab" : "radio"}
            state={asTabs ? { selected: chosen } : { checked: chosen }}
            onPress={() => onChange(choice.value)}
            style={[
              styles.segment,
              stacked && [styles.segmentStacked, { minHeight: seg.minHeight }],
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
              <Icon name="check" size={16} color={colors.textPrimary} />
            ) : null}
            <HumText
              type="body"
              color={chosen ? colors.textPrimary : colors.textSecondary}
              style={[
                styles.segmentText,
                stacked && styles.segmentTextStacked,
                chosen ? styles.strong : styles.medium,
              ]}
            >
              {choice.label}
              {choice.count === undefined ? null : (
                <HumText type="body" tabular color={colors.textSecondary}>
                  {` ${choice.count.toLocaleString("en-US")}`}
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

/** Geometry-matched placeholders while the first answer is on its way. */
export function SkeletonRows({ rows = 8 }: { rows?: number }) {
  const { colors, platform, scheme } = useShell();
  const fill = scheme === "dark" ? colors.surfaceElevated : colors.hairline;
  const ios = platform === "ios";
  return (
    <View
      accessible
      accessibilityLabel={spokenText(typesScreen.loading)}
      accessibilityState={{ busy: true }}
      style={
        ios
          ? [
              styles.group,
              {
                backgroundColor: colors.surface,
                borderColor:
                  scheme === "dark" ? colors.hairline : "transparent",
              },
            ]
          : null
      }
    >
      {Array.from({ length: rows }, (_, i) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity
          key={i}
          style={[
            styles.row,
            {
              minHeight: ios ? 60 : 66,
              borderTopWidth: i > 0 ? StyleSheet.hairlineWidth : 0,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          <View
            style={[
              styles.bone,
              { width: 36, height: 36, backgroundColor: fill },
            ]}
          />
          <View style={[styles.fill, styles.boneText]}>
            <View
              style={[
                styles.bone,
                { width: `${45 + ((i * 17) % 35)}%`, backgroundColor: fill },
              ]}
            />
            <View
              style={[styles.bone, styles.boneShort, { backgroundColor: fill }]}
            />
          </View>
          <View
            style={[
              styles.bone,
              { width: 56, height: 24, backgroundColor: fill },
            ]}
          />
        </View>
      ))}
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

/** A full-width filled button: iOS `50pt` pinned, the primary fill, never red. */
export function WideButton({
  label,
  icon,
  busy = false,
  disabled = false,
  tone = "primary",
  onPress,
}: {
  label: string;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  tone?: "primary" | "text";
  onPress: () => void;
}) {
  const { colors, platform, look } = useShell();
  const ios = platform === "ios";
  const primary = tone === "primary";
  if (look === "next" && primary)
    return (
      <NextButton
        label={label}
        icon={icon}
        disabled={disabled}
        busy={busy}
        style={styles.stretch}
        onPress={onPress}
      />
    );
  const fg = primary
    ? colors.ctaPrimaryFg
    : look === "next"
      ? colors.link
      : colors.textPrimary;
  return (
    <Press
      label={label}
      state={{ disabled: disabled || busy, busy }}
      onPress={disabled || busy ? undefined : onPress}
      style={[
        styles.wide,
        {
          minHeight: ios ? 50 : touchTarget.android.size,
          borderRadius: ios ? radius.lg : radius.pill,
          backgroundColor: primary ? colors.ctaPrimaryBg : undefined,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Icon name={icon} size={20} strokeWidth={2} color={fg} />
      ) : null}
      <HumText type="body-large" color={fg} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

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
  const { colors, platform, scheme, reduceMotion, look } = useShell();
  const next = look === "next";
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const { height } = useWindowDimensions();
  const searchable = options.length > 7;
  const searchLabel = t("mobile.option.search", { title });
  const visible = filterOptions(options, searchable ? query : "", (o) =>
    [o.label, o.detail].join(" "),
  );
  const list = (
    <View style={{ flexShrink: 1 }}>
      {searchable ? (
        <View
          style={[
            styles.optionSearch,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: focused ? colors.focus : colors.hairline,
            },
          ]}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            accessibilityLabel={spokenText(searchLabel)}
            value={query}
            onChangeText={setQuery}
            placeholder={t("mobile.option.find")}
            selectionColor={colors.focus}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="search"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[styles.optionInput, { color: colors.textPrimary }]}
          />
          {query && visible.length > 0 ? (
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {visible.length} / {options.length}
            </HumText>
          ) : null}
          {query ? (
            <Press
              label={t("mobile.option.clear")}
              onPress={() => setQuery("")}
              style={styles.clearOption}
            >
              <HumText type="meta" color={colors.focus}>
                {t("mobile.option.clear")}
              </HumText>
            </Press>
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
                backgroundColor:
                  option.id === selected ? colors.focusBg : undefined,
                borderTopWidth:
                  i > 0 && ios ? (next ? 1 : StyleSheet.hairlineWidth) : 0,
                borderTopColor: colors.hairline,
              },
            ]}
          >
            {option.leading}
            <View style={styles.fill}>
              <HumText
                type="body-large"
                color={
                  option.id === selected ? colors.focus : colors.textPrimary
                }
                style={option.id === selected ? styles.strong : undefined}
              >
                {option.label}
              </HumText>
              {option.detail ? (
                <HumText type="body" color={colors.textSecondary}>
                  {option.detail}
                </HumText>
              ) : null}
            </View>
            {option.id === selected ? (
              <Icon name="check" size={20} color={colors.focus} />
            ) : selected === undefined && option.leading ? (
              <Icon name="chevron-right" size={16} color={colors.textMuted} />
            ) : null}
          </Press>
        ))}
      </ScrollView>
    </View>
  );
  if (ios && options.length <= 5)
    return (
      <Modal
        visible
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={onClose}
      >
        <View style={styles.shortSheet}>
          <Pressable
            accessible={false}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: shadows.scrim },
            ]}
            onPress={onClose}
          />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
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
            <Press
              label={typePage.cancel}
              onPress={onClose}
              style={[styles.cancelOption, { backgroundColor: colors.surface }]}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {typePage.cancel}
              </HumText>
            </Press>
          </View>
        </View>
      </Modal>
    );
  if (ios)
    return (
      <Modal
        visible
        animationType={reduceMotion ? "none" : "slide"}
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
                borderColor:
                  scheme === "dark" || next ? colors.hairline : "transparent",
              },
              next && styles.nextSheetList,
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
      animationType={reduceMotion ? "none" : "fade"}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.fill}
        behavior="height"
        enabled={searchable}
      >
        <Pressable
          accessible={false}
          style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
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
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SheetBar({
  title,
  cancel,
  dismiss,
  confirm,
}: {
  title: string;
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
        <HumText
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

/**
 * A form over the type page. iOS: a form sheet with Cancel, title and the
 * confirm in its bar. Android: a full-screen dialog (close, title, filled
 * confirm), or with `bottom` a modal bottom sheet whose buttons sit below.
 */
export function FormSheet({
  title,
  confirm,
  confirmLook = "filled",
  dismiss,
  onClose,
  bottom = false,
  fullScreenOnIOS = false,
  androidSystemInsets = false,
  scrollBody = true,
  scrollY,
  footer,
  children,
}: {
  title: string;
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
  bottom?: boolean;
  fullScreenOnIOS?: boolean;
  androidSystemInsets?: boolean;
  /** A full-screen Android list relies on the modal's native keyboard resize. */
  scrollBody?: boolean;
  scrollY?: { current: number };
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const androidBottom = !ios && bottom;
  const bodyInset =
    androidBottom || (!ios && androidSystemInsets) ? 0 : bottomInset;
  const text = confirmLook === "text";
  const confirmInk = text ? colors.textPrimary : colors.ctaPrimaryFg;
  useBack(onClose);
  const [initialScrollY] = useState(() => scrollY?.current ?? 0);
  const body = (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={ios || (scrollBody && !androidBottom)}
      style={androidBottom ? styles.bottomFormBody : styles.fill}
    >
      {scrollBody ? (
        <ScrollView
          style={androidBottom ? styles.bottomFormScroll : undefined}
          keyboardShouldPersistTaps="handled"
          contentOffset={
            initialScrollY ? { x: 0, y: initialScrollY } : undefined
          }
          scrollEventThrottle={scrollY ? 16 : undefined}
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
          {children}
        </ScrollView>
      ) : (
        children
      )}
      {footer ? (
        <View
          style={[
            styles.formFooter,
            {
              paddingBottom: Math.max(bodyInset, spacing.lg),
              borderTopColor: colors.hairline,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
  if (ios)
    return (
      <Modal
        visible
        animationType={reduceMotion ? "none" : "slide"}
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
            title={title}
            cancel={onClose}
            dismiss={dismiss}
            confirm={confirm}
          />
          {body}
        </View>
      </Modal>
    );
  if (androidBottom)
    return (
      <Modal
        visible
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={onClose}
      >
        <SafeAreaProvider>
          <Pressable
            accessible={false}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: shadows.scrim },
            ]}
            onPress={onClose}
          />
          {/* The whole sheet rises, so the keyboard never covers its field. */}
          <KeyboardAvoidingView
            behavior="padding"
            pointerEvents="box-none"
            style={styles.bottomFormRoom}
          >
            <SafeAreaView
              accessibilityViewIsModal
              edges={["bottom", "left", "right"]}
              style={[
                styles.bottomSheet,
                styles.bottomFormSheet,
                {
                  backgroundColor:
                    scheme === "dark" ? colors.surface : colors.surfaceElevated,
                },
              ]}
            >
              <View
                style={[
                  styles.handle,
                  { backgroundColor: colors.hairlineStrong },
                ]}
              />
              {body}
            </SafeAreaView>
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
          backgroundColor:
            scheme === "dark" ? colors.canvas : colors.surfaceElevated,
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
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
          lines={{ normal: 2, large: "wrap" }}
          style={[styles.fill, styles.androidTitle]}
        >
          {title}
        </HumText>
        {confirm ? (
          <Press
            label={confirm.label}
            state={{
              disabled: confirm.disabled || confirm.busy,
              busy: confirm.busy,
            }}
            onPress={
              confirm.disabled || confirm.busy ? undefined : confirm.onPress
            }
            style={[
              styles.androidConfirm,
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
        ) : null}
      </View>
      {body}
    </Screen>
  );
  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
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
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignSelf: "center",
  },
  plainMark: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconChip: { flexDirection: "row", alignItems: "center", gap: 4 },
  section: { gap: spacing.sm },
  insetSection: { marginHorizontal: spacing.lg, paddingVertical: spacing.sm },
  iosHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  actionHead: { alignItems: "center", paddingRight: spacing.sm },
  stackAction: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  headNote: { paddingRight: spacing.sm },
  iosFoot: { paddingHorizontal: spacing.lg },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  card: {
    borderRadius: nextPhoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  cardLine: { height: 1, marginLeft: spacing.lg },
  cardFoot: { paddingHorizontal: spacing.unit },
  flatSection: { paddingVertical: spacing.sm },
  flatHead: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    gap: spacing.sm,
  },
  flatFoot: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  line: { height: StyleSheet.hairlineWidth },
  inset: { marginLeft: spacing.lg },
  textAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
  },
  searchEmpty: { gap: spacing.unit },
  secondaryAction: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.md,
  },
  rowWrap: { flexDirection: "row", alignItems: "stretch" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  menuButton: {
    width: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  androidTabs: { flexDirection: "row", borderBottomWidth: 1 },
  androidTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    minHeight: 48,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  androidIndicator: {
    alignSelf: "stretch",
    height: 3,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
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
  trackStacked: { flexDirection: "column" },
  segmentStacked: {
    flex: 0,
    justifyContent: "flex-start",
    paddingHorizontal: spacing.md,
  },
  segmentTextStacked: { textAlign: "auto" },
  bone: { height: 12, borderRadius: radius.sm },
  boneShort: { width: "40%", height: 10 },
  boneText: { gap: spacing.sm },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xl,
    borderRadius: 16,
  },
  stretch: { alignSelf: "stretch" },
  wide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    alignSelf: "stretch",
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
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barSide: { minWidth: 64, minHeight: 44, justifyContent: "center" },
  optionSearch: {
    margin: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  optionInput: { flex: 1, minHeight: 48, fontSize: 16 },
  clearOption: {
    minWidth: 48,
    maxWidth: 112,
    paddingHorizontal: spacing.sm,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  shortSheet: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: spacing.md,
  },
  shortOptions: { gap: spacing.sm },
  shortList: { flexShrink: 1, borderRadius: radius.sheet, overflow: "hidden" },
  cancelOption: {
    minHeight: 54,
    borderRadius: radius.sheet,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetList: {
    flexShrink: 1,
    margin: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  nextSheetList: { borderRadius: nextPhoneSizes.card.radius, borderWidth: 1 },
  bottomSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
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
    borderTopWidth: StyleSheet.hairlineWidth,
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
  androidConfirm: {
    minHeight: 40,
    minWidth: 64,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
