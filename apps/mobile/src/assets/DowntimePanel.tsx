import { t } from "@hum/i18n/mobile";
import {
  type AssetDowntime,
  type DowntimeCommand,
  downtimeTimesOf,
  moveReasonProblem,
  type NewAssetDowntime,
  siteClock,
  siteDateTimeInput,
  siteInstantOf,
  siteStepTime,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useRef, useState } from "react";
import { type ScrollViewInstance, StyleSheet } from "react-native";
import { FormHint, FormSheet, SecondaryAction } from "../asset-types/ui";
import { Field, FieldGroup, Note, TextButton } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { PanelRow, StatusLine } from "../work-orders/blocks";
import { StepNote } from "../work-orders/step-blocks";

export interface DowntimeActions {
  record: (input: NewAssetDowntime) => void;
  change: (id: string, command: DowntimeCommand) => void;
}

/** The machine isn't running: the icon and word in the late colour. */
export function StoppedSignal() {
  return (
    <StatusLine
      size="row"
      icon="alert"
      label={t("mobile.assets.AssetDetails.AssetRow.label")}
      color={useShell().colors.redlineText}
    />
  );
}

type Mode = "stop" | "restart" | "correct";

/** What a `Section` holds: the stop, the way to its work order, its actions. */
export function AssetDowntimePanel({
  asset,
  interval,
  timeZone,
  orderId,
  mayRecord,
  mayCorrect,
  actions,
  onOpenOrder,
}: {
  asset: { id: string; name: string };
  interval?: AssetDowntime | null;
  timeZone: string;
  orderId?: string;
  mayRecord: boolean;
  mayCorrect: boolean;
  actions: DowntimeActions;
  onOpenOrder?: (id: string) => void;
}) {
  const { colors, type } = useShell();
  const [mode, setMode] = useState<Mode | null>(null);
  const stopped = interval?.restarted_at === null;
  const mayRestart = mayRecord && interval?.work_order_id === orderId;
  if (!interval && !mayRecord) return null;
  const times = (notYet: string) =>
    interval &&
    t("mobile.assets.DowntimePanel.AssetDowntimePanel", {
      siteStepTime: siteStepTime(interval.stopped_at, timeZone),
      value: interval.restarted_at
        ? siteStepTime(interval.restarted_at, timeZone)
        : notYet,
    });
  return (
    <PanelRow style={styles.panel}>
      {stopped ? <StoppedSignal /> : null}
      {interval ? (
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={colors.textPrimary}
          accessibilityLabel={spokenText(
            times(t("mobile.assets.DowntimePanel.AssetDowntimePanel.notYet")) ??
              "",
          )}
        >
          {times("–")}
        </HumText>
      ) : null}
      {stopped && !mayRestart && onOpenOrder ? (
        <TextButton
          label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label")}
          align="start"
          onPress={() => onOpenOrder(interval.work_order_id)}
        />
      ) : null}
      {(stopped ? mayRestart : mayRecord && !!orderId) ? (
        <SecondaryAction
          label={
            stopped
              ? t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.2")
              : t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.3")
          }
          onPress={() => setMode(stopped ? "restart" : "stop")}
        />
      ) : null}
      {mayCorrect && interval && interval.version > 0 ? (
        <SecondaryAction
          label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.4")}
          onPress={() => setMode("correct")}
        />
      ) : null}
      {mode ? (
        <DowntimeForm
          mode={mode}
          asset={asset}
          interval={interval ?? null}
          orderId={orderId}
          timeZone={timeZone}
          actions={actions}
          onClose={() => setMode(null)}
        />
      ) : null}
    </PanelRow>
  );
}

function DowntimeForm({
  mode,
  asset,
  interval,
  orderId,
  timeZone,
  actions,
  onClose,
}: {
  mode: Mode;
  asset: { id: string; name: string };
  interval: AssetDowntime | null;
  orderId?: string;
  timeZone: string;
  actions: DowntimeActions;
  onClose: () => void;
}) {
  const { colors, reduceMotion } = useShell();
  const [originalStop] = useState(() =>
    mode === "stop"
      ? new Date().toISOString()
      : (interval?.stopped_at ?? new Date().toISOString()),
  );
  const [stop, setStop] = useState(() => localInput(originalStop, timeZone));
  const [restart, setRestart] = useState(() =>
    mode === "correct" && interval?.restarted_at
      ? localInput(interval.restarted_at, timeZone)
      : "",
  );
  const [restartNow, setRestartNow] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const { changed } = useSentDraft({ stop, restart, reason });
  const leaveForm = useLeaveForm(
    changed,
    mode === "correct" ? asset.name : null,
  );
  const close = () => leaveForm(onClose);
  const [problem, setProblem] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // It is said at the top, and `Save` may be pressed from the last field.
  const refuse = (why: string) => {
    setProblem(why);
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };
  const save = () => {
    const stoppedAt =
      stop === localInput(originalStop, timeZone)
        ? originalStop
        : siteInstantOf(stop.trim().replace(" ", "T"), timeZone);
    const restartedAt =
      restartNow ??
      (restart
        ? siteInstantOf(restart.trim().replace(" ", "T"), timeZone)
        : null);
    const times =
      stoppedAt &&
      downtimeTimesOf({ stopped_at: stoppedAt, restarted_at: restartedAt });
    if (!times || (!restartedAt && (restart || mode === "restart"))) {
      refuse(t("mobile.assets.DowntimePanel.DowntimeForm.save"));
      return;
    }
    if (mode === "correct" && moveReasonProblem(reason)) {
      refuse(t("mobile.assets.DowntimePanel.DowntimeForm.save.2"));
      return;
    }
    if (mode === "stop" && orderId)
      actions.record({ asset_id: asset.id, work_order_id: orderId, ...times });
    if (mode === "restart" && interval && restartedAt)
      actions.change(interval.id, {
        kind: "downtime_restart",
        restarted_at: restartedAt,
      });
    if (mode === "correct" && interval)
      actions.change(interval.id, {
        kind: "downtime_correct",
        from_version: interval.version,
        ...times,
        reason,
      });
    onClose();
  };
  const time = t("mobile.assets.DowntimePanel.DowntimeForm.field.placeholder");
  return (
    <FormSheet
      title={t("mobile.assets.DowntimePanel.DowntimeForm.title", {
        name: asset.name,
      })}
      confirm={{
        label: t("mobile.assets.DowntimePanel.DowntimeForm.label.2"),
        disabled: false,
        busy: false,
        onPress: save,
      }}
      onClose={close}
      scroll={scroll}
    >
      {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
      <FormHint>
        {t("mobile.assets.DowntimePanel.DowntimeForm", { timeZone })}
      </FormHint>
      <FieldGroup>
        <Field
          label={t("mobile.assets.DowntimePanel.DowntimeForm.2")}
          value={stop}
          // A restart keeps the stop as it was recorded.
          editable={mode !== "restart"}
          onChangeText={mode === "restart" ? undefined : setStop}
          placeholder={time}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Field
          label={t("mobile.assets.DowntimePanel.DowntimeForm.3")}
          value={restart}
          onChangeText={(value) => {
            setRestart(value);
            setRestartNow(null);
          }}
          placeholder={time}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {!restart ? (
          <StepNote icon="alert" color={colors.redlineText} polite={false}>
            {t("mobile.assets.DowntimePanel.DowntimeForm.4", {
              name: asset.name,
            })}
          </StepNote>
        ) : null}
        {mode !== "correct" || interval?.work_order_id === orderId ? (
          <TextButton
            label={t("mobile.assets.DowntimePanel.DowntimeForm.label", {
              siteClock: siteClock(new Date(), timeZone),
            })}
            align="start"
            onPress={() => {
              const now = new Date().toISOString();
              setRestart(localInput(now, timeZone));
              setRestartNow(now);
            }}
          />
        ) : null}
        {mode === "correct" ? (
          <Field
            label={t("mobile.assets.DowntimePanel.DowntimeForm.5")}
            value={reason}
            onChangeText={setReason}
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : null}
      </FieldGroup>
    </FormSheet>
  );
}

function localInput(at: string, timeZone: string) {
  return siteDateTimeInput(at, timeZone).replace("T", " ");
}

const styles = StyleSheet.create({
  panel: { flexDirection: "column", alignItems: "stretch", gap: spacing.sm },
});
