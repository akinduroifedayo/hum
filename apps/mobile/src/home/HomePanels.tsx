import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  createHomeShortcuts,
  crewHomeView,
  type HomeDestinations,
  homeSummary,
  type MonitorState,
  movementMoney,
  openingBacklogView,
  type PmComplianceViewSettings,
  type Session,
  siteClock,
  spokenText,
} from "@hum/session";
import { type SiteApproval, siteHomeView } from "@hum/session/site-home";
import type { SiteMeasure } from "@hum/session/site-performance";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import type { AskedChart } from "../ask/chart-scope.ts";
import { TextButton } from "../auth/ui";
import { datesText } from "../pm-compliance/copy.ts";
import type { PinnedChart } from "../reports/custom-report-store.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { codeOf, unbroken } from "../work-orders/model.ts";
import {
  type BreakdownRow,
  breakdownRows,
  definitionText,
  type FigureRow,
  GROUPS_SHOWN,
  leadRow,
  type MeasureRow,
  measureRows,
} from "./figures.ts";
import { CodeTag, HomeCard, HomeLink } from "./HomeCards";
import { HomeStart, PublishedWidgets } from "./HomeStart";
import { HomeWidgets, Line } from "./HomeWidgets";
import { type AdminLink, adminLinks, type PhoneHome } from "./phone-home.ts";
import type { PanelSection, RoleSection } from "./role-today.ts";
import { showsOwnHome } from "./start.ts";
import { blockedText, storeGroups } from "./stores.ts";

const ROWS_SHOWN = 5;

export interface HomePanelsProps {
  home: PhoneHome;
  session: Session;
  personId: string;
  timeZone: string;
  online: boolean;
  /** `HomeInsight`, or null where a group above already places it. */
  insight: ReactNode;
  /** Under the #820 plate, so these cards start with the crew's blocked jobs. */
  plate: boolean;
  /** What Home already draws, so no card shows twice. */
  sections: readonly RoleSection[];
  onOpenWorkOrder: (id: string) => void;
  onOpenBacklog: (view: BacklogView) => void;
  onOpenCompliance: (view: PmComplianceViewSettings) => void;
  /** Opens the published report a pinned chart comes from, at that chart. */
  onOpenReport?: ((report: string, pinned: PinnedChart) => void) | undefined;
  /** Starts Ask Hum from a pinned chart. Absent while AI is off or offline. */
  onAskChart?: ((asked: AskedChart) => void) | undefined;
  /** Opens a purchase in its review. Without it the purchases only show. */
  onOpenApproval?: ((approval: SiteApproval) => void) | undefined;
  /** What the phone can open for an Admin. */
  destinations?: HomeDestinations | undefined;
  /** `HomeEditButton`, on a Home whose title can't hold it. */
  edit?: ReactNode;
}

/** Each role's own cards, then the layout picker and the widgets it chooses. */
export function HomePanels({
  home,
  session,
  personId,
  timeZone,
  online,
  insight,
  plate,
  sections,
  onOpenWorkOrder,
  onOpenBacklog,
  onOpenCompliance,
  onOpenReport,
  onAskChart,
  onOpenApproval,
  destinations,
  edit = null,
}: HomePanelsProps) {
  const monitor = useSyncExternalStore(
    home.monitor.subscribe,
    home.monitor.current,
  );
  const start = useSyncExternalStore(home.start.subscribe, home.start.state);
  const { editing } = useSyncExternalStore(
    home.arrange.subscribe,
    home.arrange.state,
  );
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  const drawn = new Set(sections.map(({ kind }) => kind));
  const main = plate
    ? "crew"
    : home.site
      ? "site"
      : home.shortages
        ? "stores"
        : "admin";
  return (
    <View style={styles.stack}>
      {edit}
      {drawn.has("blocked") ? null : (
        <BlockedCards
          session={session}
          monitor={monitor}
          onOpen={onOpenWorkOrder}
          onRetry={() => void home.monitor.retry("crew")}
        />
      )}
      {main === "crew" ? insight : null}
      {home.site && !drawn.has("site") ? (
        <SiteCards
          site={home.site}
          above={[]}
          timeZone={timeZone}
          onOpenWorkOrder={onOpenWorkOrder}
          onOpenApproval={onOpenApproval}
        />
      ) : null}
      {main === "site" ? insight : null}
      {home.shortages && !drawn.has("stores") ? (
        <StoreCards board={home.shortages} timeZone={timeZone} />
      ) : null}
      {main === "stores" ? insight : null}
      {held.includes("Admin") ? (
        <>
          {held.includes("Manager") ? null : (
            <SummaryCard session={session} monitor={monitor} />
          )}
          <AdminLinks
            session={session}
            personId={personId}
            destinations={destinations ?? {}}
          />
        </>
      ) : null}
      {main === "admin" ? insight : null}
      <HomeStart home={home} online={online} timeZone={timeZone} />
      {start.board && !editing ? (
        <PublishedWidgets
          key={start.board.id}
          board={start.board}
          monitor={home.monitor}
          timeZone={timeZone}
          onOpen={{ backlog: onOpenBacklog, compliance: onOpenCompliance }}
        />
      ) : null}
      {editing || showsOwnHome(start) ? (
        <HomeWidgets
          home={home}
          timeZone={timeZone}
          onOpenBacklog={onOpenBacklog}
          onOpenCompliance={onOpenCompliance}
          onOpenReport={onOpenReport}
          onAskChart={onAskChart}
        />
      ) : null}
    </View>
  );
}

/** A role's own card where `roleTodayOf` orders it among the groups. */
export function RolePanel({
  section,
  home,
  session,
  timeZone,
  onOpenWorkOrder,
  onOpenApproval,
}: { section: PanelSection } & Pick<
  HomePanelsProps,
  "home" | "session" | "timeZone" | "onOpenWorkOrder" | "onOpenApproval"
>) {
  const monitor = useSyncExternalStore(
    home.monitor.subscribe,
    home.monitor.current,
  );
  switch (section.kind) {
    case "blocked":
      return (
        <BlockedCards
          session={session}
          monitor={monitor}
          onOpen={onOpenWorkOrder}
          onRetry={() => void home.monitor.retry("crew")}
        />
      );
    case "site":
      return home.site ? (
        <SiteCards
          site={home.site}
          above={section.above}
          timeZone={timeZone}
          onOpenWorkOrder={onOpenWorkOrder}
          onOpenApproval={onOpenApproval}
        />
      ) : null;
    case "stores":
      return home.shortages ? (
        <StoreCards board={home.shortages} timeZone={timeZone} />
      ) : null;
  }
}

function Retry({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { colors } = useShell();
  return (
    <View style={styles.tight}>
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
      <TextButton
        label={t("mobile.home.m5.retry")}
        align="start"
        onPress={onRetry}
      />
    </View>
  );
}

function Updated({
  as_of,
  stale,
  timeZone,
}: {
  as_of: string | null;
  stale: boolean;
  timeZone: string;
}) {
  const { colors } = useShell();
  if (as_of === null) return null;
  const time = siteClock(as_of, timeZone);
  return (
    <HumText type="meta" color={colors.textSecondary}>
      {stale
        ? t("mobile.home.m5.couldNotRefresh", { time })
        : t("mobile.home.m5.saved", { time })}
    </HumText>
  );
}

interface RowData {
  key: string;
  code: string | null;
  title: string;
  facts: string[];
  onPress: (() => void) | null;
}

function PanelRow({ row, first }: { row: RowData; first: boolean }) {
  const { colors, platform } = useShell();
  const label = [row.code, row.title, ...row.facts].filter(Boolean).join(", ");
  const look = [
    styles.row,
    { minHeight: touchTarget[platform].size, borderColor: colors.hairline },
    !first && styles.divided,
  ];
  const body = (
    <>
      <View style={styles.rowText}>
        <HumText type="row-title" color={colors.textPrimary}>
          {unbroken(row.title)}
        </HumText>
        {row.code ? (
          <View style={styles.tagLine}>
            <CodeTag code={row.code} />
          </View>
        ) : null}
        {row.facts.map((fact) => (
          <HumText key={fact} type="meta" color={colors.textSecondary}>
            {fact}
          </HumText>
        ))}
      </View>
      {row.onPress ? (
        <Icon name="chevron-right" size={14} color={colors.textSecondary} />
      ) : null}
    </>
  );
  return row.onPress ? (
    <Press label={label} onPress={row.onPress} style={look}>
      {body}
    </Press>
  ) : (
    <View accessible accessibilityLabel={spokenText(label)} style={look}>
      {body}
    </View>
  );
}

function PanelRows({ rows }: { rows: readonly RowData[] }) {
  const [all, setAll] = useState(false);
  return (
    <View>
      {(all ? rows : rows.slice(0, ROWS_SHOWN)).map((row, index) => (
        <PanelRow key={row.key} row={row} first={index === 0} />
      ))}
      {rows.length > ROWS_SHOWN ? (
        <HomeLink
          label={
            all
              ? t("mobile.home.m5.backlog.fewer")
              : t("mobile.home.m5.backlog.showAll", { count: rows.length })
          }
          expanded={all}
          onPress={() => setAll(!all)}
        />
      ) : null}
    </View>
  );
}

/** A Team lead's blocked jobs, only for the crews they lead. */
function BlockedCards({
  session,
  monitor,
  onOpen,
  onRetry,
}: {
  session: Session;
  monitor: MonitorState;
  onOpen: (id: string) => void;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  if (!held.includes("Team lead") || held.includes("Supervisor")) return null;
  const view = crewHomeView({
    session,
    monitor,
    surface: "phone",
    now: new Date(),
  });
  if (view.state === "failed" || view.state === "expired")
    return (
      <Retry text={t("mobile.home.m5.blocked.failed")} onRetry={onRetry} />
    );
  const group =
    view.state === "ready"
      ? view.groups.find((each) => each.kind === "blocked")
      : undefined;
  if (!group) return null;
  return (
    <View style={styles.stack}>
      {group.crews.map(({ id, name, rows }) => (
        <HomeCard
          key={id}
          title={t("mobile.home.m5.blocked.title", { crew: name })}
          count={rows.length}
        >
          {rows.length === 0 ? (
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.home.m5.blocked.quiet")}
            </HumText>
          ) : (
            <PanelRows
              rows={rows.map((row) => ({
                key: row.order.id,
                code: codeOf(row.order),
                title: row.order.title,
                facts: [
                  blockedText(row),
                  row.order.asset ?? row.order.location,
                ].filter((fact): fact is string => Boolean(fact)),
                onPress: () => onOpen(row.order.id),
              }))}
            />
          )}
        </HomeCard>
      ))}
    </View>
  );
}

const toggleBreakdown = (
  site: NonNullable<PhoneHome["site"]>,
  measure: SiteMeasure,
) =>
  site.state().breakdown?.measure === measure
    ? site.closeBreakdown()
    : void site.openBreakdown(measure);

/** The Manager's largest miss, taken out of the site's group. */
export function SiteLeadCard({
  site,
  lifted,
  timeZone,
  onOpenWorkOrder,
}: {
  site: NonNullable<PhoneHome["site"]>;
  lifted: boolean;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const view = siteHomeView(useSyncExternalStore(site.subscribe, site.state));
  const row = leadRow(view, lifted);
  const title = row?.figures[0]?.label;
  if (!row || !title) return null;
  const { breakdown } = view;
  return (
    <HomeCard title={title} lifted={lifted}>
      <Measure
        row={row}
        title={title}
        first
        open={breakdown?.measure === row.measure ? breakdown : null}
        onToggle={() => toggleBreakdown(site, row.measure)}
        onRetry={() => void site.openBreakdown(row.measure)}
        timeZone={timeZone}
        onOpenWorkOrder={onOpenWorkOrder}
      />
    </HomeCard>
  );
}

function SiteCards({
  site,
  above,
  timeZone,
  onOpenWorkOrder,
  onOpenApproval,
}: {
  site: NonNullable<PhoneHome["site"]>;
  above: readonly SiteMeasure[];
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
  onOpenApproval: ((approval: SiteApproval) => void) | undefined;
}) {
  const { colors } = useShell();
  const view = siteHomeView(useSyncExternalStore(site.subscribe, site.state));
  if (view.duty === null || view.status === "lost") return null;
  const { range, comparison, approvals, breakdown } = view;
  const retry = () => void site.refresh();
  const rows = measureRows(view, above);
  return (
    <View style={styles.stack}>
      <HomeCard title={t("mobile.home.m5.site.title")}>
        {range && comparison ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.home.m5.site.period", {
              period: datesText(range.from, range.to),
              before: datesText(comparison.from, comparison.to),
            })}
          </HumText>
        ) : null}
        {rows.length === 0 && view.status === "loading" ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.home.m5.widgets.loading")}
          </HumText>
        ) : null}
        <View>
          {rows.map((row, index) => (
            <Measure
              key={row.measure}
              row={row}
              first={index === 0}
              open={breakdown?.measure === row.measure ? breakdown : null}
              onToggle={() => toggleBreakdown(site, row.measure)}
              onRetry={() => void site.openBreakdown(row.measure)}
              timeZone={timeZone}
              onOpenWorkOrder={onOpenWorkOrder}
            />
          ))}
        </View>
        {view.status === "failed" ? (
          <Retry text={t("mobile.home.m5.site.failed")} onRetry={retry} />
        ) : null}
        <Updated
          as_of={view.as_of}
          stale={view.status === "failed"}
          timeZone={timeZone}
        />
      </HomeCard>
      {approvals ? (
        <HomeCard
          title={t("mobile.home.m5.approvals.title")}
          {...(approvals.rows.length > 0
            ? { count: approvals.rows.length }
            : {})}
        >
          {approvals.quiet ? (
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.home.m5.approvals.quiet")}
            </HumText>
          ) : null}
          {approvals.rows.length === 0 && approvals.status === "loading" ? (
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.home.m5.widgets.loading")}
            </HumText>
          ) : null}
          {approvals.rows.length > 0 ? (
            <PanelRows
              rows={approvals.rows.map((approval) => ({
                key: `${approval.kind}-${approval.id}`,
                code: approval.code,
                title: approval.name ?? approval.vendor,
                facts: [
                  ...(approval.name ? [approval.vendor] : []),
                  movementMoney(approval.currency, approval.total),
                ],
                onPress: onOpenApproval ? () => onOpenApproval(approval) : null,
              }))}
            />
          ) : null}
          {approvals.status === "ready" && !approvals.complete ? (
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.home.m5.approvals.partial")}
            </HumText>
          ) : null}
          {approvals.status === "failed" ? (
            <Retry
              text={t("mobile.home.m5.approvals.failed")}
              onRetry={retry}
            />
          ) : null}
        </HomeCard>
      ) : null}
    </View>
  );
}

type Breakdown = NonNullable<ReturnType<typeof siteHomeView>["breakdown"]>;

function Measure({
  row,
  title,
  first,
  open,
  onToggle,
  onRetry,
  timeZone,
  onOpenWorkOrder,
}: {
  row: MeasureRow;
  /** The card's title, so its own figure doesn't repeat it. */
  title?: string;
  first: boolean;
  open: Breakdown | null;
  onToggle: () => void;
  onRetry: () => void;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  return (
    <View style={[!first && styles.divided, { borderColor: colors.hairline }]}>
      <Press
        label={row.figures.map(figureSpoken).join(". ")}
        state={{ expanded: open !== null }}
        onPress={onToggle}
        style={[styles.measure, { minHeight: touchTarget[platform].size }]}
      >
        <View style={styles.rowText}>
          {row.figures.map((figure) => (
            <Figure
              key={figure.id}
              figure={figure}
              titled={figure.label === title}
            />
          ))}
        </View>
        <View style={open ? styles.flip : undefined}>
          <Icon name="chevron-down" size={16} color={colors.textSecondary} />
        </View>
      </Press>
      {open ? (
        <BreakdownBody
          open={open}
          onRetry={onRetry}
          timeZone={timeZone}
          onOpenWorkOrder={onOpenWorkOrder}
        />
      ) : null}
    </View>
  );
}

const figureSpoken = (figure: FigureRow) =>
  [
    figure.label,
    figure.value,
    figure.target,
    figure.state,
    figure.change,
    ...figure.notes,
  ]
    .filter(Boolean)
    .join(", ");

function Figure({ figure, titled }: { figure: FigureRow; titled: boolean }) {
  const { colors } = useShell();
  const target = [figure.target, figure.state].filter(Boolean).join(" · ");
  const more = [figure.change, ...figure.notes].filter(Boolean).join(" · ");
  return (
    <View style={styles.figure}>
      <View style={styles.figureTop}>
        {titled ? null : (
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {figure.label}
          </HumText>
        )}
        <HumText
          type={titled ? "large-title" : "title-section"}
          color={colors.textPrimary}
          style={styles.tabular}
        >
          {figure.value}
        </HumText>
      </View>
      {target ? <Line tone={figure.tone} text={target} /> : null}
      {more ? (
        <HumText type="meta" color={colors.textSecondary}>
          {more}
        </HumText>
      ) : null}
    </View>
  );
}

function BreakdownBody({
  open: { value, status },
  onRetry,
  timeZone,
  onOpenWorkOrder,
}: {
  open: Breakdown;
  onRetry: () => void;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { colors } = useShell();
  const groups = value ? breakdownRows(value) : [];
  const definition = value ? definitionText(value) : "";
  return (
    <View style={styles.breakdown}>
      {definition ? (
        <HumText type="body" color={colors.textSecondary}>
          {definition}
        </HumText>
      ) : null}
      {value === null && status === "loading" ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.widgets.loading")}
        </HumText>
      ) : null}
      {status === "failed" ? (
        <Retry
          text={t("mobile.home.m5.site.breakdownFailed")}
          onRetry={onRetry}
        />
      ) : null}
      {value && groups.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.site.noGroups")}
        </HumText>
      ) : null}
      {groups.length > 0 ? <GroupRows groups={groups} /> : null}
      {value && value.jobs.length > 0 ? (
        <PanelRows
          rows={value.jobs.map((job) => ({
            key: job.id,
            code: codeOf(job),
            title: job.title,
            facts: [],
            onPress: () => onOpenWorkOrder(job.id),
          }))}
        />
      ) : null}
      {value ? (
        <Updated
          as_of={value.as_of}
          stale={status === "failed"}
          timeZone={timeZone}
        />
      ) : null}
    </View>
  );
}

function GroupRows({ groups }: { groups: readonly BreakdownRow[] }) {
  const { colors } = useShell();
  const [all, setAll] = useState(false);
  return (
    <View style={styles.tight}>
      {(all ? groups : groups.slice(0, GROUPS_SHOWN)).map((group) => (
        <View key={group.key} accessible style={styles.figureTop}>
          <HumText type="body" color={colors.textPrimary} style={styles.shrink}>
            {group.label}
          </HumText>
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.tabular}
          >
            {group.values}
          </HumText>
        </View>
      ))}
      {groups.length > GROUPS_SHOWN ? (
        <HomeLink
          label={
            all
              ? t("mobile.home.m5.backlog.fewer")
              : t("mobile.home.m5.backlog.showAll", { count: groups.length })
          }
          expanded={all}
          onPress={() => setAll(!all)}
        />
      ) : null}
    </View>
  );
}

function StoreCards({
  board,
  timeZone,
}: {
  board: NonNullable<PhoneHome["shortages"]>;
  timeZone: string;
}) {
  const { colors } = useShell();
  const { lost, view, failure, expired, stale, as_of } = useSyncExternalStore(
    board.subscribe,
    board.current,
  );
  if (lost !== null) return null;
  const groups = view ? storeGroups(view, board.canOpen) : [];
  return (
    <HomeCard title={t("mobile.home.m5.stores.title")}>
      {view === null && !failure && !expired ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.widgets.loading")}
        </HumText>
      ) : null}
      {view === null && (failure || expired) ? (
        <Retry
          text={t("mobile.home.m5.stores.failed")}
          onRetry={() => void board.refresh()}
        />
      ) : null}
      {view && view.affected_jobs > 0 ? (
        <HumText type="body" color={colors.textPrimary}>
          {t("mobile.home.m5.stores.jobs", { count: view.affected_jobs })}
        </HumText>
      ) : null}
      {view?.empty ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.stores.quiet")}
        </HumText>
      ) : null}
      {groups.map((group) => (
        <View key={group.id} style={styles.tight}>
          <View style={styles.groupHead}>
            {group.urgent ? (
              <Icon name="warning" size={16} color={colors.amberText} />
            ) : null}
            <HumText
              type="row-title"
              color={colors.textPrimary}
              accessibilityRole="header"
              style={styles.shrink}
            >
              {`${group.title} · ${group.rows.length}`}
            </HumText>
          </View>
          <PanelRows
            rows={group.rows.map(({ target, ...row }) => ({
              ...row,
              onPress: target
                ? () => {
                    board.open(target, { row: null, expanded: [], offset: 0 });
                  }
                : null,
            }))}
          />
        </View>
      ))}
      <Updated as_of={as_of} stale={stale} timeZone={timeZone} />
    </HomeCard>
  );
}

function SummaryCard({
  session,
  monitor,
}: {
  session: Session;
  monitor: MonitorState;
}) {
  const { colors } = useShell();
  const summary = homeSummary(session, monitor);
  if (!summary) return null;
  const figures = [
    {
      id: "work",
      label: t("mobile.home.m5.admin.work"),
      figure: summary.assigned_work,
    },
    {
      id: "maintenance",
      label: t("mobile.home.m5.admin.maintenance"),
      figure: summary.maintenance,
    },
    {
      id: "stock",
      label: t("mobile.home.m5.admin.stock"),
      figure: summary.low_stock,
    },
    {
      id: "backlog",
      label: t("mobile.home.m5.admin.backlog"),
      figure: summary.backlog,
    },
  ];
  return (
    <HomeCard title={t("mobile.home.m5.admin.title")}>
      {figures.map(({ id, label, figure }) => (
        <View key={id} accessible style={styles.figureTop}>
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {label}
          </HumText>
          <HumText
            type={figure.count === null ? "body" : "title-section"}
            color={colors.textPrimary}
            style={styles.tabular}
          >
            {figure.count === null
              ? t("mobile.home.m5.admin.unknown")
              : String(figure.count)}
          </HumText>
        </View>
      ))}
    </HomeCard>
  );
}

const linkNames: Record<AdminLink, () => string> = {
  request_triage: () => t("mobile.home.m5.links.requests"),
  conflict_review: () => t("mobile.home.m5.links.conflicts"),
  people: () => t("mobile.home.m5.links.people"),
  site_settings: () => t("mobile.home.m5.links.sites"),
  inbox: () => t("mobile.home.m5.links.inbox"),
};

function AdminLinks({
  session,
  personId,
  destinations,
}: {
  session: Session;
  personId: string;
  destinations: HomeDestinations;
}) {
  const shortcuts = createHomeShortcuts({
    read: () => ({ person_id: personId, session, destinations }),
  });
  const listed = shortcuts.list();
  const links = adminLinks.flatMap((id) => {
    const found = listed.find((each) => each.id === id);
    return found ? [{ id, unread: found.unread }] : [];
  });
  if (links.length === 0) return null;
  return (
    <HomeCard title={t("mobile.home.m5.links.title")}>
      <View>
        {links.map(({ id, unread }) => (
          <HomeLink
            key={id}
            label={
              unread
                ? t("mobile.home.m5.links.unread", {
                    name: linkNames[id](),
                    count: unread.count,
                  })
                : linkNames[id]()
            }
            onPress={() => {
              shortcuts.open(id, {
                filters: openingBacklogView.filters,
                follows: [],
                position: { section: "pins", offset: 0 },
              });
            }}
          />
        ))}
      </View>
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  tight: { gap: spacing.sm },
  shrink: { flexShrink: 1 },
  tabular: { fontVariant: ["tabular-nums"] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: spacing.unit },
  tagLine: { flexDirection: "row" },
  measure: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  figure: { gap: spacing.unit },
  figureTop: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: spacing.md,
  },
  flip: { transform: [{ rotate: "180deg" }] },
  breakdown: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
    paddingLeft: spacing.md,
    borderRadius: radius.md,
  },
  groupHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
