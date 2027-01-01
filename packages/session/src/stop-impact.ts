import type { FailedAnswer, FailedEvidence } from "./stop-answers.ts";

// Which machines stopped, how long each was stopped, and which of them failed
// (#1736). Three separate things: an upstream failure can stop two machines
// and is still one failure. Nothing here adds one machine's time to another's,
// because that would read as time the line lost.

export interface ImpactStop {
  id: string;
  asset_id: string;
  stopped_at: string;
  restarted_at: string | null;
  failed: FailedAnswer;
  /** When Hum last received that answer; null when nobody gave one. */
  failed_received: Received | null;
  /** When Hum received a Supervisor's correction of `failed`; null when nobody made one. */
  failed_corrected: Received | null;
  /** The other answers that correction was made with in view; null when it didn't say. */
  failed_evidence: readonly FailedEvidence[] | null;
  /** What others who reported the same stop answered. */
  accounts: readonly {
    id: string;
    failed: FailedAnswer;
    failed_received: Received | null;
  }[];
}

/**
 * A place in the order Hum received things (`sync_seq`), never a clock: a phone
 * says when an answer was given, and a split makes its stop's row later.
 */
type Received = bigint;

export interface AssetImpact {
  asset_id: string;
  /** This machine's own stopped time in the dates, overlapping accounts once. */
  stopped_ms: number;
  /** Interruptions that began in the dates. */
  stops_started: number;
  /** Interruptions already running when the dates began. */
  carried_in: number;
  /** Of `stops_started`: this machine failed, by an answer nobody disputes. */
  confirmed_failures: number;
  unknown_failures: number;
  disputed_failures: number;
  /** The stops in the dates that are behind these numbers. */
  stop_ids: string[];
  /** Stops of the same interruptions that lie outside the dates. They add no time, and can decide an answer. */
  outside_ids: string[];
  /** Each answer a correction settled, by its stop or account, with the stop that was corrected. */
  settled_by: Record<string, string>;
  /** What each stop's whole interruption comes to. */
  verdicts: Record<string, FailureVerdict>;
}

export interface StopImpact {
  affected_assets: number;
  confirmed_failures: number;
  unknown_failures: number;
  disputed_failures: number;
  assets: AssetImpact[];
}

export type FailureVerdict = FailedAnswer | "disputed";

/** An answer as Hum shows it now, for a later correction to name; null when there is none. */
export const failedRevision = (each: {
  failed_received: Received | null;
  failed_corrected?: Received | null;
}): string | null =>
  (each.failed_corrected ?? each.failed_received)?.toString() ?? null;

/**
 * One interruption's answer. Each corrected stop holds one ruling. A ruling
 * that names another, as it stands now, was made knowing of it and replaces it.
 * Any two left that disagree are a dispute, whichever Hum received last.
 *
 * One ruling, or several that agree, settle other answers too. One that says
 * what was in view settles those alone. One that doesn't settles what Hum had
 * by then. Any other answer counts beside it, so one that differs is a dispute.
 */
function failureOf(stops: readonly ImpactStop[]): {
  failure: FailureVerdict;
  settled_by: Record<string, string>;
} {
  type Said = Parameters<typeof failedRevision>[0] & { id: string };
  const names = (ruling: ImpactStop, { id, ...each }: Said) =>
    ruling.failed_evidence?.some(
      (seen) => seen.id === id && seen.revision === failedRevision(each),
    ) ?? false;
  const settled_by: Record<string, string> = {};
  const rulings = stops.filter((stop) => stop.failed_corrected !== null);
  const standing = rulings.filter((ruling) => {
    const by = rulings.find((each) => each !== ruling && names(each, ruling));
    if (by) settled_by[ruling.id] = by.id;
    return !by;
  });
  const ruled = new Set(standing.map(({ failed }) => failed));
  if (ruled.size > 1) return { failure: "disputed", settled_by };

  const said = new Set<FailedAnswer>(ruled);
  for (const each of stops.flatMap((stop) => [
    ...(stop.failed_corrected === null ? [stop] : []),
    ...stop.accounts,
  ])) {
    const { failed_received } = each;
    const by = standing.find((ruling) =>
      ruling.failed_evidence
        ? names(ruling, each)
        : failed_received !== null &&
          ruling.failed_corrected !== null &&
          failed_received < ruling.failed_corrected,
    );
    if (by) settled_by[each.id] = by.id;
    else said.add(each.failed);
  }
  const failure = said.has("yes")
    ? said.has("no")
      ? "disputed"
      : "yes"
    : said.has("no")
      ? "no"
      : "unknown";
  return { failure, settled_by };
}

interface Interruption {
  from: number;
  to: number;
  stops: ImpactStop[];
}

/** When a stop ended. One still running reaches as far as any later stop. */
const endOf = (stop: ImpactStop) =>
  stop.restarted_at ? Date.parse(stop.restarted_at) : Number.POSITIVE_INFINITY;

/**
 * Accounts that overlap or touch are one interruption, as in every other
 * downtime total. They join by their own times, never by the dates read.
 */
function interruptions(stops: readonly ImpactStop[]): Interruption[] {
  const joined: Interruption[] = [];
  for (const stop of [...stops].sort(
    (a, b) => Date.parse(a.stopped_at) - Date.parse(b.stopped_at),
  )) {
    const from = Date.parse(stop.stopped_at);
    const to = endOf(stop);
    const last = joined.at(-1);
    if (last && from <= last.to) {
      last.stops.push(stop);
      last.to = Math.max(last.to, to);
    } else joined.push({ from, to, stops: [stop] });
  }
  return joined;
}

/**
 * `stops` holds whole interruptions, with their stops outside the dates: each
 * is judged whole, and then the dates choose which count and for how long. So
 * one that began in them reads the same whatever other dates they hold. `to` is
 * where the dates end, and a stop still running counts to `asOf` at most.
 * Assets come most stopped time first.
 */
export function stopImpact(
  stops: readonly ImpactStop[],
  { from, to, asOf }: { from: string; to: string; asOf: string },
): StopImpact {
  const start = Date.parse(from);
  const end = Math.min(Date.parse(to), Date.parse(asOf));
  const byAsset = new Map<string, ImpactStop[]>();
  for (const stop of stops) {
    const own = byAsset.get(stop.asset_id);
    if (own) own.push(stop);
    else byAsset.set(stop.asset_id, [stop]);
  }
  const assets = [...byAsset].flatMap(([asset_id, own]): AssetImpact[] => {
    const within = interruptions(own).filter(
      (each) => each.from < end && each.to > start,
    );
    if (within.length === 0) return [];
    const started = within.filter((each) => each.from >= start);
    const judged = new Map(
      within.map((each) => [each, failureOf(each.stops)] as const),
    );
    const failures = started.map((each) => judged.get(each)?.failure);
    const inDates = (stop: ImpactStop) =>
      Date.parse(stop.stopped_at) < end && endOf(stop) > start;
    const ids = (keep: (stop: ImpactStop) => boolean) =>
      within.flatMap((each) => each.stops.filter(keep).map(({ id }) => id));
    const count = (failure: FailureVerdict) =>
      failures.filter((each) => each === failure).length;
    return [
      {
        asset_id,
        stopped_ms: within.reduce(
          (ms, each) =>
            ms + Math.min(each.to, end) - Math.max(each.from, start),
          0,
        ),
        stops_started: started.length,
        carried_in: within.length - started.length,
        confirmed_failures: count("yes"),
        unknown_failures: count("unknown"),
        disputed_failures: count("disputed"),
        stop_ids: ids(inDates),
        outside_ids: ids((stop) => !inDates(stop)),
        settled_by: Object.assign(
          {},
          ...[...judged.values()].map(({ settled_by }) => settled_by),
        ),
        verdicts: Object.fromEntries(
          [...judged].flatMap(([{ stops }, { failure }]) =>
            stops.map(({ id }) => [id, failure]),
          ),
        ),
      },
    ];
  });
  assets.sort(
    (a, b) =>
      b.stopped_ms - a.stopped_ms || a.asset_id.localeCompare(b.asset_id),
  );
  const all = (
    field: "confirmed_failures" | "unknown_failures" | "disputed_failures",
  ) => assets.reduce((n, asset) => n + asset[field], 0);
  return {
    affected_assets: assets.length,
    confirmed_failures: all("confirmed_failures"),
    unknown_failures: all("unknown_failures"),
    disputed_failures: all("disputed_failures"),
    assets,
  };
}
