import { t } from "@hum/i18n/session";
import {
  confirmSerialSpare,
  type PartSummary,
  type SerialSpare,
  type SerialSpareCommand,
  type SerialSpareOutcome,
  type SerialSpares,
  serialSpareCommand,
  serialSpareState,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet, SecondaryAction, SectionTitle } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import {
  BusyForm,
  Note,
  PlainField,
  PrimaryButton,
  SegmentedField,
  TextButton,
} from "../auth/ui";
import type { IconName } from "../shell/icons";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Notice, Panel, StatusLine } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { Fact, Quiet } from "./facts";

const stateIcon: Record<ReturnType<typeof serialSpareState>, IconName> = {
  awaiting_inspection: "clock",
  passed: "check",
  failed: "alert",
  released: "check",
  pending: "clock",
};

/** Where a spare stands: its icon and its words. */
function SpareState({
  state,
  size,
}: {
  state: ReturnType<typeof serialSpareState>;
  size?: "row";
}) {
  const { colors } = useShell();
  return (
    <StatusLine
      size={size}
      icon={stateIcon[state]}
      label={t(`session.serial-spare.${state}`)}
      color={state === "failed" ? colors.redlineText : colors.textSecondary}
    />
  );
}

export function PhoneSerialSpares({
  api,
  site,
  part,
  online,
  mayInspect,
  onOpenRepairOrder,
  onStockChanged,
  onSignedOut,
}: {
  api: PartsApi;
  site: string;
  part: PartSummary;
  online: boolean;
  mayInspect: boolean;
  onOpenRepairOrder?: (id: string) => void;
  onStockChanged: () => void;
  onSignedOut: () => void;
}) {
  const { colors } = useShell();
  const device = api.serialSparesDevice;
  // Sync receipts re-render this section even while the Stock record stays open.
  useShellStatus();
  const settled = device?.settled(site, part.id);
  const [list, setList] = useState<SerialSpares | null>(
    () => device?.read(site, part.id) ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const read = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.serialSpares?.(site, part.id, signal);
      if (!result || signal?.aborted) return;
      setFailed(result.kind !== "ok");
      if (result.kind === "ok") {
        device?.save(site, part.id, result.value);
        setList(result.value);
      } else if (result.kind === "refused") {
        device?.save(site, part.id, null);
        setList(null);
        setOpen(null);
        if (
          result.error.error === "signed_out" ||
          result.error.error === "session_ended"
        )
          onSignedOut();
      }
    },
    [api, device, site, part.id, onSignedOut],
  );

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    void read(controller.signal);
    return () => controller.abort();
  }, [online, read, settled]);

  if (!api.serialSpares || list?.tracked === false || (!online && !list))
    return null;
  const spare = list?.spares.find((row) => row.cycle.id === open);
  return (
    <View style={styles.section}>
      <SectionTitle title={t("session.serial-spare.heading")} />
      {failed ? (
        <Notice
          icon="alert"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={t("session.serial-spare.unavailable")}
          action={
            online ? (
              <SecondaryAction
                label={t("session.serial-spare.retry")}
                onPress={() => void read()}
              />
            ) : undefined
          }
        />
      ) : !list ? (
        <Quiet live>{t("session.serial-spare.loading")}</Quiet>
      ) : list.spares.length === 0 ? (
        <Quiet>{t("session.serial-spare.empty")}</Quiet>
      ) : null}
      {!online && <Quiet live>{t("session.serial-spare.offline")}</Quiet>}
      {list && list.spares.length > 0 ? (
        <Panel>
          {list.spares.map((row) => {
            const state = serialSpareState(
              row,
              device?.pending(site, row.cycle.id),
            );
            return (
              <ListRow
                key={row.cycle.id}
                title={row.cycle.serial_number}
                titleLines="wrap"
                under={row.repair_order?.code}
                state={<SpareState size="row" state={state} />}
                label={spokenText(
                  [
                    row.cycle.serial_number,
                    row.repair_order?.code,
                    t(`session.serial-spare.${state}`),
                  ]
                    .filter(Boolean)
                    .join(", "),
                )}
                onPress={() => {
                  setOpen(row.cycle.id);
                  if (online) void read();
                }}
              />
            );
          })}
        </Panel>
      ) : null}
      {spare && (
        <SerialSpareSheet
          key={spare.cycle.id}
          part={part}
          onOpenRepairOrder={onOpenRepairOrder}
          spare={spare}
          online={online}
          pending={device?.pending(site, spare.cycle.id) ?? false}
          canInspect={mayInspect && (online || Boolean(device?.canQueue()))}
          close={() => setOpen(null)}
          save={async (command) => {
            if (!online)
              return mayInspect &&
                device?.queue(site, part.id, spare.cycle.id, command)
                ? "saved"
                : "changed";
            const answer = await api.serialSpareAction?.(
              site,
              spare.cycle.id,
              command,
            );
            if (!answer || answer.kind === "unreachable") return "uncertain";
            if (answer.kind === "ok") {
              const confirmed = confirmSerialSpare(
                list,
                spare.cycle.id,
                command,
              );
              device?.save(site, part.id, confirmed);
              setList(confirmed);
              if (command.kind === "release") onStockChanged();
              device?.refresh();
            }
            await read();
            return answer.kind === "ok" ? "saved" : "changed";
          }}
        />
      )}
    </View>
  );
}

function SerialSpareSheet({
  part,
  spare,
  online,
  pending,
  onOpenRepairOrder,
  canInspect,
  close,
  save,
}: {
  part: PartSummary;
  spare: SerialSpare;
  online: boolean;
  pending: boolean;
  onOpenRepairOrder?: (id: string) => void;
  canInspect: boolean;
  close: () => void;
  save: (
    command: SerialSpareCommand,
  ) => Promise<"saved" | "uncertain" | "changed">;
}) {
  const { colors, type } = useShell();
  const [choice, setChoice] = useState<SerialSpareOutcome | null>(null);
  const [retry, setRetry] = useState<SerialSpareCommand | null>(null);
  const [message, setMessage] = useState<"uncertain" | "changed" | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { changed, setSent } = useSentDraft(choice);
  const inspect = spare.eligibility.inspect && canInspect && !pending;
  const release = spare.eligibility.release && online && !pending;
  const label = inspect ? "inspect" : release ? "release" : "details";
  async function submit() {
    if (running.current || !(inspect || release)) return;
    const next = serialSpareCommand(
      spare,
      retry?.id ?? newDeviceId(),
      choice,
      online,
    );
    if (!next) return;
    running.current = true;
    setBusy(true);
    const result = await save(retry ?? next);
    running.current = false;
    setBusy(false);
    setMessage(result === "saved" ? null : result);
    setRetry(result === "uncertain" ? (retry ?? next) : null);
    if (result === "saved") close();
    if (result === "changed") setChoice(null);
    setSent(result === "uncertain" ? choice : null);
  }
  const leaveForm = useLeaveForm(inspect && !busy && changed, null);
  const leave = (then: () => void) => {
    if (!running.current) leaveForm(then);
  };
  return (
    <FormSheet
      androidSystemInsets
      title={t(`session.serial-spare.${label}`)}
      dismiss={{
        label: t(
          inspect || release
            ? "session.serial-spare.cancel"
            : "session.serial-spare.done",
        ),
      }}
      onClose={() => leave(close)}
      footer={
        inspect || release ? (
          <PrimaryButton
            label={t(
              retry
                ? "session.serial-spare.retry"
                : `session.serial-spare.${label}`,
            )}
            loading={busy}
            disabled={busy || (inspect && !choice)}
            onPress={() => void submit()}
          />
        ) : undefined
      }
    >
      <View style={styles.head}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {part.name}
        </HumText>
        <HumText
          type="body-large"
          text={type.fact}
          mono
          color={colors.textPrimary}
        >
          {spare.cycle.serial_number}
        </HumText>
        {spare.repair_order &&
          (onOpenRepairOrder ? (
            <TextButton
              align="start"
              label={t("session.serial-spare.openOrder", {
                code: spare.repair_order.code,
              })}
              onPress={() =>
                leave(() => {
                  close();
                  if (spare.repair_order)
                    onOpenRepairOrder(spare.repair_order.id);
                })
              }
            />
          ) : (
            <Quiet>
              {t("session.serial-spare.order")} · {spare.repair_order.code}
            </Quiet>
          ))}
        <View accessibilityLiveRegion="polite">
          <SpareState state={serialSpareState(spare, pending)} />
        </View>
        {spare.inspector && (
          <Quiet>
            {t("session.serial-spare.inspector", {
              name: spare.inspector.name,
              at: new Date(spare.inspector.at).toLocaleString(),
            })}
          </Quiet>
        )}
      </View>
      {spare.state.kind === "passed" && (
        <Panel>
          <Fact
            label={t("session.serial-spare.bin")}
            value={spare.return_bin}
          />
          <Fact
            label={t("session.serial-spare.projected")}
            value={String(spare.projected_available)}
          />
        </Panel>
      )}
      {spare.state.kind === "failed" && (
        <Quiet>{t("session.serial-spare.failedHelp")}</Quiet>
      )}
      {!online && (
        <Quiet live>
          {t(
            spare.eligibility.release
              ? "session.serial-spare.releaseOffline"
              : "session.serial-spare.offline",
          )}
        </Quiet>
      )}
      {inspect && (
        <BusyForm value={busy}>
          {retry && choice ? (
            // The answer may have arrived, so it stays what it is.
            <PlainField
              label={t("session.serial-spare.result")}
              value={t(`session.serial-spare.${choice}`)}
            />
          ) : (
            <SegmentedField
              label={t("session.serial-spare.result")}
              choices={(["pass", "fail"] as const).map((value) => ({
                value,
                label: t(`session.serial-spare.${value}`),
              }))}
              value={choice}
              onChange={setChoice}
            />
          )}
        </BusyForm>
      )}
      {message && (
        <Note
          tone={message === "uncertain" ? "redline" : "amber"}
          icon="alert"
          body={t(`session.serial-spare.${message}`)}
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  head: { gap: spacing.unit },
});
