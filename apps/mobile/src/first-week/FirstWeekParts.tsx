import { t } from "@hum/i18n/mobile";
import { type FirstWeekStep, spokenText } from "@hum/session";
import { phoneSizes, radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { FormSheet } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { shareLink } from "../people/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, Press, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import { Panel, PanelRow } from "../work-orders/blocks";
import { StepSuggestion, type Suggested } from "./FirstWeekSuggestion";
import type { FirstWeekRow } from "./model.ts";

export interface FirstWeekActions {
  onOpen: (step: FirstWeekStep) => void;
  onSkip: (step: FirstWeekStep, skipped: boolean) => void;
  onHide: (hidden: boolean) => void;
  onRetry: () => void;
}

/** Moves a screen reader to where the person left this list for a step's tab. */
export function useArriving(arriving: boolean) {
  const at = useRef<HostInstance>(null);
  useEffect(() => {
    const node = arriving ? findNodeHandle(at.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [arriving]);
  return at;
}

/** It says where a step stands and can't be pressed; the row says it aloud. */
function StepMark({ state, next }: Pick<FirstWeekRow, "state" | "next">) {
  const { colors, type, fontScale } = useShell();
  return (
    <View
      style={[
        styles.markLine,
        { height: type.rowTitle.lineHeight * fontScale },
      ]}
    >
      {state === "unknown" ? (
        <Icon name="alert" size={styles.mark.width} color={colors.amberText} />
      ) : (
        // A new view for each state: Android draws a ring square when it comes
        // back to a view that had no border or fill (#1756).
        <View
          key={state}
          style={[
            styles.mark,
            state === "done"
              ? { backgroundColor: colors.clearText }
              : state === "skipped"
                ? null
                : [
                    styles.ring,
                    { borderColor: next ? colors.focus : colors.controlLine },
                  ],
          ]}
        >
          {state === "done" ? (
            <Icon
              name="check"
              size={14}
              strokeWidth={2.5}
              color={colors.surface}
            />
          ) : state === "skipped" ? (
            <View
              style={[styles.dash, { backgroundColor: colors.textMuted }]}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

export function StepWords({ row }: { row: FirstWeekRow }) {
  const { colors, type } = useShell();
  return (
    <>
      <StepMark state={row.state} next={row.next} />
      <View style={styles.words}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {row.title}
        </HumText>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {row.fact}
        </HumText>
      </View>
    </>
  );
}

/** Importing is the one step a phone can't do, so it says where to. */
export function ImportRow({ server }: { server: string }) {
  const { colors, type } = useShell();
  const [open, setOpen] = useState(false);
  const label = t("mobile.firstWeek.import");
  const where = t("mobile.firstWeek.import.where");
  return (
    <>
      <PanelRow label={`${label}, ${where}`} onPress={() => setOpen(true)}>
        <View style={styles.words}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
          >
            {label}
          </HumText>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {where}
          </HumText>
        </View>
        <Icon name="chevron-right" size={16} color={colors.textMuted} />
      </PanelRow>
      {open ? (
        <ImportSheet server={server} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function ImportSheet({
  server,
  onClose,
}: {
  server: string;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const motion = useSheetMotion();
  const title = t("mobile.firstWeek.import.title");
  return (
    <FormSheet
      title={title}
      titleInBody
      bottom={motion}
      onClose={() => motion.leave(onClose)}
      footer={
        <ActionButton
          label={t("mobile.firstWeek.import.share")}
          onPress={() =>
            void shareLink(server, t("mobile.firstWeek.import.shareTitle"))
          }
        />
      }
    >
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      <HumText type="body-large" color={colors.textSecondary}>
        {t("mobile.firstWeek.import.body")}
      </HumText>
      <Panel kind="lead">
        <HumText type="body" mono selectable color={colors.textPrimary}>
          {server}
        </HumText>
      </Panel>
    </FormSheet>
  );
}

/** One of the six on the page of all of them. The row opens its screen. */
export function StepRow({
  row,
  server,
  arriving,
  suggested,
  onOpen,
  onSkip,
  onRetry,
}: {
  row: FirstWeekRow;
  server: string;
  arriving: boolean;
  suggested: Suggested;
} & Omit<FirstWeekActions, "onHide">) {
  const { colors, fontScale, platform } = useShell();
  const opacity = useDisclosure(row.next);
  const at = useArriving(arriving);
  const large = fontScale >= largeTextScale;
  const skipped = row.state === "skipped";
  return (
    <View style={row.next ? { backgroundColor: colors.focusBg } : null}>
      <Press
        ref={at}
        label={row.spoken}
        onPress={() => onOpen(row.step)}
        pressedStyle={{ backgroundColor: colors.surfaceElevated }}
        style={styles.row}
      >
        <StepWords row={row} />
        <View style={styles.chevron}>
          <Icon name="chevron-right" size={16} color={colors.textMuted} />
        </View>
      </Press>
      {row.next ? (
        <StepSuggestion suggested={suggested} style={styles.suggestion} />
      ) : null}
      {row.next || skipped || row.state === "unknown" ? (
        <View style={[styles.actions, large && styles.stacked]}>
          {row.next ? (
            <Animated.View
              key="do"
              style={[!large && styles.fill, { opacity }]}
            >
              <ActionButton
                label={row.button}
                size="list"
                onPress={() => onOpen(row.step)}
              />
            </Animated.View>
          ) : null}
          {row.state === "unknown" ? (
            <TextButton
              key="retry"
              label={t("mobile.firstWeek.tryAgain")}
              align="row"
              onPress={onRetry}
            />
          ) : (
            // One button through a skip, so a screen reader stays on it.
            <View key="choice" style={{ minWidth: touchTarget[platform].size }}>
              <TextButton
                label={
                  skipped
                    ? t("mobile.firstWeek.putBack")
                    : t("mobile.firstWeek.skip")
                }
                accessibilityLabel={spokenText(
                  skipped
                    ? t("mobile.firstWeek.putBack.spoken", { step: row.title })
                    : t("mobile.firstWeek.skip.spoken", { step: row.title }),
                )}
                align="row"
                onPress={() => onSkip(row.step, !skipped)}
              />
            </View>
          )}
        </View>
      ) : null}
      {row.next && row.step === "data" ? <ImportRow server={server} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  markLine: { justifyContent: "center" },
  mark: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: { borderWidth: 2 },
  dash: { width: 12, height: 2, borderRadius: 1 },
  words: { flex: 1, gap: 2 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    minHeight: 56,
    padding: phoneSizes.panel.padding,
  },
  chevron: { alignSelf: "center" },
  suggestion: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: spacing.md,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    // Under the words, past the 20 mark and its gap.
    paddingLeft: phoneSizes.panel.padding + 20 + spacing.md,
    paddingRight: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.panel.padding,
  },
  stacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.sm,
    paddingLeft: phoneSizes.panel.padding,
  },
  fill: { flex: 1 },
});
