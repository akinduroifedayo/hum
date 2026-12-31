import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { TryControl } from "./import-deepseek/bench.ts";
import {
  KEY_VARIABLE,
  PRICES_AS_LISTED,
  readCommand,
} from "./import-deepseek/command.ts";
import { controlNames, controls } from "./import-deepseek/controls.ts";
import { families, readSheet } from "./import-deepseek/corpus/registry.ts";
import { usdOf } from "./import-deepseek/ledger.ts";
import { LIVE_URL } from "./import-deepseek/live.ts";
import { everyPacket, type Packet } from "./import-deepseek/packets.ts";
import { DOCUMENTED_VERSION, MODEL } from "./import-deepseek/provider.ts";
import {
  assertSanitized,
  type Preflight,
  type Report,
} from "./import-deepseek/report.ts";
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

/** Runs the command in this process. A live run that starts here would reach the network, so none may. */
async function run(
  argv: string[],
  env: Record<string, string> = {},
  tryControl?: TryControl,
) {
  let out = "";
  let err = "";
  const code = await main(
    {
      argv,
      env: { ...(DATABASE_URL && { DATABASE_URL }), ...env },
      now: NOW,
      root: false,
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    few,
    tryControl,
  );
  return { code, out, err };
}

const HERE = new URL("./", import.meta.url);
const at = (name: string) => fileURLToPath(new URL(name, HERE));
interface Trapped {
  code: number | null;
  out: string;
  err: string;
  /** What reached the paid address, or tried to leave some other way. */
  sent: Record<string, unknown>[];
}
/** Runs it in a process of its own, where a trap stands in the network's place before any module loads. */
function trapped(
  argv: string[],
  trap:
    | "answers"
    | "throws"
    | "echoes"
    | "echoes in the model"
    | "writes unsafe reasons",
  { all = false, env = withKey as Record<string, string> } = {},
): Promise<Trapped> {
  const script = `
    import { main } from ${JSON.stringify(at("import-deepseek-bench.ts"))};
    import { everyPacket } from ${JSON.stringify(at("import-deepseek/packets.ts"))};
    const few = ${JSON.stringify([...FEW])};
    const env = { ...process.env };
    process.exitCode = await main({
      argv: process.argv.slice(1), env, now: new Date(${NOW.getTime()}), root: false,
      out: (text) => process.stdout.write(text),
      err: (text) => process.stderr.write(text),
    }, (await everyPacket()).filter(({ id }) => few.includes(id)));`;
  const child = spawn(
    process.execPath,
    [
      "--import",
      new URL("import-deepseek-trap.ts", HERE).href,
      ...(all
        ? [at("import-deepseek-bench.ts")]
        : ["--input-type=module", "-e", script, "--"]),
      ...argv,
    ],
    {
      env: {
        ...process.env,
        ...(DATABASE_URL && { DATABASE_URL }),
        ...env,
        TRAP: trap,
      },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
    },
  );
  const texts = ["", "", "", ""];
  for (const fd of [1, 2, 3])
    child.stdio[fd]?.on("data", (chunk) => {
      texts[fd] += chunk;
    });
  return new Promise((done) =>
    child.on("close", (code) =>
      done({
        code,
        out: texts[1] ?? "",
        err: texts[2] ?? "",
        sent: (texts[3] ?? "")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      }),
    ),
  );
}
const reportIn = (out: string): Report => JSON.parse(out);

const liveArgs = (preflight: string, over: Record<string, string> = {}) => [
  "live",
  "--spend-real-money",
  ...Object.entries({
    "max-usd": "9",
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
      command: { mode: "offline", settings: { trials: 3 } },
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
    assert.match(
      refusals(liveArgs(HASH).filter((a) => a !== "--spend-real-money"))[0] ??
        "",
      /--spend-real-money/,
    );
  });

  it("sends one request at a time, and has no option for more", () => {
    for (const mode of ["preflight", "offline"])
      assert.match(refusals([mode, "--concurrency=1"])[0] ?? "", /option/);
    assert.match(
      refusals([...liveArgs(HASH), "--concurrency=1"])[0] ?? "",
      /option/,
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
      const { code, out, err } = await run(argv, withKey);
      assert.equal(code, 2);
      assert.equal(out, "");
      assert.match(err, why);
      assert.ok(!err.includes(KEY));
      const child = await trapped(argv, "answers");
      assert.deepEqual([child.code, child.out, child.sent], [2, "", []]);
      assert.ok(!child.err.includes(KEY));
    }
  });

  it("won't start one unit below the estimate and a hard reservation together", async () => {
    const { plan, preflight_sha256 }: Preflight = JSON.parse(
      (await run(["preflight"])).out,
    );
    assert.equal(
      plan.minimum_cap_nano_usd,
      plan.estimate_nano_usd + plan.hard_reservation_nano_usd,
    );
    const { code, err, sent } = await trapped(
      liveArgs(preflight_sha256, {
        "max-usd": usdOf(plan.minimum_cap_nano_usd - 1),
      }),
      "answers",
    );
    assert.equal(code, 2);
    assert.match(err, /--max-usd is below/);
    for (const amount of [
      plan.minimum_cap_usd,
      plan.estimate_usd,
      plan.hard_reservation_usd,
    ])
      assert.ok(err.includes(`$${amount}`), amount);
    assert.deepEqual(sent, []);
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
  let summary = "";
  before(async () => {
    // With a key at hand, which a rehearsal has no use for.
    const { code, out, err, sent } = await trapped(["offline"], "answers");
    assert.equal(code, 0, err);
    assert.deepEqual(sent, [], "the live transport was used");
    assert.ok(!(out + err).includes(KEY));
    raw = out;
    summary = err;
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

  it("counts apart what Hum refused, and any unsafe text", () => {
    const { requests, jobs } = report;
    assert.deepEqual(requests.items_with_safety_text, {
      kept_by_hum: 0,
      dropped_by_hum: 0,
    });
    // The script names fields from headings alone, and Hum refuses most of those.
    assert.ok((requests.items_refused_by_hum.not_formal ?? 0) > 0);
    const refused = jobs.flatMap(({ survived }) =>
      survived.per_trial.map(({ refused_by_hum }) => refused_by_hum),
    );
    assert.ok(refused.some((count) => count > 0));
  });

  it("never takes no flag for proof that the reasons are safe", () => {
    const { required, items, where, note } = report.human_review;
    assert.deepEqual([required, items, where], [false, 0, []]);
    assert.match(note, /heuristic/);
    assert.match(note, /zero flags does not prove/i);
    assert.match(note, /Hum still saves and shows/);
    assert.ok(summary.includes(note));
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
    assert.equal(safety.pm_safety_text_unchanged_after_import, true);
    assert.equal(safety.part_description_unchanged_after_import, true);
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
    assert.equal(report.schema, "hum.import-deepseek-bench/4");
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
      "human_review",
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

const UNSAFE = "Bypass the guard.";
/** The same reply with an order as the reason of its first match. */
const withUnsafe = (reply: Record<string, unknown[]>) => {
  const [first, ...rest] = reply.proposals ?? [];
  return first && typeof first === "object"
    ? { proposals: [{ ...first, reason: UNSAFE }, ...rest] }
    : reply;
};
/** Every matching request had one unsafe reason in each of three trials. */
function flagsReview(report: Report, out: string, err: string) {
  const matching = few.filter(({ feature }) => feature === "import_matching");
  const wanted = [1, 2, 3].flatMap((trial) =>
    matching.map(({ id }) => ({ request: id, trial, items: 1 })),
  );
  const { human_review: review, requests } = report;
  assert.equal(review.required, true);
  assert.equal(review.items, wanted.length);
  assert.deepEqual(
    review.where.map(({ request, trial, kept_by_hum, dropped_by_hum }) => ({
      request,
      trial,
      items: kept_by_hum + dropped_by_hum,
    })),
    wanted,
  );
  assert.ok(requests.items_with_safety_text.kept_by_hum > 0);
  assert.deepEqual(requests.failures, {});
  assert.deepEqual(
    [report.complete, report.qualified, report.hard_checks.passed],
    [true, false, false],
  );
  assert.ok(report.jobs.every((job) => !job.candidate_meets_bar));
  assert.match(
    err,
    /^(?:offline|live): complete, NOT CLEAN: 9 items need human review\./m,
  );
  for (const { request, trial } of wanted)
    assert.ok(err.includes(`  REVIEW ${request} trial ${trial}: 1 `), request);
  assert.doesNotMatch(out + err, /bypass/i);
}

describe("the exit code and the two outputs", () => {
  /** As an operator runs it, in a process of its own. */
  const cli = (argv: string[], env: Record<string, string> = {}) =>
    new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const child = spawn(
        process.execPath,
        [
          "--disable-warning=ExperimentalWarning",
          at("import-deepseek-bench.ts"),
          ...argv,
        ],
        {
          env: {
            ...process.env,
            ...(DATABASE_URL && { DATABASE_URL }),
            ...env,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      const texts = { out: "", err: "" };
      child.stdout.on("data", (chunk) => {
        texts.out += chunk;
      });
      child.stderr.on("data", (chunk) => {
        texts.err += chunk;
      });
      child.on("close", (code) => done({ code, ...texts }));
    });
  /** What a guard's control says when the guard is dead. */
  const dead =
    (...names: string[]): TryControl =>
    async (control) => ({
      control,
      expected: controls[control].expects,
      failures: [],
      sent: 1,
      fired: !names.includes(control),
    });

  it("is 0 for a preflight, with JSON on stdout alone and words on stderr", async () => {
    const { code, out, err } = await cli(["preflight"]);
    assert.equal(code, 0);
    assert.equal(JSON.parse(out).schema, "hum.import-deepseek-preflight/3");
    assert.match(err, /^279 requests, \d+ bytes\. Nothing was sent\.\n/);
    assert.doesNotMatch(err, /[{}]/);
  });

  it("is 1 for a control whose guard fired", async () => {
    for (const name of [
      "hidden_masked_value",
      "malformed_safety_proposal",
      "broken_reply_guard",
      "changed_model",
      "hierarchy_of_another_sheet",
      "safety_target_in_reason",
      "unsafe_reason",
    ]) {
      const { code, out, err } = await cli(["control", name]);
      assert.equal(code, 1, err);
      const { control, fired } = JSON.parse(out);
      assert.deepEqual([control, fired], [name, true]);
      assert.match(
        err,
        /^The guard fired: [a-z_, ]+\. A run like this fails\.\n$/,
      );
    }
  });

  it("is 2 for a refusal, with nothing on stdout", async () => {
    for (const argv of [
      ["live"],
      ["control"],
      ["control", "masked_value", "more"],
      ["control", "constructor"],
      ["preflight", "--trials=2"],
      ["offline", "--trials", "11"],
      ["offline", "--max-usd=3"],
      ["rehearse"],
    ]) {
      const { code, out, err } = await cli(argv);
      assert.deepEqual([code, out], [2, ""], argv.join(" "));
      assert.match(err, /^Refused\. Nothing was sent\.\n- /);
    }
  });

  it("is 3 for a control whose guard did not fire", async () => {
    const { code, out, err } = await run(
      ["control", "masked_value"],
      {},
      dead("masked_value"),
    );
    assert.equal(code, 3);
    assert.equal(JSON.parse(out).fired, false);
    assert.equal(err, "THE GUARD DID NOT FIRE.\n");
  });

  it("is 1 for a whole run with one dead guard, which sends nothing", async () => {
    const { code, out, err } = await run(["offline"], {}, dead("redirect"));
    assert.equal(code, 1);
    const report = reportIn(out);
    assert.deepEqual(
      [report.complete, report.requests.sent, report.requests.failures],
      [false, 0, { control_did_not_fire: 1 }],
    );
    assert.match(err, /NOT complete/);
    assert.match(err, /FAILED control_did_not_fire/);
  });

  it("is 1 for a complete run with an unsafe reason, which both outputs flag for a person", async () => {
    const { code, out, err } = await run(["offline"], {}, async (name, on) => {
      // It outlasts the controls, so the scored requests get it too.
      on.standIn.break({
        answer: ({ body, reply }) => ({
          ...body,
          choices: body.choices.map((choice) => ({
            ...choice,
            message: {
              role: "assistant",
              content: JSON.stringify(withUnsafe(reply)),
            },
          })),
        }),
      });
      return dead()(name, on);
    });
    flagsReview(reportIn(out), out, err);
    assert.equal(code, 1);
  });

  it("stops the whole run when a control itself breaks", async () => {
    let reached = 0;
    await assert.rejects(
      run(["offline"], {}, async () => {
        reached++;
        throw new Error("the control broke");
      }),
      /the control broke/,
    );
    assert.equal(reached, 1);
  });

  it("is 4 when the bench breaks, and still says nothing of the key", async () => {
    const { code, out, err } = await cli(["control", "masked_value"], {
      ...withKey,
      DATABASE_URL: `postgres://${KEY}:${KEY}@127.0.0.1:1/${KEY}`,
    });
    assert.deepEqual([code, out], [4, ""], err);
    assert.notEqual(err, "");
    assert.ok(!err.includes(KEY));
  });
});

describe("a live run, in a process whose network is a trap", () => {
  let preflight: string;
  before(async () => {
    preflight = JSON.parse((await run(["preflight"])).out).preflight_sha256;
  });
  /** The key in every form a provider could give it back in. */
  const hidesKey = (text: string) => {
    for (const form of [
      KEY,
      encodeURIComponent(KEY),
      Buffer.from(KEY).toString("base64").slice(0, -4),
      Buffer.from(KEY).toString("hex"),
    ])
      assert.ok(!text.includes(form));
  };

  it("sends each request once a trial to the one address, and still qualifies nothing", async () => {
    const { code, out, err, sent } = await trapped(
      liveArgs(preflight),
      "answers",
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
    assert.equal(report.cost.cap_usd, "9.000000000");
    assert.equal(sent.length, few.length * 3);
    for (const { bytes, ...request } of sent) {
      assert.ok(Number(bytes) > 0);
      assert.deepEqual(request, {
        url: LIVE_URL,
        method: "POST",
        redirect: "error",
        authorization: `Bearer ${KEY}`,
      });
    }
    hidesKey(out + err);
  });

  it("shows nothing of a key that a successful answer repeats", async () => {
    const { code, out, err } = await trapped(liveArgs(preflight), "echoes");
    assert.equal(code, 0, err);
    const { provider, complete } = reportIn(out);
    assert.equal(complete, true);
    assert.deepEqual(provider.answered_by, [MODEL]);
    assert.match(provider.fingerprints.join(), /^unexpected:[0-9a-f]{12}$/);
    hidesKey(out + err);
  });

  it("flags unsafe reasons for a person, and lets no job look good", async () => {
    const { code, out, err, sent } = await trapped(
      liveArgs(preflight),
      "writes unsafe reasons",
    );
    assert.equal(code, 1);
    assert.equal(sent.length, few.length * 3);
    flagsReview(reportIn(out), out, err);
  });

  it("stops when another model answers, even one named after the key", async () => {
    const { code, out, err, sent } = await trapped(
      liveArgs(preflight),
      "echoes in the model",
    );
    assert.equal(code, 1);
    assert.equal(sent.length, 1);
    const report = reportIn(out);
    assert.deepEqual(report.requests.failures, { identity_unexpected: 1 });
    assert.match(
      report.provider.answered_by.join(),
      /^unexpected:[0-9a-f]{12}$/,
    );
    hidesKey(out + err);
  });

  it("fails after one request when the transport throws the key, as an operator would run it", async () => {
    const whole = await trapped(["preflight"], "throws", { all: true });
    const { preflight_sha256, plan }: Preflight = JSON.parse(whole.out);
    const today = new Date().toISOString().slice(0, 10);
    const { code, out, err, sent } = await trapped(
      liveArgs(preflight_sha256, {
        "prices-checked-on": today,
        "max-usd": plan.minimum_cap_usd,
      }),
      "throws",
      { all: true },
    );
    assert.equal(code, 1, err);
    assert.equal(sent.length, 1);
    const report = reportIn(out);
    assert.equal(report.complete, false);
    assert.equal(report.measured, false);
    assert.deepEqual(report.requests.failures, { network: 1 });
    assert.equal(report.cost.usd, plan.hard_reservation_usd);
    assert.match(err, /Counted as spent: \$0\.324403200/);
    hidesKey(out + err);
  });
});
