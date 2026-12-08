#!/usr/bin/env node
// Model-checks Hum's offline sync (model/HumSync.tla), a work order's files
// with the Missing mark (model/HumMedia.tla) and a PM's schedule (model/HumPm.tla) with TLC.
//
//   node .agents/skills/verify-sync-model/scripts/check.mjs            the rules, every slice
//   node .agents/skills/verify-sync-model/scripts/check.mjs --mutants  each broken variant must break its rule
//   node .agents/skills/verify-sync-model/scripts/check.mjs --witnesses  the model reaches each case the rules guard
//   node .agents/skills/verify-sync-model/scripts/check.mjs --instance full   the slow, whole-system run
//   node .agents/skills/verify-sync-model/scripts/check.mjs --touches REV  covered files changed since REV
//   --out DIR keeps TLC's output there (default: a new folder under the system temp dir)
//
// Needs Java 11 or later on PATH (or JAVA). Downloads the pinned TLC once into
// <repo>/.hum/tools and checks its SHA-256.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TLC_VERSION = "1.7.4";
const TLC_SHA256 =
  "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88";
const TLC_URL = `https://github.com/tlaplus/tlaplus/releases/download/v${TLC_VERSION}/tla2tools.jar`;

// Each slice, its spec and bounds. Every rule of a spec is checked in each of its slices.
const INSTANCES = {
  phones: { spec: "HumSync", maxPushes: 3, maxGen: 0 },
  access: { spec: "HumSync", maxPushes: 3, maxGen: 1 },
  clash: { spec: "HumSync", maxPushes: 2, maxGen: 1 },
  // A contractor guest whose access ends, is restored and ends again (#177).
  guest: { spec: "HumSync", maxPushes: 2, maxGen: 2 },
  media: { spec: "HumMedia" },
  // One PM on a time trigger: asset or route, fixed or floating (#516).
  pm: { spec: "HumPm" },
  full: { spec: "HumSync", maxPushes: 3, maxGen: 1 },
};
const DEFAULT_INSTANCES = ["phones", "access", "clash", "guest", "media", "pm"];

// Each broken variant of the code, the slice that shows it, and the rule it must break.
const MUTANTS = {
  no_dedupe_or_key: { instance: "phones", breaks: ["AppliedOnce"] },
  no_access_check: { instance: "access", breaks: ["EndedUploadsNothing"] },
  ignore_stamp: { instance: "access", breaks: ["QueuedBeforeEndIsReviewed"] },
  no_clash_lock: {
    instance: "clash",
    breaks: ["OneChoiceSettles", "SettledChoiceStays"],
  },
  late_dropped: { instance: "access", breaks: ["LateEntryKept"] },
  late_applied: {
    instance: "access",
    breaks: ["AppliedThroughReceiptOrReview", "LateEntryKept"],
  },
  accept_as_reviewer: { instance: "access", breaks: ["AppliedUnderAuthor"] },
  viewer_hides_refusal: { instance: "access", breaks: ["RefusalDiscardable"] },
  discard_applies_edit: {
    instance: "access",
    breaks: ["DiscardWritesNothing", "AppliedThroughReceiptOrReview"],
  },
  forget_unanswered: { instance: "phones", breaks: ["PhoneKeepsUntilStored"] },
  uploading_before_answer: {
    instance: "phones",
    breaks: ["StatusOnlyForward"],
  },
  close_while_uploading: {
    instance: "media",
    breaks: ["NoCloseWhileUploading"],
  },
  any_role_marks: { instance: "media", breaks: ["OnlyLeadsMark"] },
  mark_deletes: { instance: "media", breaks: ["FileKept"] },
  mark_unaudited: { instance: "media", breaks: ["MarkAudited"] },
  keep_mark: {
    instance: "media",
    breaks: ["ArrivalClearsMark", "MarkAudited"],
  },
  refuse_late_file: { instance: "media", breaks: ["LateFileAttaches"] },
  reopen_on_arrival: { instance: "media", breaks: ["ArrivalKeepsStatus"] },
  auto_close_while_uploading: {
    instance: "media",
    breaks: ["NoCloseWhileUploading"],
  },
  intake_any_session: {
    instance: "guest",
    breaks: ["EndedKeepsOnlyQueuedWork"],
  },
  intake_applies: {
    instance: "guest",
    breaks: ["AppliedThroughReceiptOrReview", "LateEntryKept"],
  },
  guest_no_access_check: {
    instance: "guest",
    mutant: "no_access_check",
    breaks: ["EndedUploadsNothing"],
  },
  media_no_access_check: {
    instance: "media",
    mutant: "no_access_check",
    breaks: ["EndedUploadsNoPart"],
  },
  // PM schedule (#516): each mutant is a change to packages/session/src/pm-schedule.ts.
  pm_no_catch_up: {
    instance: "pm",
    mutant: "no_catch_up",
    breaks: ["FixedGridOnce"],
  },
  pm_complete_one_step: {
    instance: "pm",
    mutant: "complete_one_step",
    breaks: ["FixedGridOnce", "NeverBehind", "DueEndsOneCycle"],
  },
  pm_off_no_advance: {
    instance: "pm",
    mutant: "off_no_advance",
    breaks: ["NeverBehind", "FixedGridOnce", "DueEndsOneCycle"],
  },
  pm_switched_off_beats_paused: {
    instance: "pm",
    mutant: "switched_off_beats_paused",
    breaks: ["PausedWinsOverSwitchedOff"],
  },
  pm_old_route_outcomes: {
    instance: "pm",
    mutant: "old_route_outcomes",
    breaks: ["PausedWinsOverSwitchedOff"],
  },
  pm_second_wo: {
    instance: "pm",
    mutant: "second_wo",
    breaks: ["OneOpenWorkOrder"],
  },
  pm_paused_overdue: {
    instance: "pm",
    mutant: "paused_overdue",
    breaks: [
      "PausedWinsOverOverdue",
      "OffNeverOverdue",
      "OffLeftOutOfCompliance",
    ],
  },
  pm_off_overdue: {
    instance: "pm",
    mutant: "off_overdue",
    breaks: ["OffNeverOverdue", "OffLeftOutOfCompliance"],
  },
  pm_floating_catch_up: {
    instance: "pm",
    mutant: "floating_catch_up",
    breaks: ["FloatingQuietWhileOpen"],
  },
  pm_compliance_counts_paused: {
    instance: "pm",
    mutant: "compliance_counts_paused",
    breaks: ["OffLeftOutOfCompliance"],
  },
  pm_off_makes_wo: {
    instance: "pm",
    mutant: "off_makes_wo",
    breaks: ["OffMakesNoWorkOrder"],
  },
  pm_skip_not_in_service_counts: {
    instance: "pm",
    mutant: "skip_not_in_service_counts",
    breaks: ["OffLeftOutOfCompliance"],
  },
  pm_retire_keeps_wo: {
    instance: "pm",
    mutant: "retire_keeps_wo",
    breaks: ["EndedHasNoWorkOrder"],
  },
  pm_skip_keeps_wo: {
    instance: "pm",
    mutant: "skip_keeps_wo",
    breaks: ["OneOutcomePerCycle"],
  },
  pm_catch_up_reuses_cycle: {
    instance: "pm",
    mutant: "catch_up_reuses_cycle",
    breaks: ["OneOutcomePerCycle", "WorkOrderCycleScoredWithIt"],
  },
  pm_no_roll_forward: {
    instance: "pm",
    mutant: "no_roll_forward",
    breaks: ["NeverBehind"],
  },
  pm_skip_floating_from_day: {
    instance: "pm",
    mutant: "skip_floating_from_day",
    breaks: ["DueEndsOneCycle"],
  },
  pm_resume_undoes_skip: {
    instance: "pm",
    mutant: "resume_undoes_skip",
    breaks: ["DueEndsOneCycle"],
  },
};

// Each witness says something interesting never happens; TLC must find it happening, so the
// rules are not passing on a model that never reaches the cases they guard.
const WITNESSES = {
  NeverSynced: "phones",
  NeverRetriedAfterAnswerLost: "phones",
  NeverQueuedAtEnd: "access",
  NeverLateEntryAccepted: "access",
  NeverEditRefused: "access",
  NeverDiscardedAsViewer: "access",
  NeverSettledFirst: "clash",
  NeverLateChoice: "clash",
  NeverKeptForReview: "guest",
  NeverKeptAfterSecondEnd: "guest",
  NeverClosedWhileMissing: "media",
  NeverClearedAfterClose: "media",
  NeverLostForGood: "media",
  NeverClosedAutomatically: "media",
  NeverOnTime: "pm",
  NeverEarly: "pm",
  NeverLate: "pm",
  NeverOverdue: "pm",
  NeverSkipped: "pm",
  NeverPaused: "pm",
  NeverSwitchedOff: "pm",
  NeverOverdueTwice: "pm",
  NeverRouteCancelledAsPaused: "pm",
  NeverAssetRetiredEnd: "pm",
  NeverRouteRetiredEnd: "pm",
  NeverResumedAfterPause: "pm",
  NeverDueOnStartDay: "pm",
  NeverResumedAfterPausedSkip: "pm",
};

// The code the model describes (SKILL.md's coverage table names the functions).
const COVERED = [
  "apps/server/src/sync.ts",
  "apps/server/src/people.ts",
  "apps/server/src/auth.ts",
  "packages/db/migrations/0053_late_work_order_entries.sql",
  "apps/server/src/conflicts.ts",
  "apps/mobile/src/inbox/model.ts",
  "packages/sync/src/protocol.ts",
  "packages/sync/src/device/store.ts",
  "packages/sync/src/device/engine.ts",
  "apps/mobile/src/sync/lane.ts",
  "apps/mobile/src/sync/person-store.ts",
  "apps/mobile/src/SignedIn.tsx",
  "apps/server/src/media.ts",
  "apps/server/src/work-orders.ts",
  "apps/server/src/close-out.ts",
  "apps/mobile/src/work-orders/media.ts",
  "packages/session/src/pm-schedule.ts",
];

const here = path.dirname(fileURLToPath(import.meta.url));
const modelDir = path.join(here, "..", "model");
const repo = spawnSync("git", ["rev-parse", "--show-toplevel"], {
  cwd: here,
  encoding: "utf8",
}).stdout.trim();

function arg(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}

async function tlcJar() {
  const dir = path.join(
    repo || path.join(here, "..", "..", "..", ".."),
    ".hum",
    "tools",
  );
  const jar = path.join(dir, `tla2tools-${TLC_VERSION}.jar`);
  if (!existsSync(jar)) {
    mkdirSync(dir, { recursive: true });
    const answer = await fetch(TLC_URL);
    if (!answer.ok) throw new Error(`TLC download failed: ${answer.status}`);
    writeFileSync(jar, Buffer.from(await answer.arrayBuffer()));
  }
  const sum = createHash("sha256").update(readFileSync(jar)).digest("hex");
  if (sum !== TLC_SHA256)
    throw new Error(`${jar} has SHA-256 ${sum}, expected ${TLC_SHA256}`);
  return jar;
}

function config(instance, mutant, witness) {
  const { spec, maxPushes, maxGen } = INSTANCES[instance];
  const base = readFileSync(path.join(modelDir, `${spec}.cfg`), "utf8");
  return (
    witness
      ? base.replace(
          /INVARIANTS[\s\S]*?(?=CHECK_DEADLOCK)/,
          `INVARIANTS\n  ${witness}\n`,
        )
      : base
  )
    .replace(/Instance = "\w+"/, `Instance = "${instance}"`)
    .replace(/MaxPushes = \d+/, `MaxPushes = ${maxPushes}`)
    .replace(/MaxGen = \d+/, `MaxGen = ${maxGen}`)
    .replace(/Mutant = "\w+"/, `Mutant = "${mutant}"`);
}

function run(jar, out, instance, mutant, witness) {
  const name = witness
    ? `${instance}-${witness}`
    : mutant === "none"
      ? instance
      : `${instance}-${mutant}`;
  const dir = path.join(out, name);
  const { spec } = INSTANCES[instance];
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `${spec}.tla`),
    readFileSync(path.join(modelDir, `${spec}.tla`)),
  );
  writeFileSync(
    path.join(dir, `${spec}.cfg`),
    config(instance, mutant, witness),
  );
  mkdirSync(path.join(dir, "tmp"), { recursive: true });
  const started = Date.now();
  const tlc = spawnSync(
    process.env.JAVA || "java",
    [
      "-XX:+UseParallelGC",
      // TLC unpacks its standard modules into the temp dir; a shared one breaks parallel runs.
      `-Djava.io.tmpdir=${path.join(dir, "tmp")}`,
      "-cp",
      jar,
      "tlc2.TLC",
      "-workers",
      "auto",
      "-metadir",
      path.join(dir, "states"),
      "-config",
      `${spec}.cfg`,
      `${spec}.tla`,
    ],
    { cwd: dir, encoding: "utf8", maxBuffer: 1 << 30 },
  );
  const output = `${tlc.stdout}${tlc.stderr}`;
  writeFileSync(path.join(dir, "tlc.out"), output);
  const broken =
    output.match(
      /(?:Invariant|Action property|Temporal property) (\w+) is violated/,
    )?.[1] ??
    (/Temporal properties were violated/.test(output)
      ? "a temporal property"
      : null);
  const states =
    output.match(
      /states generated, ([\d,]+) distinct states found, 0 states left/,
    )?.[1] ?? "?";
  const passed = /Model checking completed\. No error has been found\./.test(
    output,
  );
  return {
    name,
    passed,
    broken,
    states,
    seconds: Math.round((Date.now() - started) / 1000),
    log: path.join(dir, "tlc.out"),
    error:
      !passed && !broken
        ? output
            .split("\n")
            .filter((l) => /rror/.test(l))
            .slice(0, 5)
            .join("\n")
        : null,
  };
}

if (process.argv.includes("--touches")) {
  const rev = arg("--touches");
  if (!rev) throw new Error("--touches needs a revision, such as origin/main");
  const changed = spawnSync(
    "git",
    ["diff", "--name-only", rev, "--", ...COVERED],
    {
      cwd: repo,
      encoding: "utf8",
    },
  );
  if (changed.status !== 0) throw new Error(changed.stderr);
  const files = changed.stdout.split("\n").filter(Boolean);
  console.log(
    files.length
      ? `Covered code changed since ${rev}; rerun the model:\n${files.join("\n")}`
      : `No covered code changed since ${rev}.`,
  );
  process.exit(0);
}

const out = arg("--out")
  ? path.resolve(arg("--out"))
  : mkdtempSync(path.join(tmpdir(), "hum-sync-model-"));
mkdirSync(out, { recursive: true });
const jar = await tlcJar();
let failed = false;

if (process.argv.includes("--witnesses")) {
  for (const [witness, instance] of Object.entries(WITNESSES)) {
    const r = run(jar, out, instance, "none", witness);
    const reached = r.broken === witness;
    if (!reached) failed = true;
    console.log(
      `${reached ? "reached" : "UNREACHED"}  ${witness} (${instance}) [${r.seconds}s] ${r.log}`,
    );
  }
} else if (process.argv.includes("--mutants")) {
  for (const [mutant, { instance, breaks, ...rest }] of Object.entries(
    MUTANTS,
  )) {
    const r = run(jar, out, instance, rest.mutant ?? mutant);
    const caught = breaks.includes(r.broken);
    if (!caught) failed = true;
    console.log(
      `${caught ? "caught" : "MISSED"}  ${mutant} (${instance}): ${r.broken ? `broke ${r.broken}` : r.passed ? "passed" : `TLC error\n${r.error}`}, expected ${breaks.join(" or ")} [${r.seconds}s] ${r.log}`,
    );
  }
} else {
  const instance = arg("--instance");
  for (const name of instance ? [instance] : DEFAULT_INSTANCES) {
    if (!INSTANCES[name]) throw new Error(`unknown instance ${name}`);
    const r = run(jar, out, name, "none");
    if (!r.passed) failed = true;
    console.log(
      `${r.passed ? "pass" : "FAIL"}  ${name}: ${r.states} distinct states [${r.seconds}s]${r.broken ? ` broke ${r.broken}` : ""}${r.error ? `\n${r.error}` : ""} ${r.log}`,
    );
  }
}
process.exit(failed ? 1 : 0);
