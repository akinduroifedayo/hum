import type { FailedAnswer } from "./stop-answers.ts";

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
  /** The stops behind these numbers: every one in an interruption they count. */
  stop_ids: string[];
  /** Each answer a correction settled, by its stop or account, with the stop that was corrected. */
  settled_by: Record<string, string>;
}

export interface StopImpact {
  affected_assets: number;
  confirmed_failures: number;
  unknown_failures: number;
  disputed_failures: number;
  assets: AssetImpact[];
}

type Failure = FailedAnswer | "disputed";

/**
 * One interruption's answer. Its latest correction settles every answer Hum had
 * by then, on any stop or account in it, an earlier correction too. An answer
 * received since counts beside it, so one that differs is a dispute again.
 */
function failureOf(stops: readonly ImpactStop[]): {
  failure: Failure;
  settled_by: Record<string, string>;
} {
  let ruling: { stop: string; received: Received } | null = null;
  for (const { id, failed_corrected: received } of stops)
    if (received !== null && (!ruling || received > ruling.received))
      ruling = { stop: id, received };
  const said = new Set<FailedAnswer>();
  const settled_by: Record<string, string> = {};
  for (const { id, failed, failed_received } of stops.flatMap((stop) => [
    stop,
    ...stop.accounts,
  ]))
    if (
      ruling &&
      id !== ruling.stop &&
      failed_received !== null &&
      failed_received < ruling.received
    )
      settled_by[id] = ruling.stop;
    else said.add(failed);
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

/** Accounts that overlap or touch are one interruption, as in every other downtime total. */
function interruptions(
  stops: readonly ImpactStop[],
  end: number,
): Interruption[] {
  const joined: Interruption[] = [];
  for (const stop of [...stops].sort(
    (a, b) => Date.parse(a.stopped_at) - Date.parse(b.stopped_at),
  )) {
    const from = Date.parse(stop.stopped_at);
    const to = stop.restarted_at ? Date.parse(stop.restarted_at) : end;
    const last = joined.at(-1);
    if (last && from <= last.to) {
      last.stops.push(stop);
      last.to = Math.max(last.to, to);
    } else joined.push({ from, to, stops: [stop] });
  }
  return joined;
}

/**
 * `to` is where the dates end, and a stop still running counts to `asOf` at
 * most. Assets come most stopped time first.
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
    const within = interruptions(own, end).filter(
      (each) => each.from < end && each.to > start,
    );
    if (within.length === 0) return [];
    const started = within.filter((each) => each.from >= start);
    const failures = started.map((each) => failureOf(each.stops).failure);
    const count = (failure: Failure) =>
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
        stop_ids: within.flatMap((each) => each.stops.map(({ id }) => id)),
        settled_by: Object.assign(
          {},
          ...within.map((each) => failureOf(each.stops).settled_by),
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
