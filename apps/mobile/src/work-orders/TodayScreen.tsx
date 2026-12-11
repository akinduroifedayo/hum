import { t } from "@hum/i18n/mobile";
import {
  dayLabel,
  openHold,
  readinessCheckLabels,
  shiftHoursLabel,
  siteClock,
  siteDayTime,
  spokenText,
  workOrderStatusLabels,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { StoppedSignal } from "../assets/DowntimePanel";
import { AssetPicture } from "../assets/picture";
import { PrimaryButton, TextButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  rootTitleMaxScale,
  touchTarget,
} from "../shell/layout.ts";
import { liftStyle } from "../shell/lift.ts";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import {
  formatPhoneDuration,
  mayPhoneHold,
  phoneHoldReasonIcon,
} from "./hold-model.ts";
import { MetaLine } from "./MetaLine";
import { workOrderPill } from "./media.ts";
import { codeOf, metaLine, placeParts, unbroken } from "./model.ts";
import { OnTheSpotSheet } from "./OnTheSpotSheet";
import { StatusChip } from "./StatusChip";
import { promptTodayStart, todayStartChanged } from "./TodayStart";
import { type TodayRow, todaySummaryParts } from "./today.ts";
import { type PhoneWorkOrders, UnplannedPill } from "./WorkOrdersScreen";

export function TodayScreen({
  data,
  source,
  onOpen,
  onAll,
  onRetrySync,
  refreshCount,
  starting,
  onStartOnSpot,
  onCloseOnSpot,
  showOnSpotLink,
}: {
  data: PhoneWorkOrders;
  source: NonNullable<PhoneWorkOrders["today"]>;
  onOpen: (id: string, action?: "hold") => void;
  onAll?: () => void;
  onRetrySync: () => void;
  refreshCount: number;
  starting: boolean;
  onStartOnSpot: () => void;
  onCloseOnSpot: () => void;
  showOnSpotLink: boolean;
}) {
  const { colors } = useShell();
  const status = useShellStatus();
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

  const { sections, today, shift } = useMemo(
    () => source.read(now),
    [source, now],
  );
  const toDo = sections.up_next.filter((row) => row.order.status !== "on_hold");
  const heldRows = [
    ...sections.up_next.filter((row) => row.order.status === "on_hold"),
    ...sections.carried_over,
  ];
  const shiftKey = shift ? `${shift.day}/${shift.shift.id}` : today;
  const snapshotKey = `${shiftKey}/${refreshCount}/${source.lastSyncedAt !== null}`;
  const takeSnapshot = () => ({
    key: snapshotKey,
    ids: [...toDo, ...heldRows, ...sections.active].map((row) => row.order.id),
  });
  const [snapshot, setSnapshot] = useState(takeSnapshot);
  const order = snapshot.key === snapshotKey ? snapshot : takeSnapshot();
  if (snapshot !== order) setSnapshot(order);

  const byId = new Map(toDo.map((row) => [row.order.id, row]));
  const ordered = order.ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  const visible = new Set(order.ids);
  const held = heldRows.filter((row) => visible.has(row.order.id));
  const [startError, setStartError] = useState(false);
  const start = (id: string) => {
    promptTodayStart(source, id, data.timeZone, status.connection, (result) => {
      setStartError(!result.ok);
      if (result.ok) setNow(new Date());
    });
  };
  const next = sections.active.length === 0 ? ordered[0] : undefined;
  const upcoming = next ? ordered.slice(1) : ordered;
  const count = sections.active.length + ordered.length + held.length;
  const loading =
    count === 0 &&
    sections.done.length === 0 &&
    source.lastSyncedAt === null &&
    status.connection === "online" &&
    !status.syncError;
  const featuredActive =
    sections.active.find((row) => row.timer.state === "running") ??
    sections.active[0];
  const hours = [...sections.active, ...ordered, ...held].reduce(
    (sum, row) => sum + (row.order.estimated_hours ?? 0),
    0,
  );
  const summary = todaySummaryParts({
    day: shift?.day ?? today,
    shift: shift?.shift.name,
    crew: shift?.crew.name,
    count,
    hours,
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
          maxScale={rootTitleMaxScale}
        />
        <MetaLine parts={summary} type="body" color={colors.textSecondary} />
      </View>
      {offline || status.syncError ? (
        <View style={[styles.offline, { borderColor: colors.hairline }]}>
          <View style={styles.notice}>
            <Icon name="no-connection" color={colors.textSecondary} size={18} />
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
      {source.onTheSpot && showOnSpotLink && count > 0 ? (
        <TextButton
          label={t("mobile.onTheSpot.titleBreakdown")}
          align="start"
          onPress={onStartOnSpot}
        />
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
      {featuredActive ? (
        <TodayGroup
          title={t("mobile.work-orders.TodayScreen.TodayScreen.title")}
          lifted={featuredActive.timer.state === "running"}
        >
          <TodayCard
            row={featuredActive}
            data={data}
            featured
            onOpen={onOpen}
            onStart={start}
          />
          {sections.active
            .filter((row) => row !== featuredActive)
            .map((row) => (
              <TodayCard
                key={row.order.id}
                row={row}
                data={data}
                onOpen={onOpen}
              />
            ))}
        </TodayGroup>
      ) : null}
      {next ? (
        <TodayGroup
          title={[
            t("mobile.work-orders.TodayScreen.TodayScreen.title.2"),
            t("mobile.work-orders.TodayScreen.TodayScreen.title.3", {
              priority: next.order.priority,
            }),
            next.order.scheduled_start_time,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <TodayCard
            row={next}
            data={data}
            featured
            onOpen={onOpen}
            onStart={start}
          />
        </TodayGroup>
      ) : null}
      {held.length > 0 ? (
        <TodayGroup
          title={t("mobile.work-orders.TodayScreen.TodayScreen.title.4", {
            length: held.length,
          })}
        >
          {held.map((row) => (
            <TodayCard
              key={row.order.id}
              row={row}
              data={data}
              onOpen={onOpen}
            />
          ))}
        </TodayGroup>
      ) : null}
      {upcoming.length > 0 ? (
        <TodayGroup
          title={t("mobile.work-orders.TodayScreen.TodayScreen.title.5", {
            length: upcoming.length,
          })}
        >
          {upcoming.map((row) => (
            <TodayCard
              key={row.order.id}
              row={row}
              data={data}
              onOpen={onOpen}
            />
          ))}
        </TodayGroup>
      ) : null}
      {sections.done.length > 0 ? (
        <TodayGroup
          title={t("mobile.work-orders.TodayScreen.TodayScreen.title.6", {
            length: sections.done.length,
          })}
        >
          {sections.done.map((row) => (
            <TodayCard
              key={row.order.id}
              row={row}
              data={data}
              onOpen={onOpen}
            />
          ))}
        </TodayGroup>
      ) : null}
      {loading ? (
        <View
          accessible
          accessibilityLabel={spokenText(
            t("mobile.work-orders.TodayScreen.TodayScreen.accessibilityLabel"),
          )}
          accessibilityState={{ busy: true }}
          style={styles.stack}
        >
          {[124, 72, 72].map((height, i) => (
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
      ) : count === 0 && sections.done.length === 0 ? (
        <View style={styles.title}>
          <HumText
            type="body-large"
            style={styles.strong}
            color={colors.textPrimary}
          >
            {t("mobile.work-orders.TodayScreen.TodayScreen.5")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {shift
              ? t("mobile.work-orders.TodayScreen.TodayScreen.6", {
                  name: shift.crew.name,
                  name2: shift.shift.name,
                  shiftHoursLabel: shiftHoursLabel(shift.shift),
                })
              : t("mobile.work-orders.TodayScreen.TodayScreen.7")}
          </HumText>
          {source.onTheSpot ? (
            <TextButton
              label={t("mobile.onTheSpot.titleBreakdown")}
              onPress={onStartOnSpot}
              align="start"
            />
          ) : null}
        </View>
      ) : null}
      {onAll ? (
        <TextButton
          label={t("mobile.work-orders.TodayScreen.TodayScreen.label.2")}
          onPress={onAll}
          align="start"
        />
      ) : null}
    </View>
  );
}

/** A titled group; `lifted` while a job in it is running (one per screen). */
function TodayGroup({
  title,
  lifted = false,
  children,
}: {
  title: string;
  lifted?: boolean;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  return (
    <View style={styles.section}>
      <HumText
        type="meta"
        color={colors.textSecondary}
        accessibilityRole="header"
        style={styles.groupTitle}
      >
        {title}
      </HumText>
      <View
        style={[
          styles.group,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
          lifted ? liftStyle(platform, scheme) : null,
        ]}
      >
        {children}
      </View>
    </View>
  );
}

function TodayCard({
  row,
  data,
  featured = false,
  onOpen,
  onStart,
}: {
  row: TodayRow;
  data: PhoneWorkOrders;
  featured?: boolean;
  onOpen: (id: string, action?: "hold") => void;
  onStart?: (id: string) => void;
}) {
  const { colors, fontScale, platform } = useShell();
  const { order, timer } = row;
  const active = row.section === "active";
  const large = fontScale >= largeTextScale;
  const code = unbroken(codeOf(order));
  const title = unbroken(order.title);
  const asset = data.assets.find((a) => a.id === order.asset_id);
  const stopped = asset?.downtime?.restarted_at === null;
  const place = placeParts(order, data.assets, data.places);
  const hold =
    order.status === "on_hold"
      ? openHold(data.holds.filter((h) => h.work_order_id === order.id))
      : null;
  const holdText = hold
    ? `${hold.reason} · ${hold.held_by_name} · ${siteDayTime(hold.started_at, data.timeZone)}`
    : null;
  const firstUnmet =
    row.readiness.kind === "ready" ? undefined : row.readiness.unmet[0];
  const unmet =
    firstUnmet && row.section !== "done"
      ? t("mobile.work-orders.TodayScreen.TodayCard.unmet", {
          readinessCheckLabels: readinessCheckLabels[firstUnmet],
        })
      : null;
  const carried = row.carried_from
    ? t("mobile.work-orders.TodayScreen.TodayCard.carried", {
        dayLabel: dayLabel(row.carried_from),
      })
    : null;
  const duration =
    order.estimated_hours === null ? null : `${order.estimated_hours} h`;
  const metaParts = row.completed_at
    ? [
        t("mobile.work-orders.TodayScreen.TodayCard.meta", {
          siteDayTime: siteDayTime(row.completed_at, data.timeZone),
        }),
      ]
    : featured
      ? place
      : [
          ...place,
          t("mobile.work-orders.TodayScreen.TodayCard.meta.2", {
            priority: order.priority,
          }),
          duration,
        ].filter((p): p is string => Boolean(p));
  const meta = metaLine(metaParts, large);
  const timerLine = active
    ? [
        timer.state === "stopped" && timer.reason === "switched"
          ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine")
          : timer.state === "running"
            ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.2")
            : timer.state === "held"
              ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.3")
              : timer.state === "stopped"
                ? t("mobile.work-orders.TodayScreen.TodayCard.timerLine.4")
                : t("mobile.work-orders.TodayScreen.TodayCard.timerLine.5"),
        formatPhoneDuration(row.my_time_ms),
      ].join(" · ")
    : null;
  const sync = workOrderPill(row.sync, order.media);
  const canHold =
    active &&
    featured &&
    mayPhoneHold(
      order,
      { id: data.personId, roles: data.roles },
      data.may,
      data.schedule.crews,
    );
  const start = featured && onStart && row.start;
  const open = () => onOpen(order.id);
  const accessibilityLabel = [
    code,
    title,
    workOrderStatusLabels[order.status],
    metaLine(metaParts, false),
    order.scheduled_start_time,
    carried,
    holdText,
    unmet,
    stopped
      ? t("mobile.work-orders.TodayScreen.TodayCard.accessibilityLabel")
      : null,
    timerLine,
    sync?.label,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <View
      style={[
        styles.card,
        featured && styles.featured,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={[styles.titleRow, large && styles.titleStack]}>
        <Press
          label={accessibilityLabel}
          onPress={open}
          style={styles.cardMain}
        >
          <View style={[styles.metaRow, large && styles.stackMeta]}>
            <View style={styles.badges}>
              {order.code || !order.unplanned ? (
                <RecordTag code={code} />
              ) : null}
              {active || hold ? <StatusChip status={order.status} /> : null}
            </View>
            {order.scheduled_start_time && !featured ? (
              <HumText type="meta" mono color={colors.textSecondary}>
                {order.scheduled_start_time}
              </HumText>
            ) : duration && featured ? (
              <HumText type="meta" mono color={colors.textSecondary}>
                {duration}
              </HumText>
            ) : null}
          </View>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={[styles.strong, featured && styles.featuredTitle]}
            lines={featured ? undefined : { normal: 2, large: "wrap" }}
          >
            {title}
          </HumText>
          {meta ? (
            <HumText type="meta" color={colors.textSecondary}>
              {meta}
            </HumText>
          ) : null}
          {holdText && hold ? (
            <View style={styles.notice}>
              <Icon
                name={phoneHoldReasonIcon(data.holdReasons, hold.reason_key)}
                size={16}
                color={colors.amberText}
              />
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.flex}
              >
                {holdText}
              </HumText>
            </View>
          ) : null}
          {carried ? (
            <HumText type="meta" color={colors.textSecondary}>
              {carried}
            </HumText>
          ) : null}
          {unmet ? (
            <HumText type="meta" color={colors.amberText}>
              {unmet}
            </HumText>
          ) : null}
          {stopped ? <StoppedSignal /> : null}
          {order.unplanned ? <UnplannedPill /> : null}
          {timerLine ? (
            <HumText type="meta" mono color={colors.textSecondary}>
              {timerLine}
            </HumText>
          ) : null}
          {sync ? (
            <View style={styles.sync}>
              <RowPill pill={sync} />
            </View>
          ) : null}
        </Press>
        {asset ? (
          <AssetPicture
            assetId={asset.id}
            name={asset.name}
            mainPhoto={asset.main_photo}
            type={
              data.assetTypes.find((t) => t.id === asset.asset_type_id) ?? null
            }
            slot="card"
            openable
            style={large ? styles.pictureLarge : styles.picture}
          />
        ) : null}
      </View>
      {start || canHold ? (
        <View style={[styles.actions, large && styles.actionsStacked]}>
          {start ? (
            <View style={styles.flex}>
              <PrimaryButton
                label={
                  start === "start_work"
                    ? t("mobile.work-orders.TodayScreen.TodayCard.label")
                    : t("mobile.work-orders.TodayScreen.TodayCard.label.2")
                }
                onPress={() => onStart(order.id)}
              />
            </View>
          ) : null}
          <Press
            label={
              canHold
                ? t("mobile.work-orders.TodayScreen.TodayCard.label.3")
                : t("mobile.work-orders.TodayScreen.TodayCard.label.4")
            }
            onPress={canHold ? () => onOpen(order.id, "hold") : open}
            style={[
              styles.secondary,
              {
                borderColor: colors.hairlineStrong,
                minHeight: touchTarget[platform].size,
              },
            ]}
          >
            {canHold ? (
              <HumText type="body" color={colors.textPrimary}>
                {t("mobile.work-orders.TodayScreen.TodayCard.2")}
              </HumText>
            ) : (
              <Icon
                name="more-horizontal"
                size={20}
                color={colors.textPrimary}
              />
            )}
          </Press>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  title: { gap: spacing.unit },
  offline: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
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
  card: {
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  featured: { paddingHorizontal: spacing.lg },
  cardMain: {
    flex: 1,
    alignSelf: "stretch",
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  stackMeta: { flexDirection: "column", alignItems: "flex-start" },
  badges: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.unit,
  },
  strong: { fontWeight: "600" },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  titleStack: { flexDirection: "column", gap: spacing.sm },
  picture: { marginTop: spacing["3xl"] },
  pictureLarge: { marginBottom: spacing.md },
  featuredTitle: { fontSize: 20 },
  sync: { alignSelf: "flex-start" },
  flex: { flex: 1 },
  actions: {
    flexDirection: "row-reverse",
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  actionsStacked: { flexDirection: "column" },
  secondary: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
