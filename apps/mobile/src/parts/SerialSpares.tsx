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
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newDeviceId } from "../auth/device-id.ts";
import { PrimaryButton, TextButton } from "../auth/ui";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import type { PartsApi } from "./api.ts";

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
      <HumText type="meta" color={colors.textSecondary}>
        {t("session.serial-spare.heading")}
      </HumText>
      {failed ? (
        <>
          <HumText type="body" color={colors.textPrimary}>
            {t("session.serial-spare.unavailable")}
          </HumText>
          {online && (
            <TextButton
              label={t("session.serial-spare.retry")}
              onPress={() => void read()}
            />
          )}
        </>
      ) : !list ? (
        <HumText type="body" color={colors.textPrimary}>
          {t("session.serial-spare.loading")}
        </HumText>
      ) : list.spares.length === 0 ? (
        <HumText type="body" color={colors.textPrimary}>
          {t("session.serial-spare.empty")}
        </HumText>
      ) : null}
      {!online && (
        <HumText type="meta" color={colors.textSecondary}>
          {t("session.serial-spare.offline")}
        </HumText>
      )}
      {list?.spares.map((row) => (
        <View
          key={row.cycle.id}
          style={[styles.row, { borderColor: colors.hairline }]}
        >
          <TextButton
            align="start"
            label={row.cycle.serial_number}
            onPress={() => {
              setOpen(row.cycle.id);
              if (online) void read();
            }}
          />
          <HumText type="meta" color={colors.textSecondary}>
            {[
              row.repair_order?.code,
              t(
                `session.serial-spare.${serialSpareState(row, device?.pending(site, row.cycle.id))}`,
              ),
            ]
              .filter(Boolean)
              .join(" · ")}
          </HumText>
        </View>
      ))}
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
  const { colors, reduceMotion } = useShell();
  const [choice, setChoice] = useState<SerialSpareOutcome | null>(null);
  const [retry, setRetry] = useState<SerialSpareCommand | null>(null);
  const [message, setMessage] = useState<"uncertain" | "changed" | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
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
  }
  const closeIfIdle = () => {
    if (!running.current) close();
  };
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={closeIfIdle}
    >
      <SafeAreaView
        edges={["left", "right", "bottom"]}
        style={[styles.fill, { backgroundColor: colors.surface }]}
        accessibilityViewIsModal
      >
        <ScreenBar
          kind="screen"
          title={t(`session.serial-spare.${label}`)}
          dismiss={{
            disabled: busy,
            cancel: t(
              inspect || release
                ? "session.serial-spare.cancel"
                : "session.serial-spare.done",
            ),
            close: t("session.serial-spare.cancel"),
            onPress: closeIfIdle,
          }}
        />
        <ScrollView contentContainerStyle={styles.body}>
          <HumText type="row-title" color={colors.textPrimary}>
            {part.name}
          </HumText>
          <HumText type="body" color={colors.textPrimary} mono>
            {spare.cycle.serial_number}
          </HumText>
          {spare.repair_order &&
            (onOpenRepairOrder ? (
              <TextButton
                align="start"
                label={t("session.serial-spare.openOrder", {
                  code: spare.repair_order.code,
                })}
                onPress={() => {
                  close();
                  if (spare.repair_order)
                    onOpenRepairOrder(spare.repair_order.id);
                }}
              />
            ) : (
              <HumText type="body" color={colors.textPrimary}>
                {t("session.serial-spare.order")} · {spare.repair_order.code}
              </HumText>
            ))}
          <HumText
            type="body"
            color={colors.textPrimary}
            accessibilityLiveRegion="polite"
          >
            {t(`session.serial-spare.${serialSpareState(spare, pending)}`)}
          </HumText>
          {spare.inspector && (
            <HumText type="body" color={colors.textPrimary}>
              {t("session.serial-spare.inspector", {
                name: spare.inspector.name,
                at: new Date(spare.inspector.at).toLocaleString(),
              })}
            </HumText>
          )}
          {spare.state.kind === "passed" && (
            <>
              <HumText type="meta" color={colors.textPrimary}>
                {t("session.serial-spare.bin")}
              </HumText>
              <HumText type="body" color={colors.textPrimary}>
                {spare.return_bin}
              </HumText>
              <HumText type="meta" color={colors.textPrimary}>
                {t("session.serial-spare.projected")}
              </HumText>
              <HumText type="body" color={colors.textPrimary} mono>
                {spare.projected_available}
              </HumText>
            </>
          )}
          {spare.state.kind === "failed" && (
            <HumText type="body" color={colors.textPrimary}>
              {t("session.serial-spare.failedHelp")}
            </HumText>
          )}
          {!online && (
            <HumText type="body" color={colors.textPrimary}>
              {t(
                spare.eligibility.release
                  ? "session.serial-spare.releaseOffline"
                  : "session.serial-spare.offline",
              )}
            </HumText>
          )}
          {inspect && (
            <>
              <HumText type="meta" color={colors.textPrimary}>
                {t("session.serial-spare.result")}
              </HumText>
              <View style={styles.choices} accessibilityRole="radiogroup">
                {(["pass", "fail"] as const).map((outcome) => (
                  <Pressable
                    key={outcome}
                    accessibilityRole="radio"
                    accessibilityState={{
                      checked: choice === outcome,
                      disabled: busy || Boolean(retry),
                    }}
                    style={[
                      styles.choice,
                      {
                        borderColor:
                          choice === outcome
                            ? colors.textPrimary
                            : colors.hairline,
                      },
                    ]}
                    disabled={busy || Boolean(retry)}
                    onPress={() => setChoice(outcome)}
                  >
                    <HumText type="row-title" color={colors.textPrimary}>
                      {t(`session.serial-spare.${outcome}`)}
                    </HumText>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {message && (
            <HumText
              type="body"
              color={colors.textPrimary}
              accessibilityLiveRegion="assertive"
            >
              {t(`session.serial-spare.${message}`)}
            </HumText>
          )}
        </ScrollView>
        {(inspect || release) && (
          <View style={styles.footer}>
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
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  section: { gap: spacing.sm },
  row: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: spacing.sm },
  body: { gap: spacing.md, padding: spacing.lg },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  choice: {
    minHeight: 48,
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
  },
  footer: { padding: spacing.lg },
});
