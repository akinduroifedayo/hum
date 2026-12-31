import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  plannedLabel,
  siteDayTime,
  spokenText,
  stopLasted,
  stopLine,
  stopSpan,
  stopStart,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type Ref, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
} from "../asset-types/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { stateTag } from "../locations/view.ts";
import { OwnInsets } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import { ListRow, PanelRow, StatusLine } from "../work-orders/blocks";
import { codeOf } from "../work-orders/model.ts";
import type {
  PhoneWorkOrders,
  WorkAssetRef,
} from "../work-orders/WorkOrdersScreen";
import { DowntimeForm, type StopMode } from "./DowntimePanel";
import type { PhoneStop } from "./downtime.ts";
import { stopRights } from "./stops.ts";

/** Rows an asset's page lists before `All stops`. */
const LATEST = 3;
const MINUTE = 60_000;

/** The time now, moving on while something counts up. */
function useClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), MINUTE / 4);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

const orderLabel = (order: PhoneWorkOrders["orders"][number]) =>
  `${codeOf(order)} · ${creditedWords(order.title, order.title_by)}`;

/** One form about a stop, with the work orders this person may add it to. */
function StopForm({
  data,
  asset,
  mode,
  stop,
  orderId,
  onClose,
}: {
  data: PhoneWorkOrders;
  asset: WorkAssetRef;
  mode: StopMode;
  stop: PhoneStop | null;
  orderId?: string | undefined;
  onClose: () => void;
}) {
  const { linkable } = stopRights(data, asset);
  return (
    <DowntimeForm
      mode={mode}
      asset={asset}
      interval={stop}
      orderId={orderId}
      orders={linkable.map((order) => ({
        id: order.id,
        label: orderLabel(order),
      }))}
      timeZone={data.timeZone}
      actions={data.downtime}
      onClose={onClose}
    />
  );
}

/**
 * Under `Report a problem`, for a person who may record a stop without a work
 * order (#1734): `Record downtime`, or while the machine is stopped, for how
 * long and `Record restart`.
 */
export function StopLead({
  data,
  assetId,
}: {
  data: PhoneWorkOrders;
  assetId: string;
}) {
  const { colors, type } = useShell();
  const [mode, setMode] = useState<StopMode | null>(null);
  const asset = data.assets.find((a) => a.id === assetId);
  const latest = data.stopsOf?.(assetId)[0];
  const running = latest && latest.restarted_at === null ? latest : null;
  const now = useClock(running !== null);
  if (!asset || !stopRights(data, asset).granted) return null;
  return (
    <View style={styles.lead}>
      {running ? (
        <View style={styles.sign} accessibilityLiveRegion="polite">
          <StatusLine
            icon="alert"
            label={t("mobile.assets.AssetDetails.AssetRow.label")}
            color={colors.redlineText}
          />
          <HumText
            type="body-large"
            text={type.fact}
            tabular
            color={colors.textSecondary}
          >
            {stopLasted(running, now)}
          </HumText>
        </View>
      ) : null}
      <PrimaryButton
        tone="secondary"
        label={
          running
            ? t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.2")
            : t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.3")
        }
        onPress={() => setMode(running ? "restart" : "stop")}
      />
      {mode ? (
        <StopForm
          data={data}
          asset={asset}
          mode={mode}
          stop={running}
          onClose={() => setMode(null)}
        />
      ) : null}
    </View>
  );
}

/** A machine's stops on its page: the one running now, the latest, then all of them. */
export function StopsSection({
  data,
  asset,
  orderId,
  onOpenOrder,
}: {
  data: PhoneWorkOrders;
  asset: WorkAssetRef;
  /** The one work order this person records stops on here. */
  orderId?: string | undefined;
  /** One opened from a stop's sheet brings `back`: VoiceOver's way to its row. */
  onOpenOrder: (id: string, back?: () => void) => void;
}) {
  const { colors, type } = useShell();
  const [mode, setMode] = useState<StopMode | null>(null);
  const [open, setOpen] = useState<StopsOpen | null>(null);
  /** What the sheet was opened from: a stop's ID, or `all`. */
  const openedFrom = useRef("");
  const opener = useRef<HostInstance>(null);
  const openerRef = (from: string) =>
    from === openedFrom.current ? opener : undefined;
  const show = (start: StopsOpen) => {
    openedFrom.current = start.kind === "stop" ? start.id : start.kind;
    setOpen(start);
  };
  const stops = data.stopsOf?.(asset.id) ?? [];
  const running = stops[0]?.restarted_at === null ? stops[0] : null;
  const past = running ? stops.slice(1) : stops;
  const now = useClock(running !== null);
  const rights = stopRights(data, asset);
  const does = running && rights.on(running);
  const records = !running && !rights.granted && orderId !== undefined;
  if (stops.length === 0 && !records) return null;
  const line = running && stopLine(running, data.timeZone);
  const unsent = stops.some(
    (stop) =>
      stop.sync !== "synced" &&
      stop.sync !== "needs_review" &&
      !stop.work_order_id,
  );
  return (
    <Section
      flush
      title={t("mobile.stops.title")}
      foot={unsent ? t("mobile.stops.sendsLater") : undefined}
    >
      {running && line && does ? (
        <PanelRow key="now" style={styles.now}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
          >
            {t("mobile.stops.now")}
          </HumText>
          <HumText
            type="body"
            text={type.fact}
            tabular
            color={colors.textPrimary}
            accessibilityLabel={spokenText(line.spoken)}
          >
            {line.shown}
          </HumText>
          <StopSync stop={running} />
          {does.restart && !rights.granted ? (
            <SecondaryAction
              label={t(
                "mobile.assets.DowntimePanel.AssetDowntimePanel.label.2",
              )}
              onPress={() => setMode("restart")}
            />
          ) : null}
          {does.order ? (
            <TextButton
              align="start"
              label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label")}
              onPress={() => does.order && onOpenOrder(does.order.id)}
            />
          ) : null}
          <TextButton
            align="start"
            label={t("mobile.stops.open")}
            ref={openerRef(running.id)}
            onPress={() => show({ kind: "stop", id: running.id })}
          />
          {rights.granted ? (
            <TextButton
              align="start"
              label={t("mobile.stops.earlier")}
              onPress={() => setMode("earlier")}
            />
          ) : null}
        </PanelRow>
      ) : null}
      {past.slice(0, LATEST).map((stop) => (
        <StopRow
          key={stop.id}
          stop={stop}
          timeZone={data.timeZone}
          now={now}
          pressRef={openerRef(stop.id)}
          onPress={() => show({ kind: "stop", id: stop.id })}
        />
      ))}
      {past.length > 0 ? (
        <PanelRow key="all">
          <TextButton
            align="start"
            label={t("mobile.stops.all")}
            ref={openerRef("all")}
            onPress={() => show({ kind: "all" })}
          />
        </PanelRow>
      ) : null}
      {records ? (
        <PanelRow key="record">
          <SecondaryAction
            label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.3")}
            onPress={() => setMode("stop")}
          />
        </PanelRow>
      ) : null}
      {mode ? (
        <StopForm
          key="form"
          data={data}
          asset={asset}
          mode={mode}
          stop={running ?? null}
          orderId={mode === "stop" ? orderId : undefined}
          onClose={() => setMode(null)}
        />
      ) : null}
      {open ? (
        <StopsSheet
          key="sheet"
          data={data}
          assetId={asset.id}
          start={open}
          onOpenOrder={(id) => {
            setOpen(null);
            onOpenOrder(id, () => {
              const node = findNodeHandle(opener.current);
              if (node) AccessibilityInfo.setAccessibilityFocus(node);
            });
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </Section>
  );
}

/** Where a stop this phone recorded has got to; nothing once Hum has it. */
function StopSync({ stop }: { stop: PhoneStop }) {
  const { colors } = useShell();
  if (stop.sync === "synced") return null;
  const wrong = stop.sync === "needs_review";
  return (
    <StatusLine
      size="row"
      icon={wrong ? "alert" : "clock"}
      label={stateTag(stop.sync).label}
      color={wrong ? colors.redlineText : colors.amberText}
    />
  );
}

function StopRow({
  stop,
  timeZone,
  now,
  pressRef,
  onPress,
}: {
  stop: PhoneStop;
  timeZone: string;
  now: number;
  pressRef?: Ref<HostInstance> | undefined;
  onPress: () => void;
}) {
  const start = stopStart(stop, timeZone);
  const lasted = stopLasted(stop, now);
  const planned = plannedLabel(stop.planned);
  return (
    <ListRow
      title={start}
      titleLines="wrap"
      figure={lasted}
      under={planned}
      state={<StopSync stop={stop} />}
      label={[start, lasted, planned].join(", ")}
      pressRef={pressRef}
      onPress={onPress}
    />
  );
}

type StopsOpen = { kind: "all" } | { kind: "stop"; id: string };

/**
 * One stop, or every stop of a machine and then one of them (#1734). A work
 * order this person can't open isn't mentioned. `onOpenOrder` closes the sheet.
 */
export function StopsSheet({
  data,
  assetId,
  start,
  onOpenOrder,
  onClose,
}: {
  data: PhoneWorkOrders;
  assetId: string;
  start: StopsOpen;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}) {
  const [at, setAt] = useState(start);
  const asset = data.assets.find((a) => a.id === assetId);
  const stops = data.stopsOf?.(assetId) ?? [];
  const now = useClock(stops[0]?.restarted_at === null);
  const stop = at.kind === "stop" && stops.find(({ id }) => id === at.id);
  const listed = start.kind === "all" && at.kind === "stop";
  const back = listed ? () => setAt(start) : onClose;
  const opened = useRef(false);
  const openOrder = (id: string) => {
    if (opened.current) return;
    opened.current = true;
    onOpenOrder(id);
  };
  return (
    <FormSheet
      title={t("mobile.assets.DowntimePanel.DowntimeForm.title", {
        name: asset?.name ?? "",
      })}
      dismiss={{
        label: listed ? t("mobile.stops.all") : t("mobile.stops.close"),
        back: listed,
      }}
      onClose={back}
      androidSystemInsets
    >
      {at.kind === "all" ? (
        <Section flush>
          {stops.map((each) => (
            <StopRow
              key={each.id}
              stop={each}
              timeZone={data.timeZone}
              now={now}
              onPress={() => setAt({ kind: "stop", id: each.id })}
            />
          ))}
        </Section>
      ) : stop && asset ? (
        <OneStop
          data={data}
          asset={asset}
          stop={stop}
          now={now}
          onOpenOrder={openOrder}
        />
      ) : (
        <Section flush>
          <InfoRow plain label={t("mobile.stops.notHere")} />
        </Section>
      )}
    </FormSheet>
  );
}

function OneStop({
  data,
  asset,
  stop,
  now,
  onOpenOrder,
}: {
  data: PhoneWorkOrders;
  asset: WorkAssetRef;
  stop: PhoneStop;
  now: number;
  onOpenOrder: (id: string) => void;
}) {
  const { colors, type } = useShell();
  const [mode, setMode] = useState<StopMode | null>(null);
  const [linking, setLinking] = useState(false);
  const rights = stopRights(data, asset);
  const does = rights.on(stop);
  const { order } = does;
  return (
    <>
      <View>
        <HumText
          type="title-page"
          tabular
          accessibilityRole="header"
          color={colors.textPrimary}
        >
          {stopLasted(stop, now)}
        </HumText>
        <HumText
          type="body-large"
          text={type.fact}
          tabular
          color={colors.textSecondary}
        >
          {stopSpan(stop, data.timeZone)}
        </HumText>
        <StopSync stop={stop} />
      </View>
      <Section flush>
        <InfoRow
          plain
          label={t("mobile.stops.planned")}
          value={plannedLabel(stop.planned)}
        />
        <InfoRow
          plain
          label={t("mobile.stops.recordedBy")}
          value={
            stop.recorded_by ?? (stop.version === 0 ? data.personName : "–")
          }
        />
        {stop.reached_at ? (
          <InfoRow
            plain
            label={t("mobile.stops.reachedHum")}
            value={siteDayTime(stop.reached_at, data.timeZone)}
          />
        ) : null}
        {order ? (
          <InfoRow
            label={t("mobile.stops.workOrder")}
            detail={orderLabel(order)}
            onPress={() => onOpenOrder(order.id)}
          />
        ) : null}
      </Section>
      <View style={styles.actions}>
        {does.restart ? (
          <PrimaryButton
            tone="secondary"
            label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.2")}
            onPress={() => setMode("restart")}
          />
        ) : null}
        {does.link ? (
          <PrimaryButton
            tone="secondary"
            label={t("mobile.stops.link")}
            onPress={() => setLinking(true)}
          />
        ) : null}
        {does.correct ? (
          <PrimaryButton
            tone="secondary"
            label={t("mobile.assets.DowntimePanel.AssetDowntimePanel.label.4")}
            onPress={() => setMode("correct")}
          />
        ) : null}
        {does.unlink ? (
          <PrimaryButton
            tone="secondary"
            label={t("mobile.stops.unlink")}
            onPress={() => setMode("unlink")}
          />
        ) : null}
      </View>
      {linking ? (
        <OwnInsets>
          <OptionSheet
            title={t("mobile.stops.link")}
            options={rights.linkable.map((each) => ({
              id: each.id,
              label: orderLabel(each),
            }))}
            onPick={(work_order_id) => {
              setLinking(false);
              data.downtime.change(stop.id, {
                kind: "downtime_link",
                work_order_id,
              });
            }}
            onClose={() => setLinking(false)}
          />
        </OwnInsets>
      ) : null}
      {mode ? (
        <StopForm
          data={data}
          asset={asset}
          mode={mode}
          stop={stop}
          onClose={() => setMode(null)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  lead: { gap: spacing.md, marginTop: spacing.md },
  sign: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  now: { flexDirection: "column", alignItems: "stretch", gap: spacing.sm },
  actions: { gap: spacing.md },
});
