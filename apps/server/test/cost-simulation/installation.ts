import fs from "node:fs";
import {
  type Tier,
  tiers,
  type WorkloadKey,
  workloadKeys,
} from "./workloads.ts";

/**
 * One invented installation: how much it asks of AI, how long that takes and
 * what it costs, in made-up cost units. `docs/cost-simulation.md` explains
 * every setting.
 */
export interface Installation {
  simulated: true;
  name: string;
  about: string;
  seed: number;
  aiEnabled: boolean;
  /** In cost units, or null for none. */
  monthlyLimit: number | null;
  priority: Tier[];
  rates: {
    textBlock: number;
    speechMinute: number;
    page: number;
    lookup: number;
    storedGbMonth: number;
    fixedPerMonth: number;
  };
  /** Work people do without AI. */
  manual: { tasksPerMonth: number; seconds: Spread };
  workloads: Record<WorkloadKey, WorkloadUse>;
}

export interface Spread {
  median: number;
  p95: number;
}

export interface WorkloadUse {
  tasksPerMonth: number;
  perAttempt: {
    textBlocks: number;
    speechMinutes: number;
    pages: number;
    lookups: number;
  };
  seconds: Spread;
  /** Turned away before any work was done, so it is safe to try again. */
  busyRate: number;
  /** Cut off part way, so nobody knows if it was done. Never sent again. */
  lostRate: number;
  /** An answer came back and failed Hum's checks. Never sent again. */
  unusableRate: number;
  retries: { max: number; firstWaitSeconds: number };
  fallback: Fallback | null;
  stored: { mbPerTask: number; keptMonths: number };
}

export interface Fallback {
  qualified: boolean;
  busyRate: number;
  timeMultiplier: number;
  costMultiplier: number;
}

export const sizes = ["small", "medium", "large"] as const;
export type Size = (typeof sizes)[number];

/** High enough for any plant, low enough that no total can overflow. */
const MOST = 1_000_000;

/** Reads one object's settings, and notes each that is wrong, missing or unknown. */
class Settings {
  private readonly value: Record<string, unknown>;
  private readonly at: string;
  private readonly problems: string[];

  constructor(value: unknown, at: string, problems: string[], keys: string[]) {
    this.at = at;
    this.problems = problems;
    const isObject =
      typeof value === "object" && value !== null && !Array.isArray(value);
    this.value = isObject ? (value as Record<string, unknown>) : {};
    if (!isObject) {
      problems.push(`${at || "the file"}: must be an object`);
      return;
    }
    for (const key of Object.keys(this.value))
      if (!keys.includes(key)) problems.push(`${this.path(key)}: is not known`);
    for (const key of keys)
      if (!Object.hasOwn(this.value, key))
        problems.push(`${this.path(key)}: is missing`);
  }

  private path(key: string) {
    return this.at ? `${this.at}.${key}` : key;
  }

  /** A missing setting is already noted, so it isn't checked again. */
  private check(key: string, ok: (value: unknown) => boolean, must: string) {
    if (Object.hasOwn(this.value, key) && !ok(this.value[key]))
      this.problems.push(`${this.path(key)}: ${must}`);
  }

  number(key: string, least = 0, most = MOST) {
    this.check(
      key,
      (value) => isNumber(value) && value >= least && value <= most,
      `must be a number from ${least} to ${most}`,
    );
  }

  whole(key: string, most = MOST) {
    this.check(
      key,
      (value) =>
        Number.isInteger(value) && Number(value) >= 0 && Number(value) <= most,
      `must be a whole number from 0 to ${most}`,
    );
  }

  yesOrNo(key: string) {
    this.check(
      key,
      (value) => typeof value === "boolean",
      "must be true or false",
    );
  }

  words(key: string) {
    this.check(
      key,
      // One line, so a table can't be broken or its title pushed away.
      (value) =>
        typeof value === "string" && /^[\p{L}\p{N}\p{P} ]{1,200}$/u.test(value),
      "must be 1 to 200 letters, numbers, spaces and punctuation",
    );
  }

  simulated(key: string) {
    this.check(key, (value) => value === true, "must be true");
  }

  limit(key: string) {
    if (this.value[key] !== null) this.number(key, 0.01, MOST * MOST);
  }

  priority(key: string) {
    this.check(
      key,
      (value) =>
        Array.isArray(value) &&
        value.length === tiers.length &&
        tiers.every((tier) => value.includes(tier)),
      `must list each of these once: ${tiers.join(", ")}`,
    );
  }

  within(key: string, keys: string[], read: (inner: Settings) => void) {
    if (!Object.hasOwn(this.value, key)) return;
    read(new Settings(this.value[key], this.path(key), this.problems, keys));
  }

  seconds(key: string) {
    this.within(key, ["median", "p95"], (spread) => {
      spread.number("median", 0.001, 86_400);
      spread.number("p95", 0.001, 86_400);
      const { median, p95 } = spread.value;
      if (isNumber(median) && isNumber(p95) && p95 < median)
        this.problems.push(
          `${this.path(key)}.p95: must not be under the median`,
        );
    });
  }

  isNull(key: string) {
    return this.value[key] === null;
  }
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const RATES = [
  "textBlock",
  "speechMinute",
  "page",
  "lookup",
  "storedGbMonth",
  "fixedPerMonth",
];
const PER_ATTEMPT = ["textBlocks", "speechMinutes", "pages", "lookups"];

function checkUse(use: Settings) {
  use.whole("tasksPerMonth");
  use.within("perAttempt", PER_ATTEMPT, (each) => {
    for (const key of PER_ATTEMPT) each.number(key);
  });
  use.seconds("seconds");
  for (const key of ["busyRate", "lostRate", "unusableRate"])
    use.number(key, 0, 1);
  use.within("retries", ["max", "firstWaitSeconds"], (retries) => {
    retries.whole("max", 10);
    retries.number("firstWaitSeconds", 0, 3600);
  });
  if (!use.isNull("fallback"))
    use.within(
      "fallback",
      ["qualified", "busyRate", "timeMultiplier", "costMultiplier"],
      (fallback) => {
        fallback.yesOrNo("qualified");
        fallback.number("busyRate", 0, 1);
        fallback.number("timeMultiplier", 0, 1000);
        fallback.number("costMultiplier", 0, 1000);
      },
    );
  use.within("stored", ["mbPerTask", "keptMonths"], (stored) => {
    stored.number("mbPerTask");
    stored.number("keptMonths", 0, 1200);
  });
}

/** Returns the installation, or throws with every problem it has. */
export function parseInstallation(value: unknown, source: string) {
  const problems: string[] = [];
  const file = new Settings(value, "", problems, [
    "simulated",
    "name",
    "about",
    "seed",
    "aiEnabled",
    "monthlyLimit",
    "priority",
    "rates",
    "manual",
    "workloads",
  ]);
  file.simulated("simulated");
  file.words("name");
  file.words("about");
  file.whole("seed", 2 ** 32 - 1);
  file.yesOrNo("aiEnabled");
  file.limit("monthlyLimit");
  file.priority("priority");
  file.within("rates", RATES, (rates) => {
    for (const key of RATES) rates.number(key);
  });
  file.within("manual", ["tasksPerMonth", "seconds"], (manual) => {
    manual.whole("tasksPerMonth");
    manual.seconds("seconds");
  });
  file.within("workloads", workloadKeys, (all) => {
    for (const key of workloadKeys) all.within(key, USE, checkUse);
  });
  if (problems.length > 0)
    throw new Error(
      `${source} can't be used:\n${problems.map((each) => `  ${each}`).join("\n")}`,
    );
  return value as Installation;
}

const USE = [
  "tasksPerMonth",
  "perAttempt",
  "seconds",
  "busyRate",
  "lostRate",
  "unusableRate",
  "retries",
  "fallback",
  "stored",
];

export function readInstallation(file: string | URL, source = String(file)) {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(
      `${source} can't be read: ${(error as NodeJS.ErrnoException).code}`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${source} isn't JSON: ${(error as Error).message}`);
  }
  return parseInstallation(value, source);
}

export const readSize = (size: Size) =>
  readInstallation(
    new URL(`./fixtures/${size}.json`, import.meta.url),
    `fixtures/${size}.json`,
  );
