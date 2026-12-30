import { t } from "@hum/i18n/mobile";
import {
  type Action,
  addDays,
  type Backlog,
  backlogCopy,
  backlogJudgement,
  type CrewHomeView,
  type CrewMemberRow,
  type CrewOrder,
  creditedWords,
  dayLabel,
  filterRequests,
  hasPersonalList,
  notStartedStatuses,
  type PmComplianceAnswer,
  type RequestFilter,
  type Role,
  readinessCheckLabels,
  type Session,
  type SiteRequest,
  siteToday,
  type TitleBy,
  unmetChecks,
  type WorkOrder,
  type WorkOrderStatus,
  weekDaysOf,
  weekRangeLabel,
  weekStartOf,
  workOrderStatusLabels,
} from "@hum/session";
import type { SiteMeasure } from "@hum/session/site-performance";
import { workOrderStatusIcon } from "@hum/tokens";
import { complianceCopy, rangeText } from "../pm-compliance/copy.ts";
import { look, PM_COMPLIANCE_START } from "../pm-compliance/model.ts";
import type { Slot } from "../pm-compliance/store.ts";
import type { IconName } from "../shell/icons";
import { type RowState, rowStateOf } from "../work-orders/list.ts";
import {
  codeOf,
  type PhoneSchedule,
  weekdayLong,
} from "../work-orders/model.ts";
import type { CrewTime } from "../work-orders/store.ts";
import { type BacklogAges, backlogAges } from "./backlog-ages.ts";
import type { SiteRank } from "./phone-home.ts";
import { blockedText } from "./stores.ts";

// Today by role (#861, DESIGN.md *Phone Today by role*): one place decides
// which groups a person's Home shows, in what order, in what state, and
// which one leads, from data and permissions the phone already holds.
// The screen draws each group from its `kind`; nothing here draws.

/** The duties with their own Today. A role name never grants a section. */
export type Duty =
  | "Manager"
  | "Planner"
  | "Storekeeper"
  | "Requester"
  | "Supervisor";

const duties: readonly Duty[] = [
  // i18n-ignore: a role key, not words
  "Manager",
  // i18n-ignore: a role key, not words
  "Planner",
  // i18n-ignore: a role key, not words
  "Storekeeper",
  // i18n-ignore: a role key, not words
  "Requester",
  // i18n-ignore: a role key, not words
  "Supervisor",
];

export type SectionState =
  | "loading"
  | "ready"
  | "quiet"
  | "error"
  | "offline-cached"
  | "unavailable";

export type MemberStatus =
  | { kind: "working"; orderId: string; code: string }
  | { kind: "free" }
  | { kind: "unknown" };

export interface CrewMember {
  id: string;
  name: string;
  initial: string;
  status: MemberStatus;
  /** What the member's chip shows after the name. */
  statusText: string;
  label: string;
  /** Where their running work is. */
  place: string | null;
  /** When their timer started, in epoch milliseconds, once Hum confirms it. */
  startedAt: number | null;
  blocked: WorkRow[];
  /** Their work not started, soonest first, without the blocked jobs. */
  upcoming: WorkRow[];
}

/** The read behind each member's time and jobs. `none`: there isn't one here. */
export type CrewDetailState = "none" | "loading" | "failed" | "ready";

export interface CrewStrip {
  id: string;
  name: string;
  members: CrewMember[];
}

export interface WeekDayBar {
  day: string;
  rows: WorkRow[];
  /** `Fri`, under the bar. */
  short: string;
  /** `Fri 4 Dec`, for the row fallback. */
  label: string;
  count: number;
  notReady: number;
  today: boolean;
  /** The day, its count and its readiness, read together. */
  spoken: string;
}

export interface WorkRow extends TitleBy {
  id: string;
  code: string;
  title: string;
  /** Null where another part already says the day. */
  day: string | null;
  time: string | null;
  /** Its place, where the list holds more than one. */
  facts: string[];
  /** Said where the list holds work at any stage. */
  status: RowState | null;
  /** Why it can't start: late, on hold, or the checks still open. */
  waits: string[];
  label: string;
}

export interface WeekView {
  rangeLabel: string;
  total: number;
  /** `6 work orders · None late`, under the chart; the late part only when true. */
  footer: string;
  notReady: number;
  days: WeekDayBar[];
  /** `Friday · 2 of 6 not ready`, one per day that has any. */
  exceptions: string[];
  earlier: WorkRow[];
  /** This week's late or not ready work, soonest day first. */
  affected: WorkRow[];
  /** Later work this week, by day. */
  later: { day: string; label: string; rows: WorkRow[] }[];
  quiet: string | null;
}

export interface RequestRow {
  id: string;
  description: string;
  state: SiteRequest["state"];
  stateText: string;
  stateIcon: IconName;
  date: string;
  /** `Work order status: Scheduled`, or a Rejected request's public reason. */
  extra: string | null;
  /** A decision or message this person hasn't opened on this phone. */
  unread: boolean;
  label: string;
}

export interface RequestGroup {
  id: "recent" | "earlier";
  title: string;
  rows: RequestRow[];
}

export interface ReviewRow extends TitleBy {
  id: string;
  code: string;
  title: string;
  reason: string;
  reasonIcon: IconName;
  label: string;
  /** Where the work is, when the shell names it. */
  place: string | null;
  /** Who leads it, or the crew it went to. */
  owner: string | null;
  priority: WorkOrder["priority"];
  estimatedHours: number | null;
}

export type RoleSection =
  | {
      kind: "crew";
      state: SectionState;
      crews: CrewStrip[];
      detailState: CrewDetailState;
      /** When the jobs were read, while they can't be refreshed. */
      staleSince: string | null;
    }
  /** The Manager's largest miss, where no group below already draws it. */
  | { kind: "siteLead"; measure: SiteMeasure }
  | { kind: "week"; state: SectionState; week: WeekView | null }
  | {
      kind: "requests";
      state: SectionState;
      groups: RequestGroup[];
      /** How many of their requests have an unread update, whatever the filter. */
      unread: number;
      quiet: string | null;
      firstUse: string | null;
    }
  | {
      kind: "review";
      state: SectionState;
      rows: ReviewRow[];
      quiet: string | null;
      /** The first `Review` is Home's filled button: no plate above has one. */
      filled: boolean;
    }
  | {
      kind: "pmCompliance";
      state: SectionState;
      answer: PmComplianceAnswer | null;
      savedAt: number | null;
      tone: "amber" | "clear" | null;
      note: "offline" | "failed" | null;
      period: string | null;
    }
  | {
      kind: "backlog";
      state: SectionState;
      answer: Backlog | null;
      savedAt: number | null;
      note: "offline" | "failed" | null;
      /** Null when this phone can't date the jobs, so no chart is drawn. */
      ages: BacklogAges | null;
    }
  /** The site's measures not in `above` (drawn there, or refused), then approvals. */
  | { kind: "site"; above: readonly SiteMeasure[] }
  /** A Team lead's blocked jobs, in the crew's place. */
  | { kind: "blocked" }
  | { kind: "stores" }
  | { kind: "existing" };

export type RoleSectionKind = RoleSection["kind"];

/** The groups `RolePanel` draws from Home's own reads. */
export type PanelSection = Extract<
  RoleSection,
  { kind: "site" | "blocked" | "stores" }
>;

/** The groups with a load state of their own. */
export type PendingKind = Extract<RoleSection, { state: SectionState }>["kind"];

/**
 * How many leading groups are the person's main work, for Home's Insight to
 * follow. 0: the plate alone is. Null: the main work is in `HomePanels`,
 * which then places the Insight itself.
 */
export function insightPlace(
  sections: readonly Pick<RoleSection, "kind">[],
  plate: boolean,
): number | null {
  const leading = (...kinds: RoleSectionKind[]) => {
    const end = sections.findIndex(({ kind }) => !kinds.includes(kind));
    return end === -1 ? sections.length : end;
  };
  if (sections.length === 0) return null;
  const crew = leading("crew", "blocked", "review");
  if (crew > 0 || plate) return crew;
  return (
    leading("siteLead", "pmCompliance", "backlog", "site") ||
    leading("week") ||
    leading("stores") ||
    null
  );
}

/**
 * Whether a job not in progress shows as a summary in the plate's place, so
 * a working Supervisor's crew takes priority (specs/reports.md, starting
 * layout 4). Read from the roles held now, so it never waits for the crew.
 */
export function contractsIdlePlate({
  shown,
  guest,
}: Pick<RoleTodayInput, "shown" | "guest">): boolean {
  const held = shown.rolesAt[shown.currentSiteCode] ?? [];
  return (
    !guest && held.includes("Supervisor") && hasPersonalList({ guest, shown })
  );
}

/** What leads Home (DESIGN.md *What leads*), first first. */
export type LiftKind = "personalWork" | "offTarget" | "stockout" | "approval";
const liftOrder: readonly LiftKind[] = [
  "personalWork",
  "offTarget",
  "stockout",
  "approval",
];

export interface RoleToday {
  /** Changes with site, person or access; nothing drawn under an old key stays. */
  key: string;
  /**
   * `plate`: the #820 Today with these groups under its plate. `role`: the
   * Today frame and these groups. `existing`: the Home as it was.
   */
  frame: "plate" | "role" | "existing";
  facts: string[];
  /** The My requests entry stays under the title: no requests group here. */
  entry: boolean;
  sections: RoleSection[];
  lift: LiftKind | null;
}

export interface RoleTodayInput {
  shown: Session;
  /** The real session's guest, not a previewed role's. */
  guest: boolean;
  personId: string;
  siteName: string;
  timeZone: string;
  now: Date;
  may: (action: Action) => boolean;
  sync: {
    /** When this phone last pulled, or null before its first pull. */
    syncedAt: number | null;
    online: boolean;
    syncError: boolean;
  };
  /** The #820 plate's work order is in progress. */
  plateInProgress?: boolean;
  /** The plate has a filled button of its own. */
  plateFilled?: boolean;
  /** PM compliance at the start range (#523), where the phone reads it. */
  pmCompliance?: Slot<PmComplianceAnswer> | null;
  backlog?: Slot<Backlog> | null;
  /** The ranking over all six measures, where the phone reads it. */
  site?: SiteRank | undefined;
  /** The crew's time and jobs, already judged by the rights held now. */
  crewWork?: CrewHomeView | null;
  workOrders: {
    orders: readonly WorkOrder[];
    schedule: PhoneSchedule;
    /**
     * Who runs a timer or has a queued change, from confirmed records only
     * (`confirmedCrewTime`). Absent: no member shows Free or working.
     */
    crewTime: ((nowIso: string) => CrewTime) | null;
    /** Whether a work order carries a review marker or a late entry. */
    flagged: (workOrderId: string) => "review" | "late" | "approval" | null;
    /** The asset or location a work order is at, as the shell names it. */
    placeName?: (order: WorkOrder) => string | null;
  } | null;
  requests: {
    list: readonly SiteRequest[];
    unread: ReadonlySet<string>;
    /** Absent: every request. */
    filter?: RequestFilter;
    /**
     * The linked work order's status to show, decided once for the row and
     * the request's page (`shownLinkedStatus`): `fresh` is this pull's.
     */
    linked: (
      request: Pick<SiteRequest, "state" | "work_order_id">,
      fresh: boolean,
    ) => WorkOrderStatus | null;
    /** The request opens somewhere this person reaches. */
    opens: boolean;
  } | null;
}

const words = {
  myRequests: t("mobile.requests.mine.title"),
  firstUse: t("mobile.requests.mine.empty"),
  unread: t("mobile.requests.mine.newUpdate"),
  linkedStatus: (status: string) =>
    t("mobile.requests.mine.linkedStatus", { status }),
  state: {
    sent: t("mobile.requests.mine.sent"),
    approved: t("mobile.requests.mine.approved"),
    merged: t("mobile.requests.mine.merged"),
    rejected: t("mobile.requests.mine.rejected"),
  } satisfies Record<SiteRequest["state"], string>,
  recent: t("mobile.home.roleToday.lastThreeDays"),
  earlier: t("mobile.home.roleToday.earlier"),
  noneWaiting: t("mobile.home.roleToday.noneWaiting"),
  allReady: t("mobile.home.roleToday.allReady"),
  emptyWeek: t("mobile.home.roleToday.emptyWeek"),
  weekCount: (count: number, late: boolean) =>
    late
      ? t("mobile.home.roleToday.weekCount", { count })
      : t("mobile.home.roleToday.weekCountNoneLate", { count }),
  notReadyOn: (day: string, count: number, total: number) =>
    t("mobile.home.roleToday.notReadyOn", { day, count, total }),
  late: (day: string) =>
    t("mobile.work-orders.TodayScreen.TodayCard.carried", { dayLabel: day }),
  unmet: (labels: string) =>
    t("mobile.work-orders.TodayScreen.TodayCard.unmet", {
      readinessCheckLabels: labels,
    }),
  free: t("mobile.home.roleToday.free"),
  unknown: t("mobile.home.roleToday.statusUnavailable"),
  noReview: t("mobile.home.roleToday.noReview"),
  needsReview: t("mobile.inbox.copy.inboxCopy.needsReview"),
  lateEntry: t("mobile.inbox.copy.inboxCopy.lateEntry"),
  awaitingApproval: t("mobile.inbox.copy.inboxCopy.awaitingApproval"),
};

/** Work still to do this week. */
const open: ReadonlySet<WorkOrderStatus> = new Set([
  ...notStartedStatuses,
  "in_progress",
  "on_hold",
]);

/** The actions a section reads; their answers are part of the scope key. */
const gates: readonly Action[] = [
  "readSiteRecords",
  "planWorkOrders",
  "closeWorkOrders",
  "settleAnyConflict",
  "startAndCompleteWork",
];

export function roleTodayOf(input: RoleTodayInput): RoleToday {
  const { shown, guest, may } = input;
  const held: readonly Role[] = shown.rolesAt[shown.currentSiteCode] ?? [];
  const plate = hasPersonalList({ guest, shown });
  const key = [
    shown.currentSiteCode,
    input.personId,
    guest ? "guest" : "staff",
    [...held].sort().join(","),
    gates.filter((action) => may(action)).join(","),
  ].join("|");
  const mine = guest ? [] : duties.filter((duty) => held.includes(duty));
  const personal: LiftKind[] =
    plate && input.plateInProgress ? ["personalWork"] : [];
  const state = stateOf(input.sync);
  const reads = may("readSiteRecords");
  const work = reads ? input.workOrders : null;
  const review =
    !guest && work && (held.includes("Supervisor") || held.includes("Admin"))
      ? reviewSectionOf(work, input)
      : null;
  const showsSite =
    !guest && reads && (held.includes("Manager") || held.includes("Viewer"));
  const showsBlocked =
    !guest &&
    reads &&
    held.includes("Team lead") &&
    !held.includes("Supervisor");
  // A refusal from a dedicated reader takes precedence over the last site read.
  const withheld: SiteMeasure[] = [];
  if (showsSite && input.pmCompliance?.status === "gone")
    withheld.push("pm_compliance");
  if (showsSite && input.backlog?.status === "gone") withheld.push("backlog");
  if (mine.length === 0) {
    const lift = liftOf([
      ...personal,
      ...(review?.state === "ready" ? (["approval"] as const) : []),
    ]);
    const groups: RoleSection[] = [];
    if (showsSite) groups.push({ kind: "site", above: withheld });
    if (showsBlocked)
      groups.splice(personal.length > 0 ? 0 : groups.length, 0, {
        kind: "blocked",
      });
    if (review) groups.push(review);
    const panelsDrawIt = groups.length === 1 && !review;
    return {
      key,
      frame: plate ? "plate" : "existing",
      facts: [],
      entry: true,
      sections: panelsDrawIt ? [] : groups,
      lift,
    };
  }

  const today = siteToday(input.now, input.timeZone);
  const sections: RoleSection[] = [];
  let shift: string | null = null;

  if (showsBlocked) sections.push({ kind: "blocked" });
  if (mine.includes("Supervisor") && work) {
    const crews = crewsOf(input, work);
    if (crews.length > 0) {
      sections.push({
        kind: "crew",
        state: state ?? stale(input.sync),
        crews,
        ...crewDetailOf(input),
      });
      const shiftIds = new Set(
        work.schedule.crews
          .filter((crew) => crews.some((c) => c.id === crew.id))
          .map((crew) => crew.shift_id),
      );
      const names = work.schedule.shifts
        .filter((s) => shiftIds.has(s.id))
        .map((s) => s.name);
      shift = names.length === 1 ? (names[0] ?? null) : null;
    }
  }
  const planner = mine.includes("Planner") && may("planWorkOrders") && work;
  if (planner) {
    const week = weekOf(work.orders, today);
    sections.push({
      kind: "week",
      state: state ?? (week.quiet ? "quiet" : stale(input.sync)),
      week: state ? null : week,
    });
  }
  if (reads && mine.includes("Storekeeper")) sections.push({ kind: "stores" });
  const requests =
    mine.includes("Requester") && input.requests?.opens ? input.requests : null;
  if (requests) sections.push(requestsOf(requests, input, today, state));
  const measured =
    reads && (mine.includes("Manager") || mine.includes("Supervisor"));
  const slot =
    measured && input.pmCompliance?.status !== "gone"
      ? (input.pmCompliance ?? null)
      : null;
  const compliance = slot ? complianceOf(slot, input.sync.online) : null;
  const complianceMisses =
    compliance?.tone === "amber" && compliance.state === "ready";
  const backlogSlot =
    measured && input.backlog?.status !== "gone"
      ? (input.backlog ?? null)
      : null;
  const backlogMisses =
    backlogSlot?.saved != null &&
    backlogJudgement(
      backlogSlot.saved.value.orders,
      backlogSlot.saved.value.limits,
      "whole_site",
    ).lead !== null;
  const site = measured && mine.includes("Manager") ? input.site : undefined;
  const led: SiteMeasure | null =
    site?.lead ??
    (compliance?.tone === "amber"
      ? "pm_compliance"
      : backlogMisses
        ? "backlog"
        : null);
  const drawnBelow =
    (site?.lead === "pm_compliance" && compliance?.answer != null) ||
    (site?.lead === "backlog" && backlogSlot?.saved != null);
  const siteLead =
    site?.lead && !drawnBelow && !withheld.includes(site.lead)
      ? site.lead
      : null;
  const leadIsCurrent =
    siteLead !== null ||
    (led === "backlog"
      ? backlogMisses && backlogSlot?.status === "ok"
      : complianceMisses);
  const offTarget = site
    ? site.lifts && input.sync.online && leadIsCurrent
    : complianceMisses;
  const reviewMayLead =
    !mine.includes("Manager") &&
    review !== null &&
    (compliance !== null || backlogSlot !== null);
  // A Supervisor's jobs to review come before the measures (M5), unless the
  // site group is here to come first.
  const reviewLeads = reviewMayLead && !showsSite;
  const reviewWaits = reviewMayLead && review.rows.length > 0;
  const lift = liftOf([
    ...personal,
    ...(offTarget && !(reviewLeads && reviewWaits)
      ? (["offTarget"] as const)
      : []),
    ...(reviewWaits ? (["approval"] as const) : []),
  ]);
  const reviews: RoleSection[] = review ? [review] : [];
  if (!reviewLeads) sections.push(...reviews);
  if (mine.includes("Manager") || mine.includes("Storekeeper"))
    sections.push({ kind: "existing" });
  const dated =
    planner || review !== null || sections.some((s) => s.kind === "crew");
  const period = rangeText(PM_COMPLIANCE_START);
  const measures: RoleSection[] = [];
  if (siteLead) measures.push({ kind: "siteLead", measure: siteLead });
  if (compliance && siteLead !== "pm_compliance")
    measures.push({ ...compliance, period: dated ? period : null });
  if (backlogSlot && siteLead !== "backlog") {
    const backlog = backlogOf(backlogSlot, input.sync.online, (answer) =>
      work && input.sync.syncedAt !== null
        ? backlogAges(answer.orders, work.orders, today, input.timeZone)
        : null,
    );
    if (site?.lead === "backlog") measures.unshift(backlog);
    else measures.push(backlog);
  }
  if (showsSite)
    measures.push({
      kind: "site",
      above: [...withheld, ...measures.flatMap(measureOf)],
    });
  const underCrew =
    (sections[0]?.kind === "crew" || sections[0]?.kind === "blocked") &&
    (personal.length > 0 || !showsSite);
  sections.splice(
    underCrew ? 1 : 0,
    0,
    ...(reviewLeads ? reviews : []),
    ...measures,
  );

  const facts = [
    input.siteName,
    mine.some((duty) => duty !== "Requester")
      ? planner
        ? weekRangeLabel(weekStartOf(today))
        : compliance && !dated
          ? period
          : dayLabel(today)
      : null,
    shift,
    requests ? words.myRequests : null,
  ].filter((part): part is string => Boolean(part));
  return {
    key,
    frame: plate ? "plate" : "role",
    facts: [...new Set(facts)],
    entry: requests === null,
    sections,
    lift,
  };
}

/** Home's one filled button is the first `Review`. */
export const reviewFilled = (sections: readonly RoleSection[]): boolean =>
  sections.some((section) => section.kind === "review" && section.filled);

/** The site measure a group already draws. */
function measureOf(section: RoleSection): SiteMeasure[] {
  switch (section.kind) {
    case "siteLead":
      return [section.measure];
    case "pmCompliance":
      return ["pm_compliance"];
    case "backlog":
      return ["backlog"];
    default:
      return [];
  }
}

function complianceOf(
  slot: Slot<PmComplianceAnswer>,
  online: boolean,
): Extract<RoleSection, { kind: "pmCompliance" }> {
  const saved = slot.saved;
  const failed = slot.status === "failed";
  if (!saved)
    return {
      kind: "pmCompliance",
      state: !online ? "unavailable" : failed ? "error" : "loading",
      answer: null,
      savedAt: null,
      tone: null,
      note: null,
      period: null,
    };
  const fresh = online && slot.status === "ok";
  return {
    kind: "pmCompliance",
    state: fresh ? "ready" : "offline-cached",
    answer: saved.value,
    savedAt: saved.savedAt,
    tone: look(saved.value.site.state, fresh).tone,
    note: !online ? "offline" : failed ? "failed" : null,
    period: null,
  };
}

function backlogOf(
  { saved, status }: Slot<Backlog>,
  online: boolean,
  agesOf: (answer: Backlog) => BacklogAges | null,
): Extract<RoleSection, { kind: "backlog" }> {
  const failed = status === "failed";
  if (!saved)
    return {
      kind: "backlog",
      state: !online ? "unavailable" : failed ? "error" : "loading",
      answer: null,
      savedAt: null,
      note: null,
      ages: null,
    };
  return {
    kind: "backlog",
    state: online && status === "ok" ? "ready" : "offline-cached",
    answer: saved.value,
    savedAt: saved.savedAt,
    note: !online ? "offline" : failed ? "failed" : null,
    ages: agesOf(saved.value),
  };
}

/** The first candidate by DESIGN.md's order, or none. */
export function liftOf(candidates: readonly LiftKind[]): LiftKind | null {
  return liftOrder.find((kind) => candidates.includes(kind)) ?? null;
}

/**
 * A group's state when the phone has no saved copy to draw from, or null
 * when it has one. With no copy: loading while the first pull runs, error
 * when it failed, unavailable offline.
 */
function stateOf(sync: RoleTodayInput["sync"]): SectionState | null {
  if (sync.syncedAt !== null) return null;
  if (!sync.online) return "unavailable";
  return sync.syncError ? "error" : "loading";
}

/** What a group with nothing to draw says, by what it loads (DESIGN.md *Error*, *Offline*). */
const pendingWords = {
  crew: {
    failed: t("mobile.home.roleToday.crewFailed"),
    offline: t("mobile.home.roleToday.crewOffline"),
  },
  requests: {
    failed: t("mobile.home.roleToday.requestsFailed"),
    offline: t("mobile.home.roleToday.requestsOffline"),
  },
  workOrders: {
    failed: t("mobile.home.roleToday.workOrdersFailed"),
    offline: t("mobile.home.roleToday.workOrdersOffline"),
  },
  pmCompliance: {
    failed: complianceCopy.loadFailed,
    offline: complianceCopy.offlineNothing,
  },
  backlog: {
    failed: backlogCopy.loadFailed,
    offline: backlogCopy.offlineNothing,
  },
};

export interface PendingText {
  title: string;
  /** Offline only: what brings it back. Reconnecting reloads it. */
  body: string | null;
  /** Online only: a failed load offers Try again. */
  retry: boolean;
}

/**
 * The words for a group that failed with no saved copy, `Couldn’t load
 * {thing}` with Try again, or is offline with none, the same title and
 * `Connect to Hum to load {thing}.` Null in any other state.
 */
export function pendingText(
  kind: PendingKind,
  state: SectionState,
): PendingText | null {
  const thing =
    kind === "crew"
      ? pendingWords.crew
      : kind === "requests"
        ? pendingWords.requests
        : kind === "pmCompliance"
          ? pendingWords.pmCompliance
          : kind === "backlog"
            ? pendingWords.backlog
            : pendingWords.workOrders;
  if (state === "error")
    return { title: thing.failed, body: null, retry: true };
  if (state === "unavailable")
    return { title: thing.failed, body: thing.offline, retry: false };
  return null;
}

/** A saved copy drawn while the phone can't refresh is cached, else ready. */
function stale(sync: RoleTodayInput["sync"]): SectionState {
  return !sync.online || sync.syncError ? "offline-cached" : "ready";
}

function crewDetailOf({ crewWork, sync }: RoleTodayInput): {
  detailState: CrewDetailState;
  staleSince: string | null;
} {
  if (!crewWork) return { detailState: "none", staleSince: null };
  if (crewWork.state === "ready")
    return {
      detailState: "ready",
      staleSince: crewWork.stale || !sync.online ? crewWork.as_of : null,
    };
  return {
    detailState: crewWork.state === "expired" ? "failed" : crewWork.state,
    staleSince: null,
  };
}

const placeText = (parts: readonly (string | null | undefined)[]) =>
  [...new Set(parts.filter(Boolean))].join(" · ") || null;

function memberJobs(
  row: CrewMemberRow | undefined,
): Pick<CrewMember, "blocked" | "upcoming"> {
  const blocked = row?.blocked ?? [];
  const stuck = new Set(blocked.map(({ order }) => order.id));
  const place = (order: CrewOrder) => placeText([order.asset, order.location]);
  return {
    blocked: blocked.map((each) =>
      workRow(each.order, {
        facts: [place(each.order)],
        waits: [blockedText(each)],
      }),
    ),
    upcoming: (row?.upcoming ?? [])
      .filter(({ id }) => !stuck.has(id))
      .map((order) =>
        workRow(order, {
          day: order.scheduled_day ? dayLabel(order.scheduled_day) : null,
          time: order.scheduled_start_time,
          facts: [place(order)],
        }),
      ),
  };
}

function crewsOf(
  input: RoleTodayInput,
  work: NonNullable<RoleTodayInput["workOrders"]>,
): CrewStrip[] {
  const { schedule, orders } = work;
  // No crew-lead field exists: the Supervisor's crews are the ones they're on.
  const crews = schedule.crews.filter(
    (crew) => !crew.archived_at && crew.member_ids.includes(input.personId),
  );
  if (crews.length === 0) return [];
  // Free needs a fresh pull and the time entries behind it: `work_order_time`
  // syncs only to people who may start work (`SYNC_REGISTRY`).
  const fresh =
    input.sync.syncedAt !== null && input.sync.online && !input.sync.syncError;
  const time =
    fresh && input.may("startAndCompleteWork")
      ? (work.crewTime?.(input.now.toISOString()) ?? null)
      : null;
  // Any change Hum hasn't confirmed for a member, a queued start or stop,
  // hold or Complete, withholds both Free and the work order (#861).
  const running = time?.running ?? null;
  const byId = new Map(orders.map((order) => [order.id, order]));
  const shared =
    input.crewWork?.state === "ready"
      ? input.crewWork.groups.find((group) => group.kind === "crew")
      : undefined;
  const rows = new Map(
    shared?.crews.flatMap(({ members }) =>
      members.map((member) => [member.person_id, member] as const),
    ),
  );
  return crews.map((crew) => ({
    id: crew.id,
    name: crew.name,
    members: crew.member_ids.flatMap((id) => {
      const person = schedule.people.find((p) => p.id === id && p.active);
      if (!person) return [];
      const settled = running !== null && !time?.unsettled.has(id);
      const orderId = settled ? running?.get(id) : undefined;
      const order = orderId ? byId.get(orderId) : undefined;
      const status: MemberStatus = order
        ? { kind: "working", orderId: order.id, code: codeOf(order) }
        : settled && !orderId
          ? { kind: "free" }
          : { kind: "unknown" };
      const statusText =
        status.kind === "working"
          ? status.code
          : status.kind === "free"
            ? words.free
            : words.unknown;
      const row = rows.get(id);
      const own = row?.status;
      const timed =
        own?.kind === "working" && own.order.id === order?.id ? own : null;
      return [
        {
          id,
          name: person.name,
          initial: initialOf(person.name),
          status,
          statusText,
          label: `${person.name}, ${statusText}`,
          place: order
            ? placeText([
                work.placeName?.(order) ?? timed?.order.asset,
                timed?.order.location,
              ])
            : null,
          startedAt: timed ? input.now.getTime() - timed.elapsed_ms : null,
          ...memberJobs(row),
        },
      ];
    }),
  }));
}

function initialOf(name: string): string {
  return [...name.trim()][0]?.toLocaleUpperCase() ?? "";
}

export function weekOf(orders: readonly WorkOrder[], today: string): WeekView {
  const weekStart = weekStartOf(today);
  const days = weekDaysOf(weekStart);
  const inWeek = new Set(days);
  const scheduled = orders.filter(
    (o) =>
      o.status !== "cancelled" &&
      o.scheduled_day !== null &&
      o.scheduled_shift_id !== null &&
      inWeek.has(o.scheduled_day),
  );
  const unready = (o: WorkOrder) =>
    notStartedStatuses.has(o.status) && unmetChecks(o.readiness).length > 0;
  const late = (o: WorkOrder) =>
    notStartedStatuses.has(o.status) &&
    o.scheduled_day !== null &&
    o.scheduled_day < today;
  const byTime = (a: WorkOrder, b: WorkOrder) =>
    `${a.scheduled_day}${a.scheduled_start_time ?? ""}`.localeCompare(
      `${b.scheduled_day}${b.scheduled_start_time ?? ""}`,
    );
  const reason = (o: WorkOrder) =>
    unready(o)
      ? words.unmet(
          unmetChecks(o.readiness)
            .map((check) => readinessCheckLabels[check])
            .join(", "),
        )
      : null;
  const bars = days.map((day) => {
    const on = scheduled.filter((o) => o.scheduled_day === day);
    const notReady = on.filter(unready).length;
    const label = dayLabel(day);
    const exception =
      notReady > 0
        ? words.notReadyOn(weekdayLong(day), notReady, on.length)
        : null;
    return {
      day,
      short: label.split(" ")[0] ?? label,
      label,
      count: on.length,
      rows: on.sort(byTime).map((o) =>
        workRow(o, {
          time: o.scheduled_start_time,
          status: rowStateOf({ ...o, readiness: [] }),
          waits: [reason(o)],
        }),
      ),
      notReady,
      today: day === today,
      spoken: [label, String(on.length), exception].filter(Boolean).join(", "),
      exception,
    };
  });
  const earlier = orders
    .filter((o) => late(o) && (o.scheduled_day ?? "") < weekStart)
    .sort(byTime);
  const affected = orders
    .filter((o) => inWeek.has(o.scheduled_day ?? "") && (late(o) || unready(o)))
    .sort(byTime);
  const attention = (o: WorkOrder) =>
    workRow(o, {
      day: !late(o) && o.scheduled_day ? dayLabel(o.scheduled_day) : null,
      time: o.scheduled_start_time,
      waits: [
        late(o) ? words.late(dayLabel(o.scheduled_day ?? today)) : null,
        reason(o),
      ],
    });
  const affectedIds = new Set(affected.map((o) => o.id));
  const later = scheduled
    .filter(
      (o) =>
        !affectedIds.has(o.id) &&
        open.has(o.status) &&
        (o.scheduled_day ?? "") >= today,
    )
    .sort(byTime);
  const total = scheduled.length;
  return {
    rangeLabel: weekRangeLabel(weekStart),
    total,
    footer: words.weekCount(total, orders.some(late)),
    notReady: bars.reduce((sum, day) => sum + day.notReady, 0),
    days: bars.map(({ exception: _, ...bar }) => bar),
    exceptions: bars.flatMap((bar) => (bar.exception ? [bar.exception] : [])),
    earlier: earlier.map(attention),
    affected: affected.map(attention),
    later: days.flatMap((day) => {
      const rows = later
        .filter((o) => o.scheduled_day === day)
        .map((o) => workRow(o, { time: o.scheduled_start_time }));
      return rows.length > 0 ? [{ day, label: dayLabel(day), rows }] : [];
    }),
    quiet:
      earlier.length > 0 || affected.length > 0
        ? null
        : total === 0
          ? words.emptyWeek
          : words.allReady,
  };
}

function workRow(
  order: Pick<WorkOrder, "id" | "code" | "title" | "title_by">,
  {
    day = null,
    time = null,
    facts = [],
    status = null,
    waits = [],
  }: {
    day?: string | null;
    time?: string | null;
    facts?: (string | null)[];
    status?: RowState | null;
    waits?: (string | null)[];
  },
): WorkRow {
  const said = (part: string | null): part is string => Boolean(part);
  const row = {
    id: order.id,
    code: codeOf(order),
    title: order.title,
    ...(order.title_by && { title_by: order.title_by }),
    day,
    time,
    facts: facts.filter(said),
    status,
    waits: waits.filter(said),
  };
  return {
    ...row,
    label: [
      row.code,
      creditedWords(row.title, row.title_by),
      day,
      time,
      ...row.facts,
      status?.label,
      ...row.waits,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/**
 * Whether the week reads as a chart: each day's column needs room for its
 * count and day, and at the large text sizes the seven labelled rows read
 * better (DESIGN.md: replace the chart if values or dates collide).
 */
export function weekAsChart({
  width,
  fontScale,
  largest,
}: {
  /** The chart's width in pt/dp. */
  width: number;
  fontScale: number;
  /** The biggest day count. */
  largest: number;
}): boolean {
  if (fontScale >= 1.5) return false;
  // A three-letter day or the count's digits, at 15pt, plus a gap.
  const column = Math.max(3, String(largest).length) * 9 * fontScale + 8;
  return width / 7 >= column;
}

const requestIcons: Record<SiteRequest["state"], IconName> = {
  sent: "status-requested",
  approved: "status-approved",
  merged: "link",
  rejected: "close",
};

function requestsOf(
  requests: NonNullable<RoleTodayInput["requests"]>,
  input: RoleTodayInput,
  today: string,
  state: SectionState | null,
): Extract<RoleSection, { kind: "requests" }> {
  if (state)
    return {
      kind: "requests",
      state,
      groups: [],
      unread: 0,
      quiet: null,
      firstUse: null,
    };
  // A link's status is shown only from a fresh pull: offline or after a
  // failed refresh, access to it may have changed.
  const fresh = input.sync.online && !input.sync.syncError;
  const since = addDays(today, -2);
  const { list, unread, filter = "all" } = requests;
  const rows = filterRequests(list, filter, unread)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((request) => {
      const day = siteToday(new Date(request.created_at), input.timeZone);
      const linked = requests.linked(request, fresh);
      const extra =
        request.state === "rejected"
          ? request.reject_reason?.trim() || null
          : linked
            ? words.linkedStatus(workOrderStatusLabels[linked])
            : null;
      const stateText = words.state[request.state];
      const date = dayLabel(day);
      const row: RequestRow = {
        id: request.id,
        description: request.description,
        state: request.state,
        stateText,
        stateIcon: requestIcons[request.state],
        date,
        extra,
        unread: unread.has(request.id),
        label: [
          request.description,
          `${stateText} · ${date}`,
          extra,
          unread.has(request.id) ? words.unread : null,
        ]
          .filter(Boolean)
          .join(". "),
      };
      return { row, recent: day >= since };
    });
  const groups: RequestGroup[] = [
    {
      id: "recent" as const,
      title: words.recent,
      rows: rows.filter((r) => r.recent).map((r) => r.row),
    },
    {
      id: "earlier" as const,
      title: words.earlier,
      rows: rows.filter((r) => !r.recent).map((r) => r.row),
    },
  ].filter((group) => group.rows.length > 0);
  const waiting = list.some((r) => r.state === "sent");
  return {
    kind: "requests",
    state: waiting ? stale(input.sync) : "quiet",
    groups,
    unread: list.filter((r) => unread.has(r.id)).length,
    quiet: list.length > 0 && !waiting ? words.noneWaiting : null,
    firstUse: list.length === 0 ? words.firstUse : null,
  };
}

/** Work this person may close or settle, or null where they may do neither. */
function reviewSectionOf(
  work: NonNullable<RoleTodayInput["workOrders"]>,
  {
    may,
    sync,
    plateFilled,
  }: Pick<RoleTodayInput, "may" | "sync" | "plateFilled">,
): Extract<RoleSection, { kind: "review" }> | null {
  if (!may("closeWorkOrders") && !may("settleAnyConflict")) return null;
  const state = stateOf(sync);
  const rows = state ? [] : reviewOf(work, may);
  const quiet = !state && rows.length === 0;
  return {
    kind: "review",
    state: state ?? (quiet ? "quiet" : stale(sync)),
    rows,
    quiet: quiet ? words.noReview : null,
    filled: rows.length > 0 && !plateFilled,
  };
}

function reviewOf(
  work: NonNullable<RoleTodayInput["workOrders"]>,
  may: (action: Action) => boolean,
): ReviewRow[] {
  const closes = may("closeWorkOrders");
  const settles = may("settleAnyConflict");
  return work.orders
    .flatMap((order) => {
      const flag = settles ? work.flagged(order.id) : null;
      const why: [string, IconName] | null =
        flag === "review"
          ? [words.needsReview, "alert"]
          : flag === "late"
            ? [words.lateEntry, "clock"]
            : flag === "approval"
              ? [words.awaitingApproval, "approval"]
              : closes && order.status === "complete"
                ? [workOrderStatusLabels.complete, workOrderStatusIcon.complete]
                : null;
      if (!why) return [];
      const [reason, reasonIcon] = why;
      const code = codeOf(order);
      return [
        {
          at: order.status_since,
          row: {
            id: order.id,
            code,
            title: order.title,
            ...(order.title_by && { title_by: order.title_by }),
            reason,
            reasonIcon,
            label: [
              code,
              creditedWords(order.title, order.title_by),
              reason,
            ].join(", "),
            place: work.placeName?.(order) ?? null,
            owner:
              work.schedule.people.find(({ id }) => id === order.lead_id)
                ?.name ??
              work.schedule.crews.find(({ id }) => id === order.crew_id)
                ?.name ??
              null,
            priority: order.priority,
            estimatedHours: order.estimated_hours,
          },
        },
      ];
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ row }) => row);
}

/**
 * Whether Home's own page already says it couldn't refresh, so what stands
 * under it needn't. Today always says it. A role's Home says it once
 * something has synced, and any other Home has no such note.
 */
export function refreshNotedOn(input: {
  page: "today" | "role" | null;
  offline: boolean;
  syncError: boolean;
  syncedAt: number | null;
}): boolean {
  if (!input.offline && !input.syncError) return false;
  return (
    input.page === "today" || (input.page === "role" && input.syncedAt !== null)
  );
}
