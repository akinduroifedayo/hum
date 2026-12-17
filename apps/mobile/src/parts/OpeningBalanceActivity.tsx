import { t } from "@hum/i18n/session";
import {
  type OpeningBalanceBatch,
  openingBalanceDate,
  openingBalanceFormats,
  type PartSummary,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";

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
    return (
      <View style={styles.status}>
        <HumText type="meta" color={colors.textSecondary}>
          {t("session.openingBalance.offline")}
        </HumText>
      </View>
    );
  if (status === "loading" && batches === null)
    return (
      <View style={styles.status}>
        <HumText type="meta" color={colors.textSecondary}>
          {t("session.openingBalance.loading")}
        </HumText>
      </View>
    );
  if (!batches?.length && status !== "failed") return null;
  return (
    <View style={styles.activity}>
      {online && status === "failed" ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          <HumText type="meta" color={colors.textSecondary}>
            {t("session.openingBalance.failed")}
          </HumText>
          <Pressable
            accessibilityRole="button"
            onPress={() => setReload(reload + 1)}
            style={styles.retry}
          >
            <HumText type="row-title" color={colors.brandViolet}>
              {t("session.openingBalance.retry")}
            </HumText>
          </Pressable>
        </View>
      ) : null}
      {!online && batches?.length ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("session.openingBalance.cached")}
        </HumText>
      ) : null}
      {status !== "failed" || !online
        ? batches?.map((batch) => (
            <Batch
              key={batch.id}
              batch={batch}
              stockUnit={part.stock_unit}
              timeZone={timeZone}
            />
          ))
        : null}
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
  const { colors } = useShell();
  const [expanded, setExpanded] = useState(false);
  const { money, quantity } = openingBalanceFormats(batch.currency);
  return (
    <View
      style={[
        styles.row,
        {
          borderColor: colors.hairline,
          backgroundColor: colors.surfaceElevated,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={styles.summary}
      >
        <View style={styles.summaryText}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("session.openingBalance.title")}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {openingBalanceDate(batch.postedAt, timeZone)}
          </HumText>
        </View>
        <View style={expanded ? styles.expanded : undefined}>
          <Icon name="chevron-down" size={16} color={colors.textSecondary} />
        </View>
      </Pressable>
      {expanded ? (
        <View style={[styles.detail, { borderTopColor: colors.hairline }]}>
          <View>
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.openingBalance.value")}
            </HumText>
            <HumText type="row-title" color={colors.textPrimary} mono>
              {money(batch.siteOpeningValue)}
            </HumText>
          </View>
          <View>
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.openingBalance.average")}
            </HumText>
            <HumText type="row-title" color={colors.textPrimary} mono>
              {money(batch.averagePerStockUnit)}
            </HumText>
          </View>
          {batch.storerooms.map((room) => (
            <View key={room.id}>
              <HumText
                type="row-title"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {room.name}
              </HumText>
              {room.bins.map((bin) => (
                <View
                  key={bin.id}
                  style={[styles.line, { borderBottomColor: colors.hairline }]}
                >
                  <HumText type="meta" color={colors.textSecondary}>
                    {bin.name}
                  </HumText>
                  {bin.lines.map((line) => (
                    <HumText
                      key={line.id}
                      type="body"
                      color={colors.textPrimary}
                      mono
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
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  activity: { gap: spacing.sm, marginTop: spacing.md },
  row: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    padding: spacing.md,
  },
  summaryText: { flex: 1 },
  expanded: { transform: [{ rotate: "180deg" }] },
  detail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
    padding: spacing.md,
  },
  line: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
  },
  status: {
    minHeight: 48,
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  retry: { alignSelf: "flex-start", minHeight: 48, justifyContent: "center" },
});
