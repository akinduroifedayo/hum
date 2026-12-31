/**
 * Measures DeepSeek on Hum's import suggestions, or rehearses it with a
 * script in the model's place. `import-fixtures/AI-DEEPSEEK.md` is its guide.
 *
 *   node apps/server/test/import-deepseek-bench.ts [preflight|offline|control|live]
 *
 * The JSON goes to stdout and a few plain lines to stderr. It exits with 0
 * for a complete run, 1 for a failed or incomplete one or one that needs
 * human review, 2 for a refusal, 3 when a control's guard didn't fire and 4
 * when the bench itself broke.
 */
import { pathToFileURL } from "node:url";
import {
  type Aim,
  runBench,
  runOneControl,
  type TryControl,
} from "./import-deepseek/bench.ts";
import { KEY_VARIABLE, readCommand } from "./import-deepseek/command.ts";
import { openLedger, usdOf } from "./import-deepseek/ledger.ts";
import { everyPacket, type Packet } from "./import-deepseek/packets.ts";
import { DOCUMENTED_VERSION, MODEL } from "./import-deepseek/provider.ts";
import { redactorOf } from "./import-deepseek/redact.ts";
import {
  assertSanitized,
  preflightOf,
  type Report,
} from "./import-deepseek/report.ts";
import { targetsOf } from "./import-deepseek/targets.ts";

export interface World {
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  now: Date;
  /** Whether this process is root, which PostgreSQL refuses to be. */
  root: boolean;
  out: (text: string) => void;
  err: (text: string) => void;
}

const percent = (share: number | null) =>
  share === null ? "none" : `${(share * 100).toFixed(1)}%`;

function summaryOf(report: Report): string[] {
  const { mode, complete, requests, jobs, controls, human_review } = report;
  const { required, items, where, note } = human_review;
  return [
    `${mode}: ${complete ? "complete" : "NOT complete"}${required ? `, NOT CLEAN: ${items} items need human review` : ""}. ${requests.sent} of ${requests.planned} requests sent. qualified: false.`,
    report.why_not_qualified,
    ...jobs
      .filter(({ sample }) => sample.targets > 0)
      .map(({ job, group, sure, survived }) => {
        const first = survived.per_trial[0];
        return `  ${job} (${group}): ${first?.correct ?? 0} right and ${first?.wrong ?? 0} wrong in trial 1 after Hum's checks${sure ? `; sure ${sure.correct}/${sure.count}, ${percent(sure.precision)}, at least ${percent(sure.lower_bound_95_by_family)} by its ${sure.families} families` : ""}`;
      }),
    `  controls: ${controls.filter(({ fired }) => fired).length} of ${controls.length} fired`,
    ...where.map(
      ({ request, trial, kept_by_hum, dropped_by_hum }) =>
        `  REVIEW ${request} trial ${trial}: ${kept_by_hum + dropped_by_hum} with safety text, of which Hum would save and show ${kept_by_hum}`,
    ),
    `  ${items} items flagged for unsafe text. ${note}`,
    ...Object.entries(requests.failures).map(
      ([kind, count]) => `  FAILED ${kind}: ${count}`,
    ),
  ];
}

/** `only` and `tryControl` are for tests, which need a few of the requests or a dead guard. No option reaches them. */
export async function main(
  world: World,
  only?: readonly Packet[],
  tryControl?: TryControl,
): Promise<number> {
  const clean = redactorOf(world.env[KEY_VARIABLE]);
  const parsed = readCommand(world.argv, world.env, world);
  const say = (lines: readonly string[]) =>
    world.err(clean(`${lines.join("\n")}\n`));
  const print = (value: unknown) => {
    assertSanitized(value);
    world.out(clean(`${JSON.stringify(value, null, 2)}\n`));
  };
  if ("refused" in parsed) {
    say(["Refused. Nothing was sent.", ...parsed.refused.map((r) => `- ${r}`)]);
    return 2;
  }
  const { command } = parsed;
  const packets = only ?? (await everyPacket());
  if (command.mode === "control") {
    const result = await runOneControl(command.control, packets, tryControl);
    print(result);
    say([
      result.fired
        ? `The guard fired: ${result.failures.join(", ")}. A run like this fails.`
        : "THE GUARD DID NOT FIRE.",
    ]);
    return result.fired ? 1 : 3;
  }

  const { settings } = command;
  const targets = targetsOf(packets);
  const preflight = preflightOf(packets, targets, settings);
  const { plan } = preflight;
  if (command.mode === "preflight") {
    print(preflight);
    say([
      `${plan.requests} requests, ${plan.sent_bytes} bytes. Nothing was sent.`,
      `Estimate for all of them: $${plan.estimate_usd}. Hard reservation for the one that is out: $${plan.hard_reservation_usd}.`,
      `Recommended minimum --max-usd, the two together: $${plan.minimum_cap_usd}.`,
    ]);
    return 0;
  }
  if (
    command.mode === "live" &&
    command.preflight !== preflight.preflight_sha256
  ) {
    say([
      "Refused. Nothing was sent.",
      "- --preflight-sha256 isn't this run's. Something changed since, or the trials differ. Run preflight again and read it.",
    ]);
    return 2;
  }
  // A rehearsal has no cap of its own, so it takes exactly what the plan needs.
  const ledger = openLedger(
    command.mode === "live" ? command.cap : plan.minimum_cap_nano_usd,
    plan.minimum_cap_nano_usd,
  );
  if ("refused" in ledger) {
    say([
      "Refused. Nothing was sent.",
      `- --max-usd is below $${plan.minimum_cap_usd}: the plan's estimate of $${plan.estimate_usd}, and a hard reservation of $${plan.hard_reservation_usd} for the request that is out.`,
    ]);
    return 2;
  }
  const aim: Aim =
    command.mode === "live"
      ? {
          mode: "live",
          transport: { kind: "live", key: command.key },
          models: [MODEL, DOCUMENTED_VERSION],
          confirmed: command.confirmed,
          cap: command.cap,
        }
      : { mode: "offline" };
  try {
    const report = await runBench({
      aim,
      settings,
      packets,
      targets,
      preflight,
      ledger,
      tryControl,
    });
    print(report);
    say(summaryOf(report));
    return report.complete && !report.human_review.required ? 0 : 1;
  } finally {
    if (command.mode === "live")
      say([`Counted as spent: $${usdOf(ledger.totals().spent)}.`]);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const env = { ...process.env };
  // PostgreSQL and git start with this environment. They never need the key.
  delete process.env[KEY_VARIABLE];
  const clean = redactorOf(env[KEY_VARIABLE]);
  const crashed = (error: unknown) => {
    process.stderr.write(
      `${clean(error instanceof Error ? (error.stack ?? error.message) : "It stopped for an unknown reason.")}\n`,
    );
    process.exit(4);
  };
  process.on("uncaughtException", crashed);
  process.on("unhandledRejection", crashed);
  process.exitCode = await main({
    argv: process.argv.slice(2),
    env,
    now: new Date(),
    root: process.getuid?.() === 0,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
}
