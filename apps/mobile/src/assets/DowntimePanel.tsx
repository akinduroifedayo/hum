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
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBottomInset, useTopInset } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import { BarButton, ScreenBar } from "../sites/ui";
import { StatusLine } from "../work-orders/blocks";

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
  const { colors } = useShell();
  const [mode, setMode] = useState<Mode | null>(null);
  const stopped = interval?.restarted_at === null;
  const mayRestart = mayRecord && interval?.work_order_id === orderId;
  if (!interval && !mayRecord) return null;
  return (
    <View>
      {stopped ? <StoppedSignal /> : null}
      {interval ? (
        <HumText
          type="body"
          color={stopped ? colors.textPrimary : colors.textSecondary}
          mono
          style={{ fontVariant: ["tabular-nums"], paddingVertical: 6 }}
          accessibilityLabel={spokenText(
            t("mobile.assets.DowntimePanel.AssetDowntimePanel", {
              siteStepTime: siteStepTime(interval.stopped_at, timeZone),
              value: interval.restarted_at
                ? siteStepTime(interval.restarted_at, timeZone)
                : t("mobile.assets.DowntimePanel.AssetDowntimePanel.notYet"),
            }),
          )}
        >
          {t("mobile.assets.DowntimePanel.AssetDowntimePanel", {
            siteStepTime: siteStepTime(interval.stopped_at, timeZone),
            value: interval.restarted_at
              ? siteStepTime(interval.restarted_at, timeZone)
              : "–",
          })}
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
        <TextButton
          label={
            stopped
              ? t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.2")
              : t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.3")
          }
          align="start"
          onPress={() => setMode(stopped ? "restart" : "stop")}
        />
      ) : null}
      {mayCorrect && interval && interval.version > 0 ? (
        <TextButton
          label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.4")}
          align="start"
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
    </View>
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
  const { colors, platform, reduceMotion } = useShell();
  const top = useTopInset();
  const bottom = useBottomInset();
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
  const [problem, setProblem] = useState<string | null>(null);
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
      setProblem(t("mobile.assets.DowntimePanel.DowntimeForm.save"));
      return;
    }
    if (mode === "correct" && moveReasonProblem(reason)) {
      setProblem(t("mobile.assets.DowntimePanel.DowntimeForm.save.2"));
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
  const field = (
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    editable = true,
  ) => (
    <View style={{ gap: 6 }}>
      <HumText type="body" color={colors.textPrimary}>
        {label}
      </HumText>
      <TextInput
        accessibilityLabel={spokenText(label)}
        editable={editable}
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={
          label === "Reason for correction"
            ? undefined
            : t("mobile.assets.DowntimePanel.DowntimeForm.field.placeholder")
        }
        placeholderTextColor={colors.textMuted}
        style={{
          color: colors.textPrimary,
          fontSize: 16,
          minHeight: 44,
          paddingHorizontal: 12,
          backgroundColor: colors.surface,
          borderRadius: 8,
        }}
      />
    </View>
  );
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          paddingTop: platform === "ios" ? 16 : top,
        }}
      >
        <ScreenBar
          kind={platform === "ios" ? "sheet" : "screen"}
          title={t("mobile.assets.DowntimePanel.DowntimeForm.title", {
            name: asset.name,
          })}
          leading={
            <BarButton
              label={t(
                "mobile.assets.DowntimePanel.DowntimeForm.leading.label",
              )}
              onPress={onClose}
            />
          }
        />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 20,
            paddingBottom: bottom + 20,
            gap: 14,
          }}
        >
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.assets.DowntimePanel.DowntimeForm", { timeZone })}
          </HumText>
          {field(
            t("mobile.assets.DowntimePanel.DowntimeForm.2"),
            stop,
            setStop,
            mode !== "restart",
          )}
          {field(
            t("mobile.assets.DowntimePanel.DowntimeForm.3"),
            restart,
            (value) => {
              setRestart(value);
              setRestartNow(null);
            },
          )}
          {!restart ? (
            <HumText type="body" color={colors.redlineText}>
              {t("mobile.assets.DowntimePanel.DowntimeForm.4", {
                name: asset.name,
              })}
            </HumText>
          ) : null}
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
          {mode === "correct"
            ? field(
                t("mobile.assets.DowntimePanel.DowntimeForm.5"),
                reason,
                setReason,
              )
            : null}
          {problem ? (
            <HumText
              type="body"
              color={colors.redlineText}
              accessibilityRole="alert"
            >
              {problem}
            </HumText>
          ) : null}
          <PrimaryButton
            label={t("mobile.assets.DowntimePanel.DowntimeForm.label.2")}
            onPress={save}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const localInput = (at: string, timeZone: string) =>
  siteDateTimeInput(at, timeZone).replace("T", " ");
