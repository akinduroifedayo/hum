import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type Installation,
  parseInstallation,
  readSize,
  sizes,
} from "./cost-simulation/installation.ts";
import { explain } from "./cost-simulation/report.ts";
import { percentile, simulate } from "./cost-simulation/simulate.ts";
import {
  MANUAL_OPERATIONS,
  tierNames,
  workloadKeys,
  workloads,
} from "./cost-simulation/workloads.ts";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "hum-costs-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

/** An installation with exact times and round costs, so answers can be worked out by hand. */
function exact(edit: (installation: Installation) => void = () => {}) {
  const made = readSize("small");
  made.rates = {
    textBlock: 1,
    speechMinute: 0,
    page: 0,
    lookup: 0,
    storedGbMonth: 0,
    fixedPerMonth: 0,
  };
  for (const key of workloadKeys)
    made.workloads[key] = {
      tasksPerMonth: 10,
      perAttempt: { textBlocks: 1, speechMinutes: 0, pages: 0, lookups: 0 },
      seconds: { median: 2, p95: 2 },
      busyRate: 0,
      lostRate: 0,
      unusableRate: 0,
      retries: { max: 2, firstWaitSeconds: 1 },
      fallback: null,
      stored: { mbPerTask: 0, keptMonths: 0 },
    };
  edit(made);
  return made;
}

const qualified = {
  qualified: true,
  busyRate: 0,
  timeMultiplier: 2,
  costMultiplier: 3,
};

const cli = "apps/server/test/cost-simulation/cli.ts";

function run(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--no-warnings", cli, ...args],
    { cwd: root, encoding: "utf8" },
  );
  return { status, stdout, stderr };
}

function save(name: string, content: unknown) {
  const file = path.join(scratch, name);
  fs.writeFileSync(
    file,
    typeof content === "string" ? content : JSON.stringify(content),
  );
  return file;
}

describe("how long and how much", () => {
  it("takes percentiles by nearest rank", () => {
    const values = Array.from({ length: 20 }, (_, i) => 20 - i);
    assert.equal(percentile(values, 0.5), 10);
    assert.equal(percentile(values, 0.95), 19);
    assert.equal(percentile([7], 0.95), 7);
    assert.equal(percentile([], 0.5), null);
  });

  it("adds each try and each doubling wait, and charges every try", () => {
    const { chat } = simulate(
      exact(({ workloads }) => {
        workloads.chat.busyRate = 1;
      }),
    ).workloads;
    // 2 s, wait 1 s, 2 s, wait 2 s, 2 s.
    assert.equal(chat.medianSeconds, 9);
    assert.equal(chat.p95Seconds, 9);
    assert.equal(chat.retries, 20);
    assert.equal(chat.cost.total, 30);
    assert.equal(chat.cost.onFailedTasks, 30);
    assert.equal(chat.failed.triesUsedUp, 10);
    assert.equal(chat.costPerSuccess, null);
  });

  it("adds a qualified fallback's time and cost after the tries", () => {
    const { chat } = simulate(
      exact(({ workloads }) => {
        workloads.chat.busyRate = 1;
        workloads.chat.fallback = qualified;
      }),
    ).workloads;
    assert.equal(chat.succeeded, 10);
    assert.equal(chat.fallbacks, 10);
    assert.equal(chat.medianSeconds, 13);
    assert.equal(chat.cost.fallbacks, 30);
    assert.equal(chat.costPerSuccess, 6);
  });

  it("never uses a fallback that isn't qualified", () => {
    const { chat } = simulate(
      exact(({ workloads }) => {
        workloads.chat.busyRate = 1;
        workloads.chat.fallback = { ...qualified, qualified: false };
      }),
    ).workloads;
    assert.equal(chat.fallbacks, 0);
    assert.equal(chat.cost.fallbacks, 0);
    assert.equal(chat.succeeded, 0);
    assert.equal(chat.failed.noQualifiedFallback, 10);
  });

  for (const [rate, reason] of [
    ["lostRate", "lost"],
    ["unusableRate", "unusable"],
  ] as const)
    it(`never sends a task again or elsewhere once ${reason}, and still charges it`, () => {
      const { chat } = simulate(
        exact(({ workloads }) => {
          workloads.chat[rate] = 1;
          workloads.chat.fallback = qualified;
        }),
      ).workloads;
      assert.equal(chat.failed[reason], 10);
      assert.equal(chat.retries + chat.fallbacks, 0);
      assert.equal(chat.cost.total, 10);
    });

  it("spreads failed tasks' cost over the ones that worked", () => {
    const { chat } = simulate(
      exact(({ workloads }) => {
        workloads.chat.tasksPerMonth = 1000;
        workloads.chat.unusableRate = 0.5;
      }),
    ).workloads;
    assert.ok(chat.succeeded > 400 && chat.succeeded < 600);
    assert.equal(chat.costPerSuccess, 1000 / chat.succeeded);
  });

  it("charges storage for as long as it is kept", () => {
    const result = simulate(
      exact(({ rates, workloads }) => {
        rates.storedGbMonth = 5;
        workloads.voice.stored = { mbPerTask: 200, keptMonths: 3 };
      }),
    );
    // 10 tasks x 200 MB x 3 months = 6 GB held, at 5 each.
    assert.equal(result.workloads.voice.storedGb, 6);
    assert.equal(result.workloads.voice.cost.storage, 30);
    assert.equal(result.cost.storage, 30);
  });

  it("samples a median and p95 close to the ones asked for", () => {
    const { chat } = simulate(
      exact(({ workloads }) => {
        workloads.chat.tasksPerMonth = 20_000;
        workloads.chat.seconds = { median: 2, p95: 6 };
      }),
    ).workloads;
    assert.ok(Math.abs((chat.medianSeconds ?? 0) - 2) < 0.1);
    assert.ok(Math.abs((chat.p95Seconds ?? 0) - 6) < 0.3);
  });

  it("adds up: every task and every cost is in exactly one place", () => {
    for (const size of sizes) {
      const result = simulate(readSize(size));
      let total = result.cost.fixed;
      for (const key of workloadKeys) {
        const each = result.workloads[key];
        const failed = Object.values(each.failed).reduce((a, b) => a + b, 0);
        assert.equal(each.succeeded + failed, each.started);
        assert.equal(each.started + each.notStarted, each.planned);
        const { firstTries, retries, fallbacks, storage } = each.cost;
        assert.ok(
          Math.abs(
            firstTries + retries + fallbacks + storage - each.cost.total,
          ) < 1e-6,
        );
        total += each.cost.total;
      }
      assert.ok(Math.abs(total - result.cost.total) < 1e-6);
    }
  });

  it("changing one workload leaves the others' numbers alone", () => {
    const before = simulate(readSize("small"));
    const edited = readSize("small");
    edited.workloads.chat.busyRate = 0.9;
    const later = simulate(edited);
    assert.notDeepEqual(later.workloads.chat, before.workloads.chat);
    assert.deepEqual(later.workloads.voice, before.workloads.voice);
  });
});

describe("a monthly limit", () => {
  const limited = (limit: number, edit?: (made: Installation) => void) =>
    simulate(
      exact((made) => {
        made.monthlyLimit = limit;
        edit?.(made);
      }),
    );
  const notStarted = (result: ReturnType<typeof simulate>) =>
    workloadKeys.filter((key) => result.workloads[key].notStarted > 0);

  function oneWorkload(
    key: "chat" | "evaluation",
    tasks: number,
    rate: number,
    limit: number,
  ) {
    return exact((made) => {
      made.monthlyLimit = limit;
      made.rates.textBlock = rate;
      for (const each of workloadKeys) made.workloads[each].tasksPerMonth = 0;
      made.workloads[key].tasksPerMonth = tasks;
      made.workloads[key].retries.max = 0;
    });
  }

  it("fits three 0.10 tasks in 0.30 in text and JSON", () => {
    const file = save("budget-boundary.json", oneWorkload("chat", 3, 0.1, 0.3));
    const report = run("compare", "--fixture", file);
    const json = run("compare", "--fixture", file, "--json");
    assert.equal(report.status, 0, report.stderr);
    assert.equal(json.status, 0, json.stderr);
    const [result] = JSON.parse(json.stdout).installations;
    assert.equal(result.workloads.chat.started, 3);
    assert.equal(result.cost.total, 0.3);
    assert.equal(result.limit.usedShare, 1);
    assert.equal(result.limit.stopped, false);
    assert.match(report.stdout, /100.0% was used/);
    assert.match(report.stdout, /Nothing was held back/);
  });

  it("rejects a real excess even when adding it to the task rounds it away", () => {
    const made = oneWorkload("chat", 3, 0.1, 0.3);
    made.rates.lookup = 1e-18;
    made.workloads.chat.perAttempt.lookups = 1;
    // The small lookups make every task cost more than 0.10.
    assert.equal(simulate(made).workloads.chat.started, 2);
    // At a one-task boundary, the same lookup must also prevent the first start.
    made.monthlyLimit = 0.1;
    assert.equal(simulate(made).workloads.chat.started, 0);
  });

  it("retains a small real charge in both CLI formats", () => {
    const file = save("small-charge.json", oneWorkload("chat", 1, 1e-8, 0.3));
    const report = run("compare", "--fixture", file);
    const json = run("compare", "--fixture", file, "--json");
    assert.equal(report.status, 0, report.stderr);
    assert.equal(json.status, 0, json.stderr);
    const [result] = JSON.parse(json.stdout).installations;
    assert.equal(result.cost.total, 1e-8);
    assert.match(report.stdout, /Cost, all of it +under 0.01/);
  });

  it("reserves the full cost of retries, a qualified fallback and storage", () => {
    const made = oneWorkload("chat", 1, 0.1, 0.35);
    made.rates.storedGbMonth = 0.1;
    Object.assign(made.workloads.chat, {
      busyRate: 1,
      retries: { max: 1, firstWaitSeconds: 1 },
      fallback: { ...qualified, costMultiplier: 0.5 },
      stored: { mbPerTask: 1000, keptMonths: 1 },
    });
    const result = simulate(made);
    assert.equal(result.workloads.chat.retries, 1);
    assert.equal(result.workloads.chat.fallbacks, 1);
    assert.equal(result.cost.total, 0.35);
    assert.equal(result.limit?.stopped, false);
    made.monthlyLimit = 0.3499999999999999;
    assert.equal(simulate(made).workloads.chat.started, 0);
  });

  it("explains a task that cannot fit before any spend in text and JSON", () => {
    const file = save("budget-reason.json", oneWorkload("evaluation", 1, 2, 1));
    const report = run("compare", "--fixture", file);
    const json = run("compare", "--fixture", file, "--json");
    assert.equal(report.status, 0, report.stderr);
    assert.equal(json.status, 0, json.stderr);
    const [result] = JSON.parse(json.stdout).installations;
    assert.equal(result.cost.total, 0);
    assert.equal(result.limit.stopped, true);
    assert.equal(result.limit.blockedBy, "evaluation");
    assert.equal(result.workloads.evaluation.notStarted, 1);
    for (const explanation of [report.stdout, result.explanation.join("\n")]) {
      assert.match(
        explanation,
        /next task in “Evaluations of AI answers” could exceed the remaining monthly budget/,
      );
      assert.match(explanation, /Evaluations of AI answers: 1 of 1 held back/);
      assert.doesNotMatch(explanation, /more important work came first/);
    }
  });

  it("holds back evaluations first, then background work", () => {
    // Each workload costs 10. Retries must fit too, so 2 are set aside.
    assert.deepEqual(notStarted(limited(92)), []);
    assert.deepEqual(notStarted(limited(85)), ["evaluation"]);
    assert.deepEqual(notStarted(limited(65)), [
      "documentReading",
      "classification",
      "evaluation",
    ]);
  });

  it("follows an admin's own order", () => {
    const result = limited(85, (made) => {
      made.priority = [
        "evaluation",
        "activeWork",
        "investigations",
        "proactive",
        "background",
      ];
    });
    assert.equal(result.workloads.evaluation.notStarted, 0);
    assert.ok(result.workloads.documentReading.notStarted > 0);
  });

  it("shares a short limit across work of the same priority", () => {
    const { workloads: each } = limited(22);
    for (const key of [
      "chat",
      "documentAnswers",
      "voice",
      "retrieval",
    ] as const)
      assert.equal(each[key].started, 5, key);
  });

  it("says why each kind of work was held back", () => {
    const reasons = (limit: number) => {
      const installation = exact((made) => {
        made.monthlyLimit = limit;
      });
      const result = simulate(installation);
      return explain({ label: "", installation, result }).join("\n");
    };
    assert.match(
      reasons(85),
      /next task in “Evaluations of AI answers” could exceed the remaining monthly budget/,
    );
    assert.match(reasons(85), /Evaluations of AI answers: 7 of 10 held back/);
    assert.doesNotMatch(reasons(85), /simple questions.*held back/);
    assert.match(reasons(22), /simple questions: 5 of 10 held back/);
    assert.match(reasons(200), /Nothing was held back/);
  });

  it("is never passed, even when every try fails", () => {
    for (let limit = 1; limit < 200; limit += 7) {
      const result = limited(limit, ({ workloads }) => {
        for (const key of workloadKeys) {
          workloads[key].busyRate = 0.7;
          workloads[key].fallback = { ...qualified, busyRate: 0.5 };
        }
      });
      assert.ok(result.cost.total <= limit, `${result.cost.total} > ${limit}`);
    }
  });

  it("says which alerts were reached", () => {
    assert.deepEqual(limited(200).limit?.alerts, []);
    assert.deepEqual(limited(150).limit?.alerts, [50]);
    assert.deepEqual(limited(110).limit?.alerts, [50, 75]);
    assert.deepEqual(limited(95).limit?.alerts, [50, 75, 90]);
    assert.equal(limited(95).limit?.stopped, false);
    assert.equal(limited(40).limit?.stopped, true);
    assert.equal(simulate(exact()).limit, null);
  });
});

describe("with AI off", () => {
  it("uses and costs nothing, and work by hand is the same", () => {
    for (const size of sizes) {
      const on = simulate(readSize(size));
      const off = simulate({ ...readSize(size), aiEnabled: false });
      assert.deepEqual(off.cost, { work: 0, storage: 0, fixed: 0, total: 0 });
      for (const key of workloadKeys) {
        const each = off.workloads[key];
        assert.equal(each.started + each.cost.total + each.storedGb, 0);
        assert.equal(each.medianSeconds, null);
        assert.equal(each.costPerSuccess, null);
      }
      assert.ok(on.manual.done > 0);
      assert.deepEqual(off.manual, on.manual);
    }
  });
});

describe("an edited fixture", () => {
  // biome-ignore lint/suspicious/noExplicitAny: each case breaks the shape on purpose.
  type Broken = any;
  const refusals: [string, (made: Broken) => void, RegExp][] = [
    [
      "a negative count",
      (f) => {
        f.workloads.chat.tasksPerMonth = -1;
      },
      /workloads\.chat\.tasksPerMonth: must be a whole number from 0/,
    ],
    [
      "a negative rate",
      (f) => {
        f.rates.page = -0.1;
      },
      /rates\.page/,
    ],
    [
      "a number that isn't finite",
      (f) => {
        f.rates.page = Number.POSITIVE_INFINITY;
      },
      /rates\.page/,
    ],
    [
      "NaN",
      (f) => {
        f.workloads.voice.seconds.median = Number.NaN;
      },
      /workloads\.voice\.seconds\.median/,
    ],
    [
      "a number written as text",
      (f) => {
        f.rates.page = "1";
      },
      /rates\.page/,
    ],
    [
      "a rate over 1",
      (f) => {
        f.workloads.chat.busyRate = 1.01;
      },
      /workloads\.chat\.busyRate: must be a number from 0 to 1/,
    ],
    [
      "a fallback rate under 0",
      (f) => {
        f.workloads.chat.fallback.busyRate = -0.01;
      },
      /workloads\.chat\.fallback\.busyRate/,
    ],
    [
      "a missing workload",
      (f) => {
        delete f.workloads.voice;
      },
      /workloads\.voice: is missing/,
    ],
    [
      "an unknown workload",
      (f) => {
        f.workloads.telepathy = f.workloads.chat;
      },
      /workloads\.telepathy: is not known/,
    ],
    [
      "a name every object has",
      (f) => {
        f.workloads.constructor = f.workloads.chat;
      },
      /workloads\.constructor: is not known/,
    ],
    [
      "a misspelled setting",
      (f) => {
        f.workloads.chat.busyrate = 0.5;
      },
      /workloads\.chat\.busyrate: is not known/,
    ],
    [
      "a p95 under the median",
      (f) => {
        f.workloads.chat.seconds = { median: 3, p95: 2 };
      },
      /workloads\.chat\.seconds\.p95: must not be under the median/,
    ],
    [
      "tries without an end",
      (f) => {
        f.workloads.chat.retries.max = 1000;
      },
      /workloads\.chat\.retries\.max/,
    ],
    [
      "a priority listed twice",
      (f) => {
        f.priority[1] = f.priority[0];
      },
      /priority: must list each of these once/,
    ],
    [
      "a limit of 0",
      (f) => {
        f.monthlyLimit = 0;
      },
      /monthlyLimit/,
    ],
    [
      "one that doesn't say it is simulated",
      (f) => {
        f.simulated = false;
      },
      /simulated: must be true/,
    ],
  ];
  for (const [what, edit, message] of refusals)
    it(`is refused with ${what}`, () => {
      const made: Broken = readSize("small");
      edit(made);
      assert.throws(() => parseInstallation(made, "edited.json"), message);
    });

  it("is refused from the command line with every problem and exit 1", () => {
    const made: Broken = readSize("small");
    made.workloads.chat.busyRate = 2;
    delete made.workloads.voice;
    const file = save("bad.json", made);
    const { status, stdout, stderr } = run("compare", "--fixture", file);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /bad\.json can't be used/);
    assert.match(stderr, /workloads\.chat\.busyRate/);
    assert.match(stderr, /workloads\.voice: is missing/);
    assert.doesNotMatch(stderr, /at .*\.ts:\d/);
  });

  it("is refused when it isn't JSON, isn't there, or overflows", () => {
    const huge = JSON.stringify(readSize("small")).replace(
      /"page":[\d.]+/,
      '"page":1e999',
    );
    for (const [file, message] of [
      [save("torn.json", "{"), /torn\.json isn't JSON/],
      [path.join(scratch, "none.json"), /none\.json can't be read/],
      [save("huge.json", huge), /rates\.page/],
    ] as const) {
      const { status, stderr } = run("compare", "--fixture", file);
      assert.equal(status, 1);
      assert.match(stderr, message);
    }
  });

  it("shows beside the one it was copied from", () => {
    const made = readSize("small");
    made.workloads.chat.tasksPerMonth *= 2;
    const file = save("busier.json", made);
    const { status, stdout } = run(
      "compare",
      "--size",
      "small",
      "--fixture",
      file,
      "--json",
    );
    assert.equal(status, 0);
    const [first, second] = JSON.parse(stdout).installations;
    assert.equal(
      second.workloads.chat.planned,
      first.workloads.chat.planned * 2,
    );
    assert.notEqual(first.label, second.label);
  });
});

describe("what the command prints", () => {
  /** Every table starts after a blank line with its own title. */
  const blocks = (text: string) => text.trim().split("\n\n");

  for (const command of ["compare", "cases"])
    it(`${command} marks every block as simulated, with no broken number`, () => {
      const { status, stdout } = run(command);
      assert.equal(status, 0);
      for (const block of blocks(stdout)) assert.match(block, /^SIMULATED · /);
      assert.doesNotMatch(stdout, /NaN|Infinity|undefined|null/);
      assert.doesNotMatch(stdout, /[$€£¥]|\b(?:USD|EUR|GBP)\b|token/i);
    });

  for (const command of ["compare", "cases"])
    it(`${command} --json marks the whole and each part, the same every time`, () => {
      const first = run(command, "--json");
      assert.equal(first.status, 0);
      const whole = JSON.parse(first.stdout);
      assert.equal(whole.simulated, true);
      for (const each of whole.installations) {
        assert.equal(each.simulated, true);
        for (const key of workloadKeys)
          assert.equal(each.workloads[key].simulated, true);
      }
      assert.equal(run(command, "--json").stdout, first.stdout);
    });

  it("compares the three sizes for every workload and purpose", () => {
    const { stdout } = run("compare");
    for (const title of [
      "Median time",
      "95th percentile time",
      "Cost per successful task",
      "Cost by purpose",
    ]) {
      const block = blocks(stdout).find((each) =>
        each.startsWith(`SIMULATED · ${title}`),
      );
      assert.ok(block, title);
      for (const size of sizes) assert.match(block, new RegExp(size, "i"));
      for (const key of workloadKeys)
        assert.ok(block.includes(workloads[key].purpose), `${title}: ${key}`);
    }
    assert.match(stdout, /provisional/);
  });

  it("shows each failure case and why", () => {
    const { stdout } = run("cases");
    const json = JSON.parse(run("cases", "--json").stdout);
    const chat = (key: string) =>
      json.installations.find((each: { case: string }) => each.case === key)
        .workloads.chat;
    assert.equal(chat("retries-exhausted").succeeded, 0);
    assert.equal(chat("retries-exhausted").costPerSuccess, null);
    assert.equal(chat("fallback-succeeds").succeeded > 0, true);
    assert.equal(chat("fallback-refused").fallbacks, 0);
    assert.equal(chat("fallback-refused").costPerSuccess, null);
    assert.equal(chat("limited-spending").notStarted, 0);
    assert.equal(chat("ai-off").started, 0);
    assert.match(stdout, /not available/);
    assert.match(stdout, /no qualified alternative/);
    assert.match(stdout, /Evaluations.*held back/);
    assert.match(stdout, /Work by hand/);
  });

  it("is what pnpm eval:costs runs", () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8"),
    );
    assert.equal(scripts["eval:costs"], `node --no-warnings ${cli}`);
  });

  it("refuses a command, size or case it doesn't know", () => {
    for (const args of [
      [],
      ["spend"],
      ["compare", "--size", "huge"],
      ["cases", "--case", "none"],
      ["compare", "--live"],
    ]) {
      const { status, stdout, stderr } = run(...args);
      assert.equal(status, 1, args.join(" "));
      assert.equal(stdout, "");
      assert.ok(stderr.length > 0);
    }
  });
});

it("every operation named is in the register under that name", () => {
  const register = new Map(
    fs
      .readFileSync(path.join(root, "specs/hum-ai-register.csv"), "utf8")
      .split("\n")
      .map((line) => line.split(","))
      .map(([id, , task]) => [id, task]),
  );
  const named = [
    ...workloadKeys.flatMap((key) => Object.entries(workloads[key].operations)),
    ...Object.entries(MANUAL_OPERATIONS),
  ];
  assert.ok(named.length > 15);
  for (const [id, task] of named) assert.equal(register.get(id), task, id);
});

it("every workload has a priority the fixtures can reorder", () => {
  for (const key of workloadKeys)
    assert.ok(Object.hasOwn(tierNames, workloads[key].tier));
});
