import {
  type BacklogChange,
  type BacklogChangeAnswer,
  type BacklogInsight,
  type Monitor,
  type MonitorRead,
  type MonitorSlot,
  type MonitorState,
  monitorRefusal,
  monitorView,
  openingBacklogView,
} from "@hum/session";
import { type BacklogRange, createBacklogApi } from "../backlog-api.ts";

/** Why Hum stopped offering an open observation. `off` is AI turned off, or access lost. */
export type InsightWithdrawal = "dismissed" | "hidden" | "off";

/** A dismissal is about one observation. Every other choice covers them all. */
export type InsightChoice =
  | { readonly kind: "dismissed"; readonly as_of: string }
  | { readonly kind: "hidden" | "shown" | "off" };

/** What a choice changes in one reading of Backlog, until a later one carries it. */
export interface SettledInsight {
  readonly as_of: string;
  /** Null when the choice wasn't about hiding Insights. */
  readonly hidden: boolean | null;
}

/** Takes a saved choice, with the time of Home's reading of Backlog then. */
export type KeepInsightChoice = (
  choice: InsightChoice,
  current: string | null,
) => void;

export function settledInsight(
  settled: SettledInsight | null,
  choice: InsightChoice,
  current: string | null,
): SettledInsight | null {
  if (current === null) return null;
  const kept = settled?.as_of === current ? settled : null;
  switch (choice.kind) {
    case "hidden":
    case "shown":
      return { as_of: current, hidden: choice.kind === "hidden" };
    case "dismissed":
      if (choice.as_of !== current) return kept;
      return { as_of: current, hidden: kept?.hidden ?? null };
    case "off":
      return { as_of: current, hidden: kept?.hidden ?? null };
  }
}

/** Whether a choice closes the jobs open on `dates`. */
export const closesInsight = (
  choice: InsightChoice,
  dates: BacklogRange | null,
): boolean => choice.kind !== "dismissed" || choice.as_of === dates?.to;

export interface HomeInsightOffer {
  /** The observation to offer, or null when there is none. */
  readonly change: BacklogChange | null;
  /** This person hid Insights at a site where they would otherwise show. */
  readonly hidden: boolean;
}

export function homeInsightOffer(
  { widgets, view }: Pick<MonitorState, "widgets" | "view">,
  settled: SettledInsight | null,
): HomeInsightOffer {
  const { value } = widgets.backlog;
  if (!value) return { change: null, hidden: false };
  const { after, insight } = value.data;
  const chosen = settled?.as_of === after.as_of ? settled : null;
  return {
    change: chosen ? null : view.insight,
    hidden: insight.ai && (chosen?.hidden ?? insight.hidden),
  };
}

/** The observation whose jobs a person opened. */
export interface OpenInsight {
  readonly dates: BacklogRange;
  /** The change as it was when they opened it. Null on a return to Home. */
  readonly seen: BacklogChange | null;
}

type InsightSlot = MonitorSlot<BacklogChangeAnswer>;

export type HomeInsightShown =
  | { readonly kind: "none" }
  | { readonly kind: "closed"; readonly change: BacklogChange }
  | {
      readonly kind: "open";
      readonly change: BacklogChange | null;
      readonly jobs: InsightSlot;
    }
  /** Hum no longer offers the open observation, or the person lost access. */
  | { readonly kind: "withdrawn"; readonly why: InsightWithdrawal };

const withdrawalOf = ({ ai, hidden }: BacklogInsight): InsightWithdrawal => {
  if (!ai) return "off";
  return hidden ? "hidden" : "dismissed";
};

const unread: InsightSlot = {
  value: null,
  failure: null,
  refreshing: true,
  stale: false,
  expired: false,
};

/** Reads the change between exactly `dates`, with the person's access as it is now. */
export const createInsightRead =
  (
    site: string,
    dates: BacklogRange,
    api: Pick<
      ReturnType<typeof createBacklogApi>,
      "change"
    > = createBacklogApi(),
  ) =>
  async (): Promise<MonitorRead<BacklogChangeAnswer>> => {
    const res = await api.change(site, dates);
    if (!res.ok) return monitorRefusal(res.error.error);
    const { before, after } = res.value;
    if (
      after.site_id !== site ||
      before.as_of !== dates.from ||
      after.as_of !== dates.to
    )
      return { kind: "failed", reason: "failed" };
    return {
      kind: "ok",
      value: {
        site_id: site,
        as_of: new Date().toISOString(),
        filters: openingBacklogView.filters,
        data: res.value,
      },
    };
  };

/** Open jobs keep their own dates. Only a closed Insight follows Home's readings. */
export function homeInsightShown({
  offered,
  open,
  slot,
  confirmed,
  lost,
}: {
  offered: BacklogChange | null;
  open: OpenInsight | null;
  /** The read of the open dates: undefined before it starts, null once access is lost. */
  slot: InsightSlot | null | undefined;
  /** Whether Home still holds a reading of Backlog this person may see. */
  confirmed: boolean;
  /** Whether Home knows the person lost this site or their session. An unread Home isn't lost. */
  lost: boolean;
}): HomeInsightShown {
  if (lost)
    return open ? { kind: "withdrawn", hidden: false } : { kind: "none" };
  if (!open)
    return offered ? { kind: "closed", change: offered } : { kind: "none" };
  if (slot === null) return { kind: "withdrawn", why: "off" };
  if (!slot?.value)
    return {
      kind: "open",
      change: confirmed ? open.seen : null,
      jobs: slot ?? unread,
    };
  const { data } = slot.value;
  const { insight } = monitorView(data);
  return insight
    ? { kind: "open", change: insight, jobs: slot }
    : { kind: "withdrawn", why: withdrawalOf(data.insight) };
}

/** Saves a choice about Home's Insight. It holds even if Backlog can't be read again. */
export async function settleHomeInsight({
  monitor,
  write,
  choice,
  keep,
}: {
  monitor: Pick<Monitor, "current" | "reread">;
  write: () => Promise<{ ok: boolean }>;
  choice: InsightChoice;
  keep: KeepInsightChoice;
}): Promise<boolean> {
  const { ok } = await write();
  if (!ok) return false;
  const reading = monitor.current().widgets.backlog.value;
  keep(choice, reading?.data.after.as_of ?? null);
  await monitor.reread("backlog");
  return true;
}
