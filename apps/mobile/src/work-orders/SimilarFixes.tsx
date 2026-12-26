import { t } from "@hum/i18n/mobile";
import type { SimilarFix } from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions, View } from "react-native";
import { Layer } from "../pms/PmPages";
import { goBack, useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { FullScreenTask, Screen, useBottomInset } from "../shell/frame";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { useWindowLeave } from "../shell/window-leave.ts";
import { SheetHeader, useArrivalFocus } from "../sites/ui";
import { codeOf } from "./model.ts";
import { FactBox } from "./RecordTop";
import {
  fixText,
  heldFixes,
  liveFixes,
  type PhoneFix,
  type similarReader,
  visibleOrders,
} from "./similar-fixes.ts";
import { Lane, StepBones, StepButton } from "./step-blocks";
import type { WorkOrderNode } from "./store.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

type Reader = ReturnType<typeof similarReader>;

function useFixes(
  reader: Reader | undefined,
  order: WorkOrderNode,
  online: boolean,
  viewer: string,
  visible: ReadonlyMap<string, WorkOrderNode>,
  sync: NonNullable<PhoneWorkOrders["similar"]>["sync"],
) {
  const held = useRef(visible);
  useLayoutEffect(() => {
    held.current = visible;
  }, [visible]);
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
  } | null>(null);
  useEffect(() => {
    const { reader, id, synced } = request.question;
    if (!request.online || !synced || !reader) return;
    const control = new AbortController();
    const { signal } = control;
    const missing = (fixes: SimilarFix[]) =>
      fixes.some((f) => !held.current.has(f.id));
    void reader(id, signal).then(async (answer) => {
      if (signal.aborted) return;
      let fixes = answer.kind === "ok" ? answer.value : null;
      if (fixes && missing(fixes)) {
        const synced = await sync?.(signal);
        if (signal.aborted) return;
        if (!synced || missing(fixes)) {
          const again = await reader(id, signal);
          if (signal.aborted) return;
          fixes = again.kind === "ok" ? again.value : null;
          if (fixes?.length && fixes.every((f) => !held.current.has(f.id)))
            fixes = null;
        }
      }
      setLoaded({ request, fixes });
    });
    return () => control.abort();
  }, [request, sync]);
  return {
    result:
      loaded?.request === request
        ? loaded.fixes
        : // A dropped signal asks again; its last answer keeps the reader's place.
          loaded?.request.question === question
          ? (loaded.fixes ?? undefined)
          : undefined,
    retry: () => retry((n) => n + 1),
  };
}

/**
 * The row on a work order, and the list it opens. The list is a window of its
 * own; earlier records, and the lists those open, are layers inside it. An
 * iPhone can't close a deep stack of windows in one step, as losing access or
 * signing out does, and stops answering touches.
 */
export function useSimilarFixes({
  data,
  order,
  online,
  layered,
  record,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  online: boolean;
  /** This work order is an earlier record, already inside that window. */
  layered: boolean;
  record: (
    id: string,
    close: () => void,
    /** Closes everything over this work order, then runs `then`, if any. */
    leave: (then: (() => void) | null) => void,
  ) => ReactNode;
}) {
  const { colors, type, reduceMotion } = useShell();
  const reader = data.similar?.reader;
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const visible = useMemo(() => visibleOrders(data, order), [data, order]);
  const allowed = !!reader && visible.has(order.id);
  const viewer = [data.personId, data.guest, ...data.roles].join("/");
  const { result, retry } = useFixes(
    reader,
    order,
    online && allowed,
    viewer,
    visible,
    data.similar?.sync,
  );
  const mode = !online ? "offline" : order.version > 0 ? "live" : "waiting";
  const fixes = useMemo(
    () =>
      mode === "live"
        ? result && liveFixes(data, order, result)
        : heldFixes(data, order, new Date().toISOString()),
    [mode, result, data, order],
  );
  const shown = allowed && open;
  const nested = shown && selected && visible.has(selected) ? selected : null;
  const close = () => {
    select(null);
    setOpen(false);
  };
  // Someone else, or another role or site, starts from the work order.
  useEffect(() => close, [viewer, order.site_id]);
  useBack(close, shown);
  const { modal, leave } = useWindowLeave(close);
  const leaveThen = (then: (() => void) | null) => {
    // Another window can't open while this one is still closing.
    if (then && !layered && leave(then)) return;
    close();
    then?.();
  };
  const listTitle = useArrivalFocus(
    layered && shown ? order.id : undefined,
    false,
    null,
  );
  const title = t("mobile.similar.title");
  const count =
    fixes === undefined
      ? t("mobile.similar.loading")
      : fixes === null
        ? t("mobile.similar.failed")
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
        {title} {fixes == null ? "" : count}
      </HumText>
      <Lane icon="chevron-right" line={type.fact.lineHeight} />
    </FactBox>
  ) : null;
  const list = (
    <>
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
          mode={mode}
          typed={!!name}
          noun={noun}
          context={t("mobile.similar.context", {
            code: codeOf(order),
            place: context,
          })}
          zone={data.timeZone}
          retry={retry}
          select={select}
        />
      </Screen>
      {nested ? record(nested, () => select(null), leaveThen) : null}
    </>
  );
  return {
    row,
    list: !shown ? null : layered ? (
      <Layer covered={false}>{list}</Layer>
    ) : (
      <FullScreenTask
        // Android asks the window for Back; the layer on top answers.
        onRequestClose={goBack}
        animationType={reduceMotion ? "none" : "slide"}
        modal={modal}
      >
        {list}
      </FullScreenTask>
    ),
    /** The list, or an earlier record in it, is over this work order. */
    open: shown,
    recordOpen: nested !== null,
  };
}

function FixList({
  fixes,
  mode,
  typed,
  noun,
  context,
  zone,
  retry,
  select,
}: {
  fixes: PhoneFix[] | null | undefined;
  mode: "live" | "offline" | "waiting";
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
      <HumText type="body" color={colors.textSecondary}>
        {context}
      </HumText>
      {mode !== "live" && (
        <View style={{ gap: spacing.sm }}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t(
              mode === "waiting"
                ? "mobile.similar.waiting"
                : "mobile.similar.offline",
            )}
          </HumText>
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
        </View>
      )}
      {fixes === undefined ? (
        <StepBones label={t("mobile.similar.loading")} rows={3} />
      ) : fixes === null ? (
        <>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.similar.failed")}
          </HumText>
          <StepButton label={t("mobile.similar.retry")} onPress={retry} />
        </>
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
      ) : (
        fixes.map((fix) => (
          <FixRow
            key={fix.id}
            fix={fix}
            here={t("mobile.similar.here", { type: noun })}
            zone={zone}
            onPress={() => select(fix.id)}
          />
        ))
      )}
    </SheetScrollView>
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
        {date && (
          <HumText type="meta" color={colors.textSecondary}>
            {date}
          </HumText>
        )}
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
