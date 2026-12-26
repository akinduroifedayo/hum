import { iconSize, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { PickRow } from "../asset-types/ui";
import { PrimaryButton, useBackground } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { BarIcon, ScreenBar, SheetHeader } from "../sites/ui";
import { Panel } from "../work-orders/blocks";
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
  const { colors, platform, reduceMotion, type } = useShell();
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
      animationType={reduceMotion ? "fade" : "slide"}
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
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {movePicker.nowIn}
          </HumText>
          <HumText type="body" text={type.fact} color={colors.textPrimary}>
            {nowIn}
          </HumText>
        </View>
        <View style={styles.crumbs}>
          {level.up !== undefined ? (
            <BarIcon icon="arrow-left" label={movePicker.up} onPress={back} />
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
            <PinnedActionBar style={styles.footer}>
              {path ? (
                <View accessible style={styles.preview}>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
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
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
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
              <View accessibilityRole="radiogroup" style={styles.rows}>
                <Panel>
                  {level.rows.map((row) => (
                    <Choice
                      key={row.target ?? "top"}
                      row={row}
                      selected={picked !== null && picked.target === row.target}
                      onPick={() => setPicked({ target: row.target })}
                      onOpen={() => row.target && setBrowse(row.target)}
                    />
                  ))}
                </Panel>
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
  const note = row.disabled
    ? movePicker.insideItself
    : row.target === null
      ? movePicker.topLevel
      : undefined;
  return (
    <View style={styles.choice}>
      <View style={styles.fill}>
        <PickRow
          label={[row.name, note, row.here ? movePicker.nowHere : null]
            .filter(Boolean)
            .join(", ")}
          title={row.name}
          tag={row.here ? movePicker.nowHere : undefined}
          detail={note}
          figure={row.inside === null ? undefined : String(row.inside)}
          leading={
            row.target === null ? (
              <Icon
                name="building"
                size={iconSize.standard}
                color={colors.textSecondary}
              />
            ) : undefined
          }
          chosen={selected}
          disabled={row.disabled}
          onPress={onPick}
        />
      </View>
      {/* Its width is kept, so the counts line up. */}
      <View style={{ width: touchTarget[platform].size }}>
        {row.opens ? (
          <BarIcon
            icon="corner-down-right"
            label={movePicker.open(row.name)}
            onPress={onOpen}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheetHead: { paddingHorizontal: spacing.lg },
  strong: { fontWeight: "600" },
  nowIn: {
    gap: 2,
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
  },
  crumbs: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touchTarget.android.size,
    paddingHorizontal: screenMargin,
  },
  rows: { paddingHorizontal: screenMargin, paddingBottom: spacing.lg },
  choice: { flexDirection: "row", alignItems: "center" },
  footer: { paddingHorizontal: spacing.unit },
  preview: { gap: 2 },
});
