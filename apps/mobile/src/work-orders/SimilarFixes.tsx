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
import { SheetScrollView } from "../shell/DetentSheet";
import { FullScreenTask, Screen, useBottomInset } from "../shell/frame";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { useWindowExit } from "../shell/window-leave.ts";
import { SheetHeader } from "../sites/ui";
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

/** An earlier record's page, over the list it was opened from. */
export interface RecordLayer {
  /** It has to close, after anything it opened itself. */
  leaving: boolean;
  onGone: () => void;
}

function useFixes(
  reader: Reader,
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
    if (!request.online || !synced) return;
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

export function SimilarFixes({
  data,
  order,
  reader,
  online,
  record,
  leaving,
  onOpenChange,
  onRecordOpen,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  reader: Reader;
  online: boolean;
  /** The page has to close: everything open here goes first. */
  leaving: boolean;
  onOpenChange: (open: boolean) => void;
  onRecordOpen: (open: boolean) => void;
  record: (options: {
    data: PhoneWorkOrders;
    id: string;
    layer: RecordLayer;
    close: () => void;
    /** Closes everything above this page, then calls `then`. */
    returnHere: (then?: () => void) => void;
  }) => ReactNode;
}) {
  const { colors, type, reduceMotion } = useShell();
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const visible = useMemo(() => visibleOrders(data, order), [data, order]);
  const allowed = visible.has(order.id);
  const { result, retry } = useFixes(
    reader,
    order,
    online && allowed,
    [data.personId, data.guest, ...data.roles].join("/"),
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
  const [returning, setReturning] = useState<{ then?: () => void } | null>(
    null,
  );
  const nested = open ? selected : null;
  useLayoutEffect(() => {
    if (!nested) return;
    onRecordOpen(true);
    return () => onRecordOpen(false);
  }, [nested, onRecordOpen]);
  useLayoutEffect(() => {
    if (!open) return;
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [open, onOpenChange]);
  const closing = !!returning || leaving || !allowed;
  // The reader can't open the record any more. It keeps what it last drew only
  // while its windows close.
  const lost = !!nested && !(allowed && visible.has(nested));
  const last = useRef(data);
  useLayoutEffect(() => {
    if (!lost) last.current = data;
  }, [lost, data]);
  const modal = useWindowExit(open && closing && !nested, () => {
    setOpen(false);
    setReturning(null);
    returning?.then?.();
  });
  if (!allowed && !open) return null;
  const title = t("mobile.similar.title");
  const count =
    fixes === undefined
      ? t("mobile.similar.loading")
      : fixes === null
        ? t("mobile.similar.failed")
        : mode === "live" && !fixes.length
          ? t("mobile.similar.empty")
          : String(fixes.length);
  const close = () => {
    select(null);
    setOpen(false);
  };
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
  return (
    <>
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
      {open && (
        <FullScreenTask
          onRequestClose={close}
          animationType={reduceMotion ? "none" : "slide"}
          modal={modal}
        >
          <Screen
            style={{ flex: 1, backgroundColor: colors.canvas }}
            // On iOS the earlier record doesn't hide what it covers.
            accessibilityElementsHidden={!!nested}
            importantForAccessibility={nested ? "no-hide-descendants" : "auto"}
          >
            <SheetHeader
              style={{ paddingHorizontal: screenMargin }}
              fullScreen
              title={title}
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
          {nested
            ? record({
                data: lost ? last.current : data,
                id: nested,
                layer: {
                  leaving: closing || lost,
                  onGone: () => select(null),
                },
                close: () => select(null),
                returnHere: (then) => setReturning(then ? { then } : {}),
              })
            : null}
        </FullScreenTask>
      )}
    </>
  );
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
