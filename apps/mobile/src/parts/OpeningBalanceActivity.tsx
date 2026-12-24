import { t } from "@hum/i18n/session";
import {
  type OpeningBalanceBatch,
  openingBalanceDate,
  openingBalanceFormats,
  type PartSummary,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { SecondaryAction } from "../asset-types/ui";
import { HumText, useShell } from "../shell/ui";
import { Notice, Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { Fact, FoldRow, Quiet } from "./facts";

export function OpeningBalanceActivity({
  api,
  siteId,
  part,
  online,
  writes,
  timeZone,
  onSignedOut,
  onDetailLoaded,
}: {
  api: PartsApi;
  siteId: string;
  part: PartSummary;
  online: boolean;
  writes: number;
  timeZone: string | undefined;
  onSignedOut: () => void;
  onDetailLoaded: (part: PartSummary) => void;
}) {
  const { colors } = useShell();
  const partId = part.id;
  const [batches, setBatches] = useState<readonly OpeningBalanceBatch[] | null>(
    null,
  );
  const [status, setStatus] = useState<
    "loading" | "ready" | "failed" | "denied"
  >("loading");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setReload((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!online) return;
    const abort = new AbortController();
    setStatus("loading");
    void api
      .openingBalanceActivity(siteId, partId, abort.signal)
      .then(async (result) => {
        if (abort.signal.aborted) return;
        if (result.kind === "unreachable") {
          setStatus("failed");
          return;
        }
        if (result.kind === "refused") {
          setBatches(null);
          const { error } = result.error;
          if (error === "signed_out" || error === "session_ended") {
            setStatus("denied");
            onSignedOut();
          } else {
            setStatus(
              error === "role_refused" || error === "not_found"
                ? "denied"
                : "failed",
            );
          }
          return;
        }
        setBatches(result.value);
        setStatus("ready");
        const detail = await api.detail(siteId, partId);
        if (!abort.signal.aborted && detail.kind === "ok")
          onDetailLoaded(detail.value.part);
      });
    return () => abort.abort();
  }, [
    api,
    online,
    onDetailLoaded,
    onSignedOut,
    partId,
    reload,
    siteId,
    writes,
  ]);

  if (status === "denied") return null;
  if (!online && !batches?.length)
    return <Quiet>{t("session.openingBalance.offline")}</Quiet>;
  if (status === "loading" && batches === null)
    return <Quiet>{t("session.openingBalance.loading")}</Quiet>;
  if (!batches?.length && status !== "failed") return null;
  return (
    <View style={styles.activity}>
      {online && status === "failed" ? (
        <Notice
          icon="alert"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={t("session.openingBalance.failed")}
          action={
            <SecondaryAction
              label={t("session.openingBalance.retry")}
              onPress={() => setReload(reload + 1)}
            />
          }
        />
      ) : null}
      {!online && batches?.length ? (
        <Quiet>{t("session.openingBalance.cached")}</Quiet>
      ) : null}
      {batches?.length && (status !== "failed" || !online) ? (
        <Panel>
          {batches.map((batch) => (
            <Batch
              key={batch.id}
              batch={batch}
              stockUnit={part.stock_unit}
              timeZone={timeZone}
            />
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

function Batch({
  batch,
  stockUnit,
  timeZone,
}: {
  batch: OpeningBalanceBatch;
  stockUnit: string;
  timeZone: string | undefined;
}) {
  const { colors, type } = useShell();
  const [expanded, setExpanded] = useState(false);
  const { money, quantity } = openingBalanceFormats(batch.currency);
  return (
    <FoldRow
      title={t("session.openingBalance.title")}
      lines={[openingBalanceDate(batch.postedAt, timeZone)]}
      open={expanded}
      onPress={() => setExpanded(!expanded)}
    >
      <Fact
        label={t("session.openingBalance.value")}
        value={money(batch.siteOpeningValue)}
      />
      <Fact
        label={t("session.openingBalance.average")}
        value={money(batch.averagePerStockUnit)}
      />
      {batch.storerooms.map((room) => (
        <View key={room.id} style={styles.room}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {room.name}
          </HumText>
          {room.bins.map((bin) => (
            <View key={bin.id}>
              <Quiet>{bin.name}</Quiet>
              {bin.lines.map((line) => (
                <HumText
                  key={line.id}
                  type="body-large"
                  text={type.fact}
                  tabular
                  color={colors.textPrimary}
                >
                  {t("session.openingBalance.line", {
                    quantity: t("session.openingBalance.quantity", {
                      quantity: quantity(line.quantity),
                      unit: stockUnit,
                    }),
                    cost: money(line.unitCost),
                    value: money(line.value),
                  })}
                </HumText>
              ))}
            </View>
          ))}
        </View>
      ))}
    </FoldRow>
  );
}

const styles = StyleSheet.create({
  activity: { gap: spacing.sm },
  room: {
    gap: spacing.sm,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
});
