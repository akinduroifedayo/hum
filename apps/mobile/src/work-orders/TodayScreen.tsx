import { t } from "@hum/i18n/mobile";
import {
  checkList,
  dayLabel,
  openHold,
  siteClock,
  siteDayTime,
  spokenText,
  workOrderStatusLabels,
} from "@hum/session";
import {
  nativeLift,
  radius,
  shadows,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import {
  Children,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AppState,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { look } from "../auth/look.ts";
import { TextButton } from "../auth/ui";
import {
  type FrozenOrder,
  type HandOff,
  type Home,
  type HomeQuietLine,
  handOffOf,
  homeOf,
  laterTimeOf,
  laterTodayOf,
  onSpotRowShows,
  plateActionsOf,
  platePillOf,
  plateReadoutOf,
  quietLineOf,
  type ReadoutCell,
  type ReadoutKind,
} from "../home/home.ts";
import { RowPill } from "../locations/LocationRow";
import { buttonLook } from "../primitives.ts";
import { crossFadeOf, tapsAllowed } from "../shell/gestures.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, rootTitleMaxScale } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import { checklistCopy } from "./copy.ts";
import {
  formatPhoneDuration,
  mayPhoneHold,
  phoneHoldReasonIcon,
} from "./hold-model.ts";
import { MetaLine } from "./MetaLine";
import { workOrderPill } from "./media.ts";
import { codeOf, metaLine, placeParts, unbroken } from "./model.ts";
import { OnTheSpotSheet } from "./OnTheSpotSheet";
import { firstUnrecordedStep } from "./record-page.ts";
import { NotReadyChip, ReadinessPreview, StatusChip } from "./StatusChip";
import { promptTodayStart, todayStartChanged } from "./TodayStart";
import { type TodayRow, todaySummaryParts } from "./today.ts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

// The technician's Home (#820, DESIGN.md *Now plate and Later today*): the
// title and summary, the Now plate, Later today and Done today, all drawn
// from `homeOf` and the derived values beside it in home/home.ts.

export function TodayScreen({
  underTitle,
  underPlate,
  contractIdle,
  data,
  source,
  onOpen,
  onRetrySync,
  refreshCount,
  starting,
  onStartOnSpot,
  onCloseOnSpot,
  showOnSpotLink,
}: {
  /** The shell's entry that sits under the title and its facts (#821). */
  underTitle?: ReactNode;
  /** A duty's own groups, between the Now plate and Later today (#861). */
  underPlate?: (plateInProgress: boolean) => ReactNode;
  /** `contractsIdlePlate`: a next job shows as a summary in the same place. */
  contractIdle: boolean;
  data: PhoneWorkOrders;
  source: NonNullable<PhoneWorkOrders["today"]>;
  onOpen: (id: string, action?: "hold" | { checklistStep: string }) => void;
  onRetrySync: () => void;
  refreshCount: number;
  starting: boolean;
  onStartOnSpot: () => void;
  onCloseOnSpot: () => void;
  /** The person plans, so `+ › Work order` opens a planned work order. */
  showOnSpotLink: boolean;
}) {
  const { colors, scheme } = useShell();
  const status = useShellStatus();
  const { list, home, refresh } = useHome(source, refreshCount, status);
  const { sections, today, shift } = list;
  const byId = new Map(
    Object.values(sections)
      .flat()
      .map((row) => [row.order.id, row]),
  );
  const rows = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
  const featured = home.featured ? byId.get(home.featured.id) : undefined;
  const later = rows(laterTodayOf(home));
  const done = rows(home.groups.done);
  const quiet = quietLineOf(home.state);
  const handOff = useHandOff(
    featured,
    home.featured?.inProgress ?? false,
    home,
  );
  const [startError, setStartError] = useState(false);
  const start = (id: string) => {
    // #824 A1: the next plate's primary ignores taps for 500ms.
    if (!tapsAllowed(Date.now(), handOff.at)) return;
    promptTodayStart(source, id, data.timeZone, status.connection, (result) => {
      setStartError(!result.ok);
      if (result.ok) refresh();
    });
  };
  const summary = todaySummaryParts({
    day: today,
    shift: shift?.active ? shift.shift.name : undefined,
    crew: shift?.crew.name,
    count: home.count,
    hours: home.hours,
  });
  const offline = status.connection === "offline";
  const savedAt =
    source.lastSyncedAt === null
      ? null
      : siteClock(new Date(source.lastSyncedAt), data.timeZone);
  return (
    <View style={styles.stack}>
      <View style={styles.title}>
        <LargeTitle
          text={t("mobile.work-orders.TodayScreen.TodayScreen")}
          kind="root"
          maxScale={rootTitleMaxScale}
        />
        <MetaLine parts={summary} type="meta" color={colors.textSecondary} />
      </View>
      {underTitle}
      {offline || status.syncError ? (
        <View style={[styles.offline, { borderColor: colors.hairline }]}>
          <View style={styles.notice}>
            {/* Only the icon is amber, and only in light (#820, #161). */}
            <Icon
              name="no-connection"
              color={
                scheme === "dark" ? colors.textSecondary : colors.amberText
              }
              size={18}
            />
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.flex}
              accessibilityLiveRegion="polite"
            >
              {offline
                ? t("mobile.work-orders.TodayScreen.TodayScreen.3", {
                    value: savedAt
                      ? t("mobile.work-orders.TodayScreen.TodayScreen.2", {
                          savedAt,
                        })
                      : "",
                  })
                : t("mobile.work-orders.TodayScreen.TodayScreen.4")}
            </HumText>
          </View>
          <TextButton
            label={t("mobile.work-orders.TodayScreen.TodayScreen.label")}
            onPress={onRetrySync}
            align="start"
          />
        </View>
      ) : null}
      {starting && source.onTheSpot ? (
        <OnTheSpotSheet
          data={data}
          source={source.onTheSpot}
          offline={offline}
          running={sections.active
            .filter((row) => row.timer.state === "running")
            .map((row) => row.order.code ?? row.order.title)}
          onClose={onCloseOnSpot}
        />
      ) : null}
      {startError ? (
        <HumText
          type="body"
          color={colors.redlineText}
          accessibilityLiveRegion="assertive"
        >
          {todayStartChanged}
        </HumText>
      ) : null}
      {home.state === "loading" ? (
        <View
          accessible
          accessibilityLabel={spokenText(
            t("mobile.work-orders.TodayScreen.TodayScreen.accessibilityLabel"),
          )}
          accessibilityState={{ busy: true }}
          style={styles.stack}
        >
          {/* Still blocks, no shimmer: the plate, then three rows. */}
          {[plateBlock, rowHeight, rowHeight, rowHeight].map((height, i) => (
            <View
              key={height + i}
              style={[
                styles.group,
                {
                  height,
                  backgroundColor: colors.skeleton,
                  borderColor: colors.hairline,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
      {quiet || featured || handOff.leaving ? (
        <View>
          {quiet ? (
            <Fade enter={handOff.leaving?.kind === "last"}>
              <QuietLine text={quietWords[quiet]} spaceAbove={spacing.lg} />
            </Fade>
          ) : null}
          {featured ? (
            <Fade
              key={featured.order.id}
              enter={handOff.leaving?.kind === "next"}
            >
              <NowPlate
                row={featured}
                data={data}
                inProgress={home.featured?.inProgress ?? false}
                contractIdle={contractIdle}
                onOpen={onOpen}
                onStart={start}
              />
            </Fade>
          ) : null}
          {handOff.leaving ? (
            // The finished plate as it was, fading over its successor. It
            // takes no touches, so a tap during the fade lands on what's
            // under it, and a screen reader never finds it.
            <Fade
              key={`was:${handOff.leaving.row.order.id}`}
              leave
              style={styles.leaving}
            >
              <NowPlate
                row={handOff.leaving.row}
                data={data}
                inProgress={handOff.leaving.inProgress}
                contractIdle={contractIdle}
                onOpen={() => {}}
                onStart={() => {}}
              />
            </Fade>
          ) : null}
        </View>
      ) : null}
      {underPlate?.(home.featured?.inProgress ?? false)}
      {later.length > 0 ? (
        <Section title={t("mobile.work-orders.TodayScreen.TodayScreen.later")}>
          {later.map((row, i) => (
            <LaterRow
              key={row.order.id}
              row={row}
              data={data}
              first={i === 0}
              onOpen={onOpen}
            />
          ))}
        </Section>
      ) : null}
      {done.length > 0 ? (
        <Section
          title={
            shift && !shift.active
              ? t("mobile.work-orders.TodayScreen.lastShift", {
                  shift: shift.shift.name,
                  day: dayLabel(shift.day),
                  length: done.length,
                })
              : t("mobile.work-orders.TodayScreen.TodayScreen.title.6", {
                  length: done.length,
                })
          }
        >
          {done.map((row) => (
            <DoneRow key={row.order.id} row={row} data={data} onOpen={onOpen} />
          ))}
        </Section>
      ) : null}
      {onSpotRowShows({
        onTheSpot: source.onTheSpot !== undefined,
        plans: showOnSpotLink,
        state: home.state,
      }) ? (
        <PlainRow
          label={t("mobile.onTheSpot.titleBreakdown")}
          onPress={onStartOnSpot}
        />
      ) : null}
    </View>
  );
}

const quietWords: Record<HomeQuietLine, string> = {
  nothingOnList: t("mobile.work-orders.TodayScreen.TodayScreen.5"),
  nothingNeedsYou: t(
    "mobile.work-orders.TodayScreen.TodayScreen.nothingNeedsYou",
  ),
};

const readoutWords: Record<ReadoutKind, string> = {
  myTime: t("mobile.work-orders.TodayScreen.Readout.myTime"),
  steps: t("mobile.work-orders.TodayScreen.Readout.steps"),
  priority: t("mobile.work-orders.TodayScreen.Readout.priority"),
  estimate: t("mobile.work-orders.TodayScreen.Readout.estimate"),
};

/** A `Later today` or `Done today` row's least height (DESIGN.md: 60pt). */
const rowHeight = 60;
/** The loading block in the plate's place. */
const plateBlock = 176;

// The site clock, Today's list and the frozen to-do order behind it.
function useHome(
  source: NonNullable<PhoneWorkOrders["today"]>,
  refreshCount: number,
  status: ReturnType<typeof useShellStatus>,
) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(update, 15_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") update();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  const list = useMemo(() => source.read(now), [source, now]);
  const [frozen, setFrozen] = useState<FrozenOrder | null>(null);
  const home = homeOf({
    today: list,
    refreshCount,
    online: status.connection === "online",
    syncError: status.syncError !== null,
    syncedOnce: source.lastSyncedAt !== null,
    frozen,
  });
  if (home.frozen !== frozen) setFrozen(home.frozen);
  return { list, home, refresh: () => setNow(new Date()) };
}

/**
 * #824 A1 (DESIGN.md › Phone gestures): when the plate's job is completed,
 * the plate it was stays as `leaving` for one cross-fade, and `at` is when
 * the next one took the slot, for its primary's tap guard.
 */
function useHandOff(
  featured: TodayRow | undefined,
  inProgress: boolean,
  home: Pick<Home, "featured" | "groups">,
) {
  const { reduceMotion } = useShell();
  const id = featured?.order.id ?? null;
  const [seen, setSeen] = useState(id);
  const [leaving, setLeaving] = useState<{
    row: TodayRow;
    inProgress: boolean;
    kind: HandOff;
  } | null>(null);
  const [at, setAt] = useState<number | null>(null);
  // The plate as last drawn, so the one leaving looks as it did.
  const drawn = useRef<{ row: TodayRow; inProgress: boolean } | null>(null);
  if (seen !== id) {
    setSeen(id);
    const kind = handOffOf(seen, home);
    const was = drawn.current;
    setLeaving(kind && was ? { ...was, kind } : null);
    setAt(kind ? Date.now() : null);
  }
  useEffect(() => {
    drawn.current = featured ? { row: featured, inProgress } : null;
  });
  const { duration } = crossFadeOf(reduceMotion);
  useEffect(() => {
    if (!leaving) return;
    const done = setTimeout(() => setLeaving(null), duration);
    return () => clearTimeout(done);
  }, [leaving, duration]);
  return { leaving, at };
}

/**
 * Fades its content in (`enter`) or out (`leave`) once, as it mounts; else
 * still. Opacity only: the plate's ring, shadow and Android elevation are
 * drawn inside it and never animate.
 */
function Fade({
  enter = false,
  leave = false,
  style,
  children,
}: {
  enter?: boolean;
  leave?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { reduceMotion } = useShell();
  const opacity = useSharedValue(enter ? 0 : 1);
  // Read once: the fade runs as it mounts and isn't restarted.
  const [fade] = useState(() =>
    enter || leave ? crossFadeOf(reduceMotion) : null,
  );
  useEffect(() => {
    if (!fade) return;
    opacity.set(
      withTiming(leave ? 0 : 1, {
        duration: fade.duration,
        easing: Easing.bezier(...fade.easing),
      }),
    );
  }, [fade, leave, opacity]);
  const look = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      style={[style, look]}
      pointerEvents={leave ? "none" : "auto"}
      accessibilityElementsHidden={leave}
      importantForAccessibility={leave ? "no-hide-descendants" : "auto"}
    >
      {children}
    </Animated.View>
  );
}

/** The words shared by the plate and the rows for one work order. */
function rowFacts(row: TodayRow, data: PhoneWorkOrders) {
  const { order } = row;
  const hold =
    order.status === "on_hold"
      ? openHold(data.holds.filter((h) => h.work_order_id === order.id))
      : null;
  const checks = row.readiness.kind === "ready" ? [] : row.readiness.unmet;
  const blocked = row.readiness.kind === "blocked";
  return {
    code: order.code || !order.unplanned ? unbroken(codeOf(order)) : null,
    title: unbroken(order.title),
    place: placeParts(order, data.assets, data.places),
    hold,
    holdText: hold
      ? [
          workOrderStatusLabels.on_hold,
          hold.reason,
          hold.held_by_name,
          siteDayTime(hold.started_at, data.timeZone),
        ].join(" · ")
      : null,
    blocked,
    unmet:
      checks.length && row.section !== "done"
        ? t("mobile.work-orders.TodayScreen.TodayCard.unmet", {
            readinessCheckLabels: checkList(
              blocked
                ? [
                    "permit_or_lockout",
                    ...checks.filter((c) => c !== "permit_or_lockout"),
                  ]
                : checks,
            ),
          })
        : null,
    carried: row.carried_from
      ? t("mobile.work-orders.TodayScreen.TodayCard.carried", {
          dayLabel: dayLabel(row.carried_from),
        })
      : null,
    stopped:
      data.assets.find((a) => a.id === order.asset_id)?.downtime
        ?.restarted_at === null
        ? t("mobile.work-orders.TodayScreen.TodayCard.accessibilityLabel")
        : null,
    sync: workOrderPill(row.sync, order.media),
  };
}

/** The person's timer in words, for the spoken label (the plate shows `my time`). */
function timerWords({ timer, my_time_ms }: TodayRow): string {
  return [
    timer.state === "stopped" && timer.reason === "switched"
      ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine")
      : timer.state === "running"
        ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.2")
        : timer.state === "held"
          ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.3")
          : timer.state === "stopped"
            ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.4")
            : t("mobile.work-orders.TodayScreen.TodayCard.timerLine.5"),
    formatPhoneDuration(my_time_ms),
  ].join(" · ");
}

/**
 * The Now plate: meta row, title, place, readout strip, not-ready line and
 * buttons. Lifted only while its job is in progress, never animated; a tap
 * anywhere outside the buttons opens the work order. Contracted, a next job
 * keeps its warnings and buttons, takes a row's title and has no readout; its
 * priority joins the place, as in `Later today`.
 */
function NowPlate({
  row,
  data,
  inProgress,
  contractIdle,
  onOpen,
  onStart,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  inProgress: boolean;
  contractIdle: boolean;
  onOpen: (id: string, action?: "hold" | { checklistStep: string }) => void;
  onStart: (id: string) => void;
}) {
  const { colors, fontScale, platform, scheme } = useShell();
  const large = fontScale >= largeTextScale;
  const { order } = row;
  const facts = rowFacts(row, data);
  const checklist = data.checklist?.read(order);
  const next =
    inProgress && checklist?.known && !data.route?.read(order, checklist)
      ? firstUnrecordedStep(checklist.state)
      : null;
  const compact = contractIdle && !inProgress;
  const cells = compact
    ? []
    : plateReadoutOf({
        inProgress,
        myTimeMs: row.my_time_ms,
        steps: checklist?.known ? checklist.state : null,
        priority: order.priority,
        estimatedHours: order.estimated_hours,
      });
  const place = metaLine(
    compact && order.priority !== null
      ? [
          ...facts.place,
          t("mobile.work-orders.TodayScreen.TodayCard.meta.2", {
            priority: order.priority,
          }),
        ]
      : facts.place,
    false,
  );
  const actions = plateActionsOf({
    inProgress,
    start: row.start,
    mayHold: mayPhoneHold(
      order,
      { id: data.personId, roles: data.roles },
      data.may,
      data.schedule.crews,
    ),
  });
  const pill = platePillOf({ inProgress, unmet: facts.unmet !== null });
  const open = () => onOpen(order.id);
  const label = [
    facts.code,
    order.scheduled_start_time,
    facts.title,
    workOrderStatusLabels[order.status],
    place,
    ...cells.map((cell) => `${readoutWords[cell.kind]} ${cell.value}`),
    facts.carried,
    facts.unmet,
    facts.stopped,
    row.section === "active" ? timerWords(row) : null,
    facts.sync?.label,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <View
      style={[
        styles.plate,
        compact && styles.plateCompact,
        actions.lifted
          ? [nativeLift(platform, scheme), styles.lifted]
          : // A plain group: the sheet surface and its normal shadow.
            {
              backgroundColor: colors.surface,
              borderColor:
                scheme === "dark" || platform !== "ios"
                  ? colors.hairline
                  : "transparent",
              boxShadow: scheme === "dark" ? undefined : shadows.light.sheet,
            },
      ]}
    >
      <Press label={label} onPress={open} style={styles.plateMain}>
        <View style={[styles.plateMeta, large && styles.plateMetaStacked]}>
          <View style={styles.inline}>
            {facts.code ? <RecordTag code={facts.code} /> : null}
            {order.scheduled_start_time ? (
              <HumText type="meta" mono color={colors.textSecondary}>
                {order.scheduled_start_time}
              </HumText>
            ) : null}
          </View>
          {pill === "notReady" ? (
            <NotReadyChip />
          ) : (
            <StatusChip status={order.status} />
          )}
        </View>
        <HumText
          type={compact ? "row-title" : "body-large"}
          color={colors.textPrimary}
          style={compact ? undefined : styles.plateTitle}
        >
          {facts.title}
        </HumText>
        <View style={styles.notice}>
          <Icon name="asset" size={16} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.flex}>
            {place}
          </HumText>
        </View>
        {cells.length > 0 ? <Readout cells={cells} large={large} /> : null}
        {facts.unmet ? (
          <View style={styles.notice}>
            <Icon
              name={facts.blocked ? "lock" : "warning"}
              size={16}
              color={colors.amberText}
            />
            <HumText type="meta" color={colors.amberText} style={styles.flex}>
              {facts.unmet}
            </HumText>
          </View>
        ) : null}
      </Press>
      {next && checklist ? (
        <Press
          label={`${checklistCopy.goToStep(next.number)}. ${next.step.title}`}
          onPress={() => onOpen(order.id, { checklistStep: next.step.id })}
          style={styles.resume}
        >
          <View
            style={{
              padding: 8,
              borderRadius: 10,
              backgroundColor: colors.focusBg,
            }}
          >
            <Icon name="checklist" size={20} color={colors.focus} />
          </View>
          <View style={styles.flex}>
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.today.continue", {
                number: next.number,
                total: checklist.state.total,
              })}
            </HumText>
            <HumText type="row-title" color={colors.textPrimary}>
              {next.step.title}
            </HumText>
            <View
              accessible={false}
              style={{
                marginTop: 6,
                borderRadius: 2,
                height: 4,
                backgroundColor: colors.hairline,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  height: 4,
                  backgroundColor: colors.focus,
                  width: `${(100 * checklist.state.sections.reduce((sum, section) => sum + section.steps.filter((step) => step.counted !== null).length, 0)) / checklist.state.total}%`,
                }}
              />
            </View>
          </View>
          <Icon name="chevron-right" size={18} color={colors.textSecondary} />
        </Press>
      ) : null}
      <View
        style={[
          styles.actions,
          compact && styles.actionsCompact,
          large && styles.actionsStacked,
        ]}
      >
        {actions.primary ? (
          <PlateButton
            kind="primary"
            label={
              actions.primary === "start_work"
                ? t("mobile.work-orders.TodayScreen.TodayCard.label")
                : t("mobile.work-orders.TodayScreen.TodayCard.label.2")
            }
            onPress={() => onStart(order.id)}
            fill
          />
        ) : null}
        {actions.secondary === "hold" ? (
          <PlateButton
            kind="secondary"
            label={t("mobile.work-orders.TodayScreen.TodayCard.label.3")}
            text={t("mobile.work-orders.TodayScreen.TodayCard.2")}
            onPress={() => onOpen(order.id, "hold")}
            fill={!actions.primary || large}
          />
        ) : (
          <PlateButton
            kind="secondary"
            label={t("mobile.work-orders.TodayScreen.TodayCard.label.4")}
            onPress={open}
            fill={!actions.primary || large}
          />
        )}
      </View>
    </View>
  );
}

/**
 * The readout strip between two hairlines: each cell a mono value over its
 * label, split by hairlines. At the largest sizes, one cell per line, label
 * then value. Plain values, not Readings: no bar.
 */
function Readout({
  cells,
  large,
}: {
  cells: readonly ReadoutCell[];
  large: boolean;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.readout,
        large && styles.readoutStacked,
        { borderColor: colors.hairline },
      ]}
    >
      {cells.map((cell, i) => (
        <View
          key={cell.kind}
          style={[
            large ? styles.cellStacked : styles.cell,
            i > 0 &&
              (large
                ? {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.hairline,
                  }
                : {
                    borderLeftWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.hairline,
                  }),
          ]}
        >
          {large ? (
            <>
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.cellLabel}
              >
                {readoutWords[cell.kind]}
              </HumText>
              <HumText type="telemetry" mono color={colors.textPrimary}>
                {cell.value}
              </HumText>
            </>
          ) : (
            <>
              <HumText type="telemetry" mono color={colors.textPrimary}>
                {cell.value}
              </HumText>
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.cellLabel}
              >
                {readoutWords[cell.kind]}
              </HumText>
            </>
          )}
        </View>
      ))}
    </View>
  );
}

/**
 * The plate's buttons: `50pt` on iOS at `--radius-action`; Material's `48dp`
 * full-round button on Android. The primary is the screen's one Marigold
 * (Porcelain in dark); `More` is the `…` icon button.
 */
function PlateButton({
  kind,
  label,
  text,
  onPress,
  fill,
}: {
  kind: "primary" | "secondary";
  /** The accessible name. */
  label: string;
  /** The words shown, when not the name; none on `More`, which shows `…`. */
  text?: string;
  onPress: () => void;
  fill: boolean;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const button = buttonLook(colors, scheme, kind, "default", motion);
  const shown = kind === "primary" ? label : text;
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.button,
        fill && styles.flex,
        {
          backgroundColor: button.backgroundColor,
          borderColor: button.borderColor,
          borderWidth: button.borderWidth,
          borderRadius: platform === "ios" ? button.borderRadius : radius.pill,
          minHeight: look[platform].primary,
        },
      ]}
    >
      {shown ? (
        <HumText type="body-large" color={button.color} style={styles.strong}>
          {shown}
        </HumText>
      ) : (
        <Icon name="more-horizontal" size={20} color={button.color} />
      )}
    </Press>
  );
}

/** A heading and its rows in one group (Later today, Done today). */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View style={styles.section}>
      <HumText
        type="meta"
        color={colors.textSecondary}
        accessibilityRole="header"
        style={[
          styles.groupTitle,
          {
            fontWeight: "600",
            fontSize: 15,
            lineHeight: 21,
            letterSpacing: -0.2,
            textTransform: "none",
          },
        ]}
      >
        {title}
      </HumText>
      <View
        style={[
          styles.group,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {Children.toArray(children)}
      </View>
    </View>
  );
}

/**
 * A `Later today` row: the time column, the rail and its dot (a hollow ring;
 * filled ink for a job in progress; never violet or a status colour), the
 * title and a meta line with the status in words. No buttons; the row opens
 * the work order. At the largest sizes the time moves above the title.
 */
function LaterRow({
  row,
  data,
  first,
  onOpen,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const { order } = row;
  const facts = rowFacts(row, data);
  const inProgress = row.section === "active";
  const time = laterTimeOf({
    startTime: order.scheduled_start_time,
    estimatedHours: order.estimated_hours,
  });
  const meta = [
    ...facts.place,
    t("mobile.work-orders.TodayScreen.TodayCard.meta.2", {
      priority: order.priority,
    }),
  ];
  const label = [
    facts.code,
    time,
    facts.title,
    workOrderStatusLabels[order.status],
    metaLine(meta, false),
    facts.carried,
    facts.holdText,
    facts.unmet,
    facts.stopped,
    inProgress ? timerWords(row) : null,
    facts.sync?.label,
  ]
    .filter(Boolean)
    .join(", ");
  const timeText = time ? (
    <HumText type="meta" mono color={colors.textSecondary}>
      {time}
    </HumText>
  ) : null;
  return (
    <Press label={label} onPress={() => onOpen(order.id)} style={styles.row}>
      <View
        style={[
          styles.rowBody,
          !first && {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderColor: colors.hairline,
          },
        ]}
      >
        <View style={styles.plateMeta}>
          <View style={styles.inline}>
            {facts.code ? <RecordTag code={facts.code} /> : null}
            {timeText}
          </View>
          {!inProgress && !facts.hold ? (
            <StatusChip status={order.status} />
          ) : null}
        </View>
        <HumText type="row-title" color={colors.textPrimary}>
          {facts.title}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {metaLine(meta, large)}
        </HumText>
        {inProgress ? (
          <View style={styles.notice}>
            <Icon
              name={workOrderStatusIcon.in_progress}
              size={14}
              color={colors.textSecondary}
            />
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={styles.flex}
            >
              {workOrderStatusLabels.in_progress}
            </HumText>
          </View>
        ) : null}
        {facts.hold && facts.holdText ? (
          <View style={styles.notice}>
            <Icon
              name={phoneHoldReasonIcon(
                data.holdReasons,
                facts.hold.reason_key,
              )}
              size={14}
              color={colors.amberText}
            />
            <HumText type="meta" color={colors.amberText} style={styles.flex}>
              {facts.holdText}
            </HumText>
          </View>
        ) : null}
        {facts.unmet ? <ReadinessPreview start={row.readiness} /> : null}
        {facts.sync ? <RowPill pill={facts.sync} fit={large} /> : null}
      </View>
    </Press>
  );
}

/** A `Done today` row: quiet, with its own sync state at the trailing edge. */
function DoneRow({
  row,
  data,
  onOpen,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  onOpen: (id: string) => void;
}) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const { order } = row;
  const facts = rowFacts(row, data);
  const complete = row.completed_at
    ? t("mobile.work-orders.TodayScreen.TodayCard.meta", {
        siteDayTime: siteDayTime(row.completed_at, data.timeZone),
      })
    : null;
  const label = [facts.code, facts.title, complete, facts.sync?.label]
    .filter(Boolean)
    .join(", ");
  return (
    <Press
      label={label}
      onPress={() => onOpen(order.id)}
      style={[
        styles.doneRow,
        large && styles.doneStacked,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.flex}>
        <HumText
          type="row-title"
          color={colors.textSecondary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {facts.title}
        </HumText>
        {complete ? (
          <HumText type="meta" color={colors.textSecondary}>
            {complete}
          </HumText>
        ) : null}
      </View>
      {facts.sync ? <RowPill pill={facts.sync} fit={large} /> : null}
    </Press>
  );
}

/** The screen's own plain list row, in an inset group (*Quiet and empty states*). */
function PlainRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <Press label={label} onPress={onPress} style={styles.plainRow}>
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.flex}
        >
          {label}
        </HumText>
        <Icon name="chevron-right" size={14} color={colors.textSecondary} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  leaving: { position: "absolute", top: 0, left: 0, right: 0 },
  title: { gap: spacing.unit },
  offline: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  inline: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  section: { gap: spacing.unit },
  groupTitle: {
    paddingHorizontal: spacing.unit,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  group: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  plate: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  plateCompact: { paddingBottom: spacing.md },
  lifted: { borderWidth: 0 },
  resume: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  plateMain: { paddingTop: spacing.lg, gap: spacing.sm },
  plateMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  plateMetaStacked: { flexDirection: "column", alignItems: "flex-start" },
  plateTitle: {
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.4,
    fontWeight: "600",
  },
  readout: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginVertical: spacing.unit,
  },
  readoutStacked: { flexDirection: "column" },
  // Each cell grows from its own width, so a time keeps to one line while
  // the strip has room, and the cells share what's left.
  cell: {
    flexGrow: 1,
    flexShrink: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: 2,
  },
  cellStacked: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "baseline",
    columnGap: spacing.md,
    paddingVertical: spacing.sm,
  },
  cellLabel: { fontSize: 13 },
  actions: {
    flexDirection: "row-reverse",
    gap: spacing.sm,
    paddingTop: spacing.lg,
  },
  actionsCompact: { paddingTop: spacing.md },
  actionsStacked: { flexDirection: "column" },
  button: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    paddingHorizontal: spacing.lg,
  },
  strong: { fontWeight: "600" },
  flex: { flex: 1 },
  row: {
    flexDirection: "row",
    alignItems: "stretch",
    minHeight: rowHeight,
    paddingLeft: spacing.md,
  },
  rowBody: {
    flex: 1,
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingRight: spacing.md,
  },
  doneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: rowHeight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: -StyleSheet.hairlineWidth,
  },
  doneStacked: { flexDirection: "column", alignItems: "flex-start" },
  plainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
