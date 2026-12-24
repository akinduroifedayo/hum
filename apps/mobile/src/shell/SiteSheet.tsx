import { currentSite, roleName, type Session, spokenText } from "@hum/session";
import { iconSize, peopleStyle, radius, shadows, spacing } from "@hum/tokens";
import {
  Children,
  Fragment,
  isValidElement,
  type ReactNode,
  useRef,
} from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { comingLater, sheet } from "./copy.ts";
import { useBottomInset, useTopInset } from "./frame";
import { Icon, type IconName } from "./icons";
import { type Lines, largeTextScale, touchTarget } from "./layout.ts";
import {
  accountLine,
  type LinkId,
  type ScreenId,
  type SheetRow,
  sheetGroups,
  siteDetail,
} from "./sheet.ts";
import { codeTile, HumText, inverse, Press, useShell } from "./ui";

const linkIcons: Record<LinkId | ScreenId, IconName> = {
  sites: "building",
  locations: "pin",
  "asset-types": "layers",
  people: "people",
  agents: "source-agent",
  audit: "clock",
  ai: "sliders",
  labour: "note",
  settings: "sliders",
};

export function SheetSection({
  title,
  first = false,
  foot,
  radioGroup = false,
  children,
}: {
  title: string | null;
  first?: boolean;
  foot?: string;
  radioGroup?: boolean;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  if (platform === "android")
    return (
      <View
        accessible={false}
        accessibilityRole={radioGroup ? "radiogroup" : undefined}
        accessibilityLabel={spokenText(
          radioGroup ? (title ?? undefined) : undefined,
        )}
        style={[
          styles.flatSection,
          !first && {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.hairlineStrong,
          },
        ]}
      >
        {title ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            accessibilityRole="header"
            style={styles.flatTitle}
          >
            {title}
          </HumText>
        ) : null}
        {children}
        {foot ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.flatFoot}
          >
            {foot}
          </HumText>
        ) : null}
      </View>
    );
  return (
    <View style={styles.section}>
      {title ? (
        <HumText
          type="meta"
          color={colors.textMuted}
          accessibilityRole="header"
          accessibilityLabel={spokenText(title)}
          style={styles.sectionTitle}
        >
          {title.toUpperCase()}
        </HumText>
      ) : null}
      <View
        style={[
          styles.group,
          {
            backgroundColor:
              scheme === "dark" ? colors.surfaceElevated : colors.surface,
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
      {foot ? (
        <HumText
          type="body"
          color={colors.textMuted}
          style={styles.sectionTitle}
        >
          {foot}
        </HumText>
      ) : null}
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
  radio = false,
  lines,
  stacked = false,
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
  /** One of a set. The chosen row has its mark, unless `trailing` is set. */
  radio?: boolean;
  lines?: Lines;
  stacked?: boolean;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  const text = (
    <View style={stacked ? styles.stackText : styles.rowText}>
      <HumText
        type="body-large"
        color={danger ? colors.redlineText : colors.textPrimary}
        style={(strong || !!detail) && styles.strong}
        lines={lines}
      >
        {label}
      </HumText>
      {detail ? (
        <HumText type="body" color={colors.textSecondary} lines={lines}>
          {detail}
        </HumText>
      ) : null}
    </View>
  );
  return (
    <Press
      label={spokenLabel ?? (detail ? `${label}, ${detail}` : label)}
      role={radio ? "radio" : "button"}
      state={
        radio
          ? { checked: selected }
          : selected === undefined
            ? undefined
            : { selected }
      }
      onPress={onPress}
      style={[styles.row, { minHeight: touchTarget[platform].size + 8 }]}
    >
      {stacked ? (
        <View style={styles.stack}>
          {icon}
          {text}
        </View>
      ) : (
        <>
          {icon}
          {text}
        </>
      )}
      {trailing ?? (radio ? <ChosenMark chosen={!!selected} /> : null)}
      {chevron && platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

export function IconTile({ name }: { name: IconName }) {
  const { colors, platform, scheme } = useShell();
  if (platform === "android")
    return <Icon name={name} size={20} color={colors.focus} />;
  return (
    <View
      style={[
        styles.iconTile,
        codeTile(colors, scheme, false).style,
        { backgroundColor: colors.focusBg },
      ]}
    >
      <Icon name={name} size={20} color={colors.focus} />
    </View>
  );
}

/**
 * The mark on a row of choices: a blue tick on the chosen one on iPhone, a
 * radio or, where `many` can be chosen, a tick box on every row on Android.
 */
export function ChosenMark({
  chosen,
  many = false,
}: {
  chosen: boolean;
  many?: boolean;
}) {
  const { colors, platform } = useShell();
  if (platform === "ios")
    return chosen ? (
      <Icon name="check" size={iconSize.prominent} color={colors.link} />
    ) : null;
  const { mark } = peopleStyle.native;
  const color = chosen ? colors.link : colors.controlLine;
  return (
    <View
      style={[
        styles.mark,
        {
          borderColor: color,
          borderRadius: many ? mark.squareRadius : mark.roundRadius,
          backgroundColor: many && chosen ? color : undefined,
        },
      ]}
    >
      {!chosen ? null : many ? (
        <Icon
          name="check"
          size={iconSize.small}
          strokeWidth={mark.checkStroke}
          color={colors.surface}
        />
      ) : (
        <View style={[styles.radioDot, { backgroundColor: color }]} />
      )}
    </View>
  );
}

function Row({
  row,
  choosing,
  onSelectSite,
  onOpenScreen,
  onMessage,
  onSignOut,
}: {
  row: SheetRow;
  choosing: boolean;
  onSelectSite: (siteCode: string) => void;
  onOpenScreen: (id: ScreenId) => void;
  onMessage: (message: string) => void;
  onSignOut: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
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
  if (row.kind === "screen" && row.id === "asset-types") {
    return (
      <SheetButton
        label={row.label}
        spokenLabel={
          row.count === null ? row.label : `${row.label}, ${row.count}`
        }
        icon={<IconTile name={linkIcons[row.id]} />}
        trailing={
          row.count === null ? null : (
            <HumText type="body-large" color={colors.textSecondary}>
              {String(row.count)}
            </HumText>
          )
        }
        onPress={() => onOpenScreen(row.id)}
      />
    );
  }
  if (row.kind === "screen") {
    return (
      <SheetButton
        label={row.label}
        icon={<IconTile name={linkIcons[row.id]} />}
        onPress={() => onOpenScreen(row.id)}
      />
    );
  }
  if (row.kind === "link") {
    return (
      <SheetButton
        label={row.label}
        icon={<IconTile name={linkIcons[row.id]} />}
        onPress={() => onMessage(row.message)}
      />
    );
  }
  const tile = codeTile(colors, scheme, row.current);
  const android = platform === "android";
  return (
    <SheetButton
      label={row.site.name}
      spokenLabel={`${row.site.name}, ${row.site.code}, ${roleName(row.role)}`}
      detail={siteDetail(row, large)}
      selected={row.current}
      radio={android && choosing}
      chevron={false}
      lines={{ normal: 2, large: "wrap" }}
      stacked={large}
      icon={
        <View style={[styles.codeTile, tile.style]}>
          <HumText type="meta" mono color={tile.fg} style={styles.code}>
            {row.site.code}
          </HumText>
        </View>
      }
      trailing={!android && row.current ? <ChosenMark chosen /> : undefined}
      onPress={() => onSelectSite(row.site.code)}
    />
  );
}

/**
 * The #48 sheet's rows: the person, then the site, manage and account groups.
 * The sheet draws them, and so does `More` (#857), after its tab rows (`lead`).
 */
export function SheetRows({
  session,
  typesCount,
  lead,
  onSelectSite,
  onOpenScreen,
  onMessage,
  onSignOut,
}: {
  session: Session;
  typesCount: number | null;
  /** Sections drawn above the person's row. */
  lead?: ReactNode;
  onSelectSite: (siteCode: string) => void;
  onOpenScreen: (id: ScreenId) => void;
  onMessage: (message: string) => void;
  onSignOut: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const avatar = inverse(colors, scheme);
  const groups = sheetGroups(session, typesCount);
  const choosing = (groups.find((g) => g.id === "site")?.rows.length ?? 0) > 1;
  return (
    <View style={platform === "ios" ? styles.rows : undefined}>
      {lead}
      <SheetSection title={null} first={!lead}>
        <SheetButton
          label={session.person.name}
          detail={accountLine(session)}
          lines={{ normal: 2, large: "wrap" }}
          strong
          icon={
            <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
              <HumText type="title-section" color={avatar.fg} maxScale={1}>
                {session.person.initials}
              </HumText>
            </View>
          }
          onPress={() => onMessage(comingLater.account)}
        />
      </SheetSection>
      {groups.map((group) => (
        <SheetSection
          key={group.id}
          title={group.title}
          foot={group.foot}
          radioGroup={group.id === "site" && choosing}
        >
          {group.rows.map((row) => (
            <Row
              key={
                row.kind === "site"
                  ? row.site.code
                  : row.kind === "link" || row.kind === "screen"
                    ? row.id
                    : row.kind
              }
              row={row}
              choosing={choosing}
              onSelectSite={onSelectSite}
              onOpenScreen={onOpenScreen}
              onMessage={onMessage}
              onSignOut={onSignOut}
            />
          ))}
        </SheetSection>
      ))}
    </View>
  );
}

export function SiteSheet({
  visible,
  session,
  onClose,
  onSelectSite,
  onOpenScreen,
  typesCount,
  onMessage,
  onSignOut,
  footer,
}: {
  visible: boolean;
  session: Session;
  onClose: () => void;
  onSelectSite: (siteCode: string) => void;
  onOpenScreen: (id: ScreenId) => void;
  typesCount: number | null;
  onMessage: (message: string) => void;
  onSignOut: () => void;
  footer?: ReactNode;
}) {
  const shell = useShell();
  const { colors, platform, scheme } = shell;
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const site = currentSite(session);
  const ios = platform === "ios";

  const scrollY = useRef(0);
  const returnOffset = useRef({ x: 0, y: 0 });
  const close = () => {
    returnOffset.current = { x: 0, y: 0 };
    onClose();
  };

  const content = (
    <ScrollView
      contentOffset={returnOffset.current}
      onScroll={(event) => {
        scrollY.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      contentContainerStyle={[
        ios ? styles.content : styles.flatContent,
        { paddingBottom: bottomInset + spacing["2xl"] },
      ]}
    >
      <SheetRows
        session={session}
        typesCount={typesCount}
        onSelectSite={onSelectSite}
        onOpenScreen={(id) => {
          returnOffset.current = {
            x: 0,
            y: id === "locations" ? 0 : scrollY.current,
          };
          onOpenScreen(id);
        }}
        onMessage={onMessage}
        onSignOut={onSignOut}
      />
      {footer}
    </ScrollView>
  );

  if (ios) {
    return (
      <Modal
        visible={visible}
        animationType={shell.reduceMotion ? "none" : "slide"}
        presentationStyle="pageSheet"
        onRequestClose={close}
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
              // A bar title stays at native size on one line.
              lines={{ normal: 1, large: 1 }}
              maxScale={1}
              style={styles.iosTitle}
            >
              {site.name}
            </HumText>
            <Press
              label={sheet.done}
              onPress={close}
              style={[styles.iosBarSide, styles.done]}
            >
              <HumText
                type="body-large"
                color={colors.textPrimary}
                maxScale={1}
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
      animationType={shell.reduceMotion ? "none" : "fade"}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.fill}>
        <Pressable
          accessible={false}
          style={[StyleSheet.absoluteFill, { backgroundColor: shadows.scrim }]}
          onPress={close}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.androidSheet,
            {
              marginTop: topInset + spacing["3xl"],
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.surfaceElevated,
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
              lines={{ normal: 2, large: "wrap" }}
              style={styles.rowText}
            >
              {site.name}
            </HumText>
            <Press
              label={sheet.close}
              onPress={close}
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
  rows: { gap: spacing["2xl"] },
  flatContent: {},
  section: { gap: spacing.sm },
  flatSection: { paddingVertical: spacing.sm },
  flatFoot: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  flatTitle: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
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
  stack: { flex: 1, gap: spacing.sm, alignItems: "flex-start" },
  stackText: { alignSelf: "stretch" },
  mark: {
    width: peopleStyle.native.mark.size,
    height: peopleStyle.native.mark.size,
    borderWidth: peopleStyle.native.mark.stroke,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: {
    width: peopleStyle.native.mark.size / 2,
    height: peopleStyle.native.mark.size / 2,
    borderRadius: radius.pill,
  },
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
