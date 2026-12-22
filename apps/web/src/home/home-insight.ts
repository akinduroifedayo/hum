import {
  type BacklogChange,
  type BacklogChangeAnswer,
  type Monitor,
  type MonitorRead,
  type MonitorSlot,
  type MonitorState,
  monitorRefusal,
  monitorView,
  openingBacklogView,
} from "@hum/session";
import { type BacklogRange, createBacklogApi } from "../backlog-api.ts";

/** A choice Hum saved, until a later reading of Backlog carries it. */
export interface SettledInsight {
  readonly as_of: string;
  /** Null when the person dismissed one observation. */
  readonly hidden: boolean | null;
}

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
  | { readonly kind: "withdrawn"; readonly hidden: boolean };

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
}: {
  offered: BacklogChange | null;
  open: OpenInsight | null;
  /** The read of the open dates: undefined before it starts, null once access is lost. */
  slot: InsightSlot | null | undefined;
  /** Whether Home still holds a reading of Backlog this person may see. */
  confirmed: boolean;
}): HomeInsightShown {
  if (!open)
    return offered ? { kind: "closed", change: offered } : { kind: "none" };
  if (slot === null) return { kind: "withdrawn", hidden: false };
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
    : { kind: "withdrawn", hidden: data.insight.ai && data.insight.hidden };
}

/** Saves a choice about Home's Insight. It holds even if Backlog can't be read again. */
export async function settleHomeInsight({
  monitor,
  write,
  hidden,
  keep,
}: {
  monitor: Pick<Monitor, "current" | "reread">;
  write: () => Promise<{ ok: boolean }>;
  hidden: SettledInsight["hidden"];
  keep: (settled: SettledInsight | null) => void;
}): Promise<boolean> {
  const { ok } = await write();
  if (!ok) return false;
  const reading = monitor.current().widgets.backlog.value;
  keep(reading && { as_of: reading.data.after.as_of, hidden });
  await monitor.reread("backlog");
  return true;
}
