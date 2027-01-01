import type { Installation, Spread, WorkloadUse } from "./installation.ts";
import { type WorkloadKey, workloadKeys, workloads } from "./workloads.ts";

/** Why a task that started never gave a usable answer. */
export interface Failures {
  /** Every try was turned away, and no fallback is set up. */
  triesUsedUp: number;
  /** Every try was turned away, and the fallback isn't qualified for this. */
  noQualifiedFallback: number;
  /** Every try was turned away, and then the fallback was too. */
  fallbackBusy: number;
  lost: number;
  unusable: number;
}

export interface WorkloadResult {
  simulated: true;
  planned: number;
  started: number;
  /** Held back by the monthly limit, or because AI is off. */
  notStarted: number;
  succeeded: number;
  failed: Failures;
  retries: number;
  fallbacks: number;
  /** Over every task that started, whether it worked or not. */
  medianSeconds: number | null;
  p95Seconds: number | null;
  speechMinutes: number;
  pages: number;
  storedGb: number;
  cost: {
    firstTries: number;
    retries: number;
    fallbacks: number;
    storage: number;
    total: number;
    /** The part of `total` that went on tasks that failed. */
    onFailedTasks: number;
  };
  /** `cost.total` over `succeeded`, or null when nothing succeeded. */
  costPerSuccess: number | null;
}

export interface Result {
  simulated: true;
  aiEnabled: boolean;
  workloads: Record<WorkloadKey, WorkloadResult>;
  succeeded: number;
  cost: { work: number; storage: number; fixed: number; total: number };
  costPerSuccess: number | null;
  limit: {
    amount: number;
    usedShare: number;
    /** The alert percentages that were reached. */
    alerts: number[];
    /** Whether the limit kept any work from starting. */
    stopped: boolean;
  } | null;
  manual: {
    done: number;
    medianSeconds: number | null;
    p95Seconds: number | null;
  };
}

const ALERTS = [50, 75, 90];
/** How many standard deviations the 95th percentile sits above the middle. */
const Z95 = 1.6448536269514722;

/** Nearest rank: the smallest value with at least `share` of the values at or under it. */
export function percentile(values: number[], share: number): number | null {
  if (values.length === 0) return null;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.ceil(share * sorted.length) - 1] ?? null;
}

/** Repeatable numbers from 0 up to 1, the same for the same seed and name (mulberry32). */
function randomFrom(seed: number, name: string) {
  let state = 2166136261 ^ seed;
  for (const letter of name)
    state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** One time from a lognormal spread: never under 0, with a long slow tail. */
function sampleSeconds({ median, p95 }: Spread, random: () => number) {
  const normal =
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return median * Math.exp((Math.log(p95 / median) / Z95) * normal);
}

const perSuccess = (cost: number, succeeded: number) =>
  succeeded === 0 ? null : cost / succeeded;

/** One workload, run a task at a time so a limit can stop it. */
function startWorkload(
  key: WorkloadKey,
  use: WorkloadUse,
  { rates, seed }: Installation,
) {
  const random = randomFrom(seed, key);
  const { textBlocks, speechMinutes, pages, lookups } = use.perAttempt;
  const tryCost =
    textBlocks * rates.textBlock +
    speechMinutes * rates.speechMinute +
    pages * rates.page +
    lookups * rates.lookup;
  const storedGb = (use.stored.mbPerTask * use.stored.keptMonths) / 1000;
  const storageCost = storedGb * rates.storedGbMonth;
  const fallback = use.fallback?.qualified ? use.fallback : null;
  const fallbackCost = tryCost * (fallback?.costMultiplier ?? 0);

  const taskSeconds: number[] = [];
  const failed: Failures = {
    triesUsedUp: 0,
    noQualifiedFallback: 0,
    fallbackBusy: 0,
    lost: 0,
    unusable: 0,
  };
  let succeeded = 0;
  let retries = 0;
  let fallbacks = 0;
  let onFailedTasks = 0;

  /** What became of one try. Each draws the same count of random numbers. */
  const attempt = (busyRate: number) => {
    const seconds = sampleSeconds(use.seconds, random);
    const [busy, lost, unusable] = [random(), random(), random()];
    const outcome =
      busy < busyRate
        ? "busy"
        : lost < use.lostRate
          ? "lost"
          : unusable < use.unusableRate
            ? "unusable"
            : "ok";
    return { seconds, outcome } as const;
  };

  /** Only a try that was turned away is made again or sent to a fallback. */
  function runTask(): number {
    let { seconds, outcome } = attempt(use.busyRate);
    let cost = tryCost + storageCost;
    for (let n = 0; outcome === "busy" && n < use.retries.max; n++) {
      const next = attempt(use.busyRate);
      seconds += use.retries.firstWaitSeconds * 2 ** n + next.seconds;
      cost += tryCost;
      retries++;
      outcome = next.outcome;
    }
    const sentToFallback = outcome === "busy" && fallback !== null;
    if (sentToFallback) {
      const next = attempt(fallback.busyRate);
      seconds += next.seconds * fallback.timeMultiplier;
      cost += fallbackCost;
      fallbacks++;
      outcome = next.outcome;
    }
    taskSeconds.push(seconds);
    if (outcome === "ok") succeeded++;
    else {
      onFailedTasks += cost;
      if (outcome !== "busy") failed[outcome]++;
      else if (sentToFallback) failed.fallbackBusy++;
      else if (use.fallback) failed.noQualifiedFallback++;
      else failed.triesUsedUp++;
    }
    return cost;
  }

  return {
    key,
    planned: use.tasksPerMonth,
    started: () => taskSeconds.length,
    /** The most one task can cost, so a limit is never passed part way. */
    mostPerTask: tryCost * (1 + use.retries.max) + fallbackCost + storageCost,
    runTask,
    result(): WorkloadResult {
      const started = taskSeconds.length;
      const tries = started + retries + fallbacks;
      const cost = {
        firstTries: started * tryCost,
        retries: retries * tryCost,
        fallbacks: fallbacks * fallbackCost,
        storage: started * storageCost,
      };
      const total =
        cost.firstTries + cost.retries + cost.fallbacks + cost.storage;
      return {
        simulated: true,
        planned: use.tasksPerMonth,
        started,
        notStarted: use.tasksPerMonth - started,
        succeeded,
        failed,
        retries,
        fallbacks,
        medianSeconds: percentile(taskSeconds, 0.5),
        p95Seconds: percentile(taskSeconds, 0.95),
        speechMinutes: tries * speechMinutes,
        pages: tries * pages,
        storedGb: started * storedGb,
        cost: { ...cost, total, onFailedTasks },
        costPerSuccess: perSuccess(total, succeeded),
      };
    },
  };
}

/**
 * One ordinary month. Work runs in priority order, and work of the same
 * priority takes turns so each gets the same share of what it asked for. A
 * task starts only if the most it could cost still fits the limit. The first
 * one that doesn't fit stops all new work.
 */
export function simulate(installation: Installation): Result {
  const { aiEnabled, monthlyLimit, priority, rates, manual } = installation;
  const running = workloadKeys.map((key) =>
    startWorkload(key, installation.workloads[key], installation),
  );
  const fixed = aiEnabled ? rates.fixedPerMonth : 0;
  let spent = fixed;
  let stopped = false;

  for (const tier of aiEnabled ? priority : []) {
    const turns = running.filter(
      ({ key, planned }) => workloads[key].tier === tier && planned > 0,
    );
    while (!stopped) {
      const next = turns
        .filter((each) => each.started() < each.planned)
        .reduce<(typeof turns)[number] | null>(
          (least, each) =>
            least === null ||
            each.started() / each.planned < least.started() / least.planned
              ? each
              : least,
          null,
        );
      if (next === null) break;
      if (monthlyLimit !== null && spent + next.mostPerTask > monthlyLimit)
        stopped = true;
      else spent += next.runTask();
    }
  }

  const results = Object.fromEntries(
    running.map((each) => [each.key, each.result()]),
  ) as Record<WorkloadKey, WorkloadResult>;
  const sum = (pick: (each: WorkloadResult) => number) =>
    workloadKeys.reduce((total, key) => total + pick(results[key]), 0);
  const storage = sum((each) => each.cost.storage);
  const work = sum((each) => each.cost.total) - storage;
  const total = work + storage + fixed;
  const succeeded = sum((each) => each.succeeded);

  // Nothing above touches this: by-hand work takes no AI input at all.
  const random = randomFrom(installation.seed, "manual");
  const byHand = Array.from({ length: manual.tasksPerMonth }, () =>
    sampleSeconds(manual.seconds, random),
  );

  return {
    simulated: true,
    aiEnabled,
    workloads: results,
    succeeded,
    cost: { work, storage, fixed, total },
    costPerSuccess: perSuccess(total, succeeded),
    limit:
      monthlyLimit === null
        ? null
        : {
            amount: monthlyLimit,
            usedShare: total / monthlyLimit,
            alerts: ALERTS.filter((at) => total / monthlyLimit >= at / 100),
            stopped,
          },
    manual: {
      done: byHand.length,
      medianSeconds: percentile(byHand, 0.5),
      p95Seconds: percentile(byHand, 0.95),
    },
  };
}
