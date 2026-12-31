import { t } from "@hum/i18n/mobile";
import { type SimilarFix, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  AppState,
  useWindowDimensions,
  View,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { SourceLink } from "../pms/drafts/ui";
import { Layer } from "../pms/PmPages";
import { AiMark } from "../requests/AiMark";
import { requestsCopy } from "../requests/copy.ts";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { Screen, useBottomInset } from "../shell/frame";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { SheetHeader, useArrivalFocus } from "../sites/ui";
import { FactBox } from "./RecordTop";
import {
  answeredBasis,
  type Basis,
  basisOf,
  changedSince,
  currentFixes,
  fixText,
  heldFixes,
  liveFixes,
  type PhoneFix,
  problemWaits,
  type similarReader,
  visibleOrders,
  waitsToSend,
} from "./similar-fixes.ts";
import {
  followSummary,
  heldCopy,
  holdsSame,
  type Summaries,
  type SummaryShown,
  summaryTimes,
} from "./similar-summary.ts";
import { Lane, StepBones, StepButton } from "./step-blocks";
import type { WorkOrderNode } from "./store.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

type Reader = ReturnType<typeof similarReader>;

/**
 * Hum's list for this work order. A list lasts until the phone's own copy of
 * the work it could name changes, by a write here or a sync. Then Hum is asked
 * once more, one request at a time however much changes meanwhile.
 */
function useFixes(
  reader: Reader | undefined,
  data: PhoneWorkOrders,
  order: WorkOrderNode,
  online: boolean,
  viewer: string,
  foreground: RefObject<symbol | undefined>,
) {
  const sync = data.similar?.sync;
  const held = useRef({ data, order });
  useLayoutEffect(() => {
    held.current = { data, order };
  }, [data, order]);
  const [attempt, retry] = useState(0);
  const { id, site_id, asset_id, location_id, work_type, status } = order;
  const synced = order.version > 0;
  const question = useMemo(
    () => ({
      reader,
      viewer,
      id,
      site_id,
      asset_id,
      location_id,
      work_type,
      status,
      synced,
    }),
    [
      reader,
      viewer,
      id,
      site_id,
      asset_id,
      location_id,
      work_type,
      status,
      synced,
    ],
  );
  const request = useMemo(
    () => ({ question, online, attempt }),
    [question, online, attempt],
  );
  const [loaded, setLoaded] = useState<{
    request: typeof request;
    fixes: SimilarFix[] | null;
    basis: Basis;
    /** What the phone held when it could not ask again, so only a later change retries. */
    refusedAt?: Basis;
    syncFailure?: { interval: symbol };
  } | null>(null);
  const last = loaded?.request.question === question ? loaded : null;
  const stock = data.partIssueAccess?.revision;
  const detailsPending = last?.fixes?.some(({ id }) =>
    data.orders.some((w) => w.id === id && w.details_unsent),
  );
  // The phone rebuilds its orders after every write and sync, so nothing here
  // changes without them.
  const changed = useMemo(
    () =>
      last &&
      changedSince(last.refusedAt ?? last.basis, data, order, last.fixes ?? []),
    [last, data.orders, data.assets, stock, order.status_since],
  );
  const outdated =
    changed || (detailsPending && !last?.refusedAt) ? last : null;
  const mustSend = useRef(false);
  mustSend.current = !!(detailsPending || changed === "words");
  useEffect(() => {
    const { reader, id, synced } = request.question;
    if (!request.online || !synced || !reader) return;
    if (last?.request === request && !outdated) return;
    const control = new AbortController();
    const { signal } = control;
    const phone = () => held.current;
    const listable = (fixes: SimilarFix[]) =>
      liveFixes(phone().data, phone().order, fixes).length;
    const ask = async () => {
      // Words changed here have to reach Hum before it can list them.
      if (last?.fixes && (last.refusedAt || mustSend.current)) {
        const tapped = last.request.attempt !== request.attempt;
        let interval: symbol | undefined;
        const sent = await sync?.(signal, tapped ? "try-again" : "sync", () => {
          // Capture the interval before the sync helper defers updating the list.
          interval =
            AppState.currentState === "active" ? foreground.current : undefined;
        });
        if (signal.aborted) return;
        // A newer edit may still be queued even when this run succeeded.
        if (
          sent === false ||
          sent === null ||
          waitsToSend(phone().data.orders, last.fixes)
        ) {
          const { data, order } = phone();
          const { fixes } = last;
          const basis = answeredBasis(
            basisOf(data, order, fixes),
            data,
            order,
            fixes,
          );
          setLoaded({
            request,
            fixes,
            basis: last.basis,
            refusedAt: basis,
            ...(sent === false && interval && { syncFailure: { interval } }),
          });
          return;
        }
      } else if (
        last &&
        problemWaits(last.basis, phone().data, phone().order)
      ) {
        // Hum ranks by the problem it holds. If this can't send it, the list
        // is asked for again when it arrives.
        await sync?.(signal);
        if (signal.aborted) return;
      }
      const basis = () =>
        basisOf(phone().data, phone().order, last?.fixes ?? []);
      let asked = basis();
      const answer = await reader(id, signal);
      if (signal.aborted) return;
      let fixes = answer.kind === "ok" ? answer.value : null;
      if (fixes && listable(fixes) < Math.min(fixes.length, 3)) {
        const synced = await sync?.(signal);
        if (signal.aborted) return;
        if (!synced || listable(fixes) < Math.min(fixes.length, 3)) {
          asked = basis();
          const again = await reader(id, signal);
          if (signal.aborted) return;
          fixes = again.kind === "ok" ? again.value : null;
          if (fixes?.length && !listable(fixes)) fixes = null;
        }
      }
      const { data, order } = phone();
      setLoaded({
        request,
        fixes,
        basis: answeredBasis(asked, data, order, fixes ?? []),
      });
    };
    void ask();
    return () => control.abort();
  }, [request, outdated, sync, foreground]);
  const { fixes, partial, failed } = useMemo(() => {
    const settled = last?.request === request && !outdated;
    if (!last?.fixes)
      return { fixes: undefined, partial: false, failed: settled };
    // Keep the other rows in place while Hum gets the corrected details.
    const { current, partial } = currentFixes(
      data,
      order,
      last.fixes,
      last.basis,
    );
    return {
      fixes:
        current.length || (!last.refusedAt && !outdated && !partial)
          ? current
          : undefined,
      partial: partial || !!last.refusedAt,
      failed: settled && !!last.refusedAt,
    };
  }, [last, request, outdated, data, order]);
  return {
    fixes,
    partial,
    failed,
    refusal: failed ? last?.syncFailure : undefined,
    /** The list is all Hum gave, and the phone still holds that work as it did then. */
    whole:
      !!last?.fixes &&
      !last.refusedAt &&
      !changed &&
      fixes?.length === last.fixes.length &&
      !waitsToSend(data.orders, last.fixes),
    retry: () => retry((n) => n + 1),
  };
}

/**
 * The row on a work order, and the list it opens. The list, earlier records and
 * the lists those open are layers in the work order's own window: an iPhone
 * that has to close several windows in one step, as when access ends, can stop
 * answering touches.
 */
export function useSimilarFixes({
  data,
  order,
  online,
  record,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  online: boolean;
  record: (
    id: string,
    close: () => void,
    /** Closes everything over this work order. */
    closeAll: () => void,
  ) => ReactNode;
}) {
  const { colors, type, platform } = useShell();
  const reader = data.similar?.reader;
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const visible = useMemo(() => visibleOrders(data, order), [data, order]);
  const allowed = !!reader && visible.has(order.id);
  const viewer = [data.personId, data.guest, ...data.roles].join("/");
  const mode = !online ? "offline" : order.version > 0 ? "live" : "waiting";
  const shown = allowed && open;
  const nested = shown && selected && visible.has(selected) ? selected : null;
  const canAnnounce = platform === "ios" && mode === "live" && shown && !nested;
  const foreground = useRef<symbol | undefined>(undefined);
  useLayoutEffect(() => {
    if (!canAnnounce) return;
    foreground.current = Symbol();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") foreground.current = Symbol();
    });
    return () => {
      subscription.remove();
      foreground.current = undefined;
    };
  }, [canAnnounce]);
  const {
    fixes: live,
    partial,
    failed,
    refusal,
    whole,
    retry,
  } = useFixes(reader, data, order, online && allowed, viewer, foreground);
  const { local, heldBack } = useMemo(() => {
    if (mode === "live") return { local: [], heldBack: false };
    const now = new Date().toISOString();
    const held = heldFixes(data, order, now);
    // Work with an edit Hum doesn't have yet stays out, and the next takes its place.
    const heldBack = held.some(({ id }) => visible.get(id)?.details_unsent);
    return {
      local: heldBack
        ? heldFixes(data, order, now, (w) => !w.details_unsent)
        : held,
      heldBack,
    };
  }, [mode, data, order, visible]);
  const fixes = mode === "live" ? live : local;
  const summaries = data.similar?.summaries;
  const close = () => {
    select(null);
    setOpen(false);
  };
  // Someone else, or another role or site, starts from the work order.
  useEffect(() => close, [viewer, order.site_id]);
  useBack(close, shown);
  const listTitle = useArrivalFocus(shown ? order.id : undefined, false, null);
  const title = t("mobile.similar.title");
  const liveFailure = mode === "live" && failed;
  const seenRefusal = useRef<typeof refusal>(undefined);
  useEffect(() => {
    if (!refusal || seenRefusal.current === refusal) return;
    seenRefusal.current = refusal;
    // A refusal can settle before React commits the failure notice.
    if (
      canAnnounce &&
      refusal.interval === foreground.current &&
      AppState.currentState === "active" &&
      liveFailure
    )
      AccessibilityInfo.announceForAccessibility(t("mobile.similar.failed"));
  }, [refusal, canAnnounce, liveFailure]);
  const count = liveFailure
    ? t("mobile.similar.failed")
    : fixes === undefined || (mode === "live" && partial)
      ? t("mobile.similar.loading")
      : mode === "live" && !fixes.length
        ? t("mobile.similar.empty")
        : String(fixes.length);
  const asset = data.assets.find((a) => a.id === order.asset_id);
  const place = asset ?? data.places.find((p) => p.id === order.location_id);
  const name = data.assetTypes.find((a) => a.id === asset?.asset_type_id)?.name;
  const noun = name
    ? name.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLocaleLowerCase())
    : order.asset_id
      ? t("mobile.similar.asset")
      : t("mobile.similar.location");
  const context =
    place?.code && name
      ? t("mobile.similar.typed", { type: noun, code: place.code })
      : (place?.code ?? place?.name ?? noun);
  const row = allowed ? (
    <FactBox spoken={`${title}, ${count}`} onPress={() => setOpen(true)}>
      <Lane icon="history" line={type.fact.lineHeight} />
      <HumText
        type="body"
        text={type.fact}
        color={colors.textPrimary}
        style={{ flex: 1 }}
      >
        {title}{" "}
        {fixes === undefined || (mode === "live" && partial) ? "" : count}
      </HumText>
      <Lane icon="chevron-right" line={type.fact.lineHeight} />
    </FactBox>
  ) : null;
  const list = shown ? (
    <Layer covered={false}>
      <Screen
        style={{ flex: 1, backgroundColor: colors.canvas }}
        accessibilityElementsHidden={!!nested}
        importantForAccessibility={nested ? "no-hide-descendants" : "auto"}
      >
        <SheetHeader
          style={{ paddingHorizontal: screenMargin }}
          fullScreen
          title={title}
          titleRef={listTitle.title}
          cancel={t("mobile.shell.copy.sheet.close")}
          onClose={close}
        />
        <FixList
          fixes={fixes}
          failed={liveFailure}
          mode={mode}
          heldBack={heldBack && !local.length}
          typed={!!name}
          noun={noun}
          context={t("mobile.similar.context", {
            code: order.code ?? order.title,
            place: context,
          })}
          zone={data.timeZone}
          retry={retry}
          select={select}
          summary={
            summaries && fixes?.length && mode !== "waiting"
              ? mode === "live"
                ? whole && (
                    <LiveSummary
                      key={order.id}
                      summaries={summaries}
                      data={data}
                      order={order}
                      fixes={fixes}
                      select={select}
                    />
                  )
                : !heldBack && (
                    <KeptSummary
                      summaries={summaries}
                      data={data}
                      order={order}
                      fixes={fixes}
                      select={select}
                    />
                  )
              : null
          }
        />
      </Screen>
      {nested ? record(nested, () => select(null), close) : null}
    </Layer>
  ) : null;
  return {
    row,
    list,
    /** The list, or an earlier record in it, is over this work order. */
    open: shown,
    recordOpen: nested !== null,
  };
}

function FixList({
  fixes,
  failed,
  mode,
  heldBack,
  typed,
  noun,
  context,
  zone,
  retry,
  select,
  summary,
}: {
  summary: ReactNode;
  fixes: PhoneFix[] | undefined;
  failed: boolean;
  mode: "live" | "offline" | "waiting";
  heldBack: boolean;
  typed: boolean;
  noun: string;
  context: string;
  zone: string;
  retry: () => void;
  select: (id: string) => void;
}) {
  const { colors } = useShell();
  const bottom = useBottomInset();
  return (
    <SheetScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        padding: screenMargin,
        gap: spacing.lg,
        paddingBottom: bottom + spacing["3xl"],
      }}
    >
      <View>
        <HumText type="body" color={colors.textSecondary}>
          {context}
        </HumText>
        {/* Fabric's iOS paragraph posts a layout change when its text updates.
            Keep it mounted and out of layout and traversal until needed. */}
        <View
          collapsable={false}
          accessibilityElementsHidden={!failed}
          importantForAccessibility={failed ? "auto" : "no-hide-descendants"}
          style={
            failed
              ? { marginTop: spacing.lg, gap: spacing.lg }
              : { height: 0, overflow: "hidden" }
          }
        >
          <HumText type="row-title" color={colors.textPrimary}>
            {failed ? t("mobile.similar.failed") : " "}
          </HumText>
          {failed && (
            <StepButton label={t("mobile.similar.retry")} onPress={retry} />
          )}
        </View>
      </View>
      {mode !== "live" && (
        <View style={{ gap: spacing.sm }}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t(
              mode === "waiting"
                ? "mobile.similar.waiting"
                : "mobile.similar.offline",
            )}
          </HumText>
          {!heldBack && (
            <HumText type="body" color={colors.textSecondary}>
              {t(
                mode === "waiting"
                  ? !fixes?.length
                    ? "mobile.similar.waitingEmpty"
                    : typed
                      ? "mobile.similar.waitingHeld"
                      : "mobile.similar.local"
                  : !fixes?.length
                    ? "mobile.similar.missing"
                    : typed
                      ? "mobile.similar.held"
                      : "mobile.similar.local",
                { type: noun },
              )}
            </HumText>
          )}
        </View>
      )}
      {summary}
      {failed ? null : fixes === undefined ? (
        <StepBones label={t("mobile.similar.loading")} rows={3} />
      ) : mode === "live" && !fixes.length ? (
        <>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.similar.none")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {typed
              ? t("mobile.similar.noneType", { type: noun })
              : t("mobile.similar.noneHere")}
          </HumText>
        </>
      ) : null}
      {fixes?.map((fix) => (
        <FixRow
          key={fix.id}
          fix={fix}
          here={t("mobile.similar.here", { type: noun })}
          zone={zone}
          onPress={() => select(fix.id)}
        />
      ))}
    </SheetScrollView>
  );
}

interface SummaryProps {
  summaries: Summaries;
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  fixes: PhoneFix[];
  select: (id: string) => void;
}

/** The AI lines for the list Hum just gave. The list never waits for them. */
function LiveSummary({ summaries, data, order, fixes, select }: SummaryProps) {
  const list = JSON.stringify(fixes);
  const copy = useRef<(counted: readonly string[]) => string | null>(
    () => null,
  );
  copy.current = (counted) => {
    const held = heldFixes(data, order, new Date().toISOString());
    return holdsSame(held, fixes, counted) ? heldCopy(held, data.orders) : null;
  };
  const [found, setFound] = useState<{
    summaries: Summaries;
    list: string;
    shown: SummaryShown;
  } | null>(null);
  useEffect(
    () =>
      followSummary({
        summaries,
        id: order.id,
        list,
        copy: (counted) => copy.current(counted),
        show: (shown) => setFound({ summaries, list, shown }),
      }),
    [summaries, order.id, list],
  );
  const shown =
    found?.summaries === summaries && found.list === list ? found.shown : null;
  if (shown === "writing") return <SummaryBars />;
  return shown ? (
    <SummaryLines
      text={shown.text}
      times={summaryTimes(shown.written_at, null, data.timeZone, new Date())}
      fixes={fixes}
      select={select}
    />
  ) : null;
}

/** With no signal: the lines this phone fetched, over the same earlier work. */
function KeptSummary({ summaries, data, order, fixes, select }: SummaryProps) {
  const kept = useMemo(
    () => summaries.open().read(order.id, heldCopy(fixes, data.orders)),
    [summaries, order.id, fixes, data.orders],
  );
  return kept ? (
    <SummaryLines
      text={kept.text}
      times={summaryTimes(
        kept.written_at,
        kept.fetched_at,
        data.timeZone,
        new Date(),
      )}
      fixes={fixes}
      select={select}
    />
  ) : null;
}

function SummaryBars() {
  const { colors, type, fontScale } = useShell();
  const line = type.fact.lineHeight * fontScale;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {(["100%", "60%"] as const).map((width) => (
        <View key={width} style={{ height: line, justifyContent: "center" }}>
          <View
            style={{
              width,
              height: line / 2,
              borderRadius: line / 4,
              backgroundColor: colors.skeleton,
            }}
          />
        </View>
      ))}
    </View>
  );
}

function SummaryLines({
  text,
  times,
  fixes,
  select,
}: {
  text: string;
  times: string[];
  fixes: PhoneFix[];
  select: (id: string) => void;
}) {
  const { colors, type } = useShell();
  return (
    <View style={{ gap: spacing.sm }}>
      <View
        accessible
        accessibilityLabel={spokenText(`${requestsCopy.ai}. ${text}`)}
        style={{ gap: spacing.unit }}
      >
        <AiMark kind="chip" />
        <HumText type="body" text={type.fact} color={colors.textPrimary}>
          {text}
        </HumText>
      </View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: spacing.md,
        }}
      >
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.similar.from")}
        </HumText>
        {fixes.map((fix) => (
          <SourceLink
            key={fix.id}
            text={fix.code}
            onPress={() => select(fix.id)}
          />
        ))}
      </View>
      {times.map((time) => (
        <HumText key={time} type="meta" color={colors.textSecondary}>
          {time}
        </HumText>
      ))}
    </View>
  );
}

function FixRow({
  fix,
  here,
  zone,
  onPress,
}: {
  fix: PhoneFix;
  here: string;
  zone: string;
  onPress: () => void;
}) {
  const { colors, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const across = width >= 768 && fontScale < largeTextScale;
  const { label, where, date, fields, note } = fixText(fix, here, zone);
  return (
    <Press
      label={label}
      onPress={onPress}
      style={{
        gap: spacing.sm,
        paddingVertical: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.hairline,
      }}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <HumText
        type="row-title"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {fix.problem}
      </HumText>
      <WordsBy by={fix.problem_by} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <HumText
          type="meta"
          mono
          color={colors.textPrimary}
          style={{ textDecorationLine: "underline" }}
        >
          {fix.code}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {where}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {date}
        </HumText>
      </View>
      {note && (
        <HumText type="body" color={colors.textSecondary}>
          {note}
        </HumText>
      )}
      {fields.map((row) => (
        <View
          key={row.label}
          style={{
            flexDirection: across ? "row" : "column",
            gap: spacing.unit,
          }}
        >
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={across ? { flex: 1 } : undefined}
          >
            {row.label}
          </HumText>
          <HumText
            type="body"
            color={colors.textPrimary}
            style={across ? { flex: 3 } : undefined}
          >
            {row.value}
          </HumText>
        </View>
      ))}
    </Press>
  );
}
