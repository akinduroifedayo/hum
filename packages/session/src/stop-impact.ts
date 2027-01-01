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
  /** When a Supervisor set `failed` with a reason; null when nobody has. */
  failed_corrected_at: string | null;
  /** What others who reported the same stop answered. */
  accounts: readonly { failed: FailedAnswer; reached_at: string }[];
}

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
}

export interface StopImpact {
  affected_assets: number;
  confirmed_failures: number;
  unknown_failures: number;
  disputed_failures: number;
  assets: AssetImpact[];
}

type Failure = FailedAnswer | "disputed";

/** One interruption's answer. A correction settles what was said before it. */
function failureOf(stops: readonly ImpactStop[]): Failure {
  const said = new Set(
    stops.flatMap((stop) => [
      stop.failed,
      ...stop.accounts
        .filter(
          ({ reached_at }) =>
            stop.failed_corrected_at === null ||
            Date.parse(reached_at) > Date.parse(stop.failed_corrected_at),
        )
        .map(({ failed }) => failed),
    ]),
  );
  if (said.has("yes")) return said.has("no") ? "disputed" : "yes";
  return said.has("no") ? "no" : "unknown";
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
    const failures = started.map((each) => failureOf(each.stops));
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
