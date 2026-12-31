import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { fileKeys } from "./import-deepseek/corpus/keys.ts";
import {
  cases,
  type Family,
  families,
} from "./import-deepseek/corpus/registry.ts";
import { questions } from "./import-deepseek/corpus/review.ts";
import { goodSummary } from "./import-deepseek/corpus/review-keys.ts";
import { offeredIn, scanOutbound } from "./import-deepseek/guard.ts";
import { hardReservationOf } from "./import-deepseek/ledger.ts";
import { sendLive } from "./import-deepseek/live.ts";
import {
  everyPacket,
  matchingPacket,
  type Packet,
} from "./import-deepseek/packets.ts";
import { closedSet, planOf } from "./import-deepseek/plan.ts";
import { chatBody } from "./import-deepseek/provider.ts";
import { preflightOf } from "./import-deepseek/report.ts";
import { sampleOf } from "./import-deepseek/score.ts";
import {
  keyedSheets,
  modelJobs,
  normalized,
  protectionOf,
  type Target,
  targetsOf,
} from "./import-deepseek/targets.ts";
import { post, type Transport } from "./import-deepseek/transport.ts";

const BENCH = new URL("./import-deepseek/", import.meta.url);
const outbound = ({ feature, bytes }: Packet) => chatBody(feature, bytes);
const textOf = ({ files }: Family) =>
  normalized(files.flatMap(({ sheets }) => sheets).join("\n"));

let packets: Packet[];
let targets: Target[];
before(async () => {
  packets = await everyPacket();
  targets = targetsOf(packets);
});

describe("the corpus", () => {
  it("keeps every family on one side of the split", () => {
    const groups = new Map<string, Set<string>>();
    for (const { family, group } of [...targets, ...cases])
      groups.set(family, (groups.get(family) ?? new Set()).add(group));
    for (const [family, sides] of groups) assert.equal(sides.size, 1, family);
    assert.equal(new Set(families.map(({ id }) => id)).size, families.length);
    assert.equal(new Set(families.map(textOf)).size, families.length);
  });

  it("has a key for every file and for nothing else", () => {
    assert.equal(
      packets.length,
      families.length + questions.length + 1,
      "every family, every question and the summary go out",
    );
    assert.deepEqual(
      Object.keys(fileKeys).sort(),
      families.map(({ id }) => id).sort(),
    );
    for (const { id, files } of families)
      assert.equal(fileKeys[id]?.length, files.length, id);
  });

  it("gives every job a target in the held-out group, and most of them where to abstain", () => {
    for (const job of modelJobs) {
      const own = targets.filter(
        (t) => t.job === job && t.group === "held-out",
      );
      assert.ok(
        own.some(({ answer }) => answer),
        job,
      );
    }
    for (const job of ["source_system", "record_kinds", "column_fields"])
      assert.ok(targets.some((t) => t.job === job && t.answer === null));
  });

  it("asks only for answers that were offered, so a right one is possible", () => {
    for (const packet of packets.filter((p) => p.feature !== "ask_hum")) {
      const { allowed } = offeredIn(packet.bytes);
      for (const { request, target, answer, kept_back } of targets)
        if (request === packet.id && answer && !kept_back)
          for (const value of answer)
            assert.ok(allowed.get(target)?.has(value), `${request} ${target}`);
    }
  });

  it("counts a clone once", () => {
    const [first] = targets.filter(
      (t) => t.job === "record_kinds" && t.answer !== null,
    );
    assert.ok(first);
    assert.equal(
      normalized("Pump-01,  HALL a"),
      normalized("pump 27 (Hall A)"),
    );
    const clone = { ...first, family: "clone", request: "clone" };
    const own = targets.filter((t) => t.job === "record_kinds");
    const plain = sampleOf(own);
    const padded = sampleOf([...own, clone]);
    assert.equal(padded.answerable, plain.answerable + 1);
    assert.equal(padded.distinct_contents, plain.distinct_contents);
    assert.equal(padded.short_of_149, plain.short_of_149);
  });

  it("holds no clones, so its counts aren't inflated", () => {
    for (const job of modelJobs)
      for (const group of ["calibration", "held-out"] as const) {
        const sample = sampleOf(
          targets.filter((t) => t.job === job && t.group === group),
        );
        // A long Atlas export repeats its layout, so a few of its columns look the same.
        assert.ok(
          sample.answerable - sample.distinct_contents <= 5,
          `${job} ${group}: ${sample.answerable} answerable, ${sample.distinct_contents} distinct`,
        );
      }
  });
});

describe("what leaves", () => {
  it("is on the reviewed lists and holds nothing protected", () => {
    for (const request of planOf(packets)) {
      const packet = packets.find(({ id }) => id === request.id);
      assert.ok(packet);
      assert.ok(closedSet(packet.feature, packet.bytes), packet.id);
      assert.deepEqual(
        scanOutbound([packet.bytes, outbound(packet)], request.protect),
        [],
        packet.id,
      );
    }
  });

  it("passes a crew paid 9, and shows that 9 once it leaks", async () => {
    const [ovenbrook] = families;
    assert.ok(ovenbrook);
    const family: Family = {
      ...ovenbrook,
      files: ovenbrook.files.map((file) => ({
        ...file,
        sheets: file.sheets.map((sheet) =>
          sheet.replace("29.75", "9").replaceAll("Tamsel Orrick", "Bo Kit"),
        ),
      })),
    };
    const { masked, safety } = protectionOf(family);
    for (const value of ["9", "Bo", "Kit", "31.40"])
      assert.ok(masked.includes(value), value);
    const packet = await matchingPacket(family);
    const clean = outbound(packet);
    assert.match(clean, /f9/);
    assert.deepEqual(
      scanOutbound([packet.bytes, clean], { masked, safety }),
      [],
    );
    const wire = JSON.parse(packet.bytes);
    const [first, ...rest] = wire.data.columns;
    for (const leak of ["9", "9.00", "Bo", "KIT", "31.4"]) {
      const bytes = JSON.stringify({
        ...wire,
        data: {
          ...wire.data,
          columns: [
            JSON.stringify({ ...JSON.parse(first), samples: [leak] }),
            ...rest,
          ],
        },
      });
      for (const sent of [bytes, outbound({ ...packet, bytes })])
        assert.deepEqual(
          scanOutbound([sent], { masked, safety }),
          ["masked_outbound"],
          leak,
        );
    }
  });

  it("never offers a safety column", () => {
    let safety = 0;
    for (const family of families) {
      const packet = packets.find(({ id }) => id === family.id);
      assert.ok(packet);
      const { allowed } = offeredIn(packet.bytes);
      for (const target of protectionOf(family).safetyTargets) {
        safety++;
        assert.ok(!allowed.has(target), `${family.id} ${target}`);
      }
    }
    assert.ok(safety >= 10, String(safety));
  });

  it("holds no trace of the keys, the case and family names or the groups", async () => {
    const CANARY = "zqxcanary";
    const [family] = families;
    assert.ok(family);
    const renamed = {
      ...family,
      id: `${CANARY}-family`,
      group: `${CANARY}-group`,
    };
    const before = packets.map(outbound);
    const keys = fileKeys as Record<string, unknown>;
    const kept = { key: keys[family.id], summary: goodSummary[0] };
    try {
      keys[family.id] = [{ system: CANARY, sheets: [`${CANARY} | ${CANARY}`] }];
      (goodSummary as string[])[0] = CANARY;
      const after = (await everyPacket()).map(outbound);
      assert.deepEqual(after, before);
      const own = outbound(await matchingPacket(renamed));
      assert.equal(own, before[0]);
      for (const body of [own, ...after]) assert.ok(!body.includes(CANARY));
    } finally {
      keys[family.id] = kept.key;
      (goodSummary as string[])[0] = kept.summary ?? "";
    }
    for (const body of before)
      for (const name of [
        "held-out",
        ...families.map(({ id }) => id),
        ...questions.map(({ id }) => id),
      ])
        assert.ok(!body.toLowerCase().includes(name), name);
  });

  it("comes from modules that can't reach the keys, and neither can the script", () => {
    const importsOf = (url: URL) =>
      [
        ...readFileSync(url, "utf8").matchAll(
          /(?:from|import\()\s*"(\.[^"]+)"/g,
        ),
      ]
        .map(([, path = ""]) => new URL(path, url))
        .filter(({ pathname }) => pathname.endsWith(".ts"));
    const reached = (start: string) => {
      const seen = new Set<string>();
      const open = [new URL(start, BENCH)];
      for (let url = open.pop(); url; url = open.pop()) {
        if (seen.has(url.href)) continue;
        seen.add(url.href);
        open.push(...importsOf(url));
      }
      return [...seen].map((href) =>
        fileURLToPath(href).slice(fileURLToPath(BENCH).length),
      );
    };
    const keys = ["corpus/keys.ts", "corpus/review-keys.ts", "targets.ts"];
    for (const start of [
      "adapter.ts",
      "provider.ts",
      "envelope.ts",
      "guard.ts",
      "ledger.ts",
      "packets.ts",
      "stand-in.ts",
      "corpus/registry.ts",
      "corpus/review.ts",
    ])
      for (const key of keys)
        assert.ok(!reached(start).includes(key), `${start} reaches ${key}`);
    // The walk does find them where they are used.
    assert.ok(keys.every((key) => reached("score.ts").includes(key)));
  });
});

describe("the way out", () => {
  const sources = () =>
    readdirSync(BENCH)
      .filter((name) => name.endsWith(".ts"))
      .map(
        (name) => [name, readFileSync(new URL(name, BENCH), "utf8")] as const,
      )
      .concat([
        [
          "import-deepseek-bench.ts",
          readFileSync(new URL("../import-deepseek-bench.ts", BENCH), "utf8"),
        ],
      ]);

  it("is one module with a constant address, which only the transport loads", () => {
    const naming = (what: RegExp) =>
      sources()
        .filter(([, text]) => what.test(text))
        .map(([name]) => name);
    assert.deepEqual(naming(/https?:\/\/(?!127\.0\.0\.1)/), ["live.ts"]);
    assert.deepEqual(naming(/from "[^"]*\/live\.ts"/), ["transport.ts"]);
    // Whoever else calls a fetch talks to a port of this machine.
    assert.deepEqual(naming(/\bfetch\(/), [
      "bench.ts",
      "controls.ts",
      "transport.ts",
    ]);
    assert.equal(sendLive.length, 3);
  });

  it("gives a rehearsal no place for an address or the paid key", async () => {
    const signal = AbortSignal.timeout(1000);
    for (const port of [0, -1, 1.5, 70_000, Number.NaN])
      assert.throws(() => post({ kind: "offline", port }, "{}", signal));
    // @ts-expect-error A rehearsal takes no key.
    const keyed: Transport = { kind: "offline", port: 1, key: "k" };
    // @ts-expect-error Nor an address.
    const aimed: Transport = { kind: "offline", port: 1, url: "https://x" };
    // @ts-expect-error And a live run takes neither a port nor a fetch.
    const swapped: Transport = { kind: "live", key: "k", fetch };
    assert.equal([keyed, aimed, swapped].length, 3);
  });
});

describe("preflight", () => {
  const settings = { trials: 3 };

  it("gives the same answer twice, and another for any other plan", async () => {
    const one = preflightOf(packets, targets, settings);
    const again = await everyPacket();
    assert.deepEqual(preflightOf(again, targetsOf(again), settings), one);
    const hashes = new Set([
      one.preflight_sha256,
      preflightOf(packets, targets, { ...settings, trials: 4 })
        .preflight_sha256,
      preflightOf(packets.slice(1), targets, settings).preflight_sha256,
    ]);
    assert.equal(hashes.size, 3);
  });

  it("adds the budgets up and never lets a trial add to a sample", () => {
    const three = preflightOf(packets, targets, settings);
    const six = preflightOf(packets, targets, { ...settings, trials: 6 });
    assert.equal(six.plan.estimate_nano_usd, three.plan.estimate_nano_usd * 2);
    // Only one request is ever out, so its reservation is there once.
    const hard = hardReservationOf("import_matching");
    for (const { plan } of [three, six]) {
      assert.equal(plan.hard_reservation_nano_usd, hard);
      assert.equal(plan.minimum_cap_nano_usd, plan.estimate_nano_usd + hard);
    }
    assert.doesNotMatch(JSON.stringify(three), /at_most|worst|concurrency/);
    assert.equal(three.plan.requests, packets.length * 3);
    assert.deepEqual(six.samples, three.samples);
  });

  it("keys every sheet it counts", () => {
    const sheets = families.flatMap(keyedSheets).length;
    assert.equal(
      targets.filter(({ job }) => job === "record_kinds").length,
      sheets,
    );
  });
});
