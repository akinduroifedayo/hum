import { t } from "@hum/i18n/session";
import type { SerialRepairOrder } from "@hum/session";
import { nextPhoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newDeviceId } from "../auth/device-id.ts";
import { PrimaryButton, TextButton } from "../auth/ui";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { Panel } from "../work-orders/next/kit";
import {
  ChoiceCard,
  ChoiceRow,
  StepButton,
  StepNote,
} from "../work-orders/next/steps-kit";
import type { PartsApi } from "./api.ts";

type Selection =
  | { kind: "removal"; row: SerialRepairOrder["installed"][number]; id: string }
  | { kind: "cost"; row: SerialRepairOrder["removed"][number]; id: string };

export function PhoneSerialRepair({
  api,
  site,
  order,
  code,
  online,
  revision,
}: {
  api: PartsApi;
  site: string;
  order: string;
  code: string;
  online: boolean;
  revision: number;
}) {
  const device = api.serialSparesDevice;
  useShellStatus();
  const removalRevision = device?.removalRevision(site, order);
  const [view, setView] = useState<SerialRepairOrder | null | undefined>(() =>
    device?.repair(site, order),
  );
  const [, setQueued] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => {
    if (!online || !api.serialRepairOrder) return;
    const read = new AbortController();
    void api.serialRepairOrder(site, order, read.signal).then((answer) => {
      if (read.signal.aborted) return;
      if (answer.kind === "ok") {
        device?.saveRepair(site, order, answer.value);
        setView(answer.value);
      } else if (answer.kind === "refused") {
        device?.saveRepair(site, order, null);
        setView(null);
        setSelection(null);
      }
    });
    return () => read.abort();
  }, [api, site, order, online, revision, attempt, device, removalRevision]);
  const refresh = () => setAttempt((value) => value + 1);
  const { colors, look } = useShell();
  if (look === "next") {
    const sheet =
      view && selection ? (
        <RepairSheet
          {...{ api, site, order, code, online, view, selection, refresh }}
          close={() => {
            setSelection(null);
            setQueued((value) => value + 1);
          }}
        />
      ) : null;
    return (
      <>
        {online && view === null ? (
          <StepButton label={t("session.part-issue.retry")} onPress={refresh} />
        ) : null}
        {view && view.installed.length + view.removed.length > 0 ? (
          <Panel>
            {view.installed.map((row) => {
              const sync = device?.removalStatus(site, order, row.id);
              return (
                <SerialRow key={row.id} part={row.part} serial={row.serial}>
                  {sync ? (
                    <StepNote
                      icon={sync === "needs_review" ? "alert" : "clock"}
                      color={
                        sync === "needs_review" ? colors.amberText : undefined
                      }
                    >
                      {t(
                        sync === "needs_review"
                          ? "session.serial-spare.unavailable"
                          : "session.part-issue.pending",
                      )}
                    </StepNote>
                  ) : (
                    <StepButton
                      label={t("session.serial-spare.removal")}
                      disabled={!online && !device?.canQueue()}
                      onPress={() =>
                        setSelection({
                          kind: "removal",
                          row,
                          id: newDeviceId(),
                        })
                      }
                    />
                  )}
                </SerialRow>
              );
            })}
            {view.removed.map((row) => (
              <SerialRow
                key={`removed-${row.id}`}
                part={row.part}
                serial={row.serial}
              >
                <StepNote icon="archive">
                  {[
                    t("session.serial-spare.removed"),
                    row.expense &&
                      `${t("session.serial-spare.linkedCost")} · ${row.expense}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </StepNote>
                {row.can_link ? (
                  <StepButton
                    label={t("session.serial-spare.linkCost")}
                    disabled={!online}
                    onPress={() =>
                      setSelection({ kind: "cost", row, id: row.id })
                    }
                  />
                ) : null}
              </SerialRow>
            ))}
          </Panel>
        ) : null}
        {sheet}
      </>
    );
  }

  return (
    <>
      {online && view === null && (
        <TextButton label={t("session.part-issue.retry")} onPress={refresh} />
      )}
      {view?.installed.map((row) => {
        const sync = device?.removalStatus(site, order, row.id);
        return (
          <View style={styles.stack} key={row.id}>
            <HumText type="body" color={colors.textPrimary}>
              {row.part} · {row.serial}
            </HumText>
            {sync ? (
              <HumText type="body" color={colors.textSecondary}>
                {t(
                  sync === "needs_review"
                    ? "session.serial-spare.unavailable"
                    : "session.part-issue.pending",
                )}
              </HumText>
            ) : (
              <PrimaryButton
                tone="secondary"
                label={t("session.serial-spare.removal")}
                disabled={!online && !device?.canQueue()}
                onPress={() =>
                  setSelection({ kind: "removal", row, id: newDeviceId() })
                }
              />
            )}
          </View>
        );
      })}
      {view?.removed.map((row) => (
        <View style={styles.stack} key={row.id}>
          <HumText type="body" color={colors.textPrimary}>
            {t("session.serial-spare.removed")} · {row.part} · {row.serial}
          </HumText>
          {row.expense && (
            <HumText type="body" color={colors.textSecondary}>
              {t("session.serial-spare.linkedCost")} · {row.expense}
            </HumText>
          )}
          {row.can_link && (
            <PrimaryButton
              tone="secondary"
              label={t("session.serial-spare.linkCost")}
              disabled={!online}
              onPress={() => setSelection({ kind: "cost", row, id: row.id })}
            />
          )}
        </View>
      ))}
      {view && selection && (
        <RepairSheet
          {...{ api, site, order, code, online, view, selection, refresh }}
          close={() => {
            setSelection(null);
            setQueued((value) => value + 1);
          }}
        />
      )}
    </>
  );
}

/** One tracked part: its name, its serial number under it, then its state. */
function SerialRow({
  part,
  serial,
  children,
}: {
  part: string;
  serial: string;
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.nextRow}>
      <HumText type="row-title" color={colors.textPrimary}>
        {part}
      </HumText>
      <HumText type="meta" mono color={colors.textSecondary}>
        {serial}
      </HumText>
      {children}
    </View>
  );
}

function RepairSheet({
  api,
  site,
  order,
  code,
  online,
  view,
  selection,
  refresh,
  close,
}: {
  api: PartsApi;
  site: string;
  order: string;
  code: string;
  online: boolean;
  view: SerialRepairOrder;
  selection: Selection;
  refresh: () => void;
  close: () => void;
}) {
  const { colors, reduceMotion, look } = useShell();
  const next = look === "next";
  const [expense, setExpense] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const removing = selection.kind === "removal";
  const label = t(
    removing ? "session.serial-spare.removal" : "session.serial-spare.linkCost",
  );
  const eligible = removing
    ? view.installed.some((row) => row.id === selection.row.id)
    : view.removed.some((row) => row.id === selection.row.id && row.can_link) &&
      view.expenses.some((row) => row.id === expense);

  const canQueue = removing && api.serialSparesDevice?.canQueue();
  async function save() {
    if (!eligible || saving.current || (!online && !canQueue)) return;
    if (!online && removing) {
      if (
        api.serialSparesDevice?.queueRemoval(
          site,
          order,
          selection.row.id,
          selection.id,
        )
      )
        close();
      else setError(true);
      return;
    }
    if (!api.serialRepair) return;
    saving.current = true;
    setBusy(true);
    const answer = await api.serialRepair(
      site,
      selection.id,
      removing
        ? { original_issue_id: selection.row.id, repair_work_order_id: order }
        : { repair_cost_id: expense },
    );
    saving.current = false;
    setBusy(false);
    refresh();
    if (answer.kind === "ok") close();
    else setError(true);
  }

  return (
    <Modal
      visible
      presentationStyle="pageSheet"
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={() => {
        if (!busy) close();
      }}
    >
      <SafeAreaView
        style={[
          styles.fill,
          { backgroundColor: next ? colors.canvas : colors.surface },
        ]}
      >
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <HumText type="row-title" color={colors.textPrimary}>
            {label}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {selection.row.part} · {selection.row.serial}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {view.asset} · {t("session.part-issue.jobCharge", { code })}
          </HumText>
          {!removing && next && view.expenses.length > 0 ? (
            <ChoiceCard label={label}>
              {view.expenses.map((row) => (
                <ChoiceRow
                  key={row.id}
                  label={row.description}
                  chosen={expense === row.id}
                  onPress={busy ? undefined : () => setExpense(row.id)}
                />
              ))}
            </ChoiceCard>
          ) : null}
          {!removing &&
            !next &&
            view.expenses.map((row) => (
              <PrimaryButton
                key={row.id}
                label={row.description}
                disabled={busy}
                tone={expense === row.id ? "primary" : "secondary"}
                onPress={() => setExpense(row.id)}
              />
            ))}
          {!removing && !view.expenses.length && (
            <HumText type="body" color={colors.textSecondary}>
              {t("session.serial-spare.noCosts")}
            </HumText>
          )}
          {!online && !canQueue && next ? (
            <StepNote icon="no-connection">
              {t("session.part-issue.offline")}
            </StepNote>
          ) : null}
          {!online && !canQueue && !next && (
            <HumText type="body" color={colors.textSecondary}>
              {t("session.part-issue.offline")}
            </HumText>
          )}
          {error && next ? (
            <StepNote icon="alert" color={colors.redlineText}>
              {t("session.part-issue.failed")}
            </StepNote>
          ) : null}
          {error && !next && (
            <HumText
              accessibilityRole="alert"
              type="body"
              color={colors.redlineText}
            >
              {t("session.part-issue.failed")}
            </HumText>
          )}
        </ScrollView>
        <View
          style={[
            styles.body,
            next && {
              borderTopWidth: 1,
              borderTopColor: colors.hairline,
              backgroundColor: colors.surface,
            },
          ]}
        >
          <PrimaryButton
            label={label}
            disabled={busy || (!online && !canQueue) || !eligible}
            onPress={() => void save()}
          />
          <PrimaryButton
            tone="secondary"
            label={t("session.part-issue.cancel")}
            disabled={busy}
            onPress={close}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.sm },
  nextRow: {
    gap: spacing.sm,
    paddingHorizontal: nextPhoneSizes.panel.padding,
    paddingVertical: nextPhoneSizes.row.paddingVertical,
  },
  body: { padding: spacing.lg, gap: spacing.sm },
});
