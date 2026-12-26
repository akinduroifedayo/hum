import { spokenText } from "@hum/session";
import { phoneSizes, radius, shadows, spacing } from "@hum/tokens";
import { Fragment } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { locations } from "./copy.ts";
import { LocationRow } from "./LocationRow";
import type { ActionId, Row, RowAction } from "./view.ts";

const icons: Record<ActionId, IconName> = {
  add: "pin-plus",
  asset: "assets",
  rename: "pencil",
  move: "folder-move",
};

const ROW_HEIGHT = 60;
const ITEM_HEIGHT = 46;

/**
 * A location's actions. iOS: a context menu under the lifted row (where it
 * sat, or centred when that is unknown). Android: a modal bottom sheet.
 */
export function RowMenu({
  row,
  top,
  actions,
  onPick,
  onClose,
}: {
  row: Row;
  top: number | null;
  actions: readonly RowAction[];
  onPick: (action: ActionId) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, reduceMotion, type } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const { height } = useWindowDimensions();
  const dark = scheme === "dark";
  const pick = (id: ActionId) => () => onPick(id);

  if (platform === "ios") {
    const menuHeight = actions.length * ITEM_HEIGHT + spacing.sm;
    const room = height - bottomInset - spacing.lg;
    const centred = (height - ROW_HEIGHT - menuHeight) / 2;
    const rowTop = Math.max(
      topInset + spacing.lg,
      Math.min(top ?? centred, room - ROW_HEIGHT - spacing.sm - menuHeight),
    );
    return (
      <Modal
        visible
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={onClose}
      >
        <Pressable
          accessibilityLabel={spokenText(locations.back)}
          onPress={onClose}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.canvas, opacity: 0.88 },
          ]}
        />
        <View
          accessibilityViewIsModal
          style={[styles.iosStack, { top: rowTop }]}
        >
          <View
            style={[
              styles.iosCard,
              {
                backgroundColor: colors.surface,
                borderColor: dark ? colors.hairlineStrong : "transparent",
                boxShadow: dark ? undefined : shadows.light.float,
              },
            ]}
          >
            <LocationRow row={row} />
          </View>
          <View
            style={[
              styles.iosMenu,
              {
                backgroundColor: dark ? colors.surfaceElevated : colors.surface,
                borderColor: dark ? colors.hairlineStrong : "transparent",
                boxShadow: dark ? undefined : shadows.light.float,
              },
            ]}
          >
            {actions.map((action, i) => (
              <Fragment key={action.id}>
                {i > 0 ? (
                  <View
                    style={[
                      // The add group sits apart from rename and move.
                      i === 1 ? styles.groupGap : styles.itemLine,
                      {
                        backgroundColor:
                          i === 1 ? colors.canvas : colors.hairline,
                      },
                    ]}
                  />
                ) : null}
                <Press
                  label={action.label}
                  role="menuitem"
                  onPress={pick(action.id)}
                  pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
                  style={[styles.iosItem, { minHeight: ITEM_HEIGHT }]}
                >
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {action.label}
                  </HumText>
                  <Icon
                    name={icons[action.id]}
                    size={20}
                    color={colors.textPrimary}
                  />
                </Press>
              </Fragment>
            ))}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        accessible={false}
        onPress={onClose}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: shadows[scheme].scrim },
        ]}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            paddingBottom: bottomInset + spacing.sm,
            backgroundColor: dark ? colors.surface : colors.surfaceElevated,
          },
        ]}
      >
        <View
          style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
        />
        <View style={styles.sheetHead}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {row.name}
          </HumText>
          <HumText
            type="body"
            text={type.rowMeta}
            mono={row.code !== null}
            color={colors.textSecondary}
          >
            {row.code ?? locations.codeLater}
          </HumText>
        </View>
        <View style={[styles.itemLine, { backgroundColor: colors.hairline }]} />
        {actions.map((action) => (
          <Press
            key={action.id}
            label={action.label}
            role="menuitem"
            onPress={pick(action.id)}
            pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
            style={[
              styles.androidItem,
              { minHeight: touchTarget.android.size + 8 },
            ]}
          >
            <Icon
              name={icons[action.id]}
              size={24}
              color={colors.textSecondary}
            />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {action.label}
            </HumText>
          </Press>
        ))}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  iosStack: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    gap: spacing.sm,
  },
  iosCard: {
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  iosMenu: {
    width: "78%",
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  iosItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  groupGap: { height: spacing.sm },
  itemLine: { height: 1 },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: spacing.sm,
  },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  sheetHead: {
    gap: 2,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  androidItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
});
