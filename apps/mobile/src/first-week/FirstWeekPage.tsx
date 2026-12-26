import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { ActionButton } from "../shell/action-button";
import { HumText, useShell } from "../shell/ui";
import { MoreControl } from "../sites/ui";
import { Notice, Panel } from "../work-orders/blocks";
import { type FirstWeekActions, StepRow } from "./FirstWeekParts";
import type { FirstWeekView } from "./model.ts";

/** All six steps, over Home or More so Back returns there (#1517). */
export function FirstWeekPage({
  view,
  hidden,
  left,
  server,
  siteName,
  backLabel,
  covered,
  onClose,
  onOpen,
  onSkip,
  onHide,
  onRetry,
}: {
  view: FirstWeekView;
  hidden: boolean;
  /** Seen finished, so it has left Today for good. */
  left: boolean;
  server: string;
  siteName: string;
  backLabel: string;
  covered: boolean;
  onClose: () => void;
} & FirstWeekActions) {
  const { colors } = useShell();
  const pad = usePad();
  const [choosing, setChoosing] = useState(false);
  const { rows, count, notice, end } = view;
  useStepNews(view, covered);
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
          left ? undefined : (
            <MoreControl
              label={t("mobile.firstWeek.actions")}
              onPress={() => setChoosing(true)}
            />
          )
        }
      >
        <View style={[styles.stack, pad]}>
          {count ? (
            <HumText type="body-large" tabular color={colors.textSecondary}>
              {count}
            </HumText>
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
          <Panel>
            {rows.map((row) => (
              <StepRow
                key={row.step}
                row={row}
                server={server}
                onOpen={onOpen}
                onSkip={onSkip}
                onRetry={onRetry}
              />
            ))}
          </Panel>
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

/** Says once what changed on the page: a step skipped, put back or done. */
function useStepNews({ rows, count }: FirstWeekView, covered: boolean) {
  const was = useRef(rows);
  useEffect(() => {
    const before = was.current;
    was.current = rows;
    if (covered || count === null) return;
    for (const [at, row] of rows.entries()) {
      const old = before[at]?.state;
      if (old === row.state || old === "unknown") continue;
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
});
