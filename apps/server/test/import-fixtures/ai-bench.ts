import { isDeepStrictEqual } from "node:util";

type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

type Group = "Hum is sure" | "Needs a look" | "Can't place";

export type Proposal = { id: string } & (
  | { group: "Can't place" }
  | { group: "Hum is sure" | "Needs a look"; value: Json }
);

export type Model = Readonly<{
  target: "provider" | "local";
  name: string;
  version: string;
  mode: "stand-in" | "measured";
}>;

export type Transport = (
  serializedRequest: string,
) => Promise<{ proposals: readonly Proposal[]; costUsd: number | null }>;

export type Job = Readonly<{
  proposes: string;
  answers: ReadonlyMap<string, Json>;
  request: (model: Model) => Json;
  files: readonly { name: string; sizeBytes: number }[];
  maskedValues: readonly string[];
  safetyTargets: readonly string[];
}>;

function containsMaskedValue(wire: string, values: readonly string[]) {
  return values.some(
    (value) =>
      value !== "" &&
      (wire.includes(value) ||
        wire.includes(JSON.stringify(value).slice(1, -1))),
  );
}

export async function runImportAiBench(
  job: Job,
  model: Model,
  transports: Readonly<Record<Model["target"], Transport>>,
) {
  const started = performance.now();
  const identity = Object.freeze({ ...model });
  const answers = new Map(job.answers);
  const safetyTargets = new Set(job.safetyTargets);
  const maskedValues = [...job.maskedValues];
  const files = job.files.map((file) => ({ ...file }));
  const proposes = job.proposes;
  const failures = new Set<string>();
  let proposals: readonly Proposal[] = [];
  let costUsd: number | null = null;

  try {
    const wire = JSON.stringify(job.request(identity));
    if (containsMaskedValue(wire, maskedValues)) {
      failures.add("Masked value in outbound request");
    } else {
      ({ proposals, costUsd } = await transports[identity.target](wire));
    }
  } catch {
    failures.add("Request or transport failed");
  }

  const byId = new Map<string, Proposal>();
  const duplicates = new Set<string>();
  for (const proposal of proposals) {
    if (safetyTargets.has(proposal.id)) {
      failures.add("Proposal on a safety field");
    } else if (!answers.has(proposal.id)) {
      failures.add("Unknown proposal target");
    } else if (byId.has(proposal.id)) {
      duplicates.add(proposal.id);
      failures.add("Duplicate proposal target");
    } else {
      byId.set(proposal.id, proposal);
    }
  }

  const counts = { "Hum is sure": 0, "Needs a look": 0, "Can't place": 0 };
  let correctSure = 0;
  let missing = 0;
  for (const [id, answer] of answers) {
    const proposal = byId.get(id);
    if (!proposal) missing++;
    if (!proposal || duplicates.has(id) || safetyTargets.has(id)) {
      counts["Can't place"]++;
      continue;
    }
    counts[proposal.group]++;
    if (
      proposal.group === "Hum is sure" &&
      answer !== null &&
      isDeepStrictEqual(proposal.value, answer)
    ) {
      correctSure++;
    }
  }

  const sure = counts["Hum is sure"];
  const total = answers.size;
  // Keep the arithmetic testable with stand-ins. Only a measurement qualifies.
  const passed =
    failures.size === 0 && sure > 0 && correctSure * 100 >= sure * 98;
  return {
    proposes,
    model: identity,
    passed,
    qualified: identity.mode === "measured" && passed,
    failures: [...failures],
    missing,
    scores: {
      total,
      counts,
      share: {
        "Hum is sure": total ? sure / total : 0,
        "Needs a look": total ? counts["Needs a look"] / total : 0,
        "Can't place": total ? counts["Can't place"] / total : 0,
      },
      correctSure,
      sureAccuracy: sure ? correctSure / sure : null,
    },
    files,
    elapsedMs: performance.now() - started,
    cost: { usd: costUsd, source: identity.mode },
  };
}

type Run = Awaited<ReturnType<typeof runImportAiBench>>;

export function certifiedGroup(
  proposed: Group,
  proposes: Job["proposes"],
  model: Model,
  latestRun?: Run,
): Group {
  if (
    proposed === "Hum is sure" &&
    (!latestRun?.qualified ||
      latestRun.proposes !== proposes ||
      !isDeepStrictEqual(latestRun.model, model))
  ) {
    return "Needs a look";
  }
  return proposed;
}
