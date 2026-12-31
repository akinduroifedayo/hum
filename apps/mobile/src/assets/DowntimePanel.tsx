import { t } from "@hum/i18n/mobile";
import {
  type AssetDowntime,
  type DowntimeCommand,
  moveReasonProblem,
  type NewAssetDowntime,
  openStopDraft,
  plannedChoices,
  plannedLabel,
  readStopDraft,
  restartedAt,
  type StopDraft,
  siteClock,
  siteToday,
  spokenText,
  stopLine,
  stopStart,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useRef, useState } from "react";
import { type ScrollViewInstance, StyleSheet } from "react-native";
import {
  FormHint,
  FormSheet,
  OptionSheet,
  SecondaryAction,
} from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import {
  ChoiceField,
  Field,
  FieldGroup,
  FieldPair,
  Note,
  PlainField,
  PrimaryButton,
  SegmentedField,
  TextButton,
} from "../auth/ui";
import { OwnInsets } from "../shell/frame";
import { TickBox } from "../shell/SiteSheet";
import { HumText, Press, useShell } from "../shell/ui";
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

/** `earlier` is a stop that is over, recorded while the machine is stopped again. */
export type StopMode = "stop" | "earlier" | "restart" | "correct" | "unlink";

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
  const [mode, setMode] = useState<StopMode | null>(null);
  const stopped = interval?.restarted_at === null;
  // A stop with no work order here can be ended from any work on the machine.
  const mayRestart =
    mayRecord &&
    (!interval?.work_order_id || interval.work_order_id === orderId);
  if (!interval && !mayRecord) return null;
  const line = interval && stopLine(interval, timeZone);
  return (
    <PanelRow style={styles.panel}>
      {stopped ? <StoppedSignal /> : null}
      {line ? (
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={colors.textPrimary}
          accessibilityLabel={spokenText(line.spoken)}
        >
          {line.shown}
        </HumText>
      ) : null}
      {stopped && !mayRestart && interval.work_order_id && onOpenOrder ? (
        <TextButton
          label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label")}
          align="start"
          onPress={() => onOpenOrder(interval.work_order_id as string)}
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

/**
 * One stop, recorded, ended, corrected or taken off its work order (#1734).
 * Its times are the site's; one tap on `Save downtime` records a stop now.
 */
export function DowntimeForm({
  mode,
  asset,
  interval,
  orderId,
  orders,
  timeZone,
  actions,
  onClose,
}: {
  mode: StopMode;
  asset: { id: string; name: string };
  interval: AssetDowntime | null;
  /** The work order it is recorded on, from that work order's own page. */
  orderId?: string;
  /** Else the ones this person may add it to: none shows no field. */
  orders?: readonly { id: string; label: string }[];
  timeZone: string;
  actions: DowntimeActions;
  onClose: () => void;
}) {
  const { colors, reduceMotion } = useShell();
  const [exact, setExact] = useState(() =>
    interval && mode !== "stop" && mode !== "earlier"
      ? {
          stopped_at: interval.stopped_at,
          restarted_at: interval.restarted_at,
        }
      : { stopped_at: new Date().toISOString(), restarted_at: null },
  );
  const [draft, setDraft] = useState(() => {
    const opened = openStopDraft(
      mode === "stop" || mode === "earlier" || !interval
        ? exact
        : { ...interval, ...exact },
      timeZone,
    );
    return mode === "earlier" ? { ...opened, stopTime: "" } : opened;
  });
  const [order, setOrder] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState("");
  const { changed } = useSentDraft({ ...draft, order, reason });
  const reasoned = mode === "correct" || mode === "unlink";
  const leaveForm = useLeaveForm(changed, reasoned ? asset.name : null);
  const close = () => leaveForm(onClose);
  const [problem, setProblem] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const set = (next: Partial<StopDraft>) => setDraft({ ...draft, ...next });
  // It is said at the top, and `Save` may be pressed from the last field.
  const refuse = (why: string) => {
    setProblem(why);
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };
  const save = () => {
    const read = readStopDraft(draft, timeZone, exact);
    const restarted_at = read?.restarted_at ?? null;
    if (
      mode !== "unlink" &&
      (!read || (!restarted_at && (mode === "restart" || mode === "earlier")))
    ) {
      refuse(t("mobile.assets.DowntimePanel.DowntimeForm.save"));
      return;
    }
    if (reasoned && moveReasonProblem(reason)) {
      refuse(
        mode === "correct"
          ? t("mobile.assets.DowntimePanel.DowntimeForm.save.2")
          : t("mobile.stops.unlinkReasonMissing"),
      );
      return;
    }
    if (read && (mode === "stop" || mode === "earlier"))
      actions.record({
        asset_id: asset.id,
        work_order_id: orderId ?? order,
        ...read,
      });
    if (interval && mode === "restart" && restarted_at)
      actions.change(interval.id, { kind: "downtime_restart", restarted_at });
    if (interval && read && mode === "correct")
      actions.change(interval.id, {
        kind: "downtime_correct",
        from_version: interval.version,
        ...read,
        reason,
      });
    if (interval && mode === "unlink")
      actions.change(interval.id, {
        kind: "downtime_unlink",
        from_version: interval.version,
        reason,
      });
    onClose();
  };
  const clock = t("mobile.stops.clockPlaceholder");
  const today = siteToday(new Date(), timeZone);
  const facts = mode !== "restart" && mode !== "unlink";
  return (
    <OwnInsets>
      <FormSheet
        title={t("mobile.assets.DowntimePanel.DowntimeForm.title", {
          name: asset.name,
        })}
        onClose={close}
        scroll={scroll}
        footer={
          <PrimaryButton
            label={
              mode === "unlink"
                ? t("mobile.stops.unlink")
                : t("mobile.assets.DowntimePanel.DowntimeForm.label.2")
            }
            onPress={save}
          />
        }
      >
        {problem ? <Note tone="redline" icon="alert" body={problem} /> : null}
        {mode === "unlink" ? (
          <FormHint>{t("mobile.stops.unlinkHelp")}</FormHint>
        ) : (
          <FormHint>
            {t("mobile.assets.DowntimePanel.DowntimeForm", { timeZone })}
          </FormHint>
        )}
        <FieldGroup>
          {mode === "restart" && interval ? (
            // A restart keeps the stop as it was recorded.
            <PlainField
              label={t("mobile.assets.DowntimePanel.DowntimeForm.2")}
              value={stopStart(interval, timeZone)}
            />
          ) : facts ? (
            <>
              <FieldPair dated>
                <DateField
                  label={t("mobile.assets.DowntimePanel.DowntimeForm.2")}
                  value={draft.stopDay}
                  today={today}
                  maximum={today}
                  onChange={(stopDay) => set({ stopDay })}
                />
                <Field
                  label={t("mobile.stops.stopClock")}
                  value={draft.stopTime}
                  onChangeText={(stopTime) => set({ stopTime })}
                  placeholder={clock}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </FieldPair>
              <Press
                label={t("mobile.stops.uncertain")}
                role="checkbox"
                state={{ checked: draft.uncertain }}
                onPress={() => set({ uncertain: !draft.uncertain })}
                style={styles.check}
              >
                <TickBox on={draft.uncertain} />
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.fill}
                >
                  {t("mobile.stops.uncertain")}
                </HumText>
              </Press>
            </>
          ) : null}
          {mode === "unlink" ? null : (
            <>
              <FieldPair dated>
                <DateField
                  label={t("mobile.assets.DowntimePanel.DowntimeForm.3")}
                  value={draft.restartDay}
                  empty={t("mobile.stops.day")}
                  today={today}
                  maximum={today}
                  onChange={(restartDay) => set({ restartDay })}
                  onClear={() => set({ restartDay: "", restartTime: "" })}
                />
                <Field
                  label={t("mobile.stops.restartClock")}
                  value={draft.restartTime}
                  onChangeText={(restartTime) => set({ restartTime })}
                  placeholder={clock}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </FieldPair>
              {!draft.restartTime && mode !== "earlier" ? (
                <StepNote
                  icon="alert"
                  color={colors.redlineText}
                  polite={false}
                >
                  {t("mobile.assets.DowntimePanel.DowntimeForm.4", {
                    name: asset.name,
                  })}
                </StepNote>
              ) : null}
              {mode === "earlier" ||
              (mode === "correct" &&
                orderId &&
                interval?.work_order_id !== orderId) ? null : (
                <TextButton
                  label={t("mobile.assets.DowntimePanel.DowntimeForm.label", {
                    siteClock: siteClock(new Date(), timeZone),
                  })}
                  align="start"
                  onPress={() => {
                    const now = new Date().toISOString();
                    setExact({ ...exact, restarted_at: now });
                    setDraft(restartedAt(draft, now, timeZone));
                  }}
                />
              )}
            </>
          )}
          {facts ? (
            <SegmentedField
              label={t("mobile.stops.wasPlanned")}
              choices={plannedChoices.map((value) => ({
                value,
                label: plannedLabel(value),
              }))}
              value={draft.planned}
              onChange={(planned) => set({ planned })}
            />
          ) : null}
          {!orderId &&
          orders?.length &&
          (mode === "stop" || mode === "earlier") ? (
            <ChoiceField
              label={t("mobile.stops.workOrderOptional")}
              value={
                orders.find(({ id }) => id === order)?.label ??
                t("mobile.stops.noWorkOrder")
              }
              onPress={() => setPicking(true)}
            />
          ) : null}
          {reasoned ? (
            <Field
              label={
                mode === "correct"
                  ? t("mobile.assets.DowntimePanel.DowntimeForm.5")
                  : t("mobile.stops.unlinkReason")
              }
              value={reason}
              onChangeText={setReason}
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}
        </FieldGroup>
        {picking && orders ? (
          <OptionSheet
            title={t("mobile.stops.workOrder")}
            options={[
              { id: "", label: t("mobile.stops.noWorkOrder") },
              ...orders,
            ]}
            selected={order ?? ""}
            onPick={(id) => {
              setOrder(id || null);
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </FormSheet>
    </OwnInsets>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: phoneSizes.fact.tappable.android,
  },
  panel: { flexDirection: "column", alignItems: "stretch", gap: spacing.sm },
});
