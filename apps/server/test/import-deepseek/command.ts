import { parseArgs } from "node:util";
import { type ControlName, controlNames, isControl } from "./controls.ts";
import { PRICES, readUsd } from "./ledger.ts";
import { DOCUMENTED_VERSION } from "./provider.ts";
import type { Settings } from "./report.ts";
import { RULE } from "./rule.ts";

/** Its own name, so a key set for Hum or another tool is never picked up. */
export const KEY_VARIABLE = "HUM_BENCH_DEEPSEEK_KEY";
/** The peak prices of `PRICES` as the price page writes them: miss, hit, output. */
export const PRICES_AS_LISTED = [
  PRICES.input_miss,
  PRICES.input_hit,
  PRICES.output,
]
  .map((nano) => nano / 1000)
  .join("/");

export type Command =
  | { mode: "preflight"; settings: Settings }
  | { mode: "offline"; settings: Settings }
  | { mode: "control"; control: ControlName }
  | {
      mode: "live";
      settings: Settings;
      key: string;
      cap: number;
      preflight: string;
      confirmed: { version: string; prices_checked_on: string };
    };

export type Parsed = { command: Command } | { refused: string[] };

const SETTINGS = {
  trials: { type: "string" },
  concurrency: { type: "string" },
} as const;
const LIVE = {
  ...SETTINGS,
  "spend-real-money": { type: "boolean" },
  "max-usd": { type: "string", default: "0" },
  "confirm-version": { type: "string" },
  "confirm-prices": { type: "string" },
  "prices-checked-on": { type: "string" },
  "preflight-sha256": { type: "string" },
} as const;

const DAY = 24 * 60 * 60 * 1000;

function readSettings(
  {
    trials = "3",
    concurrency = "4",
  }: { trials?: string; concurrency?: string },
  refused: string[],
): Settings {
  const whole = (text: string, low: number, high: number) =>
    /^\d{1,2}$/.test(text) && Number(text) >= low && Number(text) <= high;
  if (!whole(trials, RULE.trials_at_least, 10))
    refused.push(
      `--trials must be a whole number from ${RULE.trials_at_least} to 10.`,
    );
  if (!whole(concurrency, 1, 8))
    refused.push("--concurrency must be a whole number from 1 to 8.");
  return { trials: Number(trials), concurrency: Number(concurrency) };
}

/** The run makes and fills a database, so only a server on this machine will do. */
function databaseProblem(url: string | undefined, root: boolean): string[] {
  if (!url)
    return root
      ? [
          "PostgreSQL won't start as root. Run this as another user, such as with: runuser -u postgres --",
        ]
      : [];
  let local = false;
  try {
    const { hostname, searchParams } = new URL(url);
    local =
      ["localhost", "127.0.0.1", "[::1]"].includes(hostname) &&
      !searchParams.has("host") &&
      !searchParams.has("hostaddr");
  } catch {}
  return local
    ? []
    : [
        "DATABASE_URL must name a PostgreSQL on this machine. Unset it to use a throwaway one.",
      ];
}

/**
 * Reads the command line. A refusal names what is wrong and never repeats a
 * word that was typed: it could be a key.
 */
export function readCommand(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  { now, root }: { now: Date; root: boolean },
): Parsed {
  const [first] = argv;
  const named = first !== undefined && !first.startsWith("-");
  const mode = named ? first : "offline";
  const args = named ? argv.slice(1) : [...argv];
  const refuse = (...refused: string[]): Parsed => ({ refused });
  const parse = <T extends typeof SETTINGS | typeof LIVE>(options: T) => {
    try {
      return parseArgs({ args, options, strict: true }).values;
    } catch {
      return null;
    }
  };
  const UNKNOWN = `An option isn't known here or lacks its value. No option takes a key, an address, a file or a folder: the key goes in ${KEY_VARIABLE}.`;

  const database = databaseProblem(env.DATABASE_URL, root);

  if (mode === "control") {
    const [name, ...more] = args;
    if (name === undefined || !isControl(name) || more.length > 0)
      return refuse(`control takes one name: ${controlNames.join(", ")}.`);
    return database.length > 0
      ? { refused: database }
      : { command: { mode, control: name } };
  }
  if (mode === "preflight" || mode === "offline") {
    const values = parse(SETTINGS);
    if (!values) return refuse(UNKNOWN);
    const refused: string[] = [];
    const settings = readSettings(values, refused);
    if (mode === "offline") refused.push(...database);
    return refused.length > 0 ? { refused } : { command: { mode, settings } };
  }
  if (mode !== "live")
    return refuse(
      "The first word must be preflight, offline, control or live.",
    );

  const values = parse(LIVE);
  if (!values) return refuse(UNKNOWN);
  const refused = [...database];
  const settings = readSettings(values, refused);
  if (!values["spend-real-money"])
    refused.push("--spend-real-money is missing.");
  const key = env[KEY_VARIABLE] ?? "";
  if (!key) refused.push(`${KEY_VARIABLE} is not set.`);
  else if (!/^[\w.-]{16,256}$/.test(key))
    refused.push(`${KEY_VARIABLE} doesn't hold a key.`);
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    refused.push(
      "NODE_TLS_REJECT_UNAUTHORIZED turns off the check of who gets the key.",
    );
  const cap = readUsd(values["max-usd"]);
  if (cap === null)
    refused.push(
      "--max-usd must be an amount above 0, such as 2.50. It is 0 unless you set it.",
    );
  if (values["confirm-version"] !== DOCUMENTED_VERSION)
    refused.push(
      `--confirm-version must be the version the price page shows today, and this bench was made for ${DOCUMENTED_VERSION}.`,
    );
  if (values["confirm-prices"] !== PRICES_AS_LISTED)
    refused.push(
      `--confirm-prices must be today's peak prices for a miss, a hit and output, and this bench counts with ${PRICES_AS_LISTED}.`,
    );
  const day = values["prices-checked-on"] ?? "";
  const checked = /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? Date.parse(day)
    : Number.NaN;
  // A day either way, for a date that differs from UTC's.
  if (!(Math.abs(checked - Date.parse(now.toISOString().slice(0, 10))) <= DAY))
    refused.push("--prices-checked-on must be today's date, as YYYY-MM-DD.");
  const preflight = values["preflight-sha256"] ?? "";
  if (!/^[0-9a-f]{64}$/.test(preflight))
    refused.push(
      "--preflight-sha256 must be the preflight_sha256 that preflight printed.",
    );
  if (refused.length > 0 || cap === null) return { refused };
  return {
    command: {
      mode,
      settings,
      key,
      cap,
      preflight,
      confirmed: { version: DOCUMENTED_VERSION, prices_checked_on: day },
    },
  };
}
