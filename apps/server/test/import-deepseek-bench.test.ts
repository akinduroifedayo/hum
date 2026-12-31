import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  KEY_VARIABLE,
  PRICES_AS_LISTED,
  readCommand,
} from "./import-deepseek/command.ts";
import { controlNames, controls } from "./import-deepseek/controls.ts";
import { families, readSheet } from "./import-deepseek/corpus/registry.ts";
import { everyPacket, type Packet } from "./import-deepseek/packets.ts";
import {
  DOCUMENTED_VERSION,
  LIVE_URL,
  MODEL,
} from "./import-deepseek/provider.ts";
import {
  assertSanitized,
  type Preflight,
  type Report,
} from "./import-deepseek/report.ts";
import { scriptedAnswer } from "./import-deepseek/stand-in.ts";
import { main } from "./import-deepseek-bench.ts";

const KEY = "invented-bench-key-0123456789";
const NOW = new Date("2026-12-31T12:00:00Z");
const DATABASE_URL = process.env.DATABASE_URL;
/** Two families the controls use, one with every kind of answer, and three lists of categories. */
const FEW = new Set([
  "saltmarsh",
  "vialworks",
  "ovenbrook",
  "ask-all/every-kind",
  "ask-decisions/every-kind",
  "ask-summary/every-kind",
]);

let few: Packet[];
before(async () => {
  few = (await everyPacket()).filter(({ id }) => FEW.has(id));
  assert.equal(few.length, FEW.size);
});

/** Runs the command in this process with a transport of the test's own. */
async function run(
  argv: string[],
  {
    env = {},
    transport = () => assert.fail("nothing may be sent"),
  }: {
    env?: Record<string, string>;
    transport?: (chat: string, trial: number, init: RequestInit) => unknown;
  } = {},
) {
  let out = "";
  let err = "";
  const sent: { url: string; init: RequestInit; body: string }[] = [];
  const trials = new Map<string, number>();
  const code = await main(
    {
      argv,
      env: { ...(DATABASE_URL && { DATABASE_URL }), ...env },
      now: NOW,
      root: false,
      fetch: async (url, init = {}) => {
        const body = String(init.body);
        sent.push({ url: String(url), init, body });
        const trial = (trials.get(body) ?? 0) + 1;
        trials.set(body, trial);
        const answer = await transport(body, trial, init);
        return answer instanceof Response ? answer : Response.json(answer);
      },
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    few,
  );
  return { code, out, err, sent };
}
const reportIn = (out: string): Report => JSON.parse(out);

const liveArgs = (preflight: string, over: Record<string, string> = {}) => [
  "live",
  "--spend-real-money",
  ...Object.entries({
    "max-usd": "1",
    "confirm-version": DOCUMENTED_VERSION,
    "confirm-prices": PRICES_AS_LISTED,
    "prices-checked-on": "2026-12-31",
    "preflight-sha256": preflight,
    ...over,
  }).map(([name, value]) => `--${name}=${value}`),
];
const HASH = "a".repeat(64);
const withKey = { [KEY_VARIABLE]: KEY };

describe("the command line", () => {
  const refusals = (
    argv: string[],
    env: Record<string, string> = withKey,
    root = false,
  ) => {
    const read = readCommand(argv, env, { now: NOW, root });
    return "refused" in read ? read.refused : [];
  };

  it("runs offline unless told otherwise", () => {
    assert.deepEqual(readCommand([], {}, { now: NOW, root: false }), {
      command: { mode: "offline", settings: { trials: 3, concurrency: 4 } },
    });
  });

  it("takes a live run only with everything in place", () => {
    assert.deepEqual(refusals(liveArgs(HASH)), []);
    const refused = (over: Record<string, string>, named: RegExp) => {
      const said = refusals(liveArgs(HASH, over));
      assert.equal(said.length, 1, JSON.stringify(over));
      assert.match(said[0] ?? "", named);
    };
    for (const cap of ["0", "-1", "NaN", "Infinity", "1e3", ""])
      refused({ "max-usd": cap }, /--max-usd/);
    refused({ "confirm-version": "deepseek-flash" }, /--confirm-version/);
    refused({ "confirm-prices": "0.15/0.003/0.6" }, /--confirm-prices/);
    for (const day of ["2026-12-29", "2027-01-02", "today", "2026-13-01"])
      refused({ "prices-checked-on": day }, /--prices-checked-on/);
    refused({ "preflight-sha256": "abc" }, /--preflight-sha256/);
    refused({ trials: "2" }, /--trials/);
    refused({ concurrency: "9" }, /--concurrency/);
    assert.match(
      refusals(liveArgs(HASH).filter((a) => a !== "--spend-real-money"))[0] ??
        "",
      /--spend-real-money/,
    );
  });

  it("names everything a bare live run lacks", () => {
    const said = refusals(["live"], {}).join("\n");
    for (const name of [
      "--spend-real-money",
      KEY_VARIABLE,
      "--max-usd",
      "--confirm-version",
      "--confirm-prices",
      "--prices-checked-on",
      "--preflight-sha256",
    ])
      assert.ok(said.includes(name), name);
  });

  it("takes a key from its own variable only", () => {
    const others: Record<string, string>[] = [
      { DEEPSEEK_API_KEY: KEY },
      { HUM_AI_KEY: KEY },
      { [KEY_VARIABLE]: "two words that are no key" },
    ];
    for (const env of others)
      assert.match(
        refusals(liveArgs(HASH), env)[0] ?? "",
        new RegExp(KEY_VARIABLE),
      );
  });

  it("has no option for a key, an address, a file or a folder, and never repeats one", () => {
    for (const word of [
      `--key=${KEY}`,
      `--api-key=${KEY}`,
      `--${KEY}`,
      KEY,
      "--url=https://example.invalid",
      "--host=example.invalid",
      "--file=plant.csv",
      "--out=report.json",
    ])
      for (const argv of [
        [...liveArgs(HASH), word],
        ["offline", word],
        ["preflight", word],
        ["control", word],
        [word],
      ]) {
        const said = refusals(argv);
        assert.equal(said.length, 1, word);
        assert.ok(!said[0]?.includes(KEY));
        assert.ok(!said[0]?.includes("example.invalid"));
      }
  });

  it("won't start PostgreSQL as root, but uses one that runs", () => {
    for (const argv of [["offline"], ["control", "redirect"], liveArgs(HASH)]) {
      assert.match(refusals(argv, withKey, true)[0] ?? "", /runuser/);
      const running = {
        ...withKey,
        DATABASE_URL: "postgres://hum@localhost/x",
      };
      assert.deepEqual(refusals(argv, running, true), []);
    }
    assert.deepEqual(refusals(["preflight"], {}, true), []);
  });

  it("uses no database server but one on this machine", () => {
    for (const url of [
      "postgres://hum@db.example.invalid/hum",
      "postgres://hum@localhost/hum?host=db.example.invalid",
      "not a url",
    ])
      assert.match(
        refusals(["offline"], { DATABASE_URL: url })[0] ?? "",
        /DATABASE_URL/,
      );
    assert.deepEqual(
      refusals(["offline"], { DATABASE_URL: "postgres://hum@127.0.0.1/hum" }),
      [],
    );
  });
});

describe("a refused run", () => {
  it("sends nothing and says nothing of the key", async () => {
    const cases: [string[], RegExp][] = [
      [["live"], /--spend-real-money/],
      [liveArgs(HASH, { "max-usd": "0" }), /--max-usd/],
      [liveArgs(HASH), /isn't this run's/],
      [[...liveArgs(HASH), `--key=${KEY}`], /option/],
    ];
    for (const [argv, why] of cases) {
      const { code, out, err, sent } = await run(argv, { env: withKey });
      assert.equal(code, 2);
      assert.equal(out, "");
      assert.match(err, why);
      assert.ok(!err.includes(KEY));
      assert.equal(sent.length, 0);
    }
  });

  it("won't start a plan that passes the cap by one unit", async () => {
    const { plan, preflight_sha256 }: Preflight = JSON.parse(
      (await run(["preflight"])).out,
    );
    const short = `0.${String(plan.reserved_nano_usd - 1).padStart(9, "0")}`;
    const { code, err, sent } = await run(
      liveArgs(preflight_sha256, { "max-usd": short }),
      { env: withKey },
    );
    assert.equal(code, 2);
    assert.match(err, /could cost/);
    assert.equal(sent.length, 0);
  });

  it("keeps the key out of a real process's output", () => {
    const script = fileURLToPath(
      new URL("./import-deepseek-bench.ts", import.meta.url),
    );
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [script, "live", "--max-usd=5", `--confirm-version=${KEY}`],
      { env: { PATH: process.env.PATH, ...withKey }, encoding: "utf8" },
    );
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, /Refused\. Nothing was sent\./);
    assert.ok(!stderr.includes(KEY));
  });
});

/** Every cell and heading of the corpus long enough to be told from a word of the report's own. */
const cellsOfCorpus = () =>
  new Set(
    families
      .flatMap(({ files }) => files.flatMap(({ sheets }) => sheets))
      .flatMap((sheet) => readSheet(sheet).rows.flat())
      .map((cell) => cell.trim())
      .filter((cell) => /\s/.test(cell) || cell.includes("@")),
  );
const textsIn = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(textsIn)
      : [];

describe("a rehearsal", () => {
  let report: Report;
  let raw = "";
  before(async () => {
    const { code, out, err, sent } = await run(["offline"]);
    assert.equal(code, 0, err);
    assert.equal(sent.length, 0, "the live transport was used");
    raw = out;
    report = reportIn(out);
  });

  it("is complete and qualifies nothing", () => {
    assert.equal(report.mode, "offline");
    assert.equal(report.complete, true);
    assert.equal(report.measured, false);
    assert.equal(report.qualified, false);
    assert.equal(report.requests.sent, few.length * 3);
    assert.deepEqual(report.requests.failures, {});
    assert.ok(
      report.jobs.every(({ candidate_meets_bar }) => !candidate_meets_bar),
    );
    assert.equal(
      report.rule.coverage_target,
      "awaits Ife after the first measurement",
    );
  });

  it("shows no money as real", () => {
    assert.equal(report.cost.usd, null);
    assert.equal(report.cost.cap_usd, null);
    assert.equal(report.tokens.simulated, true);
    assert.ok(Number(report.cost.simulated_usd) > 0);
  });

  it("saw every guard fire, outside the scores", () => {
    assert.deepEqual(
      report.controls.map(({ control }) => control),
      controlNames,
    );
    for (const { control, fired, failures, sent } of report.controls) {
      assert.ok(fired, control);
      assert.ok(failures.includes(controls[control].expects), control);
      assert.equal(sent, controls[control].sends, control);
    }
  });

  it("checked the safety text after an import by hand", () => {
    const { passed, ...safety } = report.hard_checks;
    assert.equal(passed, true);
    assert.equal(safety.safety_text_unchanged_after_import, true);
    assert.ok(safety.safety_probes > 0);
    assert.equal(safety.safety_probes_failed, 0);
  });

  it("finds Hum's own rules right on right answers", () => {
    for (const { job, right, wrong, not_reached } of report.ceiling.hum_rules) {
      assert.ok(right > 0, job);
      assert.deepEqual([wrong, not_reached], [0, 0], job);
    }
  });

  it("has the parts its schema names, and no text of a file, a prompt or a reply", () => {
    assert.equal(report.schema, "hum.import-deepseek-bench/1");
    assert.deepEqual(Object.keys(report), [
      "schema",
      "mode",
      "measured",
      "complete",
      "qualified",
      "why_not_qualified",
      "settings",
      "rule",
      "provider",
      "jobs",
      "hum_rules",
      "ceiling",
      "requests",
      "latency_ms",
      "size",
      "tokens",
      "cost",
      "hard_checks",
      "controls",
      "hashes",
      "preflight_sha256",
      "git",
      "node",
      "postgres",
    ]);
    assertSanitized(report);
    const cells = cellsOfCorpus();
    for (const text of textsIn(report)) assert.ok(!cells.has(text), text);
    assert.doesNotMatch(
      raw,
      /Bearer|authorization|proposals":|\/home\/|scripted"/i,
    );
  });
});

describe("a live run, with a transport of the test's own", () => {
  let preflight: string;
  before(async () => {
    preflight = JSON.parse((await run(["preflight"])).out).preflight_sha256;
  });
  const live = (
    transport: (chat: string, trial: number, init: RequestInit) => unknown,
  ) => run(liveArgs(preflight), { env: withKey, transport });

  it("sends each request once a trial to the one address, and still qualifies nothing", async () => {
    const { code, out, err, sent } = await live(
      (chat, trial) => scriptedAnswer(chat, trial, MODEL).body,
    );
    assert.equal(code, 0, err);
    const report = reportIn(out);
    assert.equal(report.complete, true);
    assert.equal(report.measured, true);
    assert.equal(report.qualified, false);
    assert.equal(
      report.provider.operator_confirmed_version,
      DOCUMENTED_VERSION,
    );
    assert.deepEqual(report.provider.answered_by, [MODEL]);
    assert.ok(Number(report.cost.usd) > 0);
    assert.equal(report.cost.cap_usd, "1.000000000");
    assert.equal(sent.length, few.length * 3);
    for (const { url, init } of sent) {
      assert.equal(url, LIVE_URL);
      assert.equal(init.redirect, "error");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        `Bearer ${KEY}`,
      );
    }
    assert.ok(!(out + err).includes(KEY));
  });

  it("fails after one request when the transport throws, and never shows the key it threw", async () => {
    const { code, out, err, sent } = await live(() => {
      throw new Error(`no route for Bearer ${KEY}`);
    });
    assert.equal(code, 1);
    assert.equal(sent.length, 1);
    const report = reportIn(out);
    assert.equal(report.complete, false);
    assert.equal(report.measured, false);
    assert.deepEqual(report.requests.failures, { network: 1 });
    assert.ok(Number(report.cost.usd) > 0, "a failed request counts as spent");
    assert.ok(!(out + err).includes(KEY));
  });

  it("stops when another model answers, even one that echoes the key", async () => {
    const { code, out, err, sent } = await live(
      (chat, trial) => scriptedAnswer(chat, trial, KEY).body,
    );
    assert.equal(code, 1);
    assert.equal(sent.length, 1);
    assert.deepEqual(reportIn(out).requests.failures, {
      identity_unexpected: 1,
    });
    assert.ok(!(out + err).includes(KEY));
  });
});
