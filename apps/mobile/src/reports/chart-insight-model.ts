import { type ConnectedReportChart, chartObservationText } from "@hum/session";
import type { InsightState, RecordsAsk } from "./custom-report-store.ts";

export type ShownInsight =
  | { kind: "failed" }
  | {
      kind: "observed";
      text: string;
      /** The group it is about, whose records are its evidence. */
      about: { group: NonNullable<RecordsAsk["group"]>; label: string } | null;
      dismissal: InsightState["dismissal"];
    };

/**
 * What a chart may say now. `live` is false offline, unchecked or covered. An
 * insight is about the whole chart, so one narrowed by a choice shows none.
 */
export function shownInsight(
  { effect }: Pick<ConnectedReportChart, "effect">,
  read: InsightState | null,
  live: boolean,
): ShownInsight | null {
  if (!live || !read) return null;
  if (read.status === "failed") return { kind: "failed" };
  if (!read.answer || effect === "filter" || effect === "incomplete")
    return null;
  const { explanation, insight } = read.answer;
  const { observation } = insight;
  if (!insight.ai || insight.hidden || !observation) return null;
  return {
    kind: "observed",
    text: chartObservationText(explanation, observation),
    about:
      observation.kind === "change"
        ? null
        : { group: { key: observation.key }, label: observation.label },
    dismissal: read.dismissal,
  };
}

/** Ask Hum needs AI on at this site, which only a current answer says. */
export const mayAskAboutChart = (
  read: InsightState | null,
  live: boolean,
): boolean => live && read?.answer?.insight.ai === true;
