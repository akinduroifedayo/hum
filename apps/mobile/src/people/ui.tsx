import { spokenText } from "@hum/session";
import { iconSize, peopleStyle, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Share,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Tag } from "../asset-types/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar } from "../shell/pinned-bar";
import { inSystemWindow } from "../shell/system-window.ts";
import { HumText, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { PanelRow } from "../work-orders/blocks";
import type { Chip, ListPerson } from "./model.ts";

/**
 * Opens the system share sheet with a link; its Copy stands in for a
 * clipboard the phone doesn't have. True once the person shared or copied it.
 */
export async function shareLink(url: string, title: string): Promise<boolean> {
  try {
    const result = await inSystemWindow(() =>
      Share.share(
        { message: url, title },
        { dialogTitle: title, subject: title },
      ),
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
 * A person's initials in a circle with a line; a dashed line while they are
 * invited, and faded once their access ended. The name is always beside it.
 */
export function Avatar({
  initials,
  access = "active",
  variant = "row",
}: {
  initials: string;
  access?: ListPerson["access"];
  variant?: keyof typeof peopleStyle.native.avatar;
}) {
  const { colors, type } = useShell();
  const size = peopleStyle.native.avatar[variant];
  const invited = access === "invited" || access === "not_invited";
  return (
    <View
      accessible={false}
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: invited ? "transparent" : colors.surfaceElevated,
          borderColor: invited ? colors.hairlineStrong : colors.hairline,
          borderStyle: invited ? "dashed" : "solid",
          opacity: access === "ended" ? peopleStyle.endedOpacity : 1,
        },
      ]}
    >
      <HumText
        type={variant === "row" ? "meta" : "title-section"}
        text={
          variant === "row" ? { ...type.rowMeta, fontWeight: "600" } : undefined
        }
        color={colors.textSecondary}
        // A circle of a fixed size: the name beside it grows.
        maxScale={1}
        style={styles.strong}
      >
        {initials}
      </HumText>
    </View>
  );
}

/**
 * The roles held at a site in words, all of them: the person's own, then the
 * company role that comes with it on a quiet line. `muted` is for the roles
 * someone had before their access ended.
 */
export function RoleWords({
  chips,
  muted = false,
}: {
  chips: Chip[];
  muted?: boolean;
}) {
  const { colors, type } = useShell();
  const own = chips.filter((chip) => !chip.inherited);
  return (
    <View>
      {own.length > 0 ? (
        <HumText
          type="body"
          text={type.rowMeta}
          color={muted ? colors.textSecondary : colors.textPrimary}
        >
          {own.map((chip) => chip.label).join(" · ")}
        </HumText>
      ) : null}
      {chips
        .filter((chip) => chip.inherited)
        .map((chip) => (
          <Tag key={chip.label} label={chip.label} />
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
    <PanelRow
      label={label}
      busy={busy}
      onPress={onPress}
      style={{ minHeight: peopleStyle.native.actionHeight[platform] }}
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
    </PanelRow>
  );
}

/** A switch in a card, with what it gives below its name. */
export function ToggleRow({
  label,
  detail,
  value,
  disabled,
  onChange,
}: {
  label: string;
  detail: string;
  value: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const { colors, fontScale, type } = useShell();
  const stacked = fontScale >= largeTextScale;
  return (
    <PanelRow style={stacked ? styles.stacked : undefined}>
      <View style={stacked ? undefined : styles.fill}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {detail}
        </HumText>
      </View>
      <Switch
        accessibilityLabel={spokenText(label)}
        accessibilityHint={detail}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        {...switchLook(colors, stacked)}
      />
    </PanelRow>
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
  onPress,
  below,
}: {
  helper?: string;
  label: string;
  icon?: IconName;
  busy?: boolean;
  onPress: () => void;
  below?: ReactNode;
}) {
  const { colors } = useShell();
  const help = helper ? (
    <HumText type="body" color={colors.textSecondary} style={styles.centre}>
      {helper}
    </HumText>
  ) : null;
  return (
    <PinnedActionBar>
      {help}
      <ActionButton label={label} icon={icon} busy={busy} onPress={onPress} />
      {below}
    </PinnedActionBar>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.unit,
  },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: peopleStyle.native.outlineWidth,
  },
});
