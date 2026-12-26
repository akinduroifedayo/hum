import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  createHomeShortcuts,
  creditedWords,
  crewHomeView,
  type HomeDestinations,
  homeSummary,
  type MonitorState,
  movementMoney,
  openingBacklogView,
  type PmComplianceViewSettings,
  type WordsBy as Program,
  type Session,
  siteClock,
} from "@hum/session";
import { type SiteApproval, siteHomeView } from "@hum/session/site-home";
import type { SiteMeasure } from "@hum/session/site-performance";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import type { AskedChart } from "../ask/chart-scope.ts";
import { TextButton } from "../auth/ui";
import { datesText } from "../pm-compliance/copy.ts";
import type { PinnedChart } from "../reports/custom-report-store.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel, StatusLine } from "../work-orders/blocks";
import type { ThirdItem } from "../work-orders/list.ts";
import { codeOf } from "../work-orders/model.ts";
import {
  type BreakdownRow,
  breakdownRows,
  definitionText,
  type FigureRow,
  figureLines,
  figurePadding,
  figureSize,
  GROUPS_SHOWN,
  leadRow,
  type MeasureRow,
  measureRows,
  sharedNotes,
} from "./figures.ts";
import {
  CardBody,
  Definition,
  HomeCard,
  HomeLink,
  HomeRow,
  HomeSection,
} from "./HomeParts";
import { HomeStart, PublishedWidgets } from "./HomeStart";
import { HomeWidgets } from "./HomeWidgets";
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
  /** Home already says it couldn’t refresh, with its own `Try again`. */
  refreshNoted?: boolean;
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
  refreshNoted = false,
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
      <HomeStart
        home={home}
        online={online}
        refreshNoted={refreshNoted}
        timeZone={timeZone}
      />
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
          refreshNoted={refreshNoted}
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
  by?: Program | undefined;
  aside?: string | null;
  /** Beside the code, under the title. */
  where?: string | null;
  third?: readonly ThirdItem[];
  facts?: readonly string[];
  onPress: (() => void) | null;
}

/** The first rows of a card, split by lines, then `Show all`. */
function PanelRows({ rows }: { rows: readonly RowData[] }) {
  const { colors, type } = useShell();
  const [all, setAll] = useState(false);
  return (
    <View>
      {(all ? rows : rows.slice(0, ROWS_SHOWN)).map(
        (
          {
            key,
            code,
            title,
            by,
            aside,
            where,
            third = [],
            facts = [],
            onPress,
          },
          index,
        ) => (
          <View
            key={key}
            style={[
              index > 0 && styles.divided,
              { borderColor: colors.hairline },
            ]}
          >
            <HomeRow
              label={[
                code,
                creditedWords(title, by),
                where,
                ...third.map((item) => item.label),
                ...facts,
                aside,
              ]
                .filter(Boolean)
                .join(", ")}
              title={title}
              by={by}
              aside={aside}
              where={[code, where].filter(Boolean).join(" · ")}
              third={third}
              onPress={onPress}
            >
              {facts.map((fact) => (
                <HumText
                  key={fact}
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {fact}
                </HumText>
              ))}
            </HomeRow>
          </View>
        ),
      )}
      {rows.length > ROWS_SHOWN ? (
        <View
          style={[
            styles.more,
            styles.divided,
            { borderColor: colors.hairline },
          ]}
        >
          <HomeLink
            label={
              all
                ? t("mobile.home.m5.backlog.fewer")
                : t("mobile.home.m5.backlog.showAll", { count: rows.length })
            }
            expanded={all}
            onPress={() => setAll(!all)}
          />
        </View>
      ) : null}
    </View>
  );
}

function Quiet({ children }: { children: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body" color={colors.textSecondary}>
      {children}
    </HumText>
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
      {group.crews.map(({ id, name, rows }) => {
        const title = t("mobile.home.m5.blocked.title", { crew: name });
        return rows.length === 0 ? (
          <HomeCard key={id} title={title}>
            <Quiet>{t("mobile.home.m5.blocked.quiet")}</Quiet>
          </HomeCard>
        ) : (
          <HomeSection key={id} title={title} count={rows.length}>
            <Panel>
              <PanelRows
                rows={rows.map((row) => ({
                  key: row.order.id,
                  code: codeOf(row.order),
                  title: row.order.title,
                  by: row.order.title_by,
                  where: row.order.asset ?? row.order.location,
                  third: [
                    {
                      key: "check",
                      icon: "warning",
                      label: blockedText(row),
                      tone: "amber",
                    },
                  ],
                  onPress: () => onOpen(row.order.id),
                }))}
              />
            </Panel>
          </HomeSection>
        );
      })}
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
  timeZone,
  onOpenWorkOrder,
}: {
  site: NonNullable<PhoneHome["site"]>;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const view = siteHomeView(useSyncExternalStore(site.subscribe, site.state));
  const row = leadRow(view);
  const title = row?.figures[0]?.label;
  if (!row || !title) return null;
  const open = view.breakdown?.measure === row.measure ? view.breakdown : null;
  return (
    <HomeSection title={title}>
      <Panel>
        <Measure
          row={row}
          title={title}
          open={open !== null}
          onToggle={() => toggleBreakdown(site, row.measure)}
        />
        {open ? (
          <BreakdownBody
            name={title}
            open={open}
            onRetry={() => void site.openBreakdown(row.measure)}
            timeZone={timeZone}
            onOpenWorkOrder={onOpenWorkOrder}
          />
        ) : null}
      </Panel>
    </HomeSection>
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
  const view = siteHomeView(useSyncExternalStore(site.subscribe, site.state));
  if (view.duty === null || view.status === "lost") return null;
  const { approvals } = view;
  const retry = () => void site.refresh();
  return (
    <View style={styles.stack}>
      <SiteFigures
        site={site}
        view={view}
        above={above}
        timeZone={timeZone}
        onOpenWorkOrder={onOpenWorkOrder}
        onRetry={retry}
      />
      {approvals ? (
        <Approvals
          approvals={approvals}
          onOpen={onOpenApproval}
          onRetry={retry}
        />
      ) : null}
    </View>
  );
}

type SiteView = ReturnType<typeof siteHomeView>;

/** The site's figures in one card, two across or one, split by lines. */
function SiteFigures({
  site,
  view,
  above,
  timeZone,
  onOpenWorkOrder,
  onRetry,
}: {
  site: NonNullable<PhoneHome["site"]>;
  view: SiteView;
  /** The measures Home already shows. */
  above: readonly SiteMeasure[];
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
  onRetry: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const window = useWindowDimensions().width;
  const [width, setWidth] = useState(window - 2 * screenMargin);
  const { range, comparison, status, breakdown } = view;
  const rows = measureRows(view, above);
  const shared = sharedNotes(view, above);
  const once = [shared.state, shared.change].filter(Boolean).join(" · ");
  const loading = rows.length === 0 && status === "loading";
  const period = range !== null && comparison !== null;
  return (
    <HomeSection title={t("mobile.home.m5.site.title")}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <Panel>
          {period || once || loading ? (
            <CardBody>
              {period ? (
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {t("mobile.home.m5.site.period", {
                    period: datesText(range.from, range.to),
                    before: datesText(comparison.from, comparison.to),
                  })}
                </HumText>
              ) : null}
              {once ? (
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                >
                  {once}
                </HumText>
              ) : null}
              {loading ? (
                <Quiet>{t("mobile.home.m5.widgets.loading")}</Quiet>
              ) : null}
            </CardBody>
          ) : null}
          {figureLines(rows, width, fontScale).flatMap((line) => {
            const behind = line.find(
              (row) => row.measure === breakdown?.measure,
            );
            return [
              <View key={line[0]?.measure} style={styles.line}>
                {line.map((row, at) => (
                  <View
                    key={row.measure}
                    style={[
                      styles.cell,
                      at > 0 && styles.beside,
                      { borderColor: colors.hairline },
                    ]}
                  >
                    <Measure
                      row={row}
                      shared={shared}
                      open={breakdown?.measure === row.measure}
                      onToggle={() => toggleBreakdown(site, row.measure)}
                    />
                  </View>
                ))}
              </View>,
              breakdown && behind ? (
                <BreakdownBody
                  key={`${breakdown.measure}-behind`}
                  name={behind.figures[0]?.label ?? ""}
                  open={breakdown}
                  onRetry={() => void site.openBreakdown(breakdown.measure)}
                  timeZone={timeZone}
                  onOpenWorkOrder={onOpenWorkOrder}
                />
              ) : null,
            ];
          })}
          {status === "failed" || view.as_of !== null ? (
            <CardBody>
              {status === "failed" ? (
                <Retry
                  text={t("mobile.home.m5.site.failed")}
                  onRetry={onRetry}
                />
              ) : null}
              <Updated
                as_of={view.as_of}
                stale={status === "failed"}
                timeZone={timeZone}
              />
            </CardBody>
          ) : null}
        </Panel>
      </View>
    </HomeSection>
  );
}

/** Purchases waiting for this person, each with its total. */
function Approvals({
  approvals: { rows, status, quiet, complete },
  onOpen,
  onRetry,
}: {
  approvals: NonNullable<SiteView["approvals"]>;
  onOpen: ((approval: SiteApproval) => void) | undefined;
  onRetry: () => void;
}) {
  const waiting = rows.length > 0;
  const partial = status === "ready" && !complete;
  const loading = !waiting && status === "loading";
  return (
    <HomeSection
      title={t("mobile.home.m5.approvals.title")}
      count={waiting ? rows.length : undefined}
    >
      <Panel>
        {waiting ? (
          <PanelRows
            rows={rows.map((approval) => ({
              key: `${approval.kind}-${approval.id}`,
              code: approval.code,
              title: approval.name ?? approval.vendor,
              aside: movementMoney(approval.currency, approval.total),
              where: approval.name ? approval.vendor : null,
              onPress: onOpen ? () => onOpen(approval) : null,
            }))}
          />
        ) : null}
        {quiet || loading || partial || status === "failed" ? (
          <CardBody>
            {quiet ? (
              <Quiet>{t("mobile.home.m5.approvals.quiet")}</Quiet>
            ) : null}
            {loading ? (
              <Quiet>{t("mobile.home.m5.widgets.loading")}</Quiet>
            ) : null}
            {partial ? (
              <Quiet>{t("mobile.home.m5.approvals.partial")}</Quiet>
            ) : null}
            {status === "failed" ? (
              <Retry
                text={t("mobile.home.m5.approvals.failed")}
                onRetry={onRetry}
              />
            ) : null}
          </CardBody>
        ) : null}
      </Panel>
    </HomeSection>
  );
}

type Breakdown = NonNullable<SiteView["breakdown"]>;

const nothingShared: ReturnType<typeof sharedNotes> = {
  state: null,
  change: null,
};

/** One measure's cell. It opens what is behind it. */
function Measure({
  row,
  title,
  shared = nothingShared,
  open,
  onToggle,
}: {
  row: MeasureRow;
  /** The card's title, so its own figure doesn't repeat it. */
  title?: string;
  /** Said once under the title, so a cell only speaks it. */
  shared?: ReturnType<typeof sharedNotes>;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={row.figures.map(figureSpoken).join(". ")}
      state={{ expanded: open }}
      onPress={onToggle}
      style={[styles.measure, open && { backgroundColor: colors.focusBg }]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={styles.figures}>
        {row.figures.map((figure, index) => (
          <FigureWords
            key={figure.id}
            figure={figure}
            titled={figure.label === title}
            second={index > 0}
            shared={shared}
          />
        ))}
      </View>
      <View style={open ? styles.flip : undefined}>
        <Icon
          name="chevron-down"
          size={iconSize.small}
          color={colors.textSecondary}
        />
      </View>
    </Press>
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

function FigureWords({
  figure: { label, value, read, target, state, tone, change, notes },
  titled,
  second,
  shared,
}: {
  figure: FigureRow;
  titled: boolean;
  /** Backlog's hours, under its count. */
  second: boolean;
  shared: ReturnType<typeof sharedNotes>;
}) {
  const { colors, type } = useShell();
  const quiet = [
    tone === null ? target : null,
    tone === null && !shared.state ? state : null,
    shared.change ? null : change,
    ...notes,
  ].filter((words) => words !== null);
  return (
    <View style={styles.figure}>
      {titled ? null : (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {label}
        </HumText>
      )}
      <HumText
        type="title-section"
        text={
          second || !read
            ? { ...type.rowMeta, lineHeight: 20 }
            : { ...type.rowTitle, fontSize: figureSize, lineHeight: 30 }
        }
        tabular
        color={read ? colors.textPrimary : colors.textSecondary}
      >
        {value}
      </HumText>
      {tone !== null && state !== null ? (
        <StatusLine
          icon={tone === "clear" ? "check" : "warning"}
          color={tone === "clear" ? colors.clearText : colors.amberText}
          label={state}
          note={target ?? undefined}
          size="row"
        />
      ) : null}
      {quiet.map((words) => (
        <HumText
          key={words}
          type="body"
          text={type.rowMeta}
          color={colors.textSecondary}
        >
          {words}
        </HumText>
      ))}
    </View>
  );
}

/** What is behind a figure, under it in the same card. */
function BreakdownBody({
  name,
  open: { value, status },
  onRetry,
  timeZone,
  onOpenWorkOrder,
}: {
  /** The figure it is behind. */
  name: string;
  open: Breakdown;
  onRetry: () => void;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { colors } = useShell();
  const groups = value ? breakdownRows(value) : [];
  const definition = value ? definitionText(value) : "";
  return (
    <View>
      <CardBody>
        {value === null && status === "loading" ? (
          <Quiet>{t("mobile.home.m5.widgets.loading")}</Quiet>
        ) : null}
        {status === "failed" ? (
          <Retry
            text={t("mobile.home.m5.site.breakdownFailed")}
            onRetry={onRetry}
          />
        ) : null}
        {value && groups.length === 0 ? (
          <Quiet>{t("mobile.home.m5.site.noGroups")}</Quiet>
        ) : null}
        {groups.length > 0 ? <GroupRows groups={groups} /> : null}
        {definition ? <Definition measure={name} text={definition} /> : null}
        {value ? (
          <Updated
            as_of={value.as_of}
            stale={status === "failed"}
            timeZone={timeZone}
          />
        ) : null}
      </CardBody>
      {value && value.jobs.length > 0 ? (
        <View style={[styles.divided, { borderColor: colors.hairline }]}>
          <PanelRows
            rows={value.jobs.map((job) => ({
              key: job.id,
              code: codeOf(job),
              title: job.title,
              by: job.title_by,
              onPress: () => onOpenWorkOrder(job.id),
            }))}
          />
        </View>
      ) : null}
    </View>
  );
}

function GroupRows({ groups }: { groups: readonly BreakdownRow[] }) {
  const { colors, type } = useShell();
  const [all, setAll] = useState(false);
  return (
    <View style={styles.tight}>
      {(all ? groups : groups.slice(0, GROUPS_SHOWN)).map((group) => (
        <View key={group.key} accessible style={styles.pair}>
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.shrink}
          >
            {group.label}
          </HumText>
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textPrimary}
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

/** What is out, low or short, then what to pick and to receive. */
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
  const updated = <Updated as_of={as_of} stale={stale} timeZone={timeZone} />;
  const groups = view ? storeGroups(view, board.canOpen) : [];
  if (view === null || view.empty)
    return (
      <HomeCard title={t("mobile.home.m5.stores.title")}>
        {view ? (
          <Quiet>{t("mobile.home.m5.stores.quiet")}</Quiet>
        ) : failure || expired ? (
          <Retry
            text={t("mobile.home.m5.stores.failed")}
            onRetry={() => void board.refresh()}
          />
        ) : (
          <Quiet>{t("mobile.home.m5.widgets.loading")}</Quiet>
        )}
        {updated}
      </HomeCard>
    );
  return (
    <View style={styles.stack}>
      {view.affected_jobs > 0 ? (
        <HumText type="body" color={colors.textPrimary} style={styles.ground}>
          {t("mobile.home.m5.stores.jobs", { count: view.affected_jobs })}
        </HumText>
      ) : null}
      {groups.map(({ id, title, rows }) => (
        <HomeSection key={id} title={title} count={rows.length}>
          <Panel>
            <PanelRows
              rows={rows.map(({ target, ...row }) => ({
                ...row,
                onPress: target
                  ? () => {
                      board.open(target, {
                        row: null,
                        expanded: [],
                        offset: 0,
                      });
                    }
                  : null,
              }))}
            />
          </Panel>
        </HomeSection>
      ))}
      <View style={styles.ground}>{updated}</View>
    </View>
  );
}

function SummaryCard({
  session,
  monitor,
}: {
  session: Session;
  monitor: MonitorState;
}) {
  const { colors, type, fontScale } = useShell();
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
  const across = fontScale >= largeTextScale ? 1 : 2;
  return (
    <HomeSection title={t("mobile.home.m5.admin.title")}>
      <Panel>
        {figures.flatMap((_, from) =>
          from % across === 0
            ? [
                <View key={from} style={styles.line}>
                  {figures
                    .slice(from, from + across)
                    .map(({ id, label, figure: { count } }, at) => (
                      <View
                        key={id}
                        accessible
                        style={[
                          styles.cell,
                          styles.summary,
                          at > 0 && styles.beside,
                          { borderColor: colors.hairline },
                        ]}
                      >
                        <HumText
                          type="body"
                          text={type.rowMeta}
                          color={colors.textSecondary}
                        >
                          {label}
                        </HumText>
                        <HumText
                          type="title-section"
                          text={
                            count === null
                              ? { ...type.rowMeta, lineHeight: 20 }
                              : {
                                  ...type.rowTitle,
                                  fontSize: figureSize,
                                  lineHeight: 30,
                                }
                          }
                          tabular
                          color={
                            count === null
                              ? colors.textSecondary
                              : colors.textPrimary
                          }
                        >
                          {count === null
                            ? t("mobile.home.m5.admin.unknown")
                            : String(count)}
                        </HumText>
                      </View>
                    ))}
                </View>,
              ]
            : [],
        )}
      </Panel>
    </HomeSection>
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
  divided: { borderTopWidth: 1 },
  more: { paddingHorizontal: phoneSizes.panel.padding },
  line: { flexDirection: "row" },
  cell: { flex: 1 },
  beside: { borderLeftWidth: 1 },
  measure: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.unit,
    minHeight: phoneSizes.check.minHeight,
    paddingHorizontal: figurePadding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  figures: { flex: 1, gap: spacing.sm },
  figure: { gap: 2 },
  summary: {
    paddingHorizontal: figurePadding,
    paddingVertical: phoneSizes.row.paddingVertical,
    gap: 2,
  },
  pair: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: spacing.md,
  },
  flip: { transform: [{ rotate: "180deg" }] },
  ground: { paddingHorizontal: spacing.unit },
});
