import {
  createMonitor,
  createShortageBoard,
  currentSite,
  type HomeDestinations,
  type MonitorRead,
  type MonitorReads,
  type MonitorState,
  mayHere,
  mayReadShortages,
  openingBacklogView,
  type Session,
  type ShortageAccess,
  type ShortageBoard,
} from "@hum/session";
import {
  createSiteHome,
  type SiteHomeReads,
  type SiteHomeState,
  siteHomeScope,
  siteHomeView,
} from "@hum/session/site-home";
import type { SiteMeasure } from "@hum/session/site-performance";
import type { BacklogChangeApi, BacklogRange } from "../backlog/api.ts";
import type { InsightChoice } from "../backlog/insight-choice.ts";
import { type ArrangeLoss, createHomeArrange } from "./arrange.ts";
import { createHomeInsight, type HomeInsightApi } from "./insight.ts";
import { createInsightJobs, type InsightJobs } from "./insight-jobs.ts";
import type { HomeLayoutApi } from "./layout-api.ts";
import { createPhoneStart, type PhoneStartApi } from "./start.ts";

export interface PhoneHomeReads
  extends Pick<PhoneStartApi, "defaults" | "summary"> {
  monitor: MonitorReads;
  insight: HomeInsightApi & Pick<BacklogChangeApi, "change">;
  layout: HomeLayoutApi;
  site: SiteHomeReads;
  shortages: (signal: AbortSignal) => Promise<MonitorRead<ShortageBoard>>;
  /** The reads no person asked for, so Hum doesn't take it that they saw the answer. */
  again?: Pick<PhoneHomeReads, "monitor" | "shortages">;
}

/** The person as they are now, asked again before anything opens. */
export type PhoneHomeAccess = ShortageAccess;

export const mayOpenPhoneHome = (session: Session): boolean =>
  !session.guest && mayHere(session, "readSiteRecords");

/** Changes with the person, the site and the roles held there. */
export const phoneHomeKey = (
  session: Session | null,
  personId: string,
): string | null =>
  session && mayOpenPhoneHome(session)
    ? JSON.stringify([
        personId,
        session.currentSiteCode,
        [...(session.rolesAt[session.currentSiteCode] ?? [])].sort(),
      ])
    : null;

/** What Home reads beyond the synced records. Close it when its key changes. */
export function openPhoneHome({
  reads,
  access,
  onLost,
  onInsightSaved,
  dataChanged,
}: {
  reads: PhoneHomeReads;
  access: () => PhoneHomeAccess;
  onLost: (error: ArrangeLoss) => void;
  onInsightSaved?: (choice: InsightChoice) => void;
  /** Announces a change made on this phone. */
  dataChanged?: (listener: () => void) => () => void;
}) {
  const { person_id, session } = access();
  let ended = false;
  const lose = (error: ArrangeLoss) => {
    if (ended) return;
    ended = true;
    onLost(error);
  };
  const changes = dataChanged ? { dataChanged } : {};
  const monitor = createMonitor({
    reads: reads.monitor,
    ...(reads.again ? { again: reads.again.monitor } : {}),
    filters: openingBacklogView.filters,
    ...changes,
  });
  const insight = createHomeInsight({
    api: reads.insight,
    monitor,
    onLost: lose,
    onSaved: onInsightSaved,
  });
  const arrange = createHomeArrange({ api: reads.layout, onLost: lose });
  const start = createPhoneStart({
    siteId: currentSite(session).id,
    api: {
      defaults: reads.defaults,
      layouts: reads.layout,
      summary: reads.summary,
    },
    may: () => {
      const now = access().session;
      return (
        mayOpenPhoneHome(now) && now.currentSiteCode === session.currentSiteCode
      );
    },
    onLost: lose,
    onChanged: () => void arrange.load(),
  });
  const scope = siteHomeScope(session, person_id, reads.site);
  const site = scope && createSiteHome();
  const shortages = mayReadShortages(session)
    ? createShortageBoard({
        read: reads.shortages,
        ...(reads.again ? { again: reads.again.shortages } : {}),
        access,
        ...changes,
      })
    : null;
  const watch = (current: () => { lost: string | null }) => () => {
    if (current().lost === "session") lose("session_ended");
  };
  const unwatch = [
    monitor.subscribe(watch(monitor.current)),
    shortages?.subscribe(watch(shortages.current)),
  ];
  void arrange.load();
  void start.load();
  if (site) void site.open(scope);
  const refreshing = new Set<() => void>();
  return {
    monitor,
    insight,
    /** The jobs behind the observation on `dates`, whatever Home shows later. */
    insightJobs: (dates: BacklogRange): InsightJobs =>
      createInsightJobs({
        api: reads.insight,
        monitor,
        dates,
        onLost: (loss) => {
          if (loss === "session") lose("session_ended");
        },
        refreshes: (listener) => {
          refreshing.add(listener);
          const unhear = dataChanged?.(listener);
          return () => {
            refreshing.delete(listener);
            unhear?.();
          };
        },
      }),
    arrange,
    start,
    site,
    shortages,
    /** After a pin or layout change made elsewhere on this phone; a first pin can change how Home opens. */
    async layoutChanged(): Promise<void> {
      await Promise.all([arrange.load(), start.load()]);
    },
    /** As when a person pulls down or the app comes back. `automatic` when only the connection did. */
    async refresh(automatic = false): Promise<void> {
      for (const again of refreshing) again();
      await Promise.all([
        monitor.refresh(automatic),
        arrange.load(),
        start.refresh(),
        site?.refresh(),
        shortages?.refresh(automatic),
      ]);
    },
    close(): void {
      ended = true;
      for (const stop of unwatch) stop?.();
      monitor.close();
      insight.close();
      arrange.close();
      start.close();
      if (site) void site.open(null);
      shortages?.close();
    },
  };
}

export type PhoneHome = ReturnType<typeof openPhoneHome>;

/** The Manager's one ranking over all six site measures. */
export interface SiteRank {
  /** The largest miss, kept in place while a refresh runs or fails. */
  lead: SiteMeasure | null;
  /** Only a current miss may ask for Home's one lift. */
  lifts: boolean;
}

/** Undefined for anyone whose Home ranks no site measures. */
export function siteRank(state: SiteHomeState): SiteRank | undefined {
  const { duty, status, lead, lifts } = siteHomeView(state);
  return duty === "manager" && status !== "lost"
    ? { lead: lead?.measure ?? null, lifts: lifts.includes("offTarget") }
    : undefined;
}

/** Null without a recorded count to compare with, or while it is out of date. */
export function backlogBefore({ widgets }: MonitorState): number | null {
  const { value, stale } = widgets.backlog;
  const before = value?.data.before;
  return !stale && before?.state === "available" ? before.orders.length : null;
}

/**
 * The dates Home's Backlog card shows, null without a current comparison.
 * Undefined where Hum hasn't said Ask Hum would answer at this site.
 */
export function backlogAskDates({
  value,
  stale,
}: MonitorState["widgets"]["backlog"]): BacklogRange | null | undefined {
  if (!value?.data.insight.ai) return undefined;
  const { before, after } = value.data;
  return !stale && before.state === "available"
    ? { from: before.as_of, to: after.as_of }
    : null;
}

export const adminLinks = [
  "request_triage",
  "conflict_review",
  "people",
  "site_settings",
  "inbox",
] as const satisfies readonly (keyof HomeDestinations)[];
export type AdminLink = (typeof adminLinks)[number];
