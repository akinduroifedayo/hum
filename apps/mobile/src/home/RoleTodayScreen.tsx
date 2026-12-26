import { t } from "@hum/i18n/mobile";
import { backlogCopy, siteClock, spokenText } from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { axisText, plotHeight } from "../charts/plot.ts";
import { complianceCopy } from "../pm-compliance/copy.ts";
import { OfflineLines } from "../pm-compliance/PmComplianceScreens";
import type { RequestFilterControl } from "../requests/filter.ts";
import { RequestFilterSegments } from "../requests/MyRequests";
import { tabLabels } from "../shell/copy.ts";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  rootTitleMaxScale,
  touchTarget,
} from "../shell/layout.ts";
import {
  HumText,
  LargeTitle,
  Press,
  useShell,
  useShellStatus,
} from "../shell/ui";
import { Panel, StatusLine } from "../work-orders/blocks";
import { formatPhoneDuration } from "../work-orders/hold-model.ts";
import { MetaLine } from "../work-orders/MetaLine";
import { unbroken } from "../work-orders/model.ts";
import {
  BacklogCard,
  BacklogLimits,
  ComplianceCard,
  ReviewCard,
} from "./HomeCards";
import {
  CardBody,
  Figure,
  HomeCard,
  HomeLink,
  HomeRow,
  HomeSection,
} from "./HomeParts";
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
  type WeekDayBar,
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
  siteLead?: (() => ReactNode) | undefined;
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
  openWeek: t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label"),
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
  firstWeek = null,
  ...actions
}: {
  today: RoleToday;
  syncedAt: number | null;
  timeZone: string;
  /** `HomeEditButton`, at the title's end. */
  edit?: ReactNode;
  /** `FirstWeekCard`, before every group. */
  firstWeek?: ReactNode;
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
      {firstWeek}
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
          tinted={section.note === null}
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
      return <>{actions.siteLead?.()}</>;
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

/** A group that has nothing waiting says so in one quiet line. */
function Quiet({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <HumText
      type="body"
      color={colors.textSecondary}
      accessibilityLiveRegion="polite"
    >
      {text}
    </HumText>
  );
}

function CrewGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"crew"> & { timeZone: string }) {
  const { colors, type } = useShell();
  const waits = pending(section.state);
  const note =
    section.detailState === "loading"
      ? t("mobile.home.m5.widgets.loading")
      : section.staleSince !== null && section.detailState !== "failed"
        ? t("mobile.home.m5.couldNotRefresh", {
            time: siteClock(section.staleSince, timeZone),
          })
        : null;
  return (
    <>
      {section.crews.map((crew) => (
        <HomeSection
          key={crew.id}
          title={crew.name}
          count={crew.members.length}
        >
          <Panel>
            {waits ? (
              <CardBody>
                <Pending
                  kind="crew"
                  state={section.state}
                  rows={1}
                  onRetry={actions.onRetry}
                />
              </CardBody>
            ) : (
              <CrewMembers crew={crew} onOpen={actions.onOpenWorkOrder} />
            )}
            {waits ? null : section.detailState === "failed" ? (
              <CardBody>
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
              </CardBody>
            ) : note ? (
              <CardBody>
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {note}
                </HumText>
              </CardBody>
            ) : null}
          </Panel>
        </HomeSection>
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
          style={i > 0 && [styles.divided, { borderColor: colors.hairline }]}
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
  const { colors, type, platform } = useShell();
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
          type="body"
          text={{ ...type.rowMeta, fontWeight: "600" }}
          color={colors.textPrimary}
          maxScale={largeTextScale}
        >
          {member.initial}
        </HumText>
      </View>
      <View style={styles.memberWords}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {member.name}
        </HumText>
        <HumText
          type="body"
          text={type.rowMeta}
          color={working ? colors.textPrimary : colors.textSecondary}
        >
          {member.statusText}
        </HumText>
        {facts.length > 0 ? (
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
          >
            {facts.join(" · ")}
          </HumText>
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
          pressedStyle={{ backgroundColor: colors.surfaceElevated }}
        >
          {body}
          {platform === "ios" ? (
            <Icon
              name="chevron-right"
              size={iconSize.compact}
              color={colors.textMuted}
            />
          ) : null}
        </Press>
      ) : (
        <View accessible accessibilityLabel={spokenText(label)} style={look}>
          {body}
        </View>
      )}
      {jobs ? (
        <View style={styles.jobs}>
          <HomeLink
            label={jobs}
            spoken={`${member.name}, ${jobs}`}
            icon={blocked.length > 0 ? "warning" : undefined}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        </View>
      ) : null}
      {open
        ? [...blocked, ...upcoming].map((row) => (
            <View
              key={row.id}
              style={[styles.divided, { borderColor: colors.hairline }]}
            >
              <WorkOrderRow row={row} dated onOpen={onOpen} />
            </View>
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
    <HomeCard title={words.weekTitle}>
      <Pending
        kind="week"
        state={section.state}
        rows={2}
        onRetry={actions.onRetry}
      />
    </HomeCard>
  );
}

/**
 * The week in one card: seven columns with the count over each (or seven rows
 * where they'd collide), the total, and the days that aren't ready in words.
 * The work those days wait on, then earlier and later work, follow the card.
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
  const selected = week.days.find((d) => d.day === filter && d.count > 0);
  const largest = Math.max(0, ...week.days.map((d) => d.count));
  const chart = width !== null && weekAsChart({ width, fontScale, largest });
  const list = (rows: readonly WorkRow[], dated = false) =>
    rows.map((row) => (
      <WorkOrderRow key={row.id} row={row} dated={dated} onOpen={onOpen} />
    ));
  return (
    <>
      <HomeCard title={words.weekTitle}>
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width === null ? null : (
            <View style={chart && styles.chart}>
              {week.days.map((day, at) => (
                <WeekDay
                  key={day.day}
                  day={day}
                  share={largest === 0 ? 0 : day.count / largest}
                  chart={chart}
                  first={at === 0}
                  chosen={selected?.day === day.day}
                  onPress={() =>
                    setFilter(selected?.day === day.day ? null : day.day)
                  }
                />
              ))}
            </View>
          )}
        </View>
        <View style={styles.weekWords}>
          <HumText type="body" color={colors.textSecondary}>
            {week.footer}
          </HumText>
          {week.quiet ? <Quiet text={week.quiet} /> : null}
          {week.exceptions.map((text) => (
            <StatusLine
              key={text}
              icon="warning"
              label={text}
              color={colors.amberText}
              size="row"
            />
          ))}
        </View>
        <HomeLink
          label={t("mobile.workQueue.week")}
          spoken={words.openWeek}
          onPress={onOpenWeek}
        />
      </HomeCard>
      {selected ? (
        <HomeSection title={selected.label} count={selected.rows.length}>
          <Panel>
            {list(selected.rows)}
            <View style={styles.jobs}>
              <HomeLink
                label={t("mobile.home.roleToday.clearDay")}
                expanded
                onPress={() => setFilter(null)}
              />
            </View>
          </Panel>
        </HomeSection>
      ) : (
        <>
          {week.affected.length > 0 ? (
            <HomeSection
              title={t("mobile.home.roleToday.affected")}
              count={week.affected.length}
            >
              <Panel>{list(week.affected, true)}</Panel>
            </HomeSection>
          ) : null}
          {week.earlier.length > 0 ? (
            <HomeSection title={t("mobile.home.roleToday.beforeWeek")}>
              <Panel>{list(week.earlier, true)}</Panel>
            </HomeSection>
          ) : null}
          {week.later.map((day) => (
            <HomeSection
              key={day.day}
              title={day.label}
              count={day.rows.length}
            >
              <Panel>{list(day.rows)}</Panel>
            </HomeSection>
          ))}
        </>
      )}
    </>
  );
}

/** One day of the week. A press lists its work orders; a second one clears. */
function WeekDay({
  day,
  share,
  chart,
  first,
  chosen,
  onPress,
}: {
  day: WeekDayBar;
  /** Its count against the fullest day's. */
  share: number;
  chart: boolean;
  first: boolean;
  chosen: boolean;
  onPress: () => void;
}) {
  const { colors, type, fontScale, platform } = useShell();
  const strong = day.today || chosen;
  const ink = strong ? colors.textPrimary : colors.textSecondary;
  const count = (
    <HumText
      type="body"
      text={{ ...type.rowMeta, fontWeight: "600" }}
      tabular
      color={colors.textPrimary}
    >
      {String(day.count)}
    </HumText>
  );
  const name = (
    <HumText
      type="body"
      text={chart ? axisText : type.rowMeta}
      color={ink}
      style={strong && styles.strong}
    >
      {chart ? day.short : day.label}
    </HumText>
  );
  return (
    <Press
      label={day.spoken}
      state={{ selected: chosen, disabled: day.count === 0 }}
      onPress={day.count > 0 ? onPress : undefined}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={
        chart
          ? styles.column
          : [
              styles.dayRow,
              { minHeight: touchTarget[platform].size },
              !first && [styles.divided, { borderColor: colors.hairline }],
              chosen && { backgroundColor: colors.focusBg },
            ]
      }
    >
      {chart ? (
        <>
          <View style={[styles.plot, { borderColor: colors.hairlineStrong }]}>
            {count}
            <View
              style={[
                styles.bar,
                {
                  height:
                    share * (plotHeight - type.rowMeta.lineHeight * fontScale),
                  backgroundColor: colors.dataSeries1,
                },
              ]}
            />
          </View>
          <View
            style={[
              styles.dayName,
              { borderColor: chosen ? colors.dataSeries1 : colors.surface },
            ]}
          >
            {name}
          </View>
        </>
      ) : (
        <>
          <View style={styles.fill}>{name}</View>
          {count}
        </>
      )}
    </Press>
  );
}

/** A work order's title, its day and time, then what stands in its way. */
function WorkOrderRow({
  row,
  dated,
  onOpen,
}: {
  row: WorkRow;
  /** The list holds more than one day, so each row says its own. */
  dated: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <HomeRow
      label={row.label}
      title={row.title}
      aside={[dated ? row.day : null, row.time].filter(Boolean).join(" · ")}
      where={[unbroken(row.code), ...row.facts].filter(Boolean).join(" · ")}
      third={[
        ...(row.status ? [{ key: "status" as const, ...row.status }] : []),
        ...(row.waits.length > 0
          ? [
              {
                key: "check" as const,
                icon: "warning" as const,
                label: row.waits.join(" · "),
                tone: "amber" as const,
              },
            ]
          : []),
      ]}
      onPress={() => onOpen(row.id)}
    />
  );
}

function RequestsGroup({ section, actions }: GroupProps<"requests">) {
  if (pending(section.state))
    return (
      <HomeCard title={words.myRequests}>
        <Pending
          kind="requests"
          state={section.state}
          rows={3}
          onRetry={actions.onRetry}
        />
      </HomeCard>
    );
  const { requestFilter } = actions;
  const empty =
    requestFilter?.value === "unread" && section.groups.length === 0
      ? t("mobile.requests.mine.noUnread")
      : section.firstUse;
  return (
    <>
      {section.quiet ? <Quiet text={section.quiet} /> : null}
      {requestFilter ? <RequestFilterSegments filter={requestFilter} /> : null}
      {empty ? <Quiet text={empty} /> : null}
      {section.groups.map((group) => (
        <HomeSection
          key={group.id}
          title={group.title}
          count={group.rows.length}
        >
          <Panel>
            {group.rows.map((row) => (
              <RequestItem
                key={row.id}
                row={row}
                onOpen={actions.onOpenRequest}
              />
            ))}
          </Panel>
        </HomeSection>
      ))}
    </>
  );
}

/**
 * A request in its reading order: its words, its decision and day, then the
 * linked status or public reason on its own line.
 */
function RequestItem({
  row,
  onOpen,
}: {
  row: RequestRow;
  onOpen: (id: string) => void;
}) {
  const { colors, type } = useShell();
  return (
    <HomeRow
      label={row.label}
      title={row.description}
      aside={row.date}
      third={[
        {
          key: "check",
          icon: row.stateIcon,
          label: row.stateText,
          tone: row.state === "approved" ? "clear" : "strong",
        },
      ]}
      onPress={() => onOpen(row.id)}
    >
      {row.extra ? (
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textSecondary}
          lines={{ normal: "wrap", large: "wrap" }}
        >
          {row.extra}
        </HumText>
      ) : null}
      {row.unread ? (
        <HumText
          type="body"
          text={{ ...type.rowMeta, fontWeight: "600" }}
          color={colors.textPrimary}
        >
          {t("mobile.requests.mine.newUpdate")}
        </HumText>
      ) : null}
    </HomeRow>
  );
}

function ReviewGroup({ section, actions }: GroupProps<"review">) {
  if (pending(section.state) || section.quiet)
    return (
      <HomeCard title={t("mobile.home.m5.review.title")}>
        {section.quiet ? (
          <Quiet text={section.quiet} />
        ) : (
          <Pending
            kind="review"
            state={section.state}
            rows={2}
            onRetry={actions.onRetry}
          />
        )}
      </HomeCard>
    );
  return (
    <ReviewCard
      rows={section.rows}
      filled={section.filled}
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

/** Backlog without a copy, or without the ages its card needs. */
function BacklogGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"backlog"> & { timeZone: string }) {
  const { answer } = section;
  if (!answer)
    return (
      <HomeCard title={backlogCopy.title}>
        <Pending
          kind="backlog"
          state={section.state}
          rows={1}
          onRetry={actions.onRetryBacklog}
        />
      </HomeCard>
    );
  return (
    <HomeCard title={backlogCopy.title}>
      <Figure
        value={String(answer.orders.length)}
        text={t("mobile.home.m5.backlog.open", { count: answer.orders.length })}
      />
      <BacklogLimits {...answer} tinted={section.note === null} />
      <HomeLink
        label={t("mobile.home.m5.backlog.report")}
        onPress={actions.onOpenBacklog}
      />
      <KeptNote
        section={section}
        timeZone={timeZone}
        failed={backlogCopy.loadFailed}
        onRetry={actions.onRetryBacklog}
      />
    </HomeCard>
  );
}

function ComplianceGroup({
  section,
  actions,
  timeZone,
}: GroupProps<"pmCompliance"> & { timeZone: string }) {
  const { answer } = section;
  if (!answer)
    return (
      <HomeCard title={complianceCopy.title}>
        <Pending
          kind="pmCompliance"
          state={section.state}
          rows={1}
          onRetry={actions.onRetryCompliance}
        />
      </HomeCard>
    );
  return (
    <ComplianceCard
      answer={answer}
      period={section.period}
      tone={section.tone}
      onOpen={actions.onOpenCompliance}
      notes={
        <KeptNote
          section={section}
          timeZone={timeZone}
          failed={complianceCopy.loadFailed}
          onRetry={actions.onRetryCompliance}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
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
  skeleton: { height: 44, borderRadius: radius.md },
  divided: { borderTopWidth: 1 },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  memberWords: { flex: 1, gap: 2 },
  initial: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  jobs: { paddingHorizontal: phoneSizes.panel.padding },
  chart: { flexDirection: "row" },
  column: { flex: 1 },
  plot: {
    height: plotHeight,
    paddingHorizontal: 1,
    borderBottomWidth: 1,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  bar: { width: "100%", maxWidth: 38 },
  dayName: {
    alignSelf: "center",
    borderBottomWidth: 2,
    paddingVertical: spacing.unit,
  },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  weekWords: { gap: spacing.unit },
});
