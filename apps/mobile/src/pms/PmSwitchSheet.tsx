import {
  type PmSwitchMove,
  pmControlText,
  pmNamed,
  pmSwitchLabel,
  type ReasonProblem,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, FieldGroup, Note, TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useSheetMotion } from "../shell/sheet-motion";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import type { PmDetail, PmsApi } from "./api.ts";
import { pmCopy } from "./copy.ts";
import type { PmEntry } from "./model.ts";
import {
  openOrderOf,
  type PmControlNotice,
  type PmControlOutcome,
  type PmOrderLink,
  pmControlNotice,
  reasonProblemText,
  runPmControl,
  switchConfirm,
  switchReason,
} from "./state-controls.ts";

export function usePmControl<T, F>(
  online: boolean,
  orderOf: (fresh: F) => PmOrderLink | null,
  onOutcome: (outcome: PmControlOutcome<T, F>) => void,
) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<PmControlNotice | null>(null);
  const sending = useRef(false);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setNotice((was) => (was?.closeOnly ? was : null));
  }, [online]);
  const run = (write: Parameters<typeof runPmControl<T, F>>[0]) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    void runPmControl(write).then((outcome) => {
      sending.current = false;
      setBusy(false);
      setNotice(pmControlNotice(outcome, orderOf));
      onOutcome(outcome);
    });
  };
  return { busy, notice, run };
}

export function PmControlSheet({
  title,
  action = title,
  heading,
  named,
  body,
  ready = true,
  footer = false,
  changed = false,
  editing = null,
  busy,
  notice,
  offline,
  onConfirm,
  onOpenWorkOrder,
  onClose,
  children,
}: {
  title: string;
  /** What the button says, when that isn't the title. */
  action?: string;
  heading: string;
  named: string;
  body: readonly string[];
  ready?: boolean;
  /** Buttons under the text: the action is too long for an iPhone sheet bar. */
  footer?: boolean;
  /** Something was typed in `children`. */
  changed?: boolean;
  /** What `changed` is an edit to, as in `leaveForm`. */
  editing?: string | null;
  busy: boolean;
  notice: PmControlNotice | null;
  offline: string | null;
  onConfirm: () => void;
  onOpenWorkOrder: (order: PmOrderLink) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { colors } = useShell();
  const order = notice?.order ?? null;
  const leave = useLeaveForm(changed && !notice?.closeOnly, editing);
  const motion = useSheetMotion();
  const close = () => leave(() => motion.leave(onClose));
  const confirm = notice?.closeOnly
    ? undefined
    : {
        label: action,
        disabled: !ready || offline !== null,
        busy,
        onPress: onConfirm,
      };
  return (
    <FormSheet
      title={title}
      bottom={footer ? motion : undefined}
      confirm={footer ? undefined : confirm}
      footer={
        footer ? (
          <>
            {confirm ? <ActionButton {...confirm} /> : null}
            <TextButton
              label={confirm ? pmControlText.cancel() : pmCopy.close}
              align="stretch"
              disabled={busy}
              onPress={close}
            />
          </>
        ) : undefined
      }
      onClose={busy ? () => {} : close}
    >
      <View style={styles.body}>
        <View style={styles.head}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {heading}
          </HumText>
          <HumText type="body-large" color={colors.textPrimary}>
            {named}
          </HumText>
        </View>
        {notice?.closeOnly
          ? null
          : body.map((line) => (
              <HumText key={line} type="body" color={colors.textSecondary}>
                {line}
              </HumText>
            ))}
        {children}
        {offline && !notice?.closeOnly ? (
          <Note tone="neutral" icon="no-connection" body={offline} />
        ) : null}
        {notice ? (
          <Note
            tone={notice.closeOnly ? "neutral" : "redline"}
            icon="alert"
            body={notice.text}
            action={
              order ? (
                <TextButton
                  align="start"
                  label={pmControlText.openOrder(order.code)}
                  onPress={() =>
                    leave(() => {
                      onClose();
                      onOpenWorkOrder(order);
                    })
                  }
                />
              ) : undefined
            }
          />
        ) : null}
      </View>
    </FormSheet>
  );
}

export function PmSwitchSheet({
  api,
  entry,
  move,
  online,
  onOutcome,
  onOpenWorkOrder,
  onClose,
}: {
  api: PmsApi;
  entry: PmEntry;
  move: PmSwitchMove;
  online: boolean;
  onOutcome: (outcome: PmControlOutcome<PmDetail, PmDetail>) => void;
  onOpenWorkOrder: (order: PmOrderLink) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const { changed, sent, setSent } = useSentDraft(reason);
  const [problem, setProblem] = useState<ReasonProblem | null>(null);
  // The re-read changes the PM underneath; the question stays as asked.
  const [asked] = useState(() => switchConfirm(move, entry.view));
  const pm = entry.node.pm;
  const { busy, notice, run } = usePmControl<PmDetail, PmDetail>(
    online,
    openOrderOf,
    (outcome) => {
      if (outcome.kind === "reason") setProblem(outcome.problem);
      if (outcome.kind === "uncertain") setSent(reason);
      onOutcome(outcome);
    },
  );
  const confirm = () => {
    const typed = switchReason(reason);
    if (move === "off" && !typed.ok) return setProblem(typed.problem);
    run({
      send: () =>
        move === "off" && typed.ok
          ? api.switchOff(pm.id, typed.reason)
          : api.switchOn(pm.id),
      reread: () => api.detail(pm.id),
      happened: (fresh) => fresh.pm.switched_off === (move === "off"),
    });
  };
  return (
    <PmControlSheet
      title={pmSwitchLabel(move)}
      heading={asked.title}
      named={pmNamed(pm)}
      body={asked.body}
      ready={move === "on" || reason.trim() !== ""}
      changed={changed}
      editing={sent && pmCopy.reason}
      busy={busy}
      notice={notice}
      offline={online ? null : pmControlText.offline(move)}
      onConfirm={confirm}
      onOpenWorkOrder={onOpenWorkOrder}
      onClose={onClose}
    >
      {move === "off" && !notice?.closeOnly ? (
        <FieldGroup>
          <Field
            label={pmControlText.reason()}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setProblem(null);
            }}
            help={pmControlText.reasonHelp()}
            error={problem ? reasonProblemText(problem) : undefined}
            editable={!busy}
            multiline
            autoFocus
          />
        </FieldGroup>
      ) : null}
    </PmControlSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  head: { gap: spacing.unit },
});
