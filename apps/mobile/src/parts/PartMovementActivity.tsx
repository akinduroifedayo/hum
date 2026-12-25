import { t } from "@hum/i18n/session";
import {
  type PartSummary,
  type PartUsageMode,
  type PartUsageMovement,
  type PartUsagePage,
  partMovementCostLabel,
  partUsagePath,
  partUsagePeriod,
  type SuggestedUsageScope,
  siteDayTime,
  siteToday,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet, SecondaryAction, TextAction } from "../asset-types/ui";
import { DateRow } from "../auth/DateField";
import { ChoiceField } from "../auth/ui";
import { Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { Fact, FoldRow, Quiet } from "./facts";

const modes = [
  { id: "activity", label: t("session.partUsage.activity") },
  { id: "all", label: t("session.partUsage.all") },
  { id: "usage", label: t("session.partUsage.usage") },
] as const;

/** `4.000` reads as `4`, as the same stock does on Details. */
function plainQuantity(quantity: string) {
  return quantity.includes(".") ? quantity.replace(/\.?0+$/, "") : quantity;
}

/** A movement's quantity with its sign: what left stock, or came into it. */
function signedQuantity(row: Pick<PartUsageMovement, "kind" | "quantity">) {
  const quantity = plainQuantity(row.quantity);
  if (Number(quantity) === 0) return quantity;
  if (quantity.startsWith("-")) return `−${quantity.slice(1)}`;
  return `${row.kind === "issue" ? "−" : "+"}${quantity}`;
}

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
  const happened = siteDayTime(row.madeAt, zone);
  const posted = siteDayTime(row.postedAt, zone);
  return (
    <FoldRow
      title={t(`session.partUsage.${row.kind}`)}
      figure={`${signedQuantity(row)} ${unit}`}
      lines={[happened, `${row.place} / ${row.bin}`]}
      open={expanded}
      onPress={() => setExpanded(!expanded)}
    >
      <View style={styles.detail}>
        {row.workOrderCode &&
          (onOpenWorkOrder && row.workOrderId ? (
            <TextAction
              label={row.workOrderCode}
              onPress={() => {
                if (row.workOrderId) onOpenWorkOrder(row.workOrderId);
              }}
            />
          ) : (
            <Quiet>{row.workOrderCode}</Quiet>
          ))}
        {row.assetName && <Quiet>{row.assetName}</Quiet>}
        {row.kind !== "receipt" && row.sourceRef && (
          <Quiet>{row.sourceRef}</Quiet>
        )}
      </View>
      {original && (
        <FoldRow
          title={t("session.partUsage.originalIssue")}
          lines={[]}
          open={showOriginal}
          onPress={() => setShowOriginal(!showOriginal)}
        >
          <View style={styles.detail}>
            <Quiet>
              {siteDayTime(original.madeAt, zone)} ·{" "}
              {plainQuantity(original.quantity)} {unit}
            </Quiet>
            {original.amount !== null && original.currency && (
              <Quiet>
                {t("session.partUsage.postedCost")} {original.amount}{" "}
                {original.currency}
              </Quiet>
            )}
          </View>
        </FoldRow>
      )}
      <View style={styles.detail}>
        {row.amount !== null && row.currency && (
          <Quiet>
            {partMovementCostLabel(row)} {row.amount} {row.currency}
          </Quiet>
        )}
        {happened !== posted && (
          <Quiet>{t("session.partUsage.posted", { time: posted })}</Quiet>
        )}
        {row.countedInId && <Quiet>{t("session.partUsage.counted")}</Quiet>}
        {row.pending && <Quiet>{t("session.partUsage.pending")}</Quiet>}
      </View>
    </FoldRow>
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
      <ChoiceField
        label={t("session.partUsage.stockMovements")}
        value={pickedMode?.label ?? t("session.partUsage.activity")}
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
              <ChoiceField
                label={t("session.partUsage.place")}
                value={pickedRoom.name}
                onPress={() => setPicker("room")}
              />
              <Panel>
                <DateRow
                  label={t("session.partUsage.from")}
                  value={from}
                  empty={t("session.partUsage.chooseDay")}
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
                  empty={t("session.partUsage.chooseDay")}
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
            <Quiet>{t("session.partUsage.unplaced")}</Quiet>
          )}
          {loading && <Quiet live>{t("session.openingBalance.loading")}</Quiet>}
          {failure && <Quiet live>{failure}</Quiet>}
          {!online && (
            <Quiet>
              {view
                ? t("session.partUsage.cached", {
                    time: siteDayTime(view.at, zone),
                  })
                : t("session.openingBalance.offline")}
            </Quiet>
          )}
          {view && mode === "usage" && (
            <Panel>
              <Fact
                label={t("session.partUsage.issued")}
                value={`${plainQuantity(view.page.usage.issued)} ${part.stock_unit}`}
              />
              <Fact
                label={t("session.partUsage.returned")}
                value={`${plainQuantity(view.page.usage.returned)} ${part.stock_unit}`}
              />
              <Fact
                label={t("session.partUsage.netUsed")}
                value={`${plainQuantity(view.page.usage.netUsed)} ${part.stock_unit}`}
              />
            </Panel>
          )}
          {view?.page.movements.length === 0 && (
            <Quiet>{t("session.partUsage.empty")}</Quiet>
          )}
          {view?.page.movements.length ? (
            <Panel>
              {view.page.movements.map((row) => (
                <MovementRow
                  key={`${row.kind}/${row.id}`}
                  row={row}
                  zone={zone}
                  unit={part.stock_unit}
                  onOpenWorkOrder={onOpenWorkOrder}
                />
              ))}
            </Panel>
          ) : null}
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
  detail: { gap: spacing.unit, paddingHorizontal: phoneSizes.panel.padding },
});
