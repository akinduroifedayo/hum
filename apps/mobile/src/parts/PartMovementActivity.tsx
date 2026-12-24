import { t } from "@hum/i18n/session";
import {
  type PartSummary,
  type PartUsageMode,
  type PartUsageMovement,
  type PartUsagePage,
  partMovementCostLabel,
  partUsagePath,
  partUsagePeriod,
  purchaseCopy,
  type SuggestedUsageScope,
  siteDayTime,
  siteToday,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { OptionSheet, SecondaryAction } from "../asset-types/ui";
import { DateRow } from "../auth/DateField";
import { HumText, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";

const modes = [
  { id: "activity", label: t("session.partUsage.activity") },
  { id: "all", label: t("session.partUsage.all") },
  { id: "usage", label: t("session.partUsage.usage") },
] as const;

function MovementRow({
  row,
  zone,
  unit,
  onOpenWorkOrder,
}: {
  row: PartUsageMovement;
  zone: string;
  unit: string;
  onOpenWorkOrder?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const original = row.originalIssue;
  const { colors } = useShell();
  const happened = siteDayTime(row.madeAt, zone);
  const posted = siteDayTime(row.postedAt, zone);
  const quantity = row.kind === "issue" ? `−${row.quantity}` : row.quantity;
  return (
    <View style={[styles.row, { borderColor: colors.hairline }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={styles.stack}
      >
        <HumText type="row-title" color={colors.textPrimary}>
          {t(`session.partUsage.${row.kind}`)}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {happened}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {quantity} {unit} · {row.place} / {row.bin}
        </HumText>
      </Pressable>
      {expanded && (
        <View style={styles.stack}>
          {row.workOrderCode &&
            (onOpenWorkOrder && row.workOrderId ? (
              <SecondaryAction
                label={row.workOrderCode}
                onPress={() => {
                  if (row.workOrderId) onOpenWorkOrder(row.workOrderId);
                }}
              />
            ) : (
              <HumText type="meta" color={colors.textSecondary}>
                {row.workOrderCode}
              </HumText>
            ))}
          {row.assetName && (
            <HumText type="meta" color={colors.textSecondary}>
              {row.assetName}
            </HumText>
          )}
          {row.kind !== "receipt" && row.sourceRef && (
            <HumText type="meta" color={colors.textSecondary}>
              {row.sourceRef}
            </HumText>
          )}
          {original && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showOriginal }}
                onPress={() => setShowOriginal(!showOriginal)}
              >
                <HumText type="row-title" color={colors.textPrimary}>
                  {t("session.partUsage.originalIssue")}
                </HumText>
              </Pressable>
              {showOriginal && (
                <View style={styles.stack}>
                  <HumText type="meta" color={colors.textSecondary}>
                    {siteDayTime(original.madeAt, zone)} · {original.quantity}{" "}
                    {unit}
                  </HumText>
                  {original.amount !== null && original.currency && (
                    <HumText type="meta" color={colors.textSecondary}>
                      {t("session.partUsage.postedCost")} {original.amount}{" "}
                      {original.currency}
                    </HumText>
                  )}
                </View>
              )}
            </>
          )}
          {row.amount !== null && row.currency && (
            <HumText type="meta" color={colors.textSecondary}>
              {partMovementCostLabel(row)} {row.amount} {row.currency}
            </HumText>
          )}
          {happened !== posted && (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.partUsage.posted", { time: posted })}
            </HumText>
          )}
          {row.countedInId && (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.partUsage.counted")}
            </HumText>
          )}
          {row.pending && (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.partUsage.pending")}
            </HumText>
          )}
        </View>
      )}
    </View>
  );
}

export function PartMovementActivity({
  site,
  part,
  zone,
  online,
  read,
  onSignedOut,
  onOpenWorkOrder,
  suggestedUsage,
  children,
}: {
  site: string;
  part: PartSummary;
  zone: string;
  online: boolean;
  read: NonNullable<PartsApi["partUsage"]>;
  onSignedOut: () => void;
  onOpenWorkOrder?: (id: string) => void;
  suggestedUsage?: SuggestedUsageScope;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const [mode, setMode] = useState<PartUsageMode | null>(
    suggestedUsage ? "usage" : null,
  );
  const [room, setRoom] = useState(
    suggestedUsage?.room ?? part.storerooms[0]?.id ?? "",
  );
  const [from, setFrom] = useState(suggestedUsage?.from ?? "");
  const [through, setThrough] = useState(suggestedUsage?.through ?? "");
  const [picker, setPicker] = useState<"mode" | "room" | null>(null);
  const [loaded, setLoaded] = useState<{
    path: string;
    page: PartUsagePage;
    at: string;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const period =
    suggestedUsage &&
    from === suggestedUsage.from &&
    through === suggestedUsage.through
      ? { from: suggestedUsage.start, until: suggestedUsage.end }
      : partUsagePeriod(from, through, zone);
  const scope =
    mode && period && room ? { mode, storeroom: room, ...period } : null;
  const path = scope ? partUsagePath(site, part.id, scope) : null;
  const view = loaded?.path === path ? loaded : null;
  const pickedMode = modes.find((item) => item.id === (mode ?? "activity"));
  const pickedRoom = part.storerooms.find((item) => item.id === room);

  useEffect(() => () => abort.current?.abort(), []);

  function reset() {
    abort.current?.abort();
    setLoaded(null);
    setLoading(false);
    setFailure(null);
  }

  const loadSuggestion = useEffectEvent(() => {
    void load();
  });
  useEffect(() => {
    if (suggestedUsage) loadSuggestion();
  }, [suggestedUsage]);

  async function load(older = false) {
    if (!online || loading) return;
    if (!path || !scope) {
      setFailure(t("session.partUsage.invalidPeriod"));
      return;
    }
    const cursor = older ? view?.page.nextCursor : null;
    abort.current?.abort();
    const request = new AbortController();
    abort.current = request;
    setFailure(null);
    setLoading(true);
    const result = await read(
      site,
      part.id,
      scope,
      cursor ?? undefined,
      request.signal,
    );
    if (request.signal.aborted) return;
    setLoading(false);
    if (result.kind !== "ok") {
      if (result.kind === "refused") {
        setLoaded(null);
        if (
          result.error.error === "signed_out" ||
          result.error.error === "session_ended"
        )
          onSignedOut();
      }
      setFailure(t("session.partUsage.unavailable"));
      return;
    }
    const page = result.value;
    setLoaded({
      path,
      at: new Date().toISOString(),
      page: {
        ...page,
        movements:
          cursor && view
            ? [...view.page.movements, ...page.movements]
            : page.movements,
      },
    });
  }

  return (
    <View style={styles.stack}>
      <SecondaryAction
        label={pickedMode?.label ?? t("session.partUsage.activity")}
        spoken={t("session.partUsage.stockMovements")}
        onPress={() => setPicker("mode")}
      />
      {picker === "mode" && (
        <OptionSheet
          title={t("session.partUsage.stockMovements")}
          options={modes}
          selected={mode ?? "activity"}
          onPick={(id) => {
            reset();
            setMode(id === "all" || id === "usage" ? id : null);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {mode === null ? (
        children
      ) : (
        <>
          {pickedRoom ? (
            <>
              <HumText type="meta" color={colors.textSecondary}>
                {t("session.partUsage.place")}
              </HumText>
              <SecondaryAction
                label={pickedRoom.name}
                onPress={() => setPicker("room")}
              />
              <Panel>
                <DateRow
                  label={t("session.partUsage.from")}
                  value={from}
                  empty={purchaseCopy.unknown}
                  today={siteToday(new Date(), zone)}
                  disabled={!online}
                  onChange={(day) => {
                    reset();
                    setFrom(day);
                  }}
                  onClear={() => {
                    reset();
                    setFrom("");
                  }}
                />
                <DateRow
                  label={t("session.partUsage.through")}
                  value={through}
                  empty={purchaseCopy.unknown}
                  today={siteToday(new Date(), zone)}
                  disabled={!online}
                  onChange={(day) => {
                    reset();
                    setThrough(day);
                  }}
                  onClear={() => {
                    reset();
                    setThrough("");
                  }}
                />
              </Panel>
              {online && !loading && (
                <SecondaryAction
                  label={t("session.partUsage.show")}
                  onPress={() => void load()}
                />
              )}
            </>
          ) : (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.partUsage.unplaced")}
            </HumText>
          )}
          {loading && (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.openingBalance.loading")}
            </HumText>
          )}
          {failure && (
            <HumText type="meta" color={colors.textSecondary}>
              {failure}
            </HumText>
          )}
          {!online && (
            <HumText type="meta" color={colors.textSecondary}>
              {view
                ? t("session.partUsage.cached", {
                    time: siteDayTime(view.at, zone),
                  })
                : t("session.openingBalance.offline")}
            </HumText>
          )}
          {view && mode === "usage" && (
            <View style={styles.stack}>
              {[
                [t("session.partUsage.issued"), view.page.usage.issued],
                [t("session.partUsage.returned"), view.page.usage.returned],
                [t("session.partUsage.netUsed"), view.page.usage.netUsed],
              ].map(([label, value]) => (
                <View key={label}>
                  <HumText type="meta" color={colors.textSecondary}>
                    {label}
                  </HumText>
                  <HumText type="row-title" color={colors.textPrimary} mono>
                    {value} {part.stock_unit}
                  </HumText>
                </View>
              ))}
            </View>
          )}
          {view?.page.movements.length === 0 && (
            <HumText type="meta" color={colors.textSecondary}>
              {t("session.partUsage.empty")}
            </HumText>
          )}
          {view?.page.movements.map((row) => (
            <MovementRow
              key={`${row.kind}/${row.id}`}
              row={row}
              zone={zone}
              unit={part.stock_unit}
              onOpenWorkOrder={onOpenWorkOrder}
            />
          ))}
          {view?.page.nextCursor && online && !loading && (
            <SecondaryAction
              label={t("session.partUsage.older")}
              onPress={() => void load(true)}
            />
          )}
        </>
      )}
      {picker === "room" && (
        <OptionSheet
          title={t("session.partUsage.place")}
          options={part.storerooms.map((item) => ({
            id: item.id,
            label: item.name,
          }))}
          selected={room}
          onPick={(id) => {
            reset();
            setRoom(id);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.sm },
  row: {
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
});
