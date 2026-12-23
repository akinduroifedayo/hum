import type { PersonAccess } from "@hum/session";
import { spokenText } from "@hum/session";
import {
  controlHeight,
  iconSize,
  peopleStyle,
  radius,
  spacing,
} from "@hum/tokens";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ActivityIndicator, Share, StyleSheet, View } from "react-native";
import { buttonLook } from "../primitives.ts";
import { Icon, type IconName } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { NextButton } from "../shell/next-button";
import { PinnedActionBar } from "../shell/pinned-bar";
import { codeTile, HumText, Press, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import type { Chip } from "./model.ts";

/**
 * Opens the system share sheet with a link; its Copy stands in for a
 * clipboard the phone doesn't have. True once the person shared or copied it.
 */
export async function shareLink(url: string, title: string): Promise<boolean> {
  try {
    const result = await Share.share(
      { message: url, title },
      { dialogTitle: title, subject: title },
    );
    return result.action === Share.sharedAction;
  } catch {
    return false;
  }
}

export function PeopleHeader({
  title,
  backLabel,
  onBack,
}: {
  title: string | null;
  backLabel: string;
  onBack: () => void;
}) {
  return (
    <ScreenBar
      kind="screen"
      title={title}
      back={{ label: backLabel, onPress: onBack }}
    />
  );
}

/**
 * Initials on the elevated fill; a dashed ring while invited, faded once
 * access ended. `onCanvas` darkens the fill for a page header, off a card.
 */
export function Avatar({
  initials,
  access,
  variant = "row",
  onCanvas = false,
}: {
  initials: string;
  access: PersonAccess;
  variant?: keyof typeof peopleStyle.native.avatar;
  onCanvas?: boolean;
}) {
  const { colors, scheme } = useShell();
  const size = peopleStyle.native.avatar[variant];
  const invited = access === "invited";
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: invited
            ? "transparent"
            : onCanvas
              ? colors.hairline
              : scheme === "dark"
                ? colors.surfaceElevated
                : colors.surfaceSubtle,
          borderColor: invited ? colors.hairlineStrong : "transparent",
          borderStyle: invited ? "dashed" : "solid",
          opacity: access === "ended" ? peopleStyle.endedOpacity : 1,
        },
      ]}
    >
      <HumText
        type={variant === "row" ? "meta" : "title-section"}
        color={colors.textSecondary}
        maxScale={1}
        style={styles.strong}
      >
        {initials}
      </HumText>
    </View>
  );
}

export function Badge({ label, icon }: { label: string; icon?: IconName }) {
  const { colors, scheme } = useShell();
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
          borderColor: colors.hairline,
        },
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={iconSize.compact}
          color={colors.textSecondary}
        />
      ) : null}
      <HumText
        type="meta"
        color={colors.textSecondary}
        style={styles.badgeLabel}
      >
        {label}
      </HumText>
    </View>
  );
}

/**
 * A role chip: tray fill, the inherited company role dashed, or `muted`
 * outlines for the roles a person had before their access ended.
 */
export function RoleChip({
  chip,
  muted = false,
}: {
  chip: Chip;
  muted?: boolean;
}) {
  const { colors, scheme } = useShell();
  const plain = chip.inherited || muted;
  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: plain
            ? "transparent"
            : scheme === "dark"
              ? colors.surfaceElevated
              : colors.surfaceSubtle,
          borderColor: colors.hairlineStrong,
          borderStyle: chip.inherited ? "dashed" : "solid",
        },
      ]}
    >
      <HumText
        type="meta"
        color={chip.inherited ? colors.textSecondary : colors.textPrimary}
        style={chip.inherited ? undefined : styles.medium}
      >
        {chip.label}
      </HumText>
    </View>
  );
}

export function Chips({ chips, muted }: { chips: Chip[]; muted?: boolean }) {
  return (
    <View style={styles.chips}>
      {chips.map((chip) => (
        <RoleChip key={chip.label} chip={chip} muted={muted} />
      ))}
    </View>
  );
}

/**
 * The site code tile: filled for the open site, outlined otherwise. With
 * `hairline`, the mono site badge with a hairline edge in both themes, as
 * the web's site tile (#372).
 */
export function CodeTile({
  code,
  current,
  hairline = false,
}: {
  code: string;
  current: boolean;
  hairline?: boolean;
}) {
  const { colors, scheme } = useShell();
  const tile = codeTile(colors, scheme, current);
  return (
    <View
      style={[
        styles.codeTile,
        tile.style,
        hairline && { borderColor: colors.hairline },
      ]}
    >
      <HumText type="meta" mono color={tile.fg} style={styles.strong}>
        {code}
      </HumText>
    </View>
  );
}

/** A small rounded tile holding an icon, as the company-level role's house. */
export function IconTile({
  name,
  dashed = false,
}: {
  name: IconName;
  dashed?: boolean;
}) {
  const { colors, scheme } = useShell();
  return (
    <View
      style={[
        styles.iconTile,
        {
          backgroundColor: dashed
            ? "transparent"
            : scheme === "dark"
              ? colors.surfaceElevated
              : colors.surfaceSubtle,
          borderColor: dashed ? colors.hairlineStrong : "transparent",
          borderStyle: dashed ? "dashed" : "solid",
        },
      ]}
    >
      <Icon name={name} size={iconSize.small} color={colors.textSecondary} />
    </View>
  );
}

/** A section title with an optional quiet note at its end: `Roles by site` · `More than one is fine`. */
export function SectionTitle({
  title,
  aside,
}: {
  title: string;
  aside?: string;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.sectionTitle}>
      <HumText
        type="row-title"
        color={colors.textPrimary}
        accessibilityRole="header"
        style={[styles.fill, styles.medium, { letterSpacing: -0.2 }]}
      >
        {title}
      </HumText>
      {aside ? (
        <HumText
          type="meta"
          color={colors.textSecondary}
          style={{ flexShrink: 1, maxWidth: "48%" }}
        >
          {aside}
        </HumText>
      ) : null}
    </View>
  );
}

/** A rounded white card whose rows are split by hairlines. */
export function Card({
  children,
  radioGroup,
}: {
  children: ReactNode;
  radioGroup?: string;
}) {
  const { colors, scheme } = useShell();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View
      accessibilityRole={radioGroup ? "radiogroup" : undefined}
      accessibilityLabel={spokenText(radioGroup)}
      style={[
        styles.card,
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
              style={[styles.divider, { backgroundColor: colors.hairline }]}
            />
          ) : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** A row in a card that acts: `Copy password reset link`, `End access`, `Give a role at another site`. */
export function ActionRow({
  icon,
  label,
  danger = false,
  busy = false,
  done = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  danger?: boolean;
  busy?: boolean;
  /** The action finished: a check takes the icon's place. */
  done?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const color = danger ? colors.redlineText : colors.textPrimary;
  return (
    <Press
      label={label}
      state={{ busy }}
      onPress={busy ? undefined : onPress}
      style={[
        styles.actionRow,
        { minHeight: peopleStyle.native.actionHeight[platform] },
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.textSecondary} />
      ) : (
        <Icon
          name={done ? "check" : icon}
          size={iconSize.prominent}
          color={color}
        />
      )}
      <HumText type="body-large" color={color} style={styles.fill}>
        {label}
      </HumText>
    </Press>
  );
}

/**
 * The one pinned bottom button of a sheet or page, with its helper line
 * above, as a pinned action bar: put it in a PinnedBarScope's `bar`.
 */
export function PinnedPrimary({
  helper,
  label,
  icon,
  busy = false,
  background,
  onPress,
  below,
}: {
  helper?: string;
  label: string;
  icon?: IconName;
  busy?: boolean;
  /** The page's ground when it isn't the canvas. */
  background?: string;
  onPress: () => void;
  below?: ReactNode;
}) {
  const { colors, platform, look } = useShell();
  const ios = platform === "ios";
  const help = helper ? (
    <HumText type="body" color={colors.textSecondary} style={styles.centre}>
      {helper}
    </HumText>
  ) : null;
  if (look === "next")
    return (
      <PinnedActionBar background={background}>
        {help}
        <NextButton label={label} icon={icon} busy={busy} onPress={onPress} />
        {below}
      </PinnedActionBar>
    );
  return (
    <PinnedActionBar background={background}>
      {help}
      <Press
        label={label}
        state={{ busy }}
        onPress={busy ? undefined : onPress}
        style={[
          styles.primary,
          {
            minHeight: ios
              ? controlHeight.native.buttonPinned
              : touchTarget.android.size,
            borderRadius: ios ? radius.lg : radius.pill,
            backgroundColor: colors.ctaPrimaryBg,
          },
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.ctaPrimaryFg} />
        ) : icon ? (
          <Icon
            name={icon}
            size={iconSize.standard}
            color={colors.ctaPrimaryFg}
          />
        ) : null}
        <HumText
          type="body-large"
          color={colors.ctaPrimaryFg}
          style={styles.strong}
        >
          {label}
        </HumText>
      </Press>
      {below}
    </PinnedActionBar>
  );
}

/**
 * A full-width secondary outline under a pinned primary, at the primary's
 * height: `Copy invite link` once Hum is emailing the link (#413).
 */
export function OutlineButton({
  label,
  icon,
  disabled = false,
  busy = false,
  onPress,
}: {
  label: string;
  icon?: IconName;
  /** Shown but not offered, as a key action with no connection. */
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, scheme, motion, look: drawn } = useShell();
  if (drawn === "next")
    return (
      <NextButton
        label={label}
        tone="secondary"
        icon={icon}
        disabled={disabled}
        busy={busy}
        onPress={onPress}
      />
    );
  const ios = platform === "ios";
  const look = buttonLook(
    colors,
    scheme,
    "secondary",
    disabled ? "disabled" : "default",
    motion,
  );
  return (
    <Press
      label={label}
      state={{ disabled, busy }}
      onPress={disabled || busy ? undefined : onPress}
      style={[
        styles.primary,
        {
          minHeight: ios
            ? controlHeight.native.buttonPinned
            : touchTarget.android.size,
          borderRadius: ios ? radius.lg : radius.pill,
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
          borderWidth: look.borderWidth,
          opacity: look.opacity,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={look.color} />
      ) : icon ? (
        <Icon name={icon} size={iconSize.standard} color={look.color} />
      ) : null}
      <HumText type="body-large" color={look.color} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

/** A centred text button under a primary: `Add another person`. */
export function QuietButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, platform, look } = useShell();
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[styles.quiet, { minHeight: touchTarget[platform].size }]}
    >
      <HumText
        type="body"
        color={look === "next" ? colors.link : colors.textPrimary}
        style={styles.strong}
      >
        {label}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: peopleStyle.native.outlineWidth,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.unit / 2,
    minHeight: 22,
    borderRadius: radius.status,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: "center",
  },
  badgeLabel: { fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: peopleStyle.native.tileSize,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: peopleStyle.native.outlineWidth,
  },
  codeTile: {
    minWidth: peopleStyle.native.avatar.row,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.unit,
    borderRadius: radius.sm,
    alignItems: "center",
  },
  iconTile: {
    width: peopleStyle.native.tileSize,
    height: peopleStyle.native.tileSize,
    borderRadius: radius.sm,
    borderWidth: peopleStyle.native.outlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    paddingHorizontal: spacing.unit,
  },
  card: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  quiet: { alignItems: "center", justifyContent: "center" },
});
