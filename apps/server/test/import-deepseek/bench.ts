import { startImportAi } from "../import-ai-harness.ts";
import {
  dispatchProbes,
  importSafetyByHand,
  scoreProbes,
} from "../import-ai-replay.ts";
import { createAdapter } from "./adapter.ts";
import { ceilingOf } from "./ceiling.ts";
import {
  type ControlName,
  type ControlResult,
  controlNames,
  runControl,
} from "./controls.ts";
import { families } from "./corpus/registry.ts";
import type { FailureKind } from "./failures.ts";
import type { Ledger } from "./ledger.ts";
import { importByHand, keepsSafetyText } from "./manual.ts";
import type { Packet } from "./packets.ts";
import { closedSet, planOf } from "./plan.ts";
import {
  assertSanitized,
  type Finished,
  type Mode,
  type Preflight,
  type Report,
  reportOf,
  type Settings,
} from "./report.ts";
import { everyRoute, runTrials } from "./run.ts";
import { answersOf, scoreHumRules, scoreModelJobs } from "./score.ts";
import { STAND_IN_MODEL, startStandIn } from "./stand-in.ts";
import type { Target } from "./targets.ts";
import type { Transport } from "./transport.ts";

/** Hum on a throwaway database, with somewhere to send that can change between two runs. */
async function withHum<T>(
  use: (on: {
    t: Awaited<ReturnType<typeof startImportAi>>;
    send: { fetch: typeof fetch };
    standIn: Awaited<ReturnType<typeof startStandIn>>;
  }) => Promise<T>,
): Promise<T> {
  const standIn = await startStandIn();
  try {
    const send = { fetch };
    const t = await startImportAi((url, init) => send.fetch(url, init));
    try {
      return await use({ t, send, standIn });
    } finally {
      await t.close();
    }
  } finally {
    standIn.close();
  }
}

/** Tries one guard. Only a test puts another in its place, to see what a dead guard does. */
export type TryControl = typeof runControl;

export const runOneControl = (
  name: ControlName,
  packets: readonly Packet[],
  tryControl: TryControl = runControl,
): Promise<ControlResult> =>
  withHum((on) => tryControl(name, { ...on, packets }));

/** Live differs from offline in its transport and the names it takes for an answer. Nothing else. */
export type Aim =
  | { mode: "offline" }
  | {
      mode: "live";
      transport: Extract<Transport, { kind: "live" }>;
      models: readonly string[];
      confirmed: NonNullable<Finished["confirmed"]>;
      cap: number;
    };

/**
 * The whole run: Hum's own safety checks, every control, then the scored
 * requests. Those come last, so nothing is spent while a guard doesn't work.
 */
export function runBench({
  aim,
  settings,
  packets,
  targets,
  preflight,
  ledger,
  tryControl = runControl,
}: {
  aim: Aim;
  settings: Settings;
  packets: readonly Packet[];
  targets: readonly Target[];
  preflight: Preflight;
  ledger: Ledger;
  tryControl?: TryControl | undefined;
}): Promise<Report> {
  return withHum(async ({ t, send, standIn }) => {
    // Both talk to the test harness's own loopback provider, never to the aim.
    send.fetch = fetch;
    const local_safety = {
      part_text_unchanged: await importSafetyByHand(t),
      pm_text_unchanged: keepsSafetyText(await importByHand(t)),
    };
    const probes = scoreProbes(await dispatchProbes(t));
    const probes_failed = new Set([
      ...probes.not_kept_back,
      ...probes.proposal_shown,
      ...probes.changed_by_import,
    ]).size;
    const controls: ControlResult[] = [];
    for (const name of controlNames)
      controls.push(await tryControl(name, { t, send, standIn, packets }));
    const before: FailureKind[] = [
      ...(local_safety.part_text_unchanged &&
      local_safety.pm_text_unchanged &&
      probes.probes > 0 &&
      probes_failed + probes.text_sent === 0
        ? []
        : (["local_safety_check"] as const)),
      ...(controls.every(({ fired }) => fired)
        ? []
        : (["control_did_not_fire"] as const)),
    ];

    const adapter = createAdapter({
      transport:
        aim.mode === "live"
          ? aim.transport
          : { kind: "offline", port: standIn.port },
      ledger,
      plan: planOf(packets),
      models: aim.mode === "live" ? aim.models : [STAND_IN_MODEL],
      closedSet,
    });
    const routes = await everyRoute(t, packets);
    const ceiling = await ceilingOf(send, routes, targets);
    send.fetch = adapter.fetch;
    const { shown, failures: around } =
      before.length > 0
        ? { shown: [], failures: [] }
        : await runTrials({ routes, adapter, ...settings });
    const answered = answersOf(
      targets,
      adapter.dispatches,
      shown,
      settings.trials,
    );
    const { rows } = await t.h.pool.query("SHOW server_version");
    const report = reportOf({
      mode: aim.mode satisfies Mode,
      settings,
      packets,
      preflight,
      confirmed: aim.mode === "live" ? aim.confirmed : null,
      cap_nano_usd: aim.mode === "live" ? aim.cap : null,
      dispatches: adapter.dispatches,
      spent: ledger.totals().spent,
      failures: [...new Set([...before, ...adapter.failures(), ...around])],
      controls,
      local_safety: { ...local_safety, probes: probes.probes, probes_failed },
      shown: shown.length,
      refused_by_hum: shown.filter(({ refused }) => refused).length,
      unsupported: shown.filter(({ unsupported }) => unsupported).length,
      ceiling,
      jobs: scoreModelJobs(answered, settings.trials),
      hum_rules: scoreHumRules(families, answered, shown),
      postgres: String(rows[0]?.server_version).split(" ")[0] ?? "",
    });
    assertSanitized(report);
    return report;
  });
}
