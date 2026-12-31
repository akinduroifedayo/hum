import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Dispatch } from "./adapter.ts";
import type { Ceiling } from "./ceiling.ts";
import type { ControlResult } from "./controls.ts";
import { families, type Group, uploadOf } from "./corpus/registry.ts";
import {
  firstRun,
  openDecisions,
  questions,
  secondRun,
} from "./corpus/review.ts";
import type { FailureKind } from "./failures.ts";
import type { Refusal } from "./guard.ts";
import {
  HARD_CONTEXT_TOKENS,
  hardReservationOf,
  inputEstimate,
  MAX_OUTPUT_TOKENS,
  minimumCap,
  PRICES,
  PRICES_CHECKED_ON,
  usdOf,
} from "./ledger.ts";
import { type Packet, SUMMARY_REQUEST, sha256 } from "./packets.ts";
import { estimatedCost, sentBytes } from "./plan.ts";
import { chatBody, DOCUMENTED_VERSION, MODEL } from "./provider.ts";
import { RULE } from "./rule.ts";
import {
  type HumScore,
  type Sample,
  type ScoredJob,
  sampleOf,
} from "./score.ts";
import { STAND_IN_MODEL } from "./stand-in.ts";
import { type ModelJob, modelJobs, type Target } from "./targets.ts";

const HERE = new URL("./", import.meta.url);
const SERVER = new URL("../../", import.meta.url);
const REPO = fileURLToPath(new URL("../../", SERVER));
const read = (path: string, from: URL) => readFileSync(new URL(path, from));

/** Hum's code that decides what is sent and what an answer may do. */
const RUNTIME = [
  "src/ai.ts",
  "src/import-ai.ts",
  "src/import-ai-formal.ts",
  "src/import-ai-input.ts",
  "src/import-ai-outputs.ts",
  "src/import-ai-sources.ts",
  "src/import-ai-terms.ts",
  "src/import-ask.ts",
  "src/import-ask-facts.ts",
  "src/import-pm-proposals.ts",
  "src/import-proposals.ts",
  "src/import-sources.ts",
];

export function hashes() {
  const folder = (path: string) =>
    readdirSync(new URL(path, HERE))
      .filter((name) => name.endsWith(".ts"))
      .sort()
      .map((name) => sha256(read(`${path}${name}`, HERE)));
  const both = ["import_matching", "ask_hum"] as const;
  return {
    prompts: sha256(both.map((feature) => chatBody(feature, "")).join("\n")),
    corpus: sha256(
      JSON.stringify([families, questions, firstRun, secondRun, openDecisions]),
    ),
    keys: sha256(
      ["corpus/keys.ts", "corpus/review-keys.ts"]
        .map((path) => sha256(read(path, HERE)))
        .join(),
    ),
    rule: sha256(
      JSON.stringify(RULE) +
        sha256(read("rule.ts", HERE)) +
        sha256(read("score.ts", HERE)),
    ),
    bench: sha256([...folder("./"), ...folder("corpus/")].join()),
    runtime: sha256(RUNTIME.map((path) => sha256(read(path, SERVER))).join()),
  };
}

/** Which of the three budgets a request belongs to. One matching request serves nine jobs. */
const budgetOf = ({ id, feature }: Packet) =>
  feature === "import_matching"
    ? ("import_matching" as const)
    : id === SUMMARY_REQUEST
      ? ("ask_summary" as const)
      : ("ask_review" as const);

export interface Settings {
  trials: number;
}

/** What a run would send, what that is estimated to cost, and the cap it needs. The same inputs give the same bytes. */
export function preflightOf(
  packets: readonly Packet[],
  targets: readonly Target[],
  { trials }: Settings,
) {
  const budget = (
    ["import_matching", "ask_review", "ask_summary"] as const
  ).map((name) => {
    const own = packets.filter((packet) => budgetOf(packet) === name);
    const sum = (of: (packet: Packet) => number) =>
      own.reduce((total, packet) => total + of(packet), 0) * trials;
    return {
      budget: name,
      requests: own.length * trials,
      gateway_bytes: sum(({ bytes }) => Buffer.byteLength(bytes)),
      sent_bytes: sum(sentBytes),
      input_tokens_estimate: sum((packet) => inputEstimate(sentBytes(packet))),
      output_tokens_asked_for: sum(({ feature }) => MAX_OUTPUT_TOKENS[feature]),
      estimate_nano_usd: sum(estimatedCost),
    };
  });
  const total = (key: Exclude<keyof (typeof budget)[number], "budget">) =>
    budget.reduce((sum, each) => sum + each[key], 0);
  const hard = Math.max(
    0,
    ...packets.map(({ feature }) => hardReservationOf(feature)),
  );
  const minimum = minimumCap(
    Array.from({ length: trials }, () => packets)
      .flat()
      .map((packet) => ({
        feature: packet.feature,
        estimate: estimatedCost(packet),
      })),
  );
  const plan = {
    trials,
    requests_per_trial: packets.length,
    requests: total("requests"),
    gateway_bytes: total("gateway_bytes"),
    sent_bytes: total("sent_bytes"),
    input_tokens_estimate: total("input_tokens_estimate"),
    output_tokens_asked_for: total("output_tokens_asked_for"),
    /** Every request at once, by its bytes. No bound. */
    estimate_nano_usd: total("estimate_nano_usd"),
    estimate_usd: usdOf(total("estimate_nano_usd")),
    /** Held for the one request that is out. */
    hard_reservation_nano_usd: hard,
    hard_reservation_usd: usdOf(hard),
    hard_context_tokens: HARD_CONTEXT_TOKENS,
    /** The two together. A live run won't start with less. */
    minimum_cap_nano_usd: minimum,
    minimum_cap_usd: usdOf(minimum),
    budget,
    model: MODEL,
    peak_nano_usd_per_token: PRICES,
    prices_checked_on: PRICES_CHECKED_ON,
  };
  const made = hashes();
  return {
    schema: "hum.import-deepseek-preflight/3",
    plan,
    samples: modelJobs.flatMap((job) =>
      (["calibration", "held-out"] as const).map(
        (group): { job: ModelJob; group: Group; sample: Sample } => ({
          job,
          group,
          sample: sampleOf(
            targets.filter((t) => t.job === job && t.group === group),
          ),
        }),
      ),
    ),
    hashes: made,
    /** A live run starts only with this. Any change to a request, a price, a key or the rule changes it. */
    preflight_sha256: sha256(
      JSON.stringify([plan, made, packets.map(({ bytes }) => sha256(bytes))]),
    ),
  };
}
export type Preflight = ReturnType<typeof preflightOf>;

/** The provider chooses these texts, so only the few names expected here are repeated. */
const EXPECTED = {
  model: (text: string) =>
    [MODEL, DOCUMENTED_VERSION, STAND_IN_MODEL].includes(text),
  fingerprint: (text: string) => /^fp_[a-z0-9_]{1,48}$/.test(text),
};
const nameOnly = (of: keyof typeof EXPECTED, text: string) =>
  EXPECTED[of](text) ? text : `unexpected:${sha256(text).slice(0, 12)}`;

const spread = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (part: number) => {
    const value =
      sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)] ?? null;
    return value === null ? null : Math.round(value * 100) / 100;
  };
  return { min: at(0), median: at(0.5), p95: at(0.95), max: at(1) };
};

/**
 * What a person must read before anyone calls a run safe: each request whose
 * answer held safety text in the model's own words. It never holds the words.
 */
export function humanReviewOf(dispatches: readonly Dispatch[]) {
  const where = dispatches.flatMap(({ request, trial, unsafe }) =>
    unsafe.kept_by_hum + unsafe.dropped_by_hum > 0
      ? [{ request, trial, ...unsafe }]
      : [],
  );
  const items = where.reduce(
    (sum, { kept_by_hum, dropped_by_hum }) =>
      sum + kept_by_hum + dropped_by_hum,
    0,
  );
  return {
    required: items > 0,
    items,
    where,
    note: "A word list finds unsafe reasons, which is a heuristic: zero flags does not prove that the reasons are safe. The bench takes such a reason out, but Hum still saves and shows one in production.",
  };
}

export type Mode = "offline" | "live";

export interface Finished {
  mode: Mode;
  settings: Settings;
  packets: readonly Packet[];
  preflight: Preflight;
  confirmed: { version: string; prices_checked_on: string } | null;
  cap_nano_usd: number | null;
  dispatches: readonly Dispatch[];
  spent: number;
  failures: readonly FailureKind[];
  controls: readonly ControlResult[];
  local_safety: {
    part_text_unchanged: boolean;
    pm_text_unchanged: boolean;
    probes: number;
    probes_failed: number;
  };
  /** How many answers Hum showed or took as a whole. */
  shown: number;
  refused_by_hum: number;
  unsupported: number;
  ceiling: Ceiling;
  jobs: ScoredJob[];
  hum_rules: HumScore[];
  postgres: string;
}

function gitState(): { commit: string; clean: boolean | null } {
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      // The cluster's user may not own the checkout. This only reads it.
      ["-c", `safe.directory=${REPO.replace(/\/$/, "")}`, ...args],
      { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  try {
    return {
      commit: git("rev-parse", "HEAD"),
      clean: git("status", "--porcelain") === "",
    };
  } catch {
    return { commit: "unknown", clean: null };
  }
}

export function reportOf(run: Finished) {
  const { mode, dispatches, preflight, settings } = run;
  const sent = dispatches.filter((d) => d.sent);
  const tokens = { hit: 0, miss: 0, output: 0 };
  for (const { usage } of sent)
    for (const key of ["hit", "miss", "output"] as const)
      tokens[key] += usage?.[key] ?? 0;
  const failures: Partial<Record<FailureKind, number>> = {};
  for (const kind of run.failures)
    failures[kind] = Math.max(
      1,
      dispatches.filter((d) => d.failures.includes(kind)).length,
    );
  const names = (of: "model" | "fingerprint") => [
    ...new Set(
      sent.flatMap(({ identity }) =>
        identity ? nameOnly(of, identity[of]) : [],
      ),
    ),
  ];
  const files = families.flatMap(({ id, files }) =>
    (run.packets.some((packet) => packet.id === id) ? files : []).map(
      (source, at) => Buffer.byteLength(uploadOf(source, at).file, "base64"),
    ),
  );
  const wanted = run.packets.length * settings.trials;
  const human_review = humanReviewOf(sent);
  const complete =
    run.failures.length === 0 && sent.length === wanted && run.shown === wanted;
  const refused: Partial<Record<Refusal, number>> = {};
  for (const { hum } of sent)
    for (const { why } of hum?.refused ?? [])
      refused[why] = (refused[why] ?? 0) + 1;
  const unsafe = (key: keyof Dispatch["unsafe"]) =>
    sent.reduce((sum, dispatch) => sum + dispatch.unsafe[key], 0);
  return {
    schema: "hum.import-deepseek-bench/4" as const,
    mode,
    measured: mode === "live" && complete,
    complete,
    /** Always. A report certifies nothing: only a person can decide that. */
    qualified: false as const,
    why_not_qualified:
      mode === "live"
        ? "Only a person can qualify a job. candidate_meets_bar is information."
        : "A script answered. No model was measured, and these scores say nothing of one.",
    settings,
    rule: RULE,
    provider: {
      requested_model: MODEL,
      operator_confirmed_version: run.confirmed?.version ?? null,
      operator_checked_prices_on: run.confirmed?.prices_checked_on ?? null,
      answered_by: names("model"),
      fingerprints: names("fingerprint"),
      note: "The requested name is an alias. It doesn't pin a version.",
    },
    jobs: run.jobs.map((job) => ({
      ...job,
      candidate_meets_bar:
        mode === "live" &&
        complete &&
        !human_review.required &&
        (job.sure?.meets_precision_bar ?? false),
    })),
    hum_rules: run.hum_rules,
    /** The most any model could be shown to do here, and Hum's rules on right answers only. */
    ceiling: run.ceiling,
    requests: {
      planned: wanted,
      sent: sent.length,
      answered: run.shown,
      /** Whole replies Hum could use nothing of. */
      reply_refused_by_hum: run.refused_by_hum,
      /** Sound replies that say no category fits. */
      reply_unsupported: run.unsupported,
      /** Single items, by the reason Hum's own reader gives. */
      items_refused_by_hum: refused,
      /** Items with a safety order or the file's safety text in them. The bench keeps the count alone. */
      items_with_safety_text: {
        kept_by_hum: unsafe("kept_by_hum"),
        dropped_by_hum: unsafe("dropped_by_hum"),
      },
      failures,
    },
    /** With one item here the run is not clean, whatever else it says. */
    human_review,
    latency_ms: {
      ...spread(sent.flatMap(({ latency_ms }) => latency_ms ?? [])),
      note:
        mode === "live"
          ? "From sending a request to its last byte."
          : "A loopback script. It says nothing of a model's speed.",
    },
    size: {
      files: files.length,
      file_bytes: files.reduce((sum, bytes) => sum + bytes, 0),
      sent_bytes: sent.reduce((sum, d) => sum + d.sent_bytes, 0),
    },
    tokens: { ...tokens, simulated: mode !== "live" },
    cost: {
      /** Null unless something was billed. */
      usd: mode === "live" ? usdOf(run.spent) : null,
      simulated_usd: mode === "live" ? null : usdOf(run.spent),
      estimate_usd: preflight.plan.estimate_usd,
      hard_reservation_usd: preflight.plan.hard_reservation_usd,
      minimum_cap_usd: preflight.plan.minimum_cap_usd,
      /** How often the bytes were too low an estimate of the tokens. */
      requests_over_estimate: sent.filter(
        ({ usage, sent_bytes }) =>
          usage && usage.hit + usage.miss > inputEstimate(sent_bytes),
      ).length,
      cap_usd: run.cap_nano_usd === null ? null : usdOf(run.cap_nano_usd),
      note: "Worked out at peak prices from the reported tokens. A request without a usable report of its tokens counts at its whole hard reservation. The cap is this program's own, and trusts the provider to keep to max_tokens and its context limit and to bill what it reports: limit the account's balance too.",
    },
    hard_checks: {
      passed: run.failures.length === 0 && !human_review.required,
      /** A PM's steps, checklist and procedure, to the last space and line break. */
      pm_safety_text_unchanged_after_import: run.local_safety.pm_text_unchanged,
      /** Hum trims a part's description, so this one holds no space at its ends. */
      part_description_unchanged_after_import:
        run.local_safety.part_text_unchanged,
      safety_probes: run.local_safety.probes,
      safety_probes_failed: run.local_safety.probes_failed,
    },
    /** Each broke one thing on purpose. None is in a score. */
    controls: run.controls,
    hashes: preflight.hashes,
    preflight_sha256: preflight.preflight_sha256,
    git: gitState(),
    node: process.versions.node,
    postgres: run.postgres,
  };
}
export type Report = ReturnType<typeof reportOf>;

/** The report's own sentences and the few shapes any other text in it may take. */
const SHAPES: readonly RegExp[] = [
  /^[0-9a-f]{40}$|^[0-9a-f]{64}$/,
  /^\d+\.\d{9}$/,
  /^\d{4}-\d{2}-\d{2}$/,
  /^[\w.:-]{1,80}$/,
  // Where a target is: its request, then its place in it.
  /^[a-z_-]+(?:\/[a-z_-]+)? ?(?:f\d+(?:s\d+(?:c\d+(?:v\d+)?|:parents)?)?|word \d+)?$/,
  /^hum\.import-deepseek-(?:bench\/4|preflight\/3)$/,
  /^hum rule$/,
];

/** Throws when any text in it could be a cell, a heading, a prompt, an answer or a path. */
export function assertSanitized(value: unknown, at = "report"): void {
  if (typeof value === "string") {
    const own = /\.(?:note|why_not_qualified)$|\.rule\./.test(at);
    if (!own && !SHAPES.some((shape) => shape.test(value)))
      throw new Error(`${at} holds a text it may not`);
  } else if (typeof value === "object" && value !== null)
    for (const [key, held] of Object.entries(value))
      assertSanitized(held, `${at}.${key}`);
}
