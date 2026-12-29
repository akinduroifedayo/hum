import { t } from "@hum/i18n/web";
import {
  type SimilarFix,
  type SimilarFixSummary,
  siteClock,
  siteDay,
  type WorkOrder,
} from "@hum/session";
import { formatDuration } from "./work-order-hold-model.ts";
import type { WorkOrdersApi } from "./work-orders-api.ts";

/** What the open work order is on: a typed asset by its type's name, else the asset or place alone. */
export type SimilarScope =
  | { kind: "type"; name: string }
  | { kind: "asset" }
  | { kind: "location" };

export function similarScopeOf(
  order: Pick<WorkOrder, "asset_id">,
  typeName: string | undefined,
): SimilarScope {
  if (order.asset_id === null) return { kind: "location" };
  return typeName
    ? { kind: "type", name: inSentence(typeName) }
    : { kind: "asset" };
}

/** `Conveyor` as `conveyor`; an abbreviation such as `AHU` stays as it is. */
function inSentence(name: string): string {
  return /^\p{Lu}(?!\p{Lu})/u.test(name)
    ? name.charAt(0).toLocaleLowerCase() + name.slice(1)
    : name;
}

function whereOf(fix: SimilarFix, scope: SimilarScope): string {
  if (fix.other_asset)
    return t("web.similarFixes.sameType", {
      asset: fix.other_asset.code ?? fix.other_asset.name,
    });
  if (scope.kind === "type")
    return t("web.similarFixes.thisType", { type: scope.name });
  return scope.kind === "asset"
    ? t("web.similarFixes.thisAsset")
    : t("web.similarFixes.thisLocation");
}

/** The labels of one fix, leaving out what nobody recorded. */
export function similarFixRows(
  fix: SimilarFix,
  scope: SimilarScope,
): { label: string; value: string }[] {
  const parts = fix.parts
    .map((part) => t("web.similarFixes.part", { ...part }))
    .join(", ");
  return [
    { label: t("web.similarFixes.cause"), value: fix.cause },
    { label: t("web.similarFixes.remedy"), value: fix.remedy },
    { label: t("web.similarFixes.parts"), value: parts },
    {
      label: t("web.similarFixes.time"),
      value: fix.worked_ms > 0 ? formatDuration(fix.worked_ms) : null,
    },
    { label: t("web.similarFixes.where"), value: whereOf(fix, scope) },
  ].filter((row): row is { label: string; value: string } => !!row.value);
}

export const closedWithoutNotes = (fix: SimilarFix): boolean =>
  !fix.cause && !fix.remedy && fix.parts.length === 0;

export function noSimilarFixes(scope: SimilarScope): string {
  return scope.kind === "type"
    ? t("web.similarFixes.noneOfType", { type: scope.name })
    : t("web.similarFixes.noneHere");
}

/** `12 Aug 2026`, at the site. */
export const completedDay = (fix: SimilarFix, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(new Date(fix.completed_at));

/** `Written today, 07:58`, or with the day, at the site. */
export function writtenLine(at: string, timeZone: string, now: Date): string {
  const day = siteDay(at, timeZone, now);
  const time = siteClock(at, timeZone);
  return day.kind === "today"
    ? t("web.similarFixes.writtenToday", { time })
    : t("web.similarFixes.writtenOn", { day: day.text, time });
}

/** The AI lines over the list: nothing, bars while Hum writes, or the words. */
export type SummaryShown = null | "writing" | { text: string; at: string };

export const SUMMARY_WAIT_MS = 3000;

/**
 * Follows the AI lines for the list on screen, until they are there or three
 * seconds pass. Words written from any other list are left out. Returns what
 * stops it, after which it shows nothing more.
 */
export function followSummary(
  api: Pick<WorkOrdersApi, "similarFixSummary" | "writeSimilarFixSummary">,
  workOrderId: string,
  fixes: readonly SimilarFix[],
  show: (shown: SummaryShown) => void,
): () => void {
  let live = true;
  const stop = () => {
    live = false;
    clearTimeout(timer);
  };
  const end = (summary: SimilarFixSummary["summary"]) => {
    stop();
    show(
      summary && JSON.stringify(summary.fixes) === JSON.stringify(fixes)
        ? { text: summary.text, at: summary.written_at }
        : null,
    );
  };
  const timer = setTimeout(() => end(null), SUMMARY_WAIT_MS);
  void (async () => {
    const found = await api.similarFixSummary(workOrderId);
    if (!live) return;
    if (!found.ok || !found.value.ready || found.value.summary)
      return end(found.ok ? found.value.summary : null);
    show("writing");
    const written = await api.writeSimilarFixSummary(workOrderId);
    if (live) end(written.ok ? written.value.summary : null);
  })();
  return stop;
}

export interface FixFocus {
  order: string;
  /** Null targets the record heading on the way in. */
  link: string | null;
}

/** A middle entry can be both a destination and a source. Use the tab
 * entries, not the last rendered record: Back can beat the detail read. */
export function similarVisits() {
  const links = new Map<
    string,
    { source: string; destination: string; next: string }
  >();
  let current: string | null = null;
  return {
    follow(
      key: string | null,
      next: string | null,
      source: string,
      destination: string,
    ) {
      current = next;
      if (key && next) links.set(key, { source, destination, next });
    },
    replay(key: string | null, order: string): FixFocus | null {
      const from = current;
      current = key;
      const back = key && links.get(key);
      if (back && back.source === order && back.next === from)
        return { order, link: back.destination };
      const forward = from && links.get(from);
      return forward && forward.next === key && forward.destination === order
        ? { order, link: null }
        : null;
    },
  };
}
