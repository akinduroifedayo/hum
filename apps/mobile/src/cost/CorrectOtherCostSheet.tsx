import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { useLayoutEffect, useRef, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { NoConnectionBanner, SheetHeader } from "../sites/ui";
import { StepInput } from "../work-orders/step-blocks";
import { Choice } from "../work-orders/WorkOrdersScreen";
import type { CostApi, CostRefusal } from "./api.ts";
import {
  type Correction,
  type CorrectionDraft,
  type CostLine,
  draftReady,
  type OtherCategory,
} from "./model.ts";

// A Supervisor's correction of one other-cost line (#416 rule 5). The draft
// lives with the panel, keyed to scope and line, so a refusal or a lost
// connection keeps it. The receipt is carried over as it is: there is no way
// to change or drop it here.

const REFUSAL_COPY: Partial<Record<CostRefusal, () => string>> = {
  role_refused: () => t("mobile.cost.correct.roleRefused"),
  not_found: () => t("mobile.cost.correct.notFound"),
  work_order_locked: () => t("mobile.cost.correct.locked"),
  other_cost_changed: () => t("mobile.cost.correct.changed"),
  other_cost_unchanged: () => t("mobile.cost.correct.unchanged"),
  other_cost_category_invalid: () => t("mobile.cost.correct.categoryInvalid"),
  other_cost_receipt_invalid: () => t("mobile.cost.correct.receiptInvalid"),
};

const refusalCopy = (problem: CostRefusal) =>
  (REFUSAL_COPY[problem] ?? (() => t("mobile.cost.correct.invalid")))();

type OtherLine = Extract<CostLine, { kind: "other" }>;

export function CorrectOtherCostSheet({
  api,
  correction,
  latest,
  categories,
  currency,
  online,
  onDraft,
  onRebase,
  onStale,
  onSaved,
  onClose,
}: {
  api: CostApi;
  correction: Correction;
  /** The line as last read; null while re-reading or once it's gone. */
  latest: OtherLine | null;
  categories: readonly OtherCategory[];
  currency: string;
  online: boolean;
  onDraft: (draft: CorrectionDraft) => void;
  /** The person chose to apply the draft to the newer row. */
  onRebase: () => void;
  onStale: () => void;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const top = useTopInset();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const { draft, fix } = correction;
  // The stale guard: the line now has a newer row than the one being corrected.
  const newer = latest?.fix && latest.fix.costId !== fix.costId ? latest : null;
  const set = (patch: Partial<CorrectionDraft>) => {
    setProblem(null);
    onDraft({ ...draft, ...patch });
  };

  const { changed, sent, setSent } = useSentDraft(draft);
  const leaveForm = useLeaveForm(!busy && changed, sent?.description ?? null);
  const cancel = () =>
    leaveForm(() => {
      live.current = false;
      onClose();
    });
  const submit = async () => {
    if (!live.current || submitting.current || newer) return;
    if (!online) {
      setProblem(t("mobile.cost.correct.offline"));
      return;
    }
    if (!draftReady(draft, categories)) {
      setProblem(t("mobile.cost.correct.incomplete"));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setProblem(null);
    Keyboard.dismiss();
    try {
      const result = await api.correctOther(fix, draft);
      if (!live.current) return;
      if (result.kind === "saved") {
        live.current = false;
        onSaved();
        return;
      }
      if (result.kind === "offline") {
        setSent(draft);
        setProblem(t("mobile.cost.correct.offline"));
        return;
      }
      setProblem(refusalCopy(result.problem));
      if (result.problem === "other_cost_changed") onStale();
    } catch {
      if (live.current) setProblem(t("mobile.cost.correct.failed"));
    } finally {
      submitting.current = false;
      if (live.current) setBusy(false);
    }
  };

  const ios = platform === "ios";
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
    >
      <KeyboardRoom
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: ios ? spacing.sm : top,
          },
        ]}
      >
        <SheetHeader
          title={t("mobile.cost.correct.title")}
          cancel={t("mobile.cost.correct.cancel")}
          close={t("mobile.cost.correct.close")}
          fullScreen
          style={styles.header}
          onClose={cancel}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={t("mobile.cost.correct.save")}
                loadingLabel={t("mobile.cost.correct.saving")}
                loading={busy}
                disabled={!online || !!newer}
                onPress={() => void submit()}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              contentContainerStyle={[
                styles.body,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              keyboardDismissMode={ios ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
            >
              <StepInput
                label={t("mobile.cost.correct.description")}
                value={draft.description}
                onChange={(description) => set({ description })}
                editable={!busy}
              />
              <StepInput
                label={t("mobile.cost.correct.amount", { currency })}
                value={draft.amount}
                keyboard="decimal-pad"
                onChange={(amount) => set({ amount })}
                editable={!busy}
              />
              <Choice
                label={t("mobile.cost.correct.category")}
                placeholder={t("mobile.cost.correct.choose")}
                value={draft.categoryKey || null}
                options={categories.map(({ key, name }) => ({
                  value: key,
                  label: name,
                }))}
                onChange={(key) => set({ categoryKey: key ?? "" })}
                disabled={busy}
              />
              <StepInput
                label={t("mobile.cost.correct.reason")}
                help={t("mobile.cost.correct.reasonHelp")}
                value={draft.reason}
                onChange={(reason) => set({ reason })}
                multiline
                editable={!busy}
              />
              {fix.receiptId ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {t("mobile.cost.correct.receiptKept")}
                </HumText>
              ) : null}
              {newer ? (
                <View accessibilityLiveRegion="polite" style={styles.stack}>
                  <HumText type="body" color={colors.textPrimary}>
                    {t("mobile.cost.correct.newer", {
                      now: [newer.title, newer.category, newer.amount].join(
                        " · ",
                      ),
                    })}
                  </HumText>
                  <TextButton
                    label={t("mobile.cost.correct.useNewer")}
                    onPress={() => {
                      setProblem(null);
                      onRebase();
                    }}
                    align="start"
                  />
                </View>
              ) : null}
              {!online ? (
                <NoConnectionBanner
                  inset
                  body={t("mobile.cost.correct.offline")}
                />
              ) : null}
              {problem ? (
                <View accessibilityLiveRegion="polite">
                  <HumText type="body" color={colors.redlineText}>
                    {problem}
                  </HumText>
                </View>
              ) : null}
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: screenMargin },
  body: { padding: screenMargin, gap: spacing.md },
  stack: { gap: spacing.sm },
});
