import { t } from "@hum/i18n/mobile";
import { AI_FEATURES, type FirstWeekStep } from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { ActionButton } from "../shell/action-button";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { MoreControl } from "../sites/ui";
import { Notice, Panel } from "../work-orders/blocks";
import { type FirstWeekActions, StepRow } from "./FirstWeekParts";
import type { Suggested } from "./FirstWeekSuggestion";
import { WaitingSteps } from "./FirstWeekWaiting";
import type { FirstWeekRow, FirstWeekView, Waiting } from "./model.ts";

const noRows: FirstWeekRow[] = [];

/** Ask Hum, opened from the list. */
export interface AskFromList {
  /** Its sheet is open. */
  asking: boolean;
  /** A minimized conversation, for under the bar. */
  strip: ReactNode;
  onAsk: () => void;
}

/** All six steps, over Home or More so Back returns there (#1517). */
export function FirstWeekPage({
  view,
  waiting,
  retrying,
  arriving,
  hidden,
  left,
  server,
  siteName,
  backLabel,
  covered,
  suggested,
  ask,
  onClose,
  onOpen,
  onSkip,
  onHide,
  onRetry,
}: {
  /** Null until this phone has the list, and `waiting` says why. */
  view: FirstWeekView | null;
  waiting: Waiting | null;
  retrying: boolean;
  /** The step whose tab the person comes back from. */
  arriving: FirstWeekStep | null;
  hidden: boolean;
  /** Seen finished, so it has left Today for good. */
  left: boolean;
  server: string;
  siteName: string;
  backLabel: string;
  covered: boolean;
  suggested: Suggested;
  /** Null where Ask Hum is off, or the person can't ask. */
  ask: AskFromList | null;
  onClose: () => void;
} & FirstWeekActions) {
  const { colors, fontScale, platform } = useShell();
  const large = fontScale >= largeTextScale;
  const pad = usePad();
  const askAt = useAskReturn(ask?.asking ?? false, covered);
  const [choosing, setChoosing] = useState(false);
  const { rows = noRows, count = null, notice = null, end = null } = view ?? {};
  useStepNews(rows, count, covered);
  const change = hidden
    ? t("mobile.firstWeek.show")
    : t("mobile.firstWeek.hide");
  return (
    <Layer covered={covered}>
      <PushedPage
        title={t("mobile.firstWeek.title")}
        detail={siteName}
        back={{ label: backLabel, onPress: onClose }}
        trailing={
          left || !view ? undefined : (
            <MoreControl
              label={t("mobile.firstWeek.actions")}
              onPress={() => setChoosing(true)}
            />
          )
        }
        underBar={ask?.strip}
      >
        <View style={[styles.stack, pad]}>
          {view && (count || ask) ? (
            <View style={[styles.head, large && styles.stacked]}>
              <View style={large ? null : styles.fill}>
                {count ? (
                  <HumText
                    type="body-large"
                    tabular
                    color={colors.textSecondary}
                  >
                    {count}
                  </HumText>
                ) : null}
              </View>
              {ask ? (
                <ActionButton
                  ref={askAt}
                  label={AI_FEATURES.ask_hum.label}
                  tone="secondary"
                  size="list"
                  style={{ minHeight: touchTarget[platform].size }}
                  onPress={ask.onAsk}
                />
              ) : null}
            </View>
          ) : null}
          {notice ? (
            <Notice
              icon={notice.kind === "offline" ? "no-connection" : "alert"}
              color={colors.textPrimary}
              iconColor={colors.amberText}
              title={notice.title}
              body={notice.body}
              action={
                notice.retry ? (
                  <TextButton
                    label={t("mobile.firstWeek.tryAgain")}
                    align="start"
                    onPress={onRetry}
                  />
                ) : undefined
              }
            />
          ) : null}
          {end === "finished" && !left ? (
            <HumText type="body-large" color={colors.textPrimary}>
              {t("mobile.firstWeek.finished")}
            </HumText>
          ) : null}
          {end === "only-skipped" ? (
            <>
              <HumText type="body-large" color={colors.textPrimary}>
                {t("mobile.firstWeek.onlySkipped")}
              </HumText>
              {hidden ? null : (
                <ActionButton
                  label={t("mobile.firstWeek.hide")}
                  tone="secondary"
                  size="list"
                  onPress={() => onHide(true)}
                />
              )}
            </>
          ) : null}
          {view ? (
            <Panel>
              {rows.map((row) => (
                <StepRow
                  key={row.step}
                  row={row}
                  server={server}
                  arriving={arriving === row.step}
                  suggested={suggested}
                  onOpen={onOpen}
                  onSkip={onSkip}
                  onRetry={onRetry}
                />
              ))}
            </Panel>
          ) : waiting ? (
            <WaitingSteps
              waiting={waiting}
              retrying={retrying}
              onRetry={onRetry}
            />
          ) : null}
        </View>
      </PushedPage>
      {choosing ? (
        <OptionSheet
          title={t("mobile.firstWeek.title")}
          options={[{ id: "visibility", label: change }]}
          onPick={() => {
            setChoosing(false);
            onHide(!hidden);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </Layer>
  );
}

/** Moves a screen reader back to `Ask Hum` once its sheet has closed. */
function useAskReturn(asking: boolean, covered: boolean) {
  const at = useRef<HostInstance>(null);
  const was = useRef(asking);
  useEffect(() => {
    const closed = was.current && !asking;
    was.current = asking;
    const node = closed && !covered ? findNodeHandle(at.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [asking, covered]);
  return at;
}

/** Says once what changed on the page: a step skipped, put back or done. */
function useStepNews(
  rows: FirstWeekRow[],
  count: string | null,
  covered: boolean,
) {
  const was = useRef(rows);
  useEffect(() => {
    const before = was.current;
    was.current = rows;
    if (covered || count === null) return;
    for (const [at, row] of rows.entries()) {
      const old = before[at]?.state;
      if (!old || old === row.state || old === "unknown") continue;
      const said = { step: row.title, progress: count };
      const news =
        row.state === "done"
          ? t("mobile.firstWeek.said.done", said)
          : row.state === "skipped"
            ? t("mobile.firstWeek.said.skipped", said)
            : old === "skipped" && row.state === "to_do"
              ? t("mobile.firstWeek.said.putBack", said)
              : null;
      if (news) AccessibilityInfo.announceForAccessibility(news);
    }
  }, [rows, count, covered]);
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  fill: { flex: 1 },
});
