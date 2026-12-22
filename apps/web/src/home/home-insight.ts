import type { BacklogChange, Monitor, MonitorState } from "@hum/session";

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
