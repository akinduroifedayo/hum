import { t } from "@hum/i18n/mobile";
import { conflictFieldLabel, siteClock, type WorkOrder } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { PrimaryButton } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { useShell, useShellStatus } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
import { SheetHeader } from "../sites/ui";
import { workOrderCopy as words } from "./copy.ts";
import {
  type estimateSource,
  type SavedSuggestion,
  suggestionLines,
  typedEstimate,
} from "./estimated-cost.ts";
import { StepButton, StepInput, StepNote } from "./step-blocks";

export interface PhoneEstimate {
  source: ReturnType<typeof estimateSource>;
  syncedAt: number | null;
}

export function EstimatedCostSheet({
  order,
  estimate,
  currency,
  timeZone,
  webOnly = false,
  onSave,
  onClose,
}: {
  order: WorkOrder;
  estimate: PhoneEstimate;
  currency: string;
  timeZone: string;
  /** Rejected before any start: the web changes it. What was typed stays. */
  webOnly?: boolean;
  onSave: (amount: number | null) => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const { connection } = useShellStatus();
  const offline = connection === "offline";
  const top = useTopInset();
  const ios = platform === "ios";
  const [initial] = useState(order.estimated_cost ?? null);
  const [text, setText] = useState(String(initial ?? ""));
  const amount = typedEstimate(text);
  const stale = initial !== (order.estimated_cost ?? null);
  const title = conflictFieldLabel("work_order", "estimated_cost");
  const leave = useLeaveForm(amount !== initial, title);
  const cancel = () => leave(onClose);
  const { source, syncedAt } = estimate;
  const [answer, setAnswer] = useState<SavedSuggestion | null>();
  useEffect(() => {
    setAnswer(undefined);
    if (offline) return;
    const controller = new AbortController();
    void source.load(order.id, controller.signal).then((value) => {
      if (!controller.signal.aborted) setAnswer(value);
    });
    return () => controller.abort();
  }, [source, order.id, offline]);
  const saved = offline ? source.read(order.id) : answer;
  const suggestion = saved && suggestionLines(saved.value, currency, order);
  const useAmount = suggestion?.use;
  const clock = (at: number) => siteClock(new Date(at), timeZone);
  const disabled =
    webOnly || stale || amount === undefined || amount === initial;
  return (
    <Modal
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
    >
      <KeyboardRoom
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          paddingTop: ios ? spacing.sm : top,
        }}
      >
        <SheetHeader
          title={title}
          cancel={words.cancel}
          close={t("mobile.work-orders.otherCost.close")}
          fullScreen
          style={{ paddingHorizontal: screenMargin }}
          onClose={cancel}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={offline ? t("mobile.estimate.save") : words.save}
                loading={false}
                disabled={disabled}
                onPress={() => {
                  if (!disabled) onSave(amount);
                }}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              contentContainerStyle={{
                padding: screenMargin,
                gap: spacing.md,
                paddingBottom: clearance ?? screenMargin,
              }}
              keyboardDismissMode={ios ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
            >
              {webOnly ? (
                <StepNote>{t("mobile.approvals.planner")}</StepNote>
              ) : null}
              {offline && syncedAt !== null ? (
                <StepNote>
                  {t("mobile.estimate.offline", { time: clock(syncedAt) })}
                </StepNote>
              ) : null}
              {offline && !webOnly ? (
                <StepNote>{t("mobile.estimate.wait")}</StepNote>
              ) : null}
              {saved === null ? (
                <StepNote>{t("mobile.estimate.unavailable")}</StepNote>
              ) : null}
              {suggestion?.lines.map((line) => (
                <StepNote key={line}>{line}</StepNote>
              ))}
              {saved && (offline || saved.kept) ? (
                <StepNote>
                  {t("mobile.estimate.asOf", { time: clock(saved.at) })}
                </StepNote>
              ) : null}
              {useAmount != null && !stale && !webOnly ? (
                <StepButton
                  label={t("mobile.estimate.use")}
                  onPress={() => setText(useAmount)}
                />
              ) : null}
              <StepInput
                label={t("mobile.work-orders.otherCost.amount", { currency })}
                value={text}
                keyboard="decimal-pad"
                onChange={setText}
                editable={!stale && !webOnly}
                error={
                  stale
                    ? t("mobile.estimate.changed")
                    : amount === undefined
                      ? t("mobile.estimate.invalid")
                      : undefined
                }
              />
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </Modal>
  );
}
