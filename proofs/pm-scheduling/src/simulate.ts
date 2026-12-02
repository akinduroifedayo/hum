import { PmScheduler } from "./scheduler.ts";
import type { CheckpointDecision } from "./scheduler.ts";

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimulationResult {
  seed: number;
  days: number;
  pmCount: number;
  assetCount: number;
  workOrdersCreated: number;
  dueCyclesTotal: number;
  outcomes: {
    on_time: number;
    early: number;
    late: number;
    overdue: number;
    skipped: number;
    paused: number;
  };
  routeCheckpointsScored: number;
  complianceRate: number | null;
  flaggedReadingsRecorded: {
    total: number;
    backwards: number;
    over_3x_average: number;
    over_24h_per_day: number;
  };
  flaggedReadingsConfirmed: number;
  meterRolloversRecorded: number;
  assetPauses: number;
  assetResumes: number;
  assetRetirements: number;
  invariants: ReturnType<PmScheduler["checkInvariants"]>;
}

export function runTwoYearSimulation(seed = 20261202): SimulationResult {
  const rng = createRng(seed);
  const days = 730;
  const scheduler = new PmScheduler(0);

  const assetCount = 200;
  const dailyRate = new Map<string, number>();
  const pauseUntilDay = new Map<string, number>();

  for (let i = 1; i <= assetCount; i += 1) {
    const id = `asset-${String(i).padStart(3, "0")}`;
    const initialReading = Math.floor(rng() * 500);
    // 70% hour meters (24h/day cap applies), 30% cycle/stroke counters (only 3x 30d avg applies)
    const meterKind = i % 10 < 7 ? "hours" : "counter";
    scheduler.addAsset(id, `Invented Machine ${i}`, {
      initialReading,
      state: "in_service",
      meterKind,
      spikeMultiple: 3,
    });
    dailyRate.set(
      id,
      meterKind === "hours" ? 4 + Math.floor(rng() * 11) : 10 + Math.floor(rng() * 30)
    );
  }

  const timeIntervals = [14, 30, 45, 60, 90, 120, 180];
  const meterIntervals = [200, 250, 400, 500, 750, 1000];
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;

  let pmIdx = 0;
  const nextPmId = () => {
    pmIdx += 1;
    return `pm-${String(pmIdx).padStart(3, "0")}`;
  };

  // 150 Fixed Time-only
  for (let i = 0; i < 150; i += 1) {
    const assetId = `asset-${String((i % assetCount) + 1).padStart(3, "0")}`;
    const intervalDays = pick(timeIntervals);
    const leadDays = Math.max(1, Math.floor(intervalDays * 0.15));
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Fixed Time PM ${i + 1}`,
      assetId,
      scheduleMode: "fixed",
      time: { intervalDays, leadDays, startDate: Math.floor(rng() * 10) },
    });
  }

  // 75 Floating Time-only
  for (let i = 0; i < 75; i += 1) {
    const assetId = `asset-${String(((i + 30) % assetCount) + 1).padStart(3, "0")}`;
    const intervalDays = pick(timeIntervals);
    const leadDays = Math.max(1, Math.floor(intervalDays * 0.15));
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Floating Time PM ${i + 1}`,
      assetId,
      scheduleMode: "floating",
      time: { intervalDays, leadDays, startDate: Math.floor(rng() * 10) },
    });
  }

  // 75 Fixed Meter-only
  for (let i = 0; i < 75; i += 1) {
    const assetId = `asset-${String(((i + 60) % assetCount) + 1).padStart(3, "0")}`;
    const asset = scheduler.assets.get(assetId)!;
    const intervalUnits = pick(meterIntervals);
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Fixed Meter PM ${i + 1}`,
      assetId,
      scheduleMode: "fixed",
      meter: { intervalUnits, leadShare: 0.1, startReading: asset.lastConfirmedReading },
    });
  }

  // 50 Floating Meter-only
  for (let i = 0; i < 50; i += 1) {
    const assetId = `asset-${String(((i + 100) % assetCount) + 1).padStart(3, "0")}`;
    const asset = scheduler.assets.get(assetId)!;
    const intervalUnits = pick(meterIntervals);
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Floating Meter PM ${i + 1}`,
      assetId,
      scheduleMode: "floating",
      meter: { intervalUnits, leadShare: 0.1, startReading: asset.lastConfirmedReading },
    });
  }

  // 60 Fixed Combined (whichever comes first)
  for (let i = 0; i < 60; i += 1) {
    const assetId = `asset-${String(((i + 120) % assetCount) + 1).padStart(3, "0")}`;
    const asset = scheduler.assets.get(assetId)!;
    const intervalDays = pick(timeIntervals);
    const leadDays = Math.max(1, Math.floor(intervalDays * 0.15));
    const intervalUnits = pick(meterIntervals);
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Fixed Combined PM ${i + 1}`,
      assetId,
      scheduleMode: "fixed",
      time: { intervalDays, leadDays, startDate: Math.floor(rng() * 10) },
      meter: { intervalUnits, leadShare: 0.1, startReading: asset.lastConfirmedReading },
    });
  }

  // 40 Floating Combined (whichever comes first)
  for (let i = 0; i < 40; i += 1) {
    const assetId = `asset-${String(((i + 150) % assetCount) + 1).padStart(3, "0")}`;
    const asset = scheduler.assets.get(assetId)!;
    const intervalDays = pick(timeIntervals);
    const leadDays = Math.max(1, Math.floor(intervalDays * 0.15));
    const intervalUnits = pick(meterIntervals);
    scheduler.addPm({
      kind: "asset",
      id: nextPmId(),
      name: `Floating Combined PM ${i + 1}`,
      assetId,
      scheduleMode: "floating",
      time: { intervalDays, leadDays, startDate: Math.floor(rng() * 10) },
      meter: { intervalUnits, leadShare: 0.1, startReading: asset.lastConfirmedReading },
    });
  }

  // 50 Route PMs (35 Fixed, 15 Floating; time-only per Rule 1)
  for (let i = 0; i < 50; i += 1) {
    const baseAsset = (i * 3) % (assetCount - 5);
    const stopCount = 3 + (i % 3);
    const routeAssets: string[] = [];
    for (let j = 0; j < stopCount; j += 1) {
      routeAssets.push(`asset-${String(baseAsset + j + 1).padStart(3, "0")}`);
    }
    const intervalDays = pick([14, 30, 60, 90]);
    const leadDays = Math.max(1, Math.floor(intervalDays * 0.15));
    scheduler.addPm({
      kind: "route",
      id: nextPmId(),
      name: `Route PM ${i + 1}`,
      locationId: `loc-${(i % 10) + 1}`,
      assetIds: routeAssets,
      scheduleMode: i < 35 ? "fixed" : "floating",
      time: { intervalDays, leadDays, startDate: Math.floor(rng() * 7) },
    });
  }

  const flaggedReadingsRecorded = {
    total: 0,
    backwards: 0,
    over_3x_average: 0,
    over_24h_per_day: 0,
  };
  let flaggedReadingsConfirmed = 0;
  let meterRolloversRecorded = 0;
  let assetPauses = 0;
  let assetResumes = 0;
  let assetRetirements = 0;

  interface WoPlan {
    actionDay: number;
    action: "complete" | "skip" | "cancel";
  }
  const woPlans = new Map<string, WoPlan>();
  const pendingFlaggedToConfirm: Array<{ assetId: string; readingId: string; confirmDay: number }> = [];

  for (let day = 1; day <= days; day += 1) {
    scheduler.tick(day);

    // 1. Resume assets whose pause ended today
    for (const [assetId, until] of pauseUntilDay.entries()) {
      if (day >= until) {
        pauseUntilDay.delete(assetId);
        const asset = scheduler.assets.get(assetId)!;
        if (asset.state === "out_of_service" || asset.state === "in_storage") {
          scheduler.setAssetState(assetId, "in_service", day);
          assetResumes += 1;
        }
      }
    }

    // 2. Random asset pauses, rare retirements, and occasional meter rollovers/replacements
    for (const asset of scheduler.assets.values()) {
      if (asset.state === "retired") continue;
      if (asset.state === "in_service") {
        const roll = rng();
        if (roll < 0.0012) {
          const duration = rng() < 0.35 ? 2 + Math.floor(rng() * 4) : 15 + Math.floor(rng() * 45);
          const pauseState = rng() < 0.7 ? "out_of_service" : "in_storage";
          scheduler.setAssetState(asset.id, pauseState, day);
          pauseUntilDay.set(asset.id, day + duration);
          assetPauses += 1;
        } else if (day > 120 && roll < 0.00126 && assetRetirements < 10) {
          scheduler.setAssetState(asset.id, "retired", day);
          pauseUntilDay.delete(asset.id);
          assetRetirements += 1;
        } else if (day > 60 && asset.lastConfirmedReading > 400 && roll > 0.9997) {
          // Meter rollover or replacement (Rule 10 Proof fix)
          const oldFinal = asset.lastConfirmedReading + Math.floor(rng() * 15);
          const newStart = rng() < 0.7 ? 0 : Math.floor(rng() * 50);
          scheduler.recordMeterRolloverOrReplacement(asset.id, day, oldFinal, newStart);
          meterRolloversRecorded += 1;
        }
      }
    }

    // 3. Meter readings on in-service assets (every 3 days)
    for (const asset of scheduler.assets.values()) {
      if (asset.state !== "in_service") continue;
      if ((day + Number(asset.id.slice(-3))) % 3 !== 0) continue;

      const rate = dailyRate.get(asset.id) ?? 10;
      const elapsed = Math.max(1, day - asset.lastConfirmedReadingDay);
      const roll = rng();
      let r;
      if (roll < 0.006) {
        // Backwards flagged reading
        const badVal = Math.max(0, asset.lastConfirmedReading - (10 + Math.floor(rng() * 40)));
        r = scheduler.recordMeterReading(asset.id, day, badVal);
      } else if (roll < 0.011 && asset.meterKind === "hours") {
        // > 24h/day on an hour meter
        const impossibleVal = asset.lastConfirmedReading + elapsed * 30;
        r = scheduler.recordMeterReading(asset.id, day, impossibleVal);
      } else if (roll < 0.016) {
        // > 3x 30-day average (stay under 24h/day on hour meters when possible)
        const spikeVal =
          asset.meterKind === "hours"
            ? asset.lastConfirmedReading + Math.min(elapsed * 23, Math.ceil(rate * elapsed * 4))
            : asset.lastConfirmedReading + Math.ceil(rate * elapsed * 4.5);
        r = scheduler.recordMeterReading(asset.id, day, spikeVal);
      } else {
        const normalDelta = Math.min(
          asset.meterKind === "hours" ? elapsed * 20 : Number.POSITIVE_INFINITY,
          rate * 3 + Math.floor(rng() * 3)
        );
        r = scheduler.recordMeterReading(asset.id, day, asset.lastConfirmedReading + normalDelta);
      }

      if (r.flagged && r.flagReason) {
        flaggedReadingsRecorded.total += 1;
        flaggedReadingsRecorded[r.flagReason] += 1;
        if (r.flagReason !== "backwards" && rng() < 0.35) {
          pendingFlaggedToConfirm.push({
            assetId: asset.id,
            readingId: r.id,
            confirmDay: day + 3 + Math.floor(rng() * 6),
          });
        }
      }
    }

    // 4. Confirm scheduled flagged readings
    for (let i = pendingFlaggedToConfirm.length - 1; i >= 0; i -= 1) {
      const item = pendingFlaggedToConfirm[i]!;
      if (day >= item.confirmDay) {
        pendingFlaggedToConfirm.splice(i, 1);
        const asset = scheduler.assets.get(item.assetId)!;
        if (asset.state !== "retired") {
          scheduler.confirmFlaggedReading(item.assetId, item.readingId, day);
          flaggedReadingsConfirmed += 1;
        }
      }
    }

    // 5. Assign plans to open WOs and execute due plans
    for (const wo of scheduler.workOrders.values()) {
      if (wo.status !== "open") continue;
      const pm = scheduler.pms.get(wo.pmId)!;

      if (wo.flaggedAssetPaused && rng() < 0.15) {
        scheduler.skipCycle(pm.id, day, "Asset out of service", { pausedAssetSkip: true });
        woPlans.delete(wo.id);
        continue;
      }

      if (!woPlans.has(wo.id)) {
        const roll = rng();
        const dueBase = wo.dueDate ?? day + 7;
        const interval = pm.time?.intervalDays ?? 30;
        let action: WoPlan["action"] = "complete";
        let actionDay = dueBase;

        if (roll < 0.05) {
          action = "skip";
          actionDay = Math.max(day, dueBase - 1);
        } else if (roll < 0.09) {
          action = "cancel";
          actionDay = Math.max(day, dueBase);
        } else if (roll < 0.22) {
          const window = Math.ceil((pm.time?.toleranceShare ?? 0.1) * interval);
          actionDay = Math.max(day, dueBase - window - 2);
        } else if (roll < 0.72) {
          actionDay = Math.max(day, dueBase);
        } else if (roll < 0.90) {
          const window = Math.ceil((pm.time?.toleranceShare ?? 0.1) * interval);
          actionDay = Math.max(day, dueBase + window + 3);
        } else {
          actionDay = Math.max(day, dueBase + interval + 5 + Math.floor(rng() * interval));
        }

        woPlans.set(wo.id, { actionDay, action });
      }

      const plan = woPlans.get(wo.id)!;
      if (day >= plan.actionDay) {
        woPlans.delete(wo.id);
        if (plan.action === "skip") {
          scheduler.skipCycle(pm.id, day, "Deferred by planner");
        } else if (plan.action === "cancel") {
          scheduler.cancelWorkOrder(wo.id, day, "Cancelled by supervisor");
        } else {
          if (pm.kind === "route") {
            const decisions: CheckpointDecision[] = [];
            for (const cp of wo.checkpoints) {
              const a = scheduler.assets.get(cp.assetId)!;
              if (a.state === "retired" || a.state === "out_of_service" || a.state === "in_storage") {
                continue;
              }
              if (rng() < 0.08) {
                decisions.push({ assetId: cp.assetId, status: "skipped", reason: "Access blocked" });
              } else {
                decisions.push({ assetId: cp.assetId, status: "done" });
              }
            }
            scheduler.completeWorkOrder(wo.id, day, decisions);
          } else {
            scheduler.completeWorkOrder(wo.id, day);
          }
        }
      }
    }

    // 6. Close completed WOs 4 days later (verifying Complete != open)
    for (const wo of scheduler.workOrders.values()) {
      if (wo.status === "complete" && wo.completedDay !== null && day >= wo.completedDay + 4) {
        scheduler.closeWorkOrder(wo.id, day);
      }
    }
  }

  const outcomes = {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
  };
  let routeCheckpointsScored = 0;

  for (const c of scheduler.dueCycles) {
    outcomes[c.outcome] += 1;
    routeCheckpointsScored += c.checkpointOutcomes.length;
  }

  const compliance = scheduler.getCompliance();
  const invariants = scheduler.checkInvariants();

  return {
    seed,
    days,
    pmCount: scheduler.pms.size,
    assetCount: scheduler.assets.size,
    workOrdersCreated: scheduler.workOrders.size,
    dueCyclesTotal: scheduler.dueCycles.length,
    outcomes,
    routeCheckpointsScored,
    complianceRate: compliance.rate,
    flaggedReadingsRecorded,
    flaggedReadingsConfirmed,
    meterRolloversRecorded,
    assetPauses,
    assetResumes,
    assetRetirements,
    invariants,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runTwoYearSimulation();
  console.log(JSON.stringify(result, null, 2));
  if (!result.invariants.ok) {
    process.exitCode = 1;
  }
}
