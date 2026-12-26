import { t } from "@hum/i18n/mobile";
import { type SimilarFix, spokenText } from "@hum/session";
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
import { SourceLink } from "../pms/drafts/ui";
import { AiMark } from "../requests/AiMark";
import { requestsCopy } from "../requests/copy.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { FullScreenTask, Screen, useBottomInset } from "../shell/frame";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { SheetHeader } from "../sites/ui";
import { codeOf } from "./model.ts";
import { FactBox } from "./RecordTop";
import {
  fixText,
  heldFixes,
  liveFixes,
  type similarReader,
  visibleOrders,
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

function useFixes(
  reader: Reader,
  order: WorkOrderNode,
  online: boolean,
  viewer: string,
) {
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
    void reader(id, control.signal).then((answer) => {
      if (!control.signal.aborted)
        setLoaded({
          request,
          fixes: answer.kind === "ok" ? answer.value : null,
        });
    });
    return () => control.abort();
  }, [request]);
  return {
    result: !synced
      ? []
      : loaded?.request === request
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
  onRecordOpen,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  reader: Reader;
  online: boolean;
  onRecordOpen: (open: boolean) => void;
  record: (id: string, close: () => void) => ReactNode;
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
  );
  const fixes = useMemo(
    () =>
      online
        ? result && liveFixes(data, order, result)
        : heldFixes(data, order, new Date().toISOString()),
    [online, result, data, order],
  );
  const nested =
    allowed && open && selected && visible.has(selected) ? selected : null;
  useLayoutEffect(() => {
    if (!nested) return;
    onRecordOpen(true);
    return () => onRecordOpen(false);
  }, [nested, onRecordOpen]);
  if (!allowed) return null;
  const summaries = data.similar?.summaries;
  const title = t("mobile.similar.title");
  const count =
    fixes === undefined
      ? t("mobile.similar.loading")
      : fixes === null
        ? t("mobile.similar.failed")
        : online && !fixes.length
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
              online={online}
              typed={!!name}
              noun={noun}
              context={t("mobile.similar.context", {
                code: codeOf(order),
                place: context,
              })}
              zone={data.timeZone}
              retry={retry}
              select={select}
              summary={
                summaries && fixes?.length ? (
                  online ? (
                    <LiveSummary
                      summaries={summaries}
                      data={data}
                      order={order}
                      fixes={fixes}
                      select={select}
                    />
                  ) : (
                    <KeptSummary
                      summaries={summaries}
                      data={data}
                      order={order}
                      fixes={fixes}
                      select={select}
                    />
                  )
                ) : null
              }
            />
          </Screen>
          {nested ? record(nested, () => select(null)) : null}
        </FullScreenTask>
      )}
    </>
  );
}

function FixList({
  fixes,
  online,
  typed,
  noun,
  context,
  zone,
  retry,
  select,
  summary,
}: {
  fixes: SimilarFix[] | null | undefined;
  online: boolean;
  typed: boolean;
  noun: string;
  context: string;
  zone: string;
  retry: () => void;
  select: (id: string) => void;
  /** The AI lines, over the fixes. */
  summary: ReactNode;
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
      {!online && (
        <View style={{ gap: spacing.sm }}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.similar.offline")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {t(
              !fixes?.length
                ? "mobile.similar.missing"
                : typed
                  ? "mobile.similar.held"
                  : "mobile.similar.local",
              { type: noun },
            )}
          </HumText>
        </View>
      )}
      {summary}
      {fixes === undefined ? (
        <StepBones label={t("mobile.similar.loading")} rows={3} />
      ) : fixes === null ? (
        <>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.similar.failed")}
          </HumText>
          <StepButton label={t("mobile.similar.retry")} onPress={retry} />
        </>
      ) : online && !fixes.length ? (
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

interface SummaryProps {
  summaries: Summaries;
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  fixes: SimilarFix[];
  select: (id: string) => void;
}

/** The AI lines for the list Hum just gave. The list never waits for them. */
function LiveSummary({ summaries, data, order, fixes, select }: SummaryProps) {
  const list = JSON.stringify(fixes);
  const copy = useRef<() => string | null>(() => null);
  copy.current = () => {
    const held = heldFixes(data, order, new Date().toISOString());
    return holdsSame(held, fixes) ? heldCopy(held, data.orders) : null;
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
        copy: () => copy.current(),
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
  fixes: SimilarFix[];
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
  fix: SimilarFix;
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
