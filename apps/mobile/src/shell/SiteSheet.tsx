import { currentSite, type Session } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { comingLater, sheet } from "./copy.ts";
import { Icon, type IconName } from "./icons";
import { touchTarget } from "./layout.ts";
import {
  accountLine,
  type LinkId,
  type SheetRow,
  sheetGroups,
} from "./sheet.ts";
import { HumText, inverse, Press, useShell } from "./ui";

const linkIcons: Record<LinkId, IconName> = {
  sites: "pin",
  locations: "pin",
  people: "people",
  audit: "clock",
  settings: "sliders",
};

export function SheetSection({
  title,
  children,
}: {
  title: string | null;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  return (
    <View style={styles.section}>
      {title ? (
        <HumText
          type="meta"
          color={platform === "ios" ? colors.textMuted : colors.textSecondary}
          accessibilityRole="header"
          accessibilityLabel={title}
          style={styles.sectionTitle}
        >
          {platform === "ios" ? title.toUpperCase() : title}
        </HumText>
      ) : null}
      <View
        style={[
          styles.group,
          {
            backgroundColor: colors.surface,
            borderColor: scheme === "dark" ? colors.hairline : "transparent",
          },
        ]}
      >
        {Children.toArray(children).map((row, i) => (
          <Fragment key={isValidElement(row) ? row.key : i}>
            {i > 0 ? (
              <View
                style={[styles.divider, { backgroundColor: colors.hairline }]}
              />
            ) : null}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

export function SheetButton({
  label,
  spokenLabel,
  icon,
  detail,
  trailing,
  danger = false,
  strong = false,
  chevron = true,
  selected,
  onPress,
}: {
  label: string;
  spokenLabel?: string;
  icon?: ReactNode;
  detail?: string;
  trailing?: ReactNode;
  danger?: boolean;
  strong?: boolean;
  chevron?: boolean;
  selected?: boolean;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={spokenLabel ?? (detail ? `${label}, ${detail}` : label)}
      state={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={[styles.row, { minHeight: touchTarget[platform].size + 8 }]}
    >
      {icon}
      <View style={styles.rowText}>
        <HumText
          type="body-large"
          color={danger ? colors.redlineText : colors.textPrimary}
          style={strong && styles.strong}
        >
          {label}
        </HumText>
        {detail ? (
          <HumText type="body" color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
      </View>
      {trailing}
      {chevron && platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function IconTile({ name }: { name: IconName }) {
  const { colors, scheme } = useShell();
  return (
    <View
      style={[
        styles.iconTile,
        {
          backgroundColor:
            scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
        },
      ]}
    >
      <Icon name={name} size={20} color={colors.textPrimary} />
    </View>
  );
}

function Row({
  row,
  onSelectSite,
  onMessage,
  onSignOut,
}: {
  row: SheetRow;
  onSelectSite: (siteCode: string) => void;
  onMessage: (message: string) => void;
  onSignOut: () => void;
}) {
  const { colors, scheme } = useShell();
  if (row.kind === "sign-out") {
    return (
      <SheetButton
        label={row.label}
        danger
        chevron={false}
        onPress={onSignOut}
      />
    );
  }
  if (row.kind === "link") {
    return (
      <SheetButton
        label={row.label}
        spokenLabel={
          row.count === null
            ? row.label
            : `${row.label}, ${sheet.peopleCount(row.count)}`
        }
        icon={<IconTile name={linkIcons[row.id]} />}
        trailing={
          row.count === null ? null : (
            <HumText type="telemetry" color={colors.textSecondary}>
              {row.count}
            </HumText>
          )
        }
        onPress={() => onMessage(row.message)}
      />
    );
  }
  const tile = row.current
    ? inverse(colors, scheme)
    : {
        bg: scheme === "dark" ? colors.surfaceElevated : colors.surfaceSubtle,
        fg: colors.textPrimary,
      };
  return (
    <SheetButton
      label={row.site.name}
      spokenLabel={`${row.site.name}, ${row.site.code}, ${row.role}`}
      detail={row.role}
      selected={row.current}
      chevron={false}
      icon={
        <View style={[styles.codeTile, { backgroundColor: tile.bg }]}>
          <HumText type="meta" mono color={tile.fg} style={styles.code}>
            {row.site.code}
          </HumText>
        </View>
      }
      trailing={
        row.current ? (
          <Icon name="check" size={22} color={colors.focus} />
        ) : null
      }
      onPress={() => onSelectSite(row.site.code)}
    />
  );
}

export function SiteSheet({
  visible,
  session,
  onClose,
  onSelectSite,
  onMessage,
  onSignOut,
  footer,
}: {
  visible: boolean;
  session: Session;
  onClose: () => void;
  onSelectSite: (siteCode: string) => void;
  onMessage: (message: string) => void;
  onSignOut: () => void;
  footer?: ReactNode;
}) {
  const shell = useShell();
  const { colors, platform, scheme } = shell;
  const insets = useSafeAreaInsets();
  const site = currentSite(session);
  const ios = platform === "ios";

  const content = (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing["2xl"] },
      ]}
    >
      <SheetSection title={null}>
        <SheetButton
          label={session.person.name}
          detail={accountLine(session)}
          strong
          icon={
            <View
              style={[styles.avatar, { backgroundColor: colors.ctaPrimaryBg }]}
            >
              <HumText
                type="title-section"
                color={colors.ctaPrimaryFg}
                maxScale={1}
              >
                {session.person.initials}
              </HumText>
            </View>
          }
          onPress={() => onMessage(comingLater.account)}
        />
      </SheetSection>
      {sheetGroups(session).map((group) => (
        <SheetSection key={group.id} title={group.title}>
          {group.rows.map((row) => (
            <Row
              key={
                row.kind === "site"
                  ? row.site.code
                  : row.kind === "link"
                    ? row.id
                    : row.kind
              }
              row={row}
              onSelectSite={onSelectSite}
              onMessage={onMessage}
              onSignOut={onSignOut}
            />
          ))}
        </SheetSection>
      ))}
      {footer}
    </ScrollView>
  );

  if (ios) {
    return (
      <Modal
        visible={visible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={onClose}
      >
        <View
          accessibilityViewIsModal
          style={[styles.fill, { backgroundColor: colors.canvas }]}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
          />
          <View style={styles.iosBar}>
            <View style={styles.iosBarSide} />
            <HumText
              type="title-section"
              color={colors.textPrimary}
              accessibilityRole="header"
              style={styles.iosTitle}
            >
              {site.name}
            </HumText>
            <Press
              label={sheet.done}
              onPress={onClose}
              style={[styles.iosBarSide, styles.done]}
            >
              <HumText
                type="body-large"
                color={colors.focus}
                style={styles.doneText}
              >
                {sheet.done}
              </HumText>
            </Press>
          </View>
          {content}
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.fill}>
        <Pressable
          accessible={false}
          style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.androidSheet,
            {
              marginTop: insets.top + spacing["3xl"],
              backgroundColor:
                scheme === "dark" ? colors.canvas : colors.surfaceElevated,
            },
          ]}
        >
          <View
            style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
          />
          <View style={styles.androidBar}>
            <HumText
              type="title-page"
              color={colors.textPrimary}
              accessibilityRole="header"
              style={styles.rowText}
            >
              {site.name}
            </HumText>
            <Press
              label={sheet.close}
              onPress={onClose}
              style={styles.iconButton}
            >
              <Icon name="close" color={colors.textPrimary} />
            </Press>
          </View>
          {content}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing["2xl"] },
  section: { gap: spacing.sm },
  sectionTitle: { paddingHorizontal: spacing.lg },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowText: { flex: 1, flexShrink: 1 },
  iconTile: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  codeTile: {
    minWidth: 36,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.unit,
    borderRadius: radius.sm,
    alignItems: "center",
  },
  code: { fontWeight: "600" },
  strong: { fontWeight: "600" },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  iosBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    marginTop: spacing.unit,
  },
  iosBarSide: { minWidth: 60, minHeight: 44, justifyContent: "center" },
  iosTitle: { flex: 1, textAlign: "center" },
  done: { alignItems: "flex-end" },
  doneText: { fontWeight: "600" },
  androidSheet: {
    flex: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
    marginTop: spacing.lg,
  },
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.xl,
    paddingRight: spacing.sm,
    paddingVertical: spacing.md,
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
});
