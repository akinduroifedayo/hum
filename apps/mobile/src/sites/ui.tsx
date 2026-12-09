import { spokenText } from "@hum/session";
import {
  disabledOpacity,
  humTheme,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { useSafeWidth, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import {
  barText,
  chevronOnly,
  frostedBack,
  screenBarPillLayout,
  touchTarget,
} from "../shell/layout.ts";
import { BarPill } from "../shell/parts";
import { offlineGlyph } from "../shell/states-model.ts";
import { syncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { bar, noConnection } from "./copy.ts";

export function BarButton({
  label,
  icon,
  strong = false,
  disabled = false,
  align = "start",
  frosted = false,
  onPress,
}: {
  label: string;
  icon?: IconName;
  strong?: boolean;
  disabled?: boolean;
  align?: "start" | "end";
  /**
   * The iOS back pill (WO-1039): chevron and the parent's name in ink on the
   * frosted fill of the round More control. The name shows at every size.
   */
  frosted?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, fontScale, scheme } = useShell();
  if (frosted)
    return (
      <Press
        label={bar.backTo(label)}
        onPress={onPress}
        hitSlop={(frostedBack.hit - frostedBack.height) / 2}
        largeContentTitle={label}
        style={[
          styles.frosted,
          {
            backgroundColor:
              scheme === "dark" ? colors.surfaceElevated : colors.surface,
          },
        ]}
      >
        <Icon
          name="chevron-left"
          size={frostedBack.chevron}
          color={colors.textPrimary}
        />
        {/* A bar item: one line at its 1× cap; a long press shows it whole. */}
        <HumText
          type="body-large"
          color={colors.textPrimary}
          maxScale={barText.maxScale.ios}
          lines={{ normal: 1, large: 1 }}
          style={styles.shrink}
        >
          {label}
        </HumText>
      </Press>
    );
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

export function BarIcon({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press label={label} onPress={onPress} style={styles.barIcon}>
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
  | { leading: React.ReactNode; back?: never }
  | {
      /** Back to `label`: the frosted pill on iOS, the arrow on Android. */
      back: { label: string; onPress: () => void };
      leading?: never;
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
  });
  return <Bar {...props} layout={layout} />;
}

function Bar({
  title,
  placeholder,
  leading,
  back,
  trailing,
  action,
  layout,
}: ScreenBarProps & {
  layout: ReturnType<typeof screenBarPillLayout> | null;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const start = back ? (
    ios ? (
      <BarButton frosted label={back.label} onPress={back.onPress} />
    ) : (
      <BarIcon
        label={bar.backTo(back.label)}
        icon="arrow-left"
        onPress={back.onPress}
      />
    )
  ) : (
    leading
  );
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
    >
      <View style={ios ? styles.iosSide : null}>{start}</View>
      {title && (!layout || layout.title) ? (
        <HumText
          type={ios ? "title-section" : "title-page"}
          color={placeholder ? colors.textMuted : colors.textPrimary}
          accessibilityRole="header"
          accessibilityLabel={spokenText(placeholder)}
          lines={{ normal: 1, large: 1 }}
          maxScale={ios ? 1 : undefined}
          style={[styles.fill, ios ? styles.centre : styles.androidTitle]}
        >
          {title}
        </HumText>
      ) : (
        <View style={styles.fill} />
      )}
      <View
        style={[
          ios ? [styles.iosSide, styles.end] : styles.androidEnd,
          layout && styles.inlineStatus,
        ]}
      >
        {layout ? <BarPill fit={layout.pill} /> : null}
        {end}
      </View>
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
  shrink: { flexShrink: 1 },
  frosted: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: frostedBack.gap,
    height: frostedBack.height,
    paddingLeft: frostedBack.padStart,
    paddingRight: frostedBack.padEnd,
    borderRadius: radius.pill,
  },
  barIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  iosBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  iosSide: { minWidth: 72 },
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.unit,
    paddingBottom: spacing.sm,
    minHeight: 64,
  },
  androidTitle: { paddingHorizontal: spacing.sm, fontWeight: "400" },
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
