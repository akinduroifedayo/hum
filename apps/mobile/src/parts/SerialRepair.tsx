import { t } from "@hum/i18n/session";
import type { SerialRepairOrder } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { Note, PrimaryButton } from "../auth/ui";
import type { IconName } from "../shell/icons";
import { useShell, useShellStatus } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel, StatusLine } from "../work-orders/blocks";
import { ChoiceCard, ChoiceRow, StepButton } from "../work-orders/step-blocks";
import type { PartsApi } from "./api.ts";
import { CardName, Quiet } from "./facts";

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
  const { colors } = useShell();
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
            const refused = sync === "needs_review";
            return (
              <SerialRow
                key={row.id}
                part={row.part}
                serial={row.serial}
                state={
                  sync && {
                    icon: refused ? "alert" : "clock",
                    label: t(
                      refused
                        ? "session.serial-spare.unavailable"
                        : "session.part-issue.pending",
                    ),
                    color: refused ? colors.amberText : colors.textSecondary,
                  }
                }
                action={
                  sync
                    ? undefined
                    : {
                        label: t("session.serial-spare.removal"),
                        disabled: !online && !device?.canQueue(),
                        onPress: () =>
                          setSelection({
                            kind: "removal",
                            row,
                            id: newDeviceId(),
                          }),
                      }
                }
              />
            );
          })}
          {view.removed.map((row) => (
            <SerialRow
              key={`removed-${row.id}`}
              part={row.part}
              serial={row.serial}
              state={{
                icon: "archive",
                label: t("session.serial-spare.removed"),
                color: colors.textSecondary,
              }}
              cost={
                row.expense
                  ? `${t("session.serial-spare.linkedCost")} · ${row.expense}`
                  : undefined
              }
              action={
                row.can_link
                  ? {
                      label: t("session.serial-spare.linkCost"),
                      disabled: !online,
                      onPress: () =>
                        setSelection({ kind: "cost", row, id: row.id }),
                    }
                  : undefined
              }
            />
          ))}
        </Panel>
      ) : null}
      {sheet}
    </>
  );
}

/** One tracked part: its name, serial number and state, then what it takes. */
function SerialRow({
  part,
  serial,
  state,
  cost,
  action,
}: {
  part: string;
  serial: string;
  state?: { icon: IconName; label: string; color: string };
  cost?: string;
  action?: { label: string; disabled: boolean; onPress: () => void };
}) {
  return (
    <View>
      <View accessibilityLiveRegion="polite">
        <ListRow
          title={part}
          titleLines="wrap"
          under={<Quiet>{serial}</Quiet>}
          label={[part, serial, state?.label, cost].filter(Boolean).join(", ")}
        >
          {state ? <StatusLine size="row" {...state} /> : null}
          {cost ? <Quiet>{cost}</Quiet> : null}
        </ListRow>
      </View>
      {action ? (
        <View style={styles.action}>
          <StepButton {...action} />
        </View>
      ) : null}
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
  const [expense, setExpense] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const { changed, sent, setSent } = useSentDraft(expense);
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
    if (answer.kind === "ok") {
      close();
      return;
    }
    setSent(answer.kind === "unreachable" ? expense : null);
    setError(true);
  }

  const leaveForm = useLeaveForm(!busy && changed, sent && selection.row.part);
  return (
    <FormSheet
      androidSystemInsets
      title={label}
      dismiss={{ label: t("session.part-issue.cancel") }}
      onClose={() => {
        if (!saving.current) leaveForm(close);
      }}
      footer={
        <>
          {error ? (
            <Note
              tone="redline"
              icon="alert"
              body={t("session.part-issue.failed")}
            />
          ) : null}
          <PrimaryButton
            label={label}
            loading={busy}
            disabled={busy || (!online && !canQueue) || !eligible}
            onPress={() => void save()}
          />
        </>
      }
    >
      <View style={styles.head}>
        <CardName>
          {selection.row.part} · {selection.row.serial}
        </CardName>
        <Quiet>
          {view.asset} · {t("session.part-issue.jobCharge", { code })}
        </Quiet>
      </View>
      {removing ? null : view.expenses.length > 0 ? (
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
      ) : (
        <Quiet>{t("session.serial-spare.noCosts")}</Quiet>
      )}
      {!online && !canQueue ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={t("session.part-issue.offline")}
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  action: {
    alignItems: "flex-start",
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.row.paddingVertical,
  },
  head: { gap: spacing.unit },
});
