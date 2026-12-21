import { radius, spacing } from "@hum/tokens";
import { Fragment, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, useBackground } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar, SheetHeader } from "../sites/ui";
import { movePicker, refusalText } from "./copy.ts";
import type { EditResult } from "./store.ts";
import {
  type MoveRow,
  moveLevel,
  moveStart,
  newPath,
  placesTo,
  SEPARATOR,
  type Tree,
} from "./view.ts";

/**
 * Move a location (52-18): browse level by level, pick where it goes, see
 * the new path, then `Move here`. The location itself is disabled, so
 * nothing inside it can be reached.
 */
export function MovePicker({
  tree,
  site,
  moving,
  onMove,
  onMessage,
  onCancel,
  onComplete,
}: {
  tree: Tree;
  site: string;
  moving: string;
  onMove: (parentId: string | null) => EditResult;
  onMessage: (text: string) => void;
  onCancel: () => void;
  onComplete: () => void;
}) {
  const { colors, platform, scheme, reduceMotion } = useShell();
  const background = useBackground();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const now = moveStart(tree, moving);
  const [browse, setBrowse] = useState<string | null>(now);
  const [picked, setPicked] = useState<{ target: string | null } | null>(null);
  const name = tree.get(moving)?.name ?? "";
  const level = moveLevel(tree, site, moving, browse);
  const nowIn = (now === null ? [site] : placesTo(tree, site, now)).join(
    SEPARATOR,
  );
  const changes = picked !== null && picked.target !== now;
  const path = picked ? newPath(tree, site, moving, picked.target) : null;

  const back = () => {
    if (level.up !== undefined) setBrowse(level.up);
    else onCancel();
  };

  const move = () => {
    if (!picked) return;
    const answer = onMove(picked.target);
    if (answer.ok) {
      const into =
        picked.target === null ? site : (tree.get(picked.target)?.name ?? site);
      onMessage(movePicker.moved(name, into));
    } else
      onMessage(refusalText({ reason: "invalid", detail: answer.problem }));
    onComplete();
  };

  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      statusBarTranslucent
      onRequestClose={ios ? onCancel : back}
    >
      <View
        accessibilityViewIsModal
        style={[styles.fill, { backgroundColor: background }]}
      >
        {/* A pinned primary (Phone sheet headers, L565, #502): title
            leading and Cancel trailing on iPhone; × on Android. */}
        {ios ? (
          <SheetHeader
            title={movePicker.title(name)}
            cancel={movePicker.cancel}
            style={[styles.sheetHead, { paddingTop: topInset }]}
            onClose={onCancel}
          />
        ) : (
          <ScreenBar
            kind="sheet"
            title={movePicker.title(name)}
            dismiss={{
              cancel: movePicker.cancel,
              close: movePicker.close,
              onPress: onCancel,
            }}
          />
        )}
        <View style={styles.nowIn}>
          <HumText type="meta" color={colors.textSecondary}>
            {movePicker.nowIn}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {nowIn}
          </HumText>
        </View>
        <View
          style={[
            styles.crumbs,
            {
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          {level.up !== undefined ? (
            <Press
              label={movePicker.up}
              onPress={back}
              style={[styles.square, { width: 40, height: 40 }]}
            >
              <Icon name="arrow-left" size={22} color={colors.textPrimary} />
            </Press>
          ) : null}
          <HumText type="body" color={colors.textSecondary} style={styles.fill}>
            {level.crumbs.slice(0, -1).map((c) => `${c}${SEPARATOR}`)}
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.strong}
            >
              {level.crumbs.at(-1)}
            </HumText>
          </HumText>
        </View>
        <PinnedBarScope
          bar={
            <PinnedActionBar background={background} style={styles.footer}>
              {path ? (
                <View accessible style={styles.preview}>
                  <HumText type="meta" color={colors.textSecondary}>
                    {movePicker.newPath}
                  </HumText>
                  <HumText type="body" color={colors.textPrimary}>
                    {path.slice(0, -1).map((p) => `${p}${SEPARATOR}`)}
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={styles.strong}
                    >
                      {path.at(-1)}
                    </HumText>
                  </HumText>
                </View>
              ) : (
                <HumText type="body" color={colors.textSecondary}>
                  {movePicker.choose(name)}
                </HumText>
              )}
              <HumText type="meta" color={colors.textSecondary}>
                {movePicker.history(name)}
              </HumText>
              <PrimaryButton
                label={movePicker.moveHere}
                disabled={!changes}
                onPress={move}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              style={styles.fill}
              contentContainerStyle={
                clearance === null ? null : { paddingBottom: clearance }
              }
            >
              <View accessibilityRole="radiogroup">
                {level.rows.map((row, i) => (
                  <Fragment key={row.target ?? "top"}>
                    {i > 0 ? (
                      <View
                        style={[
                          styles.line,
                          { backgroundColor: colors.hairline },
                        ]}
                      />
                    ) : null}
                    <Choice
                      row={row}
                      selected={picked !== null && picked.target === row.target}
                      onPick={() => setPicked({ target: row.target })}
                      onOpen={() => row.target && setBrowse(row.target)}
                    />
                  </Fragment>
                ))}
              </View>
            </ScrollView>
          )}
        </PinnedBarScope>
      </View>
    </Modal>
  );
}

function Choice({
  row,
  selected,
  onPick,
  onOpen,
}: {
  row: MoveRow;
  selected: boolean;
  onPick: () => void;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const target = touchTarget[platform].size;
  const tone = row.disabled ? colors.textMuted : colors.textPrimary;
  const note = row.disabled
    ? movePicker.insideItself
    : row.target === null
      ? movePicker.topLevel
      : null;
  return (
    <View
      style={[
        styles.choice,
        selected ? { backgroundColor: colors.surfaceElevated } : null,
      ]}
    >
      <Press
        label={[row.name, note, row.here ? movePicker.nowHere : null]
          .filter(Boolean)
          .join(", ")}
        role="radio"
        state={{ checked: selected, disabled: row.disabled }}
        onPress={row.disabled ? undefined : onPick}
        style={[styles.pick, { minHeight: 56 }]}
      >
        <View
          style={[
            styles.radio,
            {
              borderColor: selected
                ? colors.textPrimary
                : row.disabled
                  ? colors.hairlineStrong
                  : colors.textSecondary,
            },
          ]}
        >
          {selected ? (
            <View
              style={[styles.dot, { backgroundColor: colors.textPrimary }]}
            />
          ) : null}
        </View>
        {row.target === null ? (
          <Icon name="building" size={20} color={colors.textSecondary} />
        ) : null}
        <View style={styles.fill}>
          <View style={styles.nameLine}>
            <HumText type="body-large" color={tone} style={styles.shrink}>
              {row.name}
            </HumText>
            {row.here ? (
              <View
                style={[
                  styles.tag,
                  {
                    borderColor: colors.hairlineStrong,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <HumText type="meta" color={colors.textSecondary}>
                  {movePicker.nowHere}
                </HumText>
              </View>
            ) : null}
          </View>
          {note ? (
            <HumText type="meta" color={colors.textSecondary}>
              {note}
            </HumText>
          ) : null}
        </View>
        {row.inside === null ? null : (
          <HumText
            type="meta"
            mono
            color={row.disabled ? colors.textMuted : colors.textSecondary}
          >
            {row.inside}
          </HumText>
        )}
      </Press>
      <View style={{ width: target }}>
        {row.opens ? (
          <Press
            label={movePicker.open(row.name)}
            onPress={onOpen}
            style={[styles.square, { width: target, height: target }]}
          >
            <Icon
              name="corner-down-right"
              size={20}
              color={colors.textSecondary}
            />
          </Press>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetHead: { paddingHorizontal: spacing.lg },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  square: { alignItems: "center", justifyContent: "center" },
  nowIn: {
    gap: 2,
    paddingHorizontal: screenMargin + spacing.unit,
    paddingBottom: spacing.md,
  },
  crumbs: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: screenMargin,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  line: { height: StyleSheet.hairlineWidth },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: spacing.unit,
  },
  pick: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingLeft: screenMargin + spacing.unit,
    paddingVertical: spacing.sm,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  nameLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    rowGap: 2,
  },
  tag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footer: { paddingHorizontal: spacing.unit },
  preview: { gap: 2 },
});
