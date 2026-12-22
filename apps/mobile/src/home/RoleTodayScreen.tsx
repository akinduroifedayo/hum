import { t } from "@hum/i18n/mobile";
import {
  backlogCopy,
  backlogCountText,
  backlogJudgement,
  backlogLabourText,
  backlogMissingText,
  backlogShown,
  backlogTargetLines,
  backlogTargetText,
  siteClock,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { Children, Fragment, type ReactNode, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { complianceCopy } from "../pm-compliance/copy.ts";
import { OfflineLines } from "../pm-compliance/PmComplianceScreens";
import type { RequestFilterControl } from "../requests/filter.ts";
import { RequestFilterSegments, UnreadDot } from "../requests/MyRequests";
import { tabLabels } from "../shell/copy.ts";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  rootTitleMaxScale,
  touchTarget,
} from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import { formatPhoneDuration } from "../work-orders/hold-model.ts";
import { MetaLine } from "../work-orders/MetaLine";
import { unbroken } from "../work-orders/model.ts";
import { BacklogCard, ComplianceCard, HomeLink, ReviewCard } from "./HomeCards";
import {
  type CrewMember,
  type CrewStrip,
  insightPlace,
  type PanelSection,
  type PendingKind,
  pendingText,
  type RequestRow,
  type RoleSection,
  type RoleToday,
  type SectionState,
  type WeekView,
  type WorkRow,
  weekAsChart,
} from "./role-today.ts";

// Today by role (#861): the frame and each group of `roleTodayOf`, drawn
// from its `kind`. A group draws only what the model hands it.

export interface RoleTodayActions {
  onOpenWorkOrder: (id: string) => void;
  onOpenWeek: () => void;
  onOpenRequest: (id: string) => void;
  /** The filter `roleTodayOf` was given for the requests group. */
  requestFilter?: RequestFilterControl | undefined;
  onRetry: () => void;
  /** PM compliance's report, from its group (#523). */
  onOpenCompliance: () => void;
  onRetryCompliance: () => void;
  onOpenBacklog: () => void;
  onRetryBacklog: () => void;
  /** Reads the crew's time and jobs again. */
  onRetryCrew?: (() => void) | undefined;
  /** `SiteLeadCard`, where the site's measures are read. */
  siteLead?: ((lifted: boolean) => ReactNode) | undefined;
  /** `RolePanel`, for the groups drawn from Home's own reads. */
  rolePanel?: ((section: PanelSection) => ReactNode) | undefined;
  /** Today's Home content, for a duty with no data on the phone yet. */
  existing: ReactNode;
  /** `HomePanels`: before the existing content, or after the last group. */
  panels?: ReactNode;
  /** `HomeInsight`, drawn here only where `insightPlace` puts it among the groups. */
  insight?: ReactNode;
  /** Opens Ask Hum on Backlog, where AI is on. */
  onAskBacklog?: (() => void) | undefined;
  /** The Backlog count Hum recorded for the date it compares with. */
  backlogBefore?: number | null | undefined;
}

const words = {
  title: tabLabels.home,
  retry: t("mobile.work-orders.TodayScreen.TodayScreen.label"),
  saved: (savedAt: string | null) =>
    t("mobile.home.roleToday.saved", {
      value: savedAt
        ? t("mobile.work-orders.TodayScreen.TodayScreen.2", { savedAt })
        : "",
    }),
  myRequests: t("mobile.requests.mine.title"),
  weekTitle: t("mobile.home.roleToday.weekTitle"),
};

/** The Today frame for a duty with its own Home, and its groups. */
export function RoleTodayScreen({
  today,
  syncedAt,
  timeZone,
  entry,
  edit = null,
  ...actions
}: {
  today: RoleToday;
  syncedAt: number | null;
  timeZone: string;
  /** `HomeEditButton`, at the title's end. */
  edit?: ReactNode;
  /** The My requests entry, under the title as on every Home (#821). */
  entry: ReactNode;
} & RoleTodayActions) {
  const { colors, scheme } = useShell();
  const status = useShellStatus();
  const offline = status.connection === "offline";
  const savedAt =
    syncedAt === null ? null : siteClock(new Date(syncedAt), timeZone);
  return (
    <View style={styles.stack}>
      <View style={styles.title}>
        <View style={styles.titleLine}>
          <LargeTitle
            text={words.title}
            kind="root"
            maxScale={rootTitleMaxScale}
          />
          {edit}
        </View>
        <MetaLine
          parts={today.facts}
          type="meta"
          color={colors.textSecondary}
        />
      </View>
      {today.entry ? entry : null}
      {(offline || status.syncError) && syncedAt !== null ? (
        <View style={[styles.notice, { borderColor: colors.hairline }]}>
          <View style={styles.noticeLine}>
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
              style={styles.fill}
              accessibilityLiveRegion="polite"
            >
              {words.saved(savedAt)}
            </HumText>
          </View>
          {offline ? null : (
            <TextButton
              label={words.retry}
              onPress={actions.onRetry}
              align="start"
            />
          )}
        </View>
      ) : null}
      <RoleSections
        sections={today.sections}
        timeZone={timeZone}
        {...actions}
      />
    </View>
  );
}

/** The groups alone, in order: under the #820 plate or under the frame. */
export function RoleSections({
  sections,
  timeZone,
  plate = false,
  ...actions
}: {
  sections: readonly RoleSection[];
  timeZone: string;
  /** Under the #820 plate, which is then the first of the main work. */
  plate?: boolean;
} & RoleTodayActions) {
  const { panels = null, insight = null } = actions;
  const place = insightPlace(sections, plate);
  return (
    <View style={styles.stack}>
      {place === 0 ? insight : null}
      {sections.map((section, index) => (
        <Fragment key={section.kind}>
          {section.kind === "existing" ? panels : null}
          <SectionView section={section} timeZone={timeZone} {...actions} />
          {place === index + 1 ? insight : null}
        </Fragment>
      ))}
      {sections.some(({ kind }) => kind === "existing") ? null : panels}
    </View>
  );
}

function SectionView({
  section,
  timeZone,
  ...actions
}: { section: RoleSection; timeZone: string } & RoleTodayActions) {
  switch (section.kind) {
    case "pmCompliance":
      return (
        <ComplianceGroup
          section={section}
          actions={actions}
          timeZone={timeZone}
        />
      );
    case "backlog":
      return section.answer && section.ages ? (
        <BacklogCard
          answer={section.answer}
          ages={section.ages}
          before={
            section.note === null ? (actions.backlogBefore ?? null) : null
          }
          lifted={section.lifted}
          neutral={section.neutral}
          onOpenWorkOrder={actions.onOpenWorkOrder}
          onOpenBacklog={actions.onOpenBacklog}
          onAsk={actions.onAskBacklog}
          notes={
            <KeptNote
              section={section}
              timeZone={timeZone}
              failed={backlogCopy.loadFailed}
              onRetry={actions.onRetryBacklog}
            />
          }
        />
      ) : (
        <BacklogGroup section={section} actions={actions} timeZone={timeZone} />
      );
    case "siteLead":
      return <>{actions.siteLead?.(section.lifted)}</>;
    case "site":
    case "blocked":
    case "stores":
      return <>{actions.rolePanel?.(section)}</>;
    case "crew":
      return (
        <CrewGroup section={section} actions={actions} timeZone={timeZone} />
      );
    case "week":
      return <WeekGroup section={section} actions={actions} />;
    case "requests":
      return <RequestsGroup section={section} actions={actions} />;
    case "review":
      return <ReviewGroup section={section} actions={actions} />;
    case "existing":
      return <>{actions.existing}</>;
  }
}

type GroupProps<K extends RoleSection["kind"]> = {
  section: Extract<RoleSection, { kind: K }>;
  actions: RoleTodayActions;
};

/**
 * What a group with no saved copy shows: still rows while the first pull
 * runs (hidden from speech, no shimmer), `Couldn’t load {thing}` with Try
 * again, or offline the same title and how to load it. Null when the group
 * has content.
 */
function Pending({
  kind,
  state,
  rows,
  onRetry,
}: {
  kind: PendingKind;
  state: SectionState;
  rows: number;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  if (state === "loading")
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.pending}
      >
        {Array.from({ length: rows }, (_, i) => (
          <View
            key={i}
            style={[styles.skeleton, { backgroundColor: colors.skeleton }]}
          />
        ))}
      </View>
    );
  const text = pendingText(kind, state);
  if (!text) return null;
  return (
    <View style={styles.pending}>
      <HumText type="row-title" color={colors.textPrimary}>
        {text.title}
      </HumText>
      {text.body ? (
        <HumText type="body" color={colors.textSecondary}>
          {text.body}
        </HumText>
      ) : null}
      {text.retry ? (
        <TextButton label={words.retry} onPress={onRetry} align="start" />
      ) : null}
    </View>
  );
}

const pending = (state: SectionState) =>
  state === "loading" || state === "error" || state === "unavailable";

function Heading({ text, count }: { text: string; count?: number }) {
  const { colors } = useShell();
  return (
    <HumText
      type="meta"
      color={colors.textSecondary}
      accessibilityRole="header"
      style={styles.heading}
    >
      {text}
      {count !== undefined ? (
        <HumText
          type="meta"
          color={colors.textSecondary}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {" "}
          · {count}
        </HumText>
      ) : null}
    </HumText>
  );
}

function Group({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.group,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {Children.toArray(children)}
    </View>
  );
}

/** One surface card around a group's own content rather than rows. */
function Card({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.group,
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

function CrewGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"crew"> & { timeZone: string }) {
  const { colors } = useShell();
  return (
    <>
      {section.crews.map((crew) => (
        <View key={crew.id} style={styles.section}>
          <Heading text={crew.name} count={crew.members.length} />
          <Card>
            {pending(section.state) ? (
              <Pending
                kind="crew"
                state={section.state}
                rows={1}
                onRetry={actions.onRetry}
              />
            ) : (
              <CrewMembers crew={crew} onOpen={actions.onOpenWorkOrder} />
            )}
            {pending(section.state) ? null : section.detailState ===
              "failed" ? (
              <View style={styles.pending}>
                <HumText type="body" color={colors.textSecondary}>
                  {t("mobile.home.m5.blocked.failed")}
                </HumText>
                {actions.onRetryCrew ? (
                  <TextButton
                    label={words.retry}
                    onPress={actions.onRetryCrew}
                    align="start"
                  />
                ) : null}
              </View>
            ) : section.detailState === "loading" ? (
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.home.m5.widgets.loading")}
              </HumText>
            ) : section.staleSince !== null ? (
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.home.m5.couldNotRefresh", {
                  time: siteClock(section.staleSince, timeZone),
                })}
              </HumText>
            ) : null}
          </Card>
        </View>
      ))}
    </>
  );
}

/** One full-width row for each member, so their time, place and jobs fit. */
function CrewMembers({
  crew,
  onOpen,
}: {
  crew: CrewStrip;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View>
      {crew.members.map((member, i) => (
        <View
          key={member.id}
          style={[i > 0 && styles.divided, { borderColor: colors.hairline }]}
        >
          <MemberRow member={member} now={now} onOpen={onOpen} />
        </View>
      ))}
    </View>
  );
}

/**
 * A member's initial, name, then work order, Free or Status unavailable,
 * with how long and where under it. The row reads as one element and only a
 * working member's is a button. Their jobs fold open below it.
 */
function MemberRow({
  member,
  now,
  onOpen,
}: {
  member: CrewMember;
  now: number;
  onOpen: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const [open, setOpen] = useState(false);
  const { status, blocked, upcoming } = member;
  const working = status.kind === "working";
  const facts = [
    member.startedAt === null
      ? null
      : formatPhoneDuration(now - member.startedAt),
    member.place,
  ].filter((fact): fact is string => Boolean(fact));
  const label = [member.label, ...facts].join(", ");
  const jobs = [
    blocked.length > 0
      ? t("mobile.home.m5.crew.blocked", { count: blocked.length })
      : null,
    upcoming.length > 0
      ? t("mobile.home.m5.crew.next", { count: upcoming.length })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const look = [styles.memberRow, { minHeight: touchTarget[platform].size }];
  const body = (
    <>
      <View style={[styles.initial, { backgroundColor: colors.surfaceSubtle }]}>
        {/* One letter in a fixed circle: it stops growing at large type to stay inside. */}
        <HumText
          type="row-title"
          color={colors.textPrimary}
          maxScale={largeTextScale}
        >
          {member.initial}
        </HumText>
      </View>
      <View style={styles.rowText}>
        <HumText type="row-title" color={colors.textPrimary}>
          {member.name}
        </HumText>
        <HumText
          type="meta"
          color={working ? colors.textPrimary : colors.textSecondary}
          mono={working}
        >
          {member.statusText}
        </HumText>
        {facts.length > 0 ? (
          <MetaLine parts={facts} type="meta" color={colors.textSecondary} />
        ) : null}
      </View>
    </>
  );
  return (
    <View>
      {/* Only a running, readable work order opens; Free and unknown don't. */}
      {working ? (
        <Press
          label={label}
          onPress={() => onOpen(status.orderId)}
          style={look}
        >
          {body}
          <Icon name="chevron-right" size={14} color={colors.textSecondary} />
        </Press>
      ) : (
        <View accessible accessibilityLabel={spokenText(label)} style={look}>
          {body}
        </View>
      )}
      {jobs ? (
        <HomeLink
          label={jobs}
          spoken={`${member.name}, ${jobs}`}
          icon={blocked.length > 0 ? "warning" : undefined}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
      ) : null}
      {open
        ? [...blocked, ...upcoming].map((row, i) => (
            <WorkOrderRow
              key={row.id}
              row={row}
              first={i === 0}
              onOpen={onOpen}
            />
          ))
        : null}
    </View>
  );
}

function WeekGroup({ section, actions }: GroupProps<"week">) {
  if (section.week)
    return (
      <WeekBody
        week={section.week}
        onOpen={actions.onOpenWorkOrder}
        onOpenWeek={actions.onOpenWeek}
      />
    );
  return (
    <Card>
      <WeekTitle />
      <Pending
        kind="week"
        state={section.state}
        rows={2}
        onRetry={actions.onRetry}
      />
    </Card>
  );
}

function WeekTitle() {
  const { colors } = useShell();
  return (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
    >
      {words.weekTitle}
    </HumText>
  );
}

/**
 * The week in one card: its title, seven bars with the count above and the
 * day below (or seven labelled rows where they'd collide), and the total
 * under them. Exceptions, affected rows and later work follow the card.
 */
function WeekBody({
  week,
  onOpen,
  onOpenWeek,
}: {
  week: WeekView;
  onOpenWeek: () => void;
  onOpen: (id: string) => void;
}) {
  const { colors, fontScale } = useShell();
  const [width, setWidth] = useState<number | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [showExceptions, setShowExceptions] = useState(false);
  const notReady = t("mobile.home.roleToday.notReadyCount", {
    count: week.notReady,
  });
  const selected = week.days.find((d) => d.day === filter && d.count > 0);
  const largest = Math.max(0, ...week.days.map((d) => d.count));
  const chart = width !== null && weekAsChart({ width, fontScale, largest });
  return (
    <View style={styles.section}>
      <Card>
        <View style={styles.weekFoot}>
          <WeekTitle />
          <Press
            label={t(
              "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label",
            )}
            onPress={onOpenWeek}
            style={styles.openWeek}
          >
            <Icon name="status-planned" size={16} color={colors.focus} />
            <HumText type="row-title" color={colors.focus}>
              {t("mobile.workQueue.week")}
            </HumText>
            <Icon name="chevron-right" size={14} color={colors.focus} />
          </Press>
        </View>
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width !== null ? (
            <View style={chart ? styles.chart : undefined}>
              {week.days.map((day, index) => {
                const active = selected?.day === day.day;
                const ink = active
                  ? colors.focus
                  : day.today
                    ? colors.textPrimary
                    : colors.textSecondary;
                return (
                  <Press
                    key={day.day}
                    label={day.spoken}
                    state={{ selected: active, disabled: day.count === 0 }}
                    onPress={
                      day.count > 0
                        ? () => {
                            setFilter(active ? null : day.day);
                            setShowExceptions(false);
                          }
                        : undefined
                    }
                    style={[
                      chart ? styles.column : styles.dayRow,
                      !chart &&
                        index > 0 && [
                          styles.divided,
                          { borderColor: colors.hairline },
                        ],
                      active && { backgroundColor: colors.focusBg },
                    ]}
                  >
                    {!chart ? (
                      <HumText
                        type="body"
                        color={ink}
                        style={[styles.fill, day.today && styles.strong]}
                      >
                        {day.label}
                      </HumText>
                    ) : null}
                    <HumText
                      type={chart ? "meta" : "body"}
                      color={ink}
                      style={styles.tabular}
                    >
                      {String(day.count)}
                    </HumText>
                    {chart ? (
                      <>
                        <View
                          style={[
                            styles.barTrack,
                            { backgroundColor: colors.surfaceSubtle },
                          ]}
                        >
                          <View
                            style={[
                              styles.bar,
                              {
                                height: `${largest === 0 ? 0 : (100 * day.count) / largest}%`,
                                backgroundColor: ink,
                              },
                            ]}
                          >
                            {day.notReady ? (
                              <View
                                style={{
                                  height: `${(100 * day.notReady) / day.count}%`,
                                  backgroundColor: colors.amber,
                                }}
                              />
                            ) : null}
                          </View>
                        </View>
                        <HumText
                          type="meta"
                          color={ink}
                          style={day.today && styles.strong}
                        >
                          {day.short}
                        </HumText>
                      </>
                    ) : null}
                  </Press>
                );
              })}
            </View>
          ) : null}
        </View>
        <View style={styles.weekFoot}>
          <HumText type="body" color={colors.textSecondary}>
            {week.footer}
          </HumText>
          {week.notReady ? (
            <Press
              label={notReady}
              state={{ expanded: showExceptions }}
              onPress={() => setShowExceptions(!showExceptions)}
              style={styles.openWeek}
            >
              <Icon name="warning" size={15} color={colors.amberText} />
              <HumText type="row-title" color={colors.amberText}>
                {notReady}
              </HumText>
              <View style={showExceptions ? styles.flip : undefined}>
                <Icon name="chevron-down" size={14} color={colors.amberText} />
              </View>
            </Press>
          ) : null}
        </View>
        {showExceptions && week.notReady > 0 ? (
          <View style={styles.weekBreakdown}>
            {week.exceptions.map((text) => (
              <HumText
                key={text}
                type="body"
                color={colors.textSecondary}
                style={styles.tabular}
              >
                {text}
              </HumText>
            ))}
          </View>
        ) : null}
      </Card>
      {selected ? (
        <View style={styles.section}>
          <Press
            label={t("mobile.home.roleToday.clearDay")}
            onPress={() => setFilter(null)}
            style={[
              styles.dayRow,
              { justifyContent: "space-between", flexWrap: "wrap" },
            ]}
          >
            <Heading text={selected.label} count={selected.rows.length} />
            <HumText type="row-title" color={colors.focus}>
              {t("mobile.home.roleToday.clearDay")}
            </HumText>
          </Press>
          <Group>
            {selected.rows.map((row, i) => (
              <WorkOrderRow
                key={row.id}
                row={row}
                first={i === 0}
                onOpen={onOpen}
              />
            ))}
          </Group>
        </View>
      ) : (
        <>
          {week.quiet ? (
            <QuietLine text={week.quiet} spaceAbove={spacing.sm} />
          ) : null}
          {week.affected.length > 0 ? (
            <Group>
              {week.affected.map((row, i) => (
                <WorkOrderRow
                  key={row.id}
                  row={row}
                  first={i === 0}
                  onOpen={onOpen}
                />
              ))}
            </Group>
          ) : null}
          {week.earlier.length > 0 ? (
            <View style={styles.section}>
              <Heading text={t("mobile.home.roleToday.beforeWeek")} />
              <Group>
                {week.earlier.map((row, i) => (
                  <WorkOrderRow
                    key={row.id}
                    row={row}
                    first={i === 0}
                    onOpen={onOpen}
                  />
                ))}
              </Group>
            </View>
          ) : null}
          {week.later.map((day) => (
            <View key={day.day} style={styles.section}>
              <Heading text={day.label} count={day.rows.length} />
              <Group>
                {day.rows.map((row, i) => (
                  <WorkOrderRow
                    key={row.id}
                    row={row}
                    first={i === 0}
                    onOpen={onOpen}
                  />
                ))}
              </Group>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

/** A work order's tag, title, then time and reason; the row opens it. */
function WorkOrderRow({
  row,
  first,
  onOpen,
}: {
  row: WorkRow;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={row.label}
      onPress={() => onOpen(row.id)}
      style={[
        styles.row,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.rowText}>
        <View style={styles.plannedLine}>
          <RecordTag code={unbroken(row.code)} />
          {row.plannedDay ? (
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={styles.tabular}
            >
              {row.plannedDay}
            </HumText>
          ) : null}
        </View>
        <HumText type="row-title" color={colors.textPrimary}>
          {unbroken(row.title)}
        </HumText>
        {row.meta.length > 0 ? (
          <MetaLine parts={row.meta} type="meta" color={colors.textSecondary} />
        ) : null}
      </View>
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

function RequestsGroup({ section, actions }: GroupProps<"requests">) {
  const { colors } = useShell();
  if (pending(section.state))
    return (
      <View style={styles.section}>
        <Heading text={words.myRequests} />
        <Card>
          <Pending
            kind="requests"
            state={section.state}
            rows={3}
            onRetry={actions.onRetry}
          />
        </Card>
      </View>
    );
  const { requestFilter } = actions;
  const empty =
    requestFilter?.value === "unread" && section.groups.length === 0
      ? t("mobile.requests.mine.noUnread")
      : section.firstUse;
  return (
    <View style={styles.section}>
      {section.quiet ? (
        <QuietLine text={section.quiet} spaceAbove={spacing.sm} />
      ) : null}
      {requestFilter ? <RequestFilterSegments filter={requestFilter} /> : null}
      {empty ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {empty}
        </HumText>
      ) : null}
      {section.groups.map((group) => (
        <View key={group.id} style={styles.section}>
          <Heading text={group.title} count={group.rows.length} />
          <Group>
            {group.rows.map((row, i) => (
              <RequestItem
                key={row.id}
                row={row}
                first={i === 0}
                onOpen={actions.onOpenRequest}
              />
            ))}
          </Group>
        </View>
      ))}
    </View>
  );
}

/**
 * A request in its reading order: description, `Approved · Fri 11 Dec` as
 * plain text, then the
 * linked status or public reason. Every line wraps; the chevron sits
 * outside the text column.
 */
function RequestItem({
  row,
  first,
  onOpen,
}: {
  row: RequestRow;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={row.label}
      onPress={() => onOpen(row.id)}
      style={[
        styles.row,
        !first && styles.divided,
        { borderColor: colors.hairline },
      ]}
    >
      <View style={styles.rowText}>
        <HumText type="row-title" color={colors.textPrimary}>
          {row.description}
        </HumText>
        <MetaLine
          parts={[row.stateText, row.date]}
          type="meta"
          color={colors.textSecondary}
        />
        {row.extra ? (
          <HumText type="body" color={colors.textSecondary}>
            {row.extra}
          </HumText>
        ) : null}
      </View>
      {row.unread ? <UnreadDot /> : null}
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

function ReviewGroup({ section, actions }: GroupProps<"review">) {
  if (pending(section.state))
    return (
      <View style={styles.section}>
        <Heading text={section.title} />
        <Card>
          <Pending
            kind="review"
            state={section.state}
            rows={2}
            onRetry={actions.onRetry}
          />
        </Card>
      </View>
    );
  if (section.quiet)
    return <QuietLine text={section.quiet} spaceAbove={spacing.lg} />;
  return (
    <ReviewCard
      rows={section.rows}
      lifted={section.lifted}
      onOpen={actions.onOpenWorkOrder}
    />
  );
}

function KeptNote({
  section,
  timeZone,
  failed,
  onRetry,
}: {
  section: Extract<RoleSection, { kind: "pmCompliance" | "backlog" }>;
  timeZone: string;
  failed: string;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  if (section.note === "offline")
    return <OfflineLines savedAt={section.savedAt} timeZone={timeZone} />;
  if (section.note === null) return null;
  return (
    <View style={styles.pending}>
      <HumText type="body" color={colors.textSecondary}>
        {failed}
      </HumText>
      <TextButton label={words.retry} onPress={onRetry} align="start" />
    </View>
  );
}

function BacklogGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"backlog"> & { timeZone: string }) {
  const { colors } = useShell();
  const { answer } = section;
  if (!answer)
    return (
      <Card>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {backlogCopy.title}
        </HumText>
        <Pending
          kind="backlog"
          state={section.state}
          rows={1}
          onRetry={actions.onRetryBacklog}
        />
      </Card>
    );
  const { orders, limits } = answer;
  const hours =
    backlogShown(orders, true).length > 0
      ? [backlogLabourText(orders), backlogMissingText(orders)]
      : [backlogLabourText(orders)];
  const lines = backlogTargetLines(
    backlogJudgement(orders, limits, "whole_site"),
  ).map((line) => ({
    ...line,
    text: [
      ...(line.measure === "hours" ? hours : [line.label]),
      backlogTargetText(line),
    ].join(" · "),
  }));
  return (
    <View style={styles.section}>
      <Group>
        <Press
          label={[
            backlogCopy.title,
            backlogCountText(answer),
            ...lines.map((line) => line.text),
          ].join(", ")}
          onPress={actions.onOpenBacklog}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <HumText type="row-title" color={colors.textPrimary}>
              {backlogCopy.title}
            </HumText>
            {lines.map((line) => (
              <View key={line.measure} style={styles.noticeLine}>
                {line.tone ? (
                  <Icon
                    name={line.tone === "amber" ? "warning" : "check"}
                    size={16}
                    color={
                      line.tone !== "amber"
                        ? colors.clearText
                        : section.neutral
                          ? colors.textSecondary
                          : colors.amberText
                    }
                  />
                ) : null}
                <HumText
                  type="body"
                  color={colors.textSecondary}
                  style={styles.fill}
                >
                  {line.text}
                </HumText>
              </View>
            ))}
          </View>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            style={styles.tabular}
          >
            {String(orders.length)}
          </HumText>
          <Icon name="chevron-right" size={14} color={colors.textSecondary} />
        </Press>
      </Group>
      <KeptNote
        section={section}
        timeZone={timeZone}
        failed={backlogCopy.loadFailed}
        onRetry={actions.onRetryBacklog}
      />
    </View>
  );
}

function ComplianceGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"pmCompliance"> & { timeZone: string }) {
  const { colors } = useShell();
  const { answer } = section;
  const notes = (
    <KeptNote
      section={section}
      timeZone={timeZone}
      failed={complianceCopy.loadFailed}
      onRetry={actions.onRetryCompliance}
    />
  );
  if (!answer)
    return (
      <Card>
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {complianceCopy.title}
        </HumText>
        <Pending
          kind="pmCompliance"
          state={section.state}
          rows={1}
          onRetry={actions.onRetryCompliance}
        />
      </Card>
    );
  return (
    <ComplianceCard
      site={answer.site}
      definition={answer.definition}
      period={section.period}
      tone={section.tone}
      lifted={section.lifted}
      onOpen={actions.onOpenCompliance}
      notes={notes}
    />
  );
}

const styles = StyleSheet.create({
  // 16 between groups, 12 within (DESIGN.md *Fit and feedback*).
  stack: { gap: spacing.lg },
  section: { gap: spacing.md },
  title: { gap: spacing.unit },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  notice: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
  },
  noticeLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  pending: { gap: spacing.sm },
  card: { gap: spacing.md, padding: spacing.md },
  heading: {
    paddingHorizontal: spacing.unit,
    fontWeight: "600",
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  group: {
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  skeleton: { height: 44, borderRadius: radius.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 2 },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  initial: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chart: { flexDirection: "row" },
  column: {
    flex: 1,
    alignItems: "center",
    gap: spacing.unit,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  weekFoot: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: spacing.sm,
    marginVertical: -spacing.sm,
  },
  openWeek: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 48,
  },
  plannedLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  flip: { transform: [{ rotate: "180deg" }] },
  weekBreakdown: { gap: spacing.sm },
  barTrack: {
    height: 72,
    borderRadius: radius.sm,
    width: "58%",
    justifyContent: "flex-end",
  },
  bar: { width: "100%", borderRadius: radius.sm, overflow: "hidden" },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
});
