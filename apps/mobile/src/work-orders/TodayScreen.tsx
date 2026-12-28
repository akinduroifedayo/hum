import { t } from "@hum/i18n/mobile";
import {
  approvalStopsStart,
  checkList,
  creditedWords,
  dayLabel,
  openHold,
  siteClock,
  siteDayTime,
  spokenText,
  workOrderStatusLabels,
} from "@hum/session";
import {
  iconSize,
  nativeFontFamilies,
  type PhoneTextStyle,
  phoneSizes,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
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
import { WordsBy } from "../agents/WordsBy";
import { TextButton } from "../auth/ui";
import { HomeSection } from "../home/HomeParts";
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
  plateFactsOf,
  plateFilledOf,
  plateStateOf,
  quietLineOf,
} from "../home/home.ts";
import { ActionButton } from "../shell/action-button";
import { crossFadeOf, tapsAllowed } from "../shell/gestures.ts";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  recordTextMaxScale,
  rootTitleMaxScale,
} from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import {
  HumText,
  LargeTitle,
  Press,
  useShell,
  useShellStatus,
} from "../shell/ui";
import {
  approvalCheckOf,
  approvalSpoken,
  approvalStateOf,
} from "./approval.ts";
import { Panel, PanelRow, StatusLine } from "./blocks";
import { checklistCopy, workOrderCopy } from "./copy.ts";
import {
  formatPhoneDuration,
  mayPhoneHold,
  phoneHoldReasonIcon,
} from "./hold-model.ts";
import { homeRowOf, leadNameOf, planningWords, syncItemOf } from "./list.ts";
import { MetaLine } from "./MetaLine";
import { codeOf, metaLine, placeParts, unbroken } from "./model.ts";
import { OnTheSpotSheet } from "./OnTheSpotSheet";
import { firstUnrecordedStep } from "./record-page.ts";
import { NotReadyChip, StatusChip } from "./StatusChip";
import { promptTodayStart, todayStartChanged } from "./TodayStart";
import { type TodayRow, todaySummaryParts } from "./today.ts";
import { ThirdItems, WorkOrderRow } from "./WorkOrderRow";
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
  underPlate?: (plateInProgress: boolean, plateFilled: boolean) => ReactNode;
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
            .map(
              (row) =>
                row.order.code ??
                creditedWords(row.order.title, row.order.title_by),
            )}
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
                styles.block,
                { height, backgroundColor: colors.skeleton },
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
      {underPlate?.(
        home.featured?.inProgress ?? false,
        featured
          ? plateFilledOf({
              start: featured.start,
              blocked:
                featured.readiness.kind === "blocked" ||
                approvalStopsStart(featured.order.approval),
            })
          : false,
      )}
      {later.length > 0 ? (
        <HomeSection
          title={t("mobile.work-orders.TodayScreen.TodayScreen.later")}
        >
          <Panel>
            {later.map((row) => (
              <LaterRow
                key={row.order.id}
                row={row}
                data={data}
                onOpen={onOpen}
              />
            ))}
          </Panel>
        </HomeSection>
      ) : null}
      {done.length > 0 ? (
        <HomeSection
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
          <Panel>
            {done.map((row) => (
              <DoneRow
                key={row.order.id}
                row={row}
                data={data}
                onOpen={onOpen}
              />
            ))}
          </Panel>
        </HomeSection>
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

/** A row's least height on Home (DESIGN.md: 60pt). */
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
 * still. Opacity only: the plate's line and fill are drawn inside it and
 * never animate.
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
function rowFacts(row: TodayRow, data: PhoneWorkOrders, offline = false) {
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
    /** Why, who and since when. */
    holdText: hold
      ? [
          hold.reason,
          hold.held_by_name,
          siteDayTime(hold.started_at, data.timeZone),
        ].join(" · ")
      : null,
    blocked,
    approval: approvalStateOf(order),
    /** Who the start waits for, while the approval stops it. */
    approvalWaits:
      approvalCheckOf(order, {
        timeZone: data.timeZone,
        now: new Date(),
        offline,
      })?.reason ?? null,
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
    sync: syncItemOf(row.sync, order.media),
  };
}

/** The person's timer in words, for the spoken label (the plate shows `My time`). */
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

/** The Now plate's colours: navy while the person's timer runs, else white. */
function usePlateInk(running: boolean) {
  const { colors, scheme } = useShell();
  return running
    ? {
        fill: colors.railBg,
        edge: scheme === "dark" ? colors.railOutline : colors.railBg,
        text: colors.railText,
        quiet: colors.railTextQuiet,
        warning: colors.railText,
        line: colors.railLine,
      }
    : {
        fill: colors.surface,
        edge: colors.hairline,
        text: colors.textPrimary,
        quiet: colors.textSecondary,
        warning: colors.amberText,
        line: colors.hairline,
      };
}

/**
 * The Now plate: the ID, start time and state, the title, the place, the
 * person's time while it runs, the facts in words, the not-ready line and the
 * buttons. Dark only while the person's own timer runs, never lifted or
 * animated; a tap anywhere outside the buttons opens the work order.
 * Contracted, a next job keeps its warnings and buttons, takes a row's title
 * and has no facts line; its priority joins the place.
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
  const { type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const { order } = row;
  const running = row.timer.state === "running";
  const ink = usePlateInk(running);
  const offline = useShellStatus().connection === "offline";
  const facts = rowFacts(row, data, offline);
  const checklist = data.checklist?.read(order);
  const next =
    inProgress && checklist?.known && !data.route?.read(order, checklist)
      ? firstUnrecordedStep(checklist.state)
      : null;
  const compact = contractIdle && !inProgress;
  const { myTime, words } = plateFactsOf({
    inProgress,
    myTimeMs: row.my_time_ms,
    steps: checklist?.known ? checklist.state : null,
    priority: order.priority,
    estimatedHours: order.estimated_hours,
  });
  // The time leads the words of a job whose timer isn't running.
  const line =
    myTime && !running
      ? [t("mobile.work-orders.TodayScreen.fact.myTimeIs", { time: myTime })]
      : [];
  if (!compact) line.push(...words);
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
  const state = plateStateOf({ inProgress, unmet: facts.unmet !== null });
  const open = () => onOpen(order.id);
  const label = [
    facts.code,
    order.scheduled_start_time,
    creditedWords(facts.title, order.title_by),
    workOrderStatusLabels[order.status],
    facts.approvalWaits ? null : approvalSpoken(order),
    facts.approvalWaits && `${facts.approval?.label}. ${facts.approvalWaits}`,
    place,
    ...(compact ? [] : words),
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
        { backgroundColor: ink.fill, borderColor: ink.edge },
      ]}
    >
      <Press label={label} onPress={open} style={styles.plateMain}>
        <View style={[styles.plateMeta, large && styles.plateMetaStacked]}>
          <View style={styles.inline}>
            {facts.code ? (
              <HumText
                type="meta"
                mono
                color={ink.quiet}
                maxScale={recordTextMaxScale}
              >
                {facts.code}
              </HumText>
            ) : null}
            {order.scheduled_start_time ? (
              <HumText
                type="body"
                text={type.rowMeta}
                tabular
                color={ink.quiet}
              >
                {order.scheduled_start_time}
              </HumText>
            ) : null}
          </View>
          {facts.approval && facts.approvalWaits ? (
            <StatusLine
              size="row"
              icon={facts.approval.icon}
              label={facts.approval.label}
              color={ink.warning}
            />
          ) : state === "notReady" ? (
            <NotReadyChip />
          ) : running ? (
            <StatusLine
              size="row"
              icon={workOrderStatusIcon.in_progress}
              label={workOrderStatusLabels.in_progress}
              color={ink.text}
            />
          ) : (
            <StatusChip status={order.status} />
          )}
        </View>
        <HumText
          type="body-large"
          text={compact ? type.rowTitle : plateTitle}
          color={ink.text}
        >
          {facts.title}
        </HumText>
        <WordsBy by={order.title_by} color={ink.quiet} />
        <HumText type="body" text={type.rowMeta} color={ink.quiet}>
          {place}
        </HumText>
        {running && myTime ? (
          <View style={[styles.time, large && styles.timeStacked]}>
            <HumText
              type="body-large"
              text={plateTime}
              tabular
              color={ink.text}
            >
              {myTime}
            </HumText>
            <HumText type="body" text={type.rowMeta} color={ink.quiet}>
              {t("mobile.work-orders.TodayScreen.fact.myTime")}
            </HumText>
          </View>
        ) : null}
        {line.length > 0 ? (
          <HumText type="body" text={type.rowMeta} tabular color={ink.quiet}>
            {metaLine(line, large)}
          </HumText>
        ) : null}
        {facts.approval ? (
          <HumText type="body" text={type.rowMeta} color={ink.quiet}>
            {facts.approvalWaits ?? facts.approval.label}
          </HumText>
        ) : null}
        {facts.unmet ? (
          <StatusLine
            size="row"
            icon={facts.blocked ? "lock" : "warning"}
            label={facts.unmet}
            color={ink.warning}
          />
        ) : null}
      </Press>
      {next && checklist ? (
        <Press
          label={`${checklistCopy.goToStep(next.number)}. ${next.step.title}`}
          onPress={() => onOpen(order.id, { checklistStep: next.step.id })}
          style={[styles.resume, { borderColor: ink.line }]}
        >
          <View style={styles.flex}>
            <HumText type="body" text={type.rowMeta} tabular color={ink.quiet}>
              {t("mobile.today.continue", {
                number: next.number,
                total: checklist.state.total,
              })}
            </HumText>
            <HumText type="body-large" text={type.rowTitle} color={ink.text}>
              {next.step.title}
            </HumText>
          </View>
          <Icon
            name="chevron-right"
            size={iconSize.compact}
            color={ink.quiet}
          />
        </Press>
      ) : null}
      <View style={[styles.actions, large && styles.actionsStacked]}>
        {actions.primary ? (
          <ActionButton
            size="list"
            locked={
              actions.primary === "start_work" &&
              (facts.blocked || facts.approvalWaits !== null)
            }
            label={
              actions.primary === "start_work"
                ? t("mobile.work-orders.TodayScreen.TodayCard.label")
                : t("mobile.work-orders.TodayScreen.TodayCard.label.2")
            }
            onPress={() => onStart(order.id)}
            style={large ? undefined : styles.flex}
          />
        ) : null}
        {actions.secondary === "hold" ? (
          <ActionButton
            size="list"
            tone={running ? "rail" : "secondary"}
            spoken={t("mobile.work-orders.TodayScreen.TodayCard.label.3")}
            label={t("mobile.work-orders.TodayScreen.TodayCard.2")}
            onPress={() => onOpen(order.id, "hold")}
            style={actions.primary || large ? undefined : styles.flex}
          />
        ) : (
          <MoreButton
            running={running}
            wide={!actions.primary && !large}
            onPress={open}
          />
        )}
      </View>
    </View>
  );
}

/** `…` opens the work order. Outlined, and square beside a primary. */
function MoreButton({
  running,
  wide,
  onPress,
}: {
  running: boolean;
  wide: boolean;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={t("mobile.work-orders.TodayScreen.TodayCard.label.4")}
      onPress={onPress}
      style={[
        styles.more,
        wide && styles.flex,
        running
          ? { borderColor: colors.railTextQuiet }
          : {
              backgroundColor: colors.surface,
              borderColor: colors.controlLine,
            },
      ]}
    >
      <Icon
        name="more-horizontal"
        size={iconSize.prominent}
        color={running ? colors.railText : colors.textPrimary}
      />
    </Press>
  );
}

/**
 * A `Later today` row: the work list's row with the start time, or the planned
 * time, where that has the finish day. A held row says why, who and since when
 * on its third line. No buttons; the row opens the work order.
 */
function LaterRow({
  row,
  data,
  onOpen,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  onOpen: (id: string) => void;
}) {
  const { fontScale } = useShell();
  const { order } = row;
  const facts = rowFacts(row, data);
  const lead = leadNameOf(order, data.schedule.people);
  const time = laterTimeOf({
    startTime: order.scheduled_start_time,
    estimatedHours: order.estimated_hours,
  });
  const spoken = [
    facts.code,
    time,
    creditedWords(facts.title, order.title_by),
    workOrderStatusLabels[order.status],
    approvalSpoken(order),
    metaLine(
      [
        ...facts.place,
        t("mobile.work-orders.TodayScreen.TodayCard.meta.2", {
          priority: order.priority,
        }),
      ],
      false,
    ),
    lead && workOrderCopy.leadMeta(lead),
    order.unplanned ? t("mobile.work-orders.list.unplanned") : null,
    ...planningWords(order, data),
    facts.carried,
    facts.holdText,
    facts.unmet,
    facts.stopped,
    row.section === "active" ? timerWords(row) : null,
    facts.sync?.label,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <WorkOrderRow
      inCard
      row={homeRowOf({ ...order, sync: row.sync }, data, {
        time,
        held:
          facts.hold && facts.holdText
            ? {
                icon: phoneHoldReasonIcon(
                  data.holdReasons,
                  facts.hold.reason_key,
                ),
                label: facts.holdText,
              }
            : null,
        spoken,
        large: fontScale >= largeTextScale,
      })}
      onPress={() => onOpen(order.id)}
    />
  );
}

/** A `Done today` row: quiet, with when and its own sync state in words. */
function DoneRow({
  row,
  data,
  onOpen,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  onOpen: (id: string) => void;
}) {
  const { colors, type } = useShell();
  const { order } = row;
  const facts = rowFacts(row, data);
  const complete = row.completed_at
    ? t("mobile.work-orders.TodayScreen.TodayCard.meta", {
        siteDayTime: siteDayTime(row.completed_at, data.timeZone),
      })
    : null;
  const label = [
    facts.code,
    creditedWords(facts.title, order.title_by),
    complete,
    facts.sync?.label,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <PanelRow
      label={label}
      onPress={() => onOpen(order.id)}
      style={styles.doneRow}
    >
      <View style={styles.doneWords}>
        <HumText
          type="body-large"
          text={{ ...type.rowTitle, fontWeight: "500" }}
          color={colors.textSecondary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {facts.title}
        </HumText>
        <WordsBy by={order.title_by} />
        {complete ? (
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
          >
            {complete}
          </HumText>
        ) : null}
        {facts.sync ? <ThirdItems items={[facts.sync]} /> : null}
      </View>
    </PanelRow>
  );
}

/** The screen's own plain list row, in its own card (*Quiet and empty states*). */
function PlainRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors, type } = useShell();
  return (
    <Panel>
      <PanelRow label={label} onPress={onPress}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          style={styles.flex}
        >
          {label}
        </HumText>
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.textSecondary}
        />
      </PanelRow>
    </Panel>
  );
}

/** The plate's title and time, which no other phone text is as large as. */
const plateTitle = {
  fontFamily: nativeFontFamilies.sans,
  fontSize: 20,
  lineHeight: 26,
  fontWeight: "600",
  letterSpacing: -0.3,
} as const satisfies PhoneTextStyle;
const plateTime = {
  fontFamily: nativeFontFamilies.sans,
  fontSize: 28,
  lineHeight: 34,
  fontWeight: "600",
  letterSpacing: -0.4,
} as const satisfies PhoneTextStyle;

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  leaving: { position: "absolute", top: 0, left: 0, right: 0 },
  title: { gap: spacing.unit },
  offline: {
    borderBottomWidth: 1,
    borderTopWidth: 1,
    paddingTop: spacing.md,
  },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  inline: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  block: { borderRadius: phoneSizes.card.radius },
  plate: {
    borderRadius: phoneSizes.panel.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  // The padding is the button's, so the card opens on a tap up to its edge.
  plateMain: { padding: phoneSizes.panel.padding, gap: spacing.sm },
  plateMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  plateMetaStacked: { flexDirection: "column", alignItems: "flex-start" },
  time: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  timeStacked: { flexDirection: "column", alignItems: "flex-start" },
  resume: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginHorizontal: phoneSizes.panel.padding,
    marginBottom: spacing.sm,
    minHeight: rowHeight,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
  },
  actions: {
    flexDirection: "row-reverse",
    gap: spacing.sm,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: phoneSizes.panel.padding,
  },
  actionsStacked: { flexDirection: "column" },
  more: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: phoneSizes.check.buttonHeight,
    minHeight: phoneSizes.check.buttonHeight,
    borderRadius: phoneSizes.check.buttonRadius,
    borderWidth: 1,
  },
  flex: { flex: 1 },
  doneRow: { minHeight: rowHeight },
  doneWords: { flex: 1, gap: spacing.unit },
});
