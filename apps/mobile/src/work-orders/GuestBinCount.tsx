import { t } from "@hum/i18n/mobile";
import type { AssignedBinCount } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { PartsApi } from "../parts/api.ts";
import { BinCountSheet } from "../parts/BinCountSheet";
import { stockCopy } from "../parts/copy.ts";
import { VendorButton } from "../parts/vendor-controls";
import { HumText, useShell } from "../shell/ui";
import { Panel } from "./next/kit";
import { StepButton, StepNote } from "./next/steps-kit";
import { BinLine, PartLine } from "./next/steps-parts";

const title = t("mobile.work-orders.guestBinCount.title");
const countState = {
  ready: t("mobile.work-orders.guestBinCount.ready"),
  review: t("mobile.work-orders.guestBinCount.review"),
  recorded: stockCopy.binCount.recorded,
  rejected: t("mobile.work-orders.guestBinCount.rejected"),
};

export function GuestBinCount({
  order,
  site,
  siteName,
  api,
  online,
  syncedAt,
}: {
  order: string;
  site: string;
  siteName: string;
  api: PartsApi;
  online: boolean;
  syncedAt?: number | null;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const [confirmed, setConfirmed] = useState<AssignedBinCount | null>(null);
  const [, setReadRevision] = useState(0);
  const [form, setForm] = useState<AssignedBinCount | null>(null);
  const [opening, setOpening] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const read = useCallback(
    async (signal?: AbortSignal) => {
      const answer = await api.assignedBinCount?.(order, signal);
      if (!answer || signal?.aborted) return null;
      if (answer.kind === "unreachable") return null;
      const fresh = answer.kind === "ok" ? answer.value : null;
      setConfirmed(null);
      setReadRevision((revision) => revision + 1);
      setForm((open) =>
        fresh?.id === open?.id && fresh?.state === "ready" ? open : null,
      );
      return fresh;
    },
    [api, order],
  );
  const refreshAfterSync = useCallback(
    (signal: AbortSignal) => {
      if (online) void read(signal);
    },
    [online, read, syncedAt],
  );
  useEffect(() => {
    const controller = new AbortController();
    refreshAfterSync(controller.signal);
    return () => controller.abort();
  }, [refreshAfterSync]);

  const submit = api.submitBinCount;
  const cached = api.cachedAssignedBinCount?.(order);
  const count = cached && confirmed?.id === cached.id ? confirmed : cached;
  if (!count || !submit || signedOut) return null;
  const pending = api.assignedCountPending?.(count.id) ?? false;
  const state = pending ? stockCopy.binCount.pending : countState[count.state];
  const open = async () => {
    setOpening(true);
    const fresh = online ? await read() : api.cachedAssignedBinCount?.(order);
    if (fresh?.state === "ready") setForm(fresh);
    setOpening(false);
  };
  return (
    <View style={next ? styles.nextGroup : styles.group}>
      <HumText type="title-section" color={colors.textPrimary}>
        {title}
      </HumText>
      {next ? (
        <Panel kind="lead">
          <PartLine name={count.part_name} />
          <BinLine place={`${count.storeroom_name} · ${count.bin_name}`} />
          <StepNote
            icon={
              pending
                ? "clock"
                : count.state === "recorded"
                  ? "check"
                  : count.state === "ready"
                    ? "checklist"
                    : "alert"
            }
          >
            {state}
          </StepNote>
          {count.state === "ready" && !pending ? (
            <StepButton
              label={stockCopy.binCount.action}
              disabled={opening}
              onPress={() => void open()}
            />
          ) : null}
        </Panel>
      ) : (
        <>
          <HumText type="body" color={colors.textPrimary}>
            {count.part_name} · {count.storeroom_name} · {count.bin_name}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {state}
          </HumText>
          {count.state === "ready" && !pending ? (
            <VendorButton disabled={opening} onPress={() => void open()}>
              {stockCopy.binCount.action}
            </VendorButton>
          ) : null}
        </>
      )}
      {form?.id === count.id ? (
        <BinCountSheet
          siteId={site}
          siteName={siteName}
          part={form.part_name}
          bin={{ ...form, id: form.bin_id }}
          version={form.balance_version}
          assignmentId={form.id}
          send={submit}
          queue={(at, bin, input) =>
            api.queueBinCount?.(at, bin, input, order) ?? false
          }
          online={online}
          onClose={() => {
            setForm(null);
            if (online) void read();
          }}
          onSaved={(outcome) => {
            setForm(null);
            if (outcome !== "pending") {
              setConfirmed({
                ...form,
                state: outcome === "posted" ? "recorded" : "review",
              });
              void read();
            }
          }}
          onSignedOut={() => {
            setForm(null);
            setSignedOut(true);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { padding: spacing.md, gap: spacing.sm },
  nextGroup: { gap: spacing.sm },
});
