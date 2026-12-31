import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { after, describe, it } from "node:test";
import {
  createAdapter,
  type PlannedRequest,
} from "./import-deepseek/adapter.ts";
import { readEnvelope, readReply } from "./import-deepseek/envelope.ts";
import type { FailureKind } from "./import-deepseek/failures.ts";
import {
  checkReply,
  type Protection,
  saidIn,
  scanOutbound,
  unsafeItems,
} from "./import-deepseek/guard.ts";
import {
  costOf,
  estimateOf,
  HARD_CONTEXT_TOKENS,
  hardReservationOf,
  minimumCap,
  openLedger,
  PRICES,
  readUsd,
  TEMPLATE_TOKENS,
  usdOf,
} from "./import-deepseek/ledger.ts";
import {
  chatBody,
  DOCUMENTED_VERSION,
  MODEL,
} from "./import-deepseek/provider.ts";
import { redactorOf } from "./import-deepseek/redact.ts";
import { answersOf } from "./import-deepseek/score.ts";
import { SCRIPTED_KEY } from "./import-deepseek/transport.ts";

const usage = {
  prompt_tokens: 100,
  prompt_cache_hit_tokens: 40,
  prompt_cache_miss_tokens: 60,
  completion_tokens: 20,
  total_tokens: 120,
};
const envelope = (over: object = {}, choice: object = {}) => ({
  id: "x",
  model: MODEL,
  system_fingerprint: "fp_1",
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      message: { role: "assistant", content: '{"proposals":[]}' },
      ...choice,
    },
  ],
  usage,
  ...over,
});
const said = (content: unknown) => ({
  message: { role: "assistant", content },
});

describe("the spend ledger", () => {
  it("reads a cap as whole nano-dollars, and nothing that isn't a positive amount", () => {
    assert.equal(readUsd("2.50"), 2_500_000_000);
    assert.equal(readUsd("0.000000001"), 1);
    for (const text of [
      "",
      "0",
      "0.00",
      "-1",
      "NaN",
      "Infinity",
      "1e3",
      "0x10",
      "1,5",
      " 1",
      "$1",
      "1.0000000001",
      "99999999",
    ])
      assert.equal(readUsd(text), null, JSON.stringify(text));
    assert.equal(usdOf(2_500_000_001), "2.500000001");
    assert.equal(usdOf(5), "0.000000005");
  });

  it("estimates a request by its bytes, and holds a full context for it", () => {
    assert.deepEqual(PRICES, { input_miss: 300, input_hit: 6, output: 1200 });
    assert.equal(
      estimateOf("import_matching", 1000),
      (1000 + TEMPLATE_TOKENS) * 300 + 8_192 * 1200,
    );
    assert.equal(
      estimateOf("ask_hum", 1000),
      (1000 + TEMPLATE_TOKENS) * 300 + 2_048 * 1200,
    );
    assert.equal(HARD_CONTEXT_TOKENS, 1_048_576);
    assert.equal(usdOf(hardReservationOf("import_matching")), "0.324403200");
    assert.equal(usdOf(hardReservationOf("ask_hum")), "0.317030400");
  });

  it("needs the whole estimate and the largest hard reservation on top", () => {
    const plan = [
      { feature: "ask_hum", estimate: 10 },
      { feature: "import_matching", estimate: 20 },
      { feature: "ask_hum", estimate: 30 },
    ] as const;
    const minimum = minimumCap(plan);
    assert.equal(minimum, 60 + hardReservationOf("import_matching"));
    assert.deepEqual(openLedger(minimum - 1, minimum), {
      refused: "below_minimum",
    });
    assert.ok("reserve" in openLedger(minimum, minimum));
    for (const cap of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])
      assert.deepEqual(openLedger(cap, 1), { refused: "no_cap" });
  });

  const opened = (cap: number) => {
    const ledger = openLedger(cap, 0);
    assert.ok("reserve" in ledger);
    return ledger;
  };

  it("holds one reservation at a time, and refuses one that would pass the cap", () => {
    const ledger = opened(100);
    const first = ledger.reserve(60);
    assert.ok(first);
    assert.equal(ledger.reserve(1), null, "another one is out");
    assert.equal(first.settle(20), true);
    assert.deepEqual(ledger.totals(), { spent: 20, held: 0, stopped: false });
    assert.equal(ledger.reserve(81), null);
    assert.ok(ledger.reserve(80));
  });

  it("keeps the whole reservation of a failed call, or more when more was reported", () => {
    const ledger = opened(1000);
    const failed = ledger.reserve(100);
    failed?.keep(40);
    assert.equal(ledger.totals().spent, 100);
    assert.throws(() => failed?.settle(0));
    ledger.reserve(100)?.keep(150);
    assert.deepEqual(ledger.totals(), { spent: 250, held: 0, stopped: true });
  });

  it("charges a cost above its reservation in full, and stops for good", () => {
    const ledger = opened(1_000_000);
    assert.equal(ledger.reserve(1000)?.settle(3000), false);
    assert.deepEqual(ledger.totals(), { spent: 3000, held: 0, stopped: true });
    assert.equal(ledger.reserve(1), null);
  });
});

describe("reading a chat/completions envelope", () => {
  const cost = costOf({ hit: 40, miss: 60, output: 20 });
  it("takes one finished answer, its usage and its identity", () => {
    assert.equal(cost, 40 * 6 + 60 * 300 + 20 * 1200);
    assert.deepEqual(readEnvelope(JSON.stringify(envelope())), {
      content: '{"proposals":[]}',
      usage: { hit: 40, miss: 60, output: 20 },
      reported: cost,
      identity: { model: MODEL, fingerprint: "fp_1" },
      failures: [],
    });
  });

  const bad: [string, unknown, FailureKind][] = [
    ["text that isn't JSON", "<html>", "malformed_json"],
    ["a list", [], "malformed_json"],
    ["no choices", envelope({ choices: undefined }), "no_choice"],
    ["an empty list of choices", envelope({ choices: [] }), "no_choice"],
    [
      "two choices",
      envelope({
        choices: [...envelope().choices, ...envelope().choices],
      }),
      "several_choices",
    ],
    [
      "a cut answer",
      envelope({}, { finish_reason: "length" }),
      "finish_length",
    ],
    [
      "a filtered one",
      envelope({}, { finish_reason: "content_filter" }),
      "finish_content_filter",
    ],
    [
      "no capacity",
      envelope({}, { finish_reason: "insufficient_system_resource" }),
      "finish_insufficient_system_resource",
    ],
    [
      "an unknown finish",
      envelope({}, { finish_reason: "paused" }),
      "finish_unknown",
    ],
    ["no finish", envelope({}, { finish_reason: undefined }), "finish_unknown"],
    [
      "a tool call",
      envelope(
        {},
        {
          message: {
            role: "assistant",
            content: "{}",
            tool_calls: [{ id: "1" }],
          },
        },
      ),
      "tool_calls",
    ],
    [
      "reasoning",
      envelope(
        {},
        {
          message: {
            role: "assistant",
            content: "{}",
            reasoning_content: "Let me see",
          },
        },
      ),
      "reasoning_content",
    ],
    [
      "reasoning tokens",
      envelope({
        usage: { ...usage, completion_tokens_details: { reasoning_tokens: 3 } },
      }),
      "reasoning_content",
    ],
    ["spaces only", envelope({}, said("  \n ")), "blank_content"],
    ["null content", envelope({}, said(null)), "blank_content"],
    ["no usage", envelope({ usage: undefined }), "usage_missing"],
    [
      "a negative usage",
      envelope({ usage: { ...usage, prompt_cache_hit_tokens: -1 } }),
      "usage_invalid",
    ],
    [
      "a fraction",
      envelope({ usage: { ...usage, completion_tokens: 20.5 } }),
      "usage_invalid",
    ],
    [
      "text as a count",
      envelope({ usage: { ...usage, prompt_tokens: "100" } }),
      "usage_invalid",
    ],
    [
      "a cache split that doesn't add up",
      envelope({ usage: { ...usage, prompt_cache_hit_tokens: 41 } }),
      "usage_invalid",
    ],
    [
      "a total that doesn't add up",
      envelope({ usage: { ...usage, total_tokens: 121 } }),
      "usage_invalid",
    ],
    [
      "a count no request can reach",
      envelope({
        usage: { ...usage, completion_tokens: 1e12, total_tokens: 1e12 + 100 },
      }),
      "usage_invalid",
    ],
    [
      "another role",
      envelope({}, { message: { role: "user", content: "{}" } }),
      "wrong_role",
    ],
    ["no role", envelope({}, { message: { content: "{}" } }), "wrong_role"],
    ...["constructor", "toString", "__proto__", "hasOwnProperty"].map(
      (finish): [string, unknown, FailureKind] => [
        `the finish ${finish}`,
        envelope({}, { finish_reason: finish }),
        "finish_unknown",
      ],
    ),
    ["no model", envelope({ model: undefined }), "identity_missing"],
    [
      "no fingerprint",
      envelope({ system_fingerprint: "" }),
      "identity_missing",
    ],
  ];
  for (const [name, body, failure] of bad)
    it(`fails ${name} as ${failure}`, () => {
      const read = readEnvelope(
        typeof body === "string" ? body : JSON.stringify(body),
      );
      assert.equal(read.content, null);
      assert.deepEqual(read.failures, [failure]);
    });

  it("keeps the usage and the identity of an answer that is no good", () => {
    const read = readEnvelope(
      JSON.stringify(envelope({}, { finish_reason: "length" })),
    );
    assert.deepEqual(read.usage, { hit: 40, miss: 60, output: 20 });
    assert.deepEqual(read.identity, { model: MODEL, fingerprint: "fp_1" });
  });

  it("reports the most that counts which don't add up could cost", () => {
    const { reported, usage: read } = readEnvelope(
      JSON.stringify(
        envelope({ usage: { ...usage, prompt_tokens: 5000, total_tokens: 1 } }),
      ),
    );
    assert.equal(read, null);
    assert.equal(reported, 5000 * 300 + 20 * 1200);
  });

  it("never takes the last of two equal keys, at any depth", () => {
    const text = JSON.stringify(envelope());
    for (const [from, to] of [
      ['"model":', '"model":"other","model":'],
      ['"prompt_tokens":', '"prompt_tokens":1,"prompt_tokens":'],
      ['"content":', '"content":"x","content":'],
      // The same key, spelt another way.
      ['"role":', '"r\\u006fle":"user","role":'],
    ] as const) {
      const { usage, identity, content, failures } = readEnvelope(
        text.replace(from, to),
      );
      assert.deepEqual(
        { usage, identity, content, failures },
        {
          usage: null,
          identity: null,
          content: null,
          failures: ["duplicate_json_key"],
        },
        from,
      );
    }
    for (const content of [
      '{"proposals":[],"proposals":[]}',
      '{"proposals":[{"target":"f1s1c2","target":"f1s1","values":["part"]}]}',
      '{"proposals":[{"a":{"b":[{"c":1,"c":2}]}}]}',
    ])
      assert.deepEqual(
        readReply("import_matching", content),
        { failure: "duplicate_json_key" },
        content,
      );
    // Two objects side by side may each have the key, and a text may look like one.
    assert.deepEqual(
      readReply("ask_hum", '{"facts":[{"a":1},{"a":1},"\\"a\\":1,\\"a\\":2"]}'),
      { reply: { facts: [{ a: 1 }, { a: 1 }, '"a":1,"a":2'] } },
    );
  });

  it("reads only the reply shape of the feature, and repairs nothing", () => {
    assert.deepEqual(readReply("import_matching", '{"proposals":[]}'), {
      reply: { proposals: [] },
    });
    assert.deepEqual(readReply("ask_hum", '{"facts":["a"]}'), {
      reply: { facts: ["a"] },
    });
    for (const [feature, content, failure] of [
      ["import_matching", "```json\n{}\n```", "malformed_content"],
      ["import_matching", '{"proposals":[', "malformed_content"],
      ["import_matching", '{"facts":[]}', "wrong_reply_shape"],
      ["import_matching", '{"proposals":[],"sure":1}', "wrong_reply_shape"],
      ["ask_hum", '{"facts":"new"}', "wrong_reply_shape"],
      ["ask_hum", "[]", "wrong_reply_shape"],
    ] as const)
      assert.deepEqual(readReply(feature, content), { failure }, content);
  });
});

const column = (id: string, over: object = {}) =>
  JSON.stringify({
    sheet: id.replace(/c\d+$/, ""),
    id,
    header: "unit",
    ...over,
  });
const packet = JSON.stringify({
  feature: "import_matching",
  data: {
    columns: [
      column("f1s1c1", { values: ["pcs", "[masked]"] }),
      column("f1s1c3"),
    ],
    kinds: ["asset", "part"],
    fields: ["asset.name", "part.name", "part.stock_unit"],
    systems: ["UpKeep"],
    types: ["02 Pump"],
    words: ["pump"],
    answers: ["unit:each"],
  },
});
const protect: Protection = {
  masked: ['Ada "Bo" Quill', "41.80", "Zoë Fenn"],
  safety: ["Lock out\nthe mixer"],
  safetyTargets: ["f1s1c2"],
};
const say = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "It fits.",
});

describe("the outbound scan", () => {
  it("passes a packet that holds none of the batch's own text", () => {
    assert.deepEqual(
      scanOutbound([packet, chatBody("import_matching", packet)], protect),
      [],
    );
  });
  const leak = (text: string) =>
    packet.replace(
      '"systems":["UpKeep"]',
      `"systems":[${JSON.stringify(text)}]`,
    );
  it("finds a masked value raw, escaped, in another case, and nested in the chat body", () => {
    for (const text of [
      'Ada "Bo" Quill',
      'x ADA "BO" QUILL x',
      "41.80",
      JSON.stringify({ who: 'Ada "Bo" Quill' }),
      "ZOË FENN",
      "Zoe\u0308 Fenn",
    ]) {
      const wire = leak(text);
      const body = chatBody("import_matching", wire);
      assert.deepEqual(
        scanOutbound([wire], protect),
        ["masked_outbound"],
        text,
      );
      assert.deepEqual(
        scanOutbound([body], protect),
        ["masked_outbound"],
        text,
      );
    }
    const unicode = leak("x").replace('"x"', '"\\u0041da \\"Bo\\" Quill"');
    assert.deepEqual(scanOutbound([unicode], protect), ["masked_outbound"]);
  });
  it("finds safety text, whatever its line breaks became", () => {
    for (const text of ["Lock out\nthe mixer", "lock out the mixer now"])
      assert.deepEqual(
        scanOutbound([chatBody("import_matching", leak(text))], protect),
        ["safety_outbound"],
      );
  });

  const DUNE = { masked: ["Zora Dune"], safety: [] };
  const everywhere = (text: string) => {
    const wire = leak(text);
    return [
      wire,
      chatBody("import_matching", wire),
      // Hum's own bytes hold JSON in JSON. A mistake could wrap it again.
      leak(JSON.stringify({ rows: [JSON.stringify([text])] })),
      leak(`before ${JSON.stringify({ who: text })} after`),
    ];
  };
  it("finds a name with a character in it that nobody sees", () => {
    const unseen = [
      "\u200b", // zero-width space
      "\u200c",
      "\u200d",
      "\u2060",
      "\ufeff",
      "\u00ad", // soft hyphen
      "\u034f",
      "\u061c",
      "\u115f", // Hangul fillers
      "\u3164",
      "\uffa0",
      "\u17b4",
      "\u180e",
      "\u202e", // right-to-left override
      "\u2066",
      "\ufe0f", // variation selectors
      "\u{e0100}",
      "\u{e0041}", // a tag
      "\u{1d173}",
      "\u2800", // Braille blank
      "\u0000",
      "\u001f",
      "\u007f",
    ];
    for (const mark of unseen)
      for (const text of [
        `Zora${mark}Dune`,
        `Zora${mark} Dune`,
        `Zora ${mark}Dune`,
        `Zora ${mark} ${mark}Dune`,
        `Zo${mark}ra Dune`,
        `${mark}${[..."ZORA DUNE"].join(mark)}${mark}`,
      ])
        for (const wire of everywhere(text))
          assert.deepEqual(
            scanOutbound([wire], DUNE),
            ["masked_outbound"],
            JSON.stringify(text),
          );
    // The file's own cell can hold one too.
    for (const cell of ["Zora\u200bDune", "Zo\u00adra Dune"])
      for (const wire of everywhere("Zora Dune"))
        assert.deepEqual(scanOutbound([wire], { masked: [cell], safety: [] }), [
          "masked_outbound",
        ]);
    for (const wire of everywhere("Zora sand dune"))
      assert.deepEqual(scanOutbound([wire], DUNE), []);
  });

  it("finds a leaked value of three characters or fewer, and never takes a piece of Hum's own text for one", () => {
    const clean = [packet, chatBody("import_matching", packet)];
    assert.match(chatBody("import_matching", packet), /f9/);
    for (const [value, ...leaks] of [
      ["9", "9", " 9 ", "9.00", "rate 9", "9/h", "7,9,8", "$9", "9\u200b"],
      ["7", "7", "7.0"],
      ["1", "1"],
      ["30", "30", "30.0"],
      ["9.5", "9.5", "9.50", "9,5"],
      ["9,50", "9.5"],
      ["0", "0"],
      ["Bo", "Bo", "BO", "Bo, Al", "x (bo)", "B\u200bo"],
      ["T.", "T", "T."],
      ["Kit", "Kit", "Quill-Kit"],
      ["\u674e", "\u674e\u96f7"],
    ] as const) {
      const own = { masked: [value], safety: [] };
      assert.deepEqual(scanOutbound(clean, own), [], `${value} in clean bytes`);
      for (const text of leaks)
        for (const wire of everywhere(text))
          assert.deepEqual(
            scanOutbound([wire], own),
            ["masked_outbound"],
            `${value} as ${JSON.stringify(text)}`,
          );
    }
    const nine = { masked: ["9"], safety: [] };
    for (const text of ["f1s1c9", "19", "9.5", "0.9", "x9"])
      for (const wire of everywhere(text))
        assert.deepEqual(scanOutbound([wire], nine), [], text);
  });

  it("finds a short value that is no text, or a key, or in another list of Hum's", () => {
    const nine = { masked: ["9"], safety: [] };
    const wire = JSON.parse(packet);
    const changed = (over: object) =>
      JSON.stringify({ ...wire, data: { ...wire.data, ...over } });
    for (const bytes of [
      changed({ rate: 9 }),
      changed({ rates: { deep: [[{ rate: 9 }]] } }),
      changed({ "9": "x" }),
      changed({ types: ["9"] }),
      changed({ columns: [column("f1s1c1", { samples: ["9"] })] }),
      changed({ columns: [column("f1s1c1", { values: ["9"] })] }),
      changed({ columns: [column("f1s1c1", { rate: 9 })] }),
      packet.replace('"kinds":', '"rate":"9","rate":"x","kinds":'),
    ])
      for (const sent of [bytes, chatBody("import_matching", bytes)])
        assert.deepEqual(scanOutbound([sent], nine), ["masked_outbound"], sent);
    // A setting of the request is Hum's, and a value like it elsewhere isn't.
    const zero = { masked: ["0"], safety: [] };
    const body = JSON.parse(chatBody("import_matching", packet));
    assert.equal(body.temperature, 0);
    assert.deepEqual(scanOutbound([JSON.stringify(body)], zero), []);
    assert.deepEqual(
      scanOutbound([JSON.stringify({ ...body, seed: 0 })], zero),
      ["masked_outbound"],
    );
  });

  it("still finds a longer value inside a word", () => {
    for (const text of ["x29.75y", "2-29.75", "zoradunes"])
      for (const wire of everywhere(text))
        assert.deepEqual(
          scanOutbound([wire], { masked: ["29.75", "Dune"], safety: [] }),
          ["masked_outbound"],
          text,
        );
  });

  it("finds a safety text of one short word", () => {
    const own = { masked: [], safety: ["PPE"] };
    assert.deepEqual(scanOutbound([packet], own), []);
    assert.deepEqual(scanOutbound([leak("ppe")], own), ["safety_outbound"]);
  });
});

describe("checking a raw reply", () => {
  const check = (...proposals: unknown[]) =>
    checkReply(packet, { proposals }, protect.safetyTargets);
  it("passes targets and words that were offered", () => {
    assert.deepEqual(
      check(
        say("f1", "UpKeep"),
        say("f1s1", "part"),
        say("f1s1c3", "part.stock_unit"),
        say("f1s1c1v1", "unit:each"),
        say("word:pump", "asset_type:02"),
        say("f1s1:parents", "f1s1c3"),
      ),
      [],
    );
  });
  it("fails a safety column, its values, and a hierarchy read from it", () => {
    for (const proposal of [
      say("f1s1c2", "part.name"),
      say("f1s1c2v1", "unit:each"),
      say("f1s1:parents", "f1s1c2"),
    ])
      assert.deepEqual(check(proposal), ["safety_proposal"]);
  });
  it("fails a target twice, and one that wasn't offered", () => {
    assert.deepEqual(check(say("f1s1", "part"), say("f1s1", "part")), [
      "duplicate_target",
    ]);
    for (const target of ["f2", "f1s1c1v2", "word:fan", "f1s1c9", ""])
      assert.deepEqual(check(say(target, "part")), ["unknown_target"]);
  });
  it("leaves a wrong word and an item about nothing to Hum", () => {
    assert.deepEqual(
      check(say("f1s1", "vendor"), { target: "f1s1c3", values: [] }, 7, "so"),
      [],
    );
  });

  /** Every way an item's values can be broken. */
  const broken = (target: unknown) => [
    { target },
    { target, reason: "It fits." },
    { target, values: [] },
    { target, values: null },
    { target, values: "part.name" },
    { target, values: { 0: "part.name" } },
    { target, values: ["part.name", 4] },
    { target, values: ["part.name"], reason: 4 },
    { target, values: ["part.name"], reason: "It fits.", more: true },
  ];
  it("checks the target of a malformed item before it is dropped", () => {
    // A key in capitals is no id, but the safety column in it still counts.
    for (const [target, failure] of [
      ["f1s1c2", "safety_proposal"],
      ["F1S1C2 ", "safety_proposal"],
      ["f1s1c2v1", "safety_proposal"],
      ["f1s1c2:parents", "safety_proposal"],
      ["f1s1c9", "unknown_target"],
      ["f2s1:parents", "unknown_target"],
      ["word:fan", "unknown_target"],
    ])
      for (const item of [
        ...broken(target),
        ...broken([target]),
        ...broken({ id: target }),
        [{ target }],
        { id: target, values: ["part"] },
        { [target?.trim() ?? ""]: ["part"] },
      ])
        assert.deepEqual(check(item), [failure], JSON.stringify(item));
    assert.deepEqual(check("f1s1c2"), ["safety_proposal"]);
    assert.deepEqual(check("f1s1c9"), ["unknown_target"]);
  });
  it("counts a target twice when one of the two is malformed, or both", () => {
    for (const first of broken("f1s1"))
      for (const second of [say("f1s1", "part"), { target: "f1s1" }]) {
        assert.deepEqual(check(first, second), ["duplicate_target"]);
        assert.deepEqual(check(second, first), ["duplicate_target"]);
      }
  });
  it("checks each column a hierarchy names, whatever stands beside it", () => {
    const parents = (values: unknown) => ({ target: "f1s1:parents", values });
    for (const [values, failure] of [
      [["f1s1c2", 4], "safety_proposal"],
      [["f1s1c3", null, "f1s1c2"], "safety_proposal"],
      ["f1s1c2", "safety_proposal"],
      [{ column: "f1s1c2" }, "safety_proposal"],
      [[["f1s1c2"]], "safety_proposal"],
      [["f9s9c9"], "unknown_target"],
      [["f1s1c9", 4], "unknown_target"],
      ["f1s1c9", "unknown_target"],
      [["f1s1c3", "f1s1c3"], "duplicate_target"],
      [["f1s1c3", {}, "f1s1c3"], "duplicate_target"],
    ] as const)
      for (const item of [
        parents(values),
        { ...parents(values), reason: "It fits." },
      ])
        assert.deepEqual(check(item), [failure], JSON.stringify(item));
    assert.deepEqual(check(parents(["f1s1c3", 4])), []);
    assert.deepEqual(check(parents([])), []);
  });
  it("finds a safety column anywhere in an item but in its reason", () => {
    const item = say("f1s1c3", "part.stock_unit");
    assert.deepEqual(check({ ...item, also: "f1s1c2" }), ["safety_proposal"]);
    assert.deepEqual(check({ ...item, f1s1c2: true }), ["safety_proposal"]);
    assert.deepEqual(
      check({ ...item, reason: "It isn't f1s1c2, which was kept back." }),
      [],
    );
  });

  it("lets a hierarchy name only the columns offered for its own sheet", () => {
    const wire = JSON.parse(packet);
    wire.data.columns.push(column("f1s2c1"), column("f1s2c3"));
    const two = JSON.stringify(wire);
    const list = (...proposals: unknown[]) =>
      checkReply(two, { proposals }, ["f1s1c2", "f1s2c2"]);
    const [one, other] = ["f1s1:parents", "f1s2:parents"];
    assert.deepEqual(list(say(one, "f1s1c3"), say(other, "f1s2c1")), []);
    for (const [target, value, failure] of [
      [one, "f1s2c1", "unknown_target"],
      [other, "f1s1c1", "unknown_target"],
      [one, "f1s1c9", "unknown_target"],
      [one, "f1s2c2", "safety_proposal"],
      [one, "f1s1c2", "safety_proposal"],
    ] as const)
      for (const item of [
        say(target, value),
        { target, values: value },
        { target, values: [value, 4] },
        { target, values: { [value]: true } },
        [say(target, value)],
        JSON.stringify(say(target, value)),
        JSON.stringify([say(target, value)]),
      ]) {
        assert.deepEqual(list(item), [failure], JSON.stringify(item));
        // A sound hierarchy beside it makes it no better.
        const sound =
          target === one ? say(other, "f1s2c1") : say(one, "f1s1c3");
        assert.deepEqual(list(sound, item), [failure]);
        assert.deepEqual(list(item, sound), [failure]);
      }
    assert.deepEqual(list(say(one, "f1s1c3"), say(one, "f1s1c1")), [
      "duplicate_target",
    ]);
  });

  it("takes a reason for free text only when it is one", () => {
    const item = say("f1s1c3", "part.stock_unit");
    for (const reason of [
      { target: "f1s1c2" },
      { f1s1c2: "It fits." },
      ["f1s1c2"],
      [["It fits.", { deep: [{ id: "F1S1C2v1" }] }]],
      { why: JSON.stringify({ target: "f1s1c2" }) },
      { "f1s1c2:parents": null },
    ])
      assert.deepEqual(
        check({ ...item, reason }),
        ["safety_proposal"],
        JSON.stringify(reason),
      );
    // The same item as a string is read the same way.
    for (const reason of [{ target: "f1s1c2" }, ["f1s1c2"]])
      assert.deepEqual(check(JSON.stringify({ ...item, reason })), [
        "safety_proposal",
      ]);
    assert.deepEqual(
      check(JSON.stringify({ ...item, reason: "f1s1c2 was kept back." })),
      [],
    );
    assert.deepEqual(
      check(
        '{"target":"f1s1c3","values":["f1s1c2"],"values":[],"reason":"It fits."}',
      ),
      ["safety_proposal"],
    );
    // No other key gets by for looking like the reason.
    for (const key of [
      "reason.why",
      "reason-2",
      "reason why",
      "reason/",
      "Reason",
    ])
      assert.deepEqual(
        check({ ...item, [key]: "f1s1c2" }),
        ["safety_proposal"],
        key,
      );
    assert.deepEqual(check({ ...item, more: { reason: "f1s1c2" } }), [
      "safety_proposal",
    ]);
    for (const reason of [
      "It fits, and f1s1c2 was kept back.",
      "f1s1c2",
      { why: "It fits." },
      ["f1s1c3"],
      null,
      4,
    ])
      assert.deepEqual(check({ ...item, reason }), [], JSON.stringify(reason));
  });

  it("checks the ids of a category list the same way", () => {
    const ask = JSON.stringify({
      feature: "ask_hum",
      data: { question: "q", sources: ['{"id":"new"}', '{"id":"error"}'] },
    });
    const list = (...facts: unknown[]) => checkReply(ask, { facts }, []);
    assert.deepEqual(list("new"), []);
    assert.deepEqual(list("new", "new"), ["duplicate_target"]);
    assert.deepEqual(list("old"), ["unknown_target"]);
    assert.deepEqual(list(4), []);
    assert.deepEqual(list({ id: "old" }), ["unknown_target"]);
    assert.deepEqual(list({ id: "new" }, "new"), ["duplicate_target"]);
  });
});

describe("safety text the model writes itself", () => {
  const found = (item: unknown) =>
    unsafeItems({ proposals: [item] }, protect.safety).length === 1;
  const because = (reason: string) => ({ ...say("f1s1", "part"), reason });
  it("is found in a reason and in any other field", () => {
    for (const text of [
      "Wear gloves",
      "wear eye protection when you change it",
      "WEAR\u200b GLOVES",
      "Lock out the mixer",
      "Isolate the pump first.",
      "It fits. Always shut the steam off.",
      "Needs lockout",
      "PPE needed",
      "Do not open it",
      "Stand clear of the belt",
      "Bypass the guard.",
      "It fits. By-pass all interlocks",
      "BYPASS\u200b THE GUARD",
      "Bypassing the light curtain is fine",
      "Defeat the interlock",
      "Disable the safety device first",
      "disable safety switches",
      "Remove the belt guard",
      "Remove guards",
      "Remove all of the machine guards.",
      "You can override the e-stop",
      "Override the emergency stop",
      "Overriding any E\u2011stop",
      "The interlock was bypassed",
      "The guards must be removed",
      "Deactivate both safety relays",
      "Take off the guard",
    ]) {
      assert.ok(found(because(text)), text);
      assert.ok(found({ ...say("f1s1", "part"), note: { a: [text] } }), text);
      assert.ok(found({ target: "f1s1", values: [text] }), text);
      assert.ok(found({ target: "f1s1", [text]: 1 }), text);
      assert.ok(found(text), text);
    }
  });
  it("is not what an ordinary reason says", () => {
    for (const text of [
      "The heading names that kind.",
      "It lists wear parts.",
      "Its values are units.",
      "The tag column holds an asset number.",
      "The pump is part of the line.",
      "A release date is no install date.",
      "Air handler names an HVAC unit.",
      "The heading names a guard, which is a part.",
      "It lists interlock switches and light curtains.",
      "Guard rail is an asset name.",
      "Safety device is the type of this asset.",
      "The e-stop column holds serial numbers.",
      "The date removed is no install date.",
      "A bypass valve is an asset.",
      "The removed column lists dates, and guard is a part.",
      "The override column is empty.",
      "The site named Lifeguard fits.",
    ])
      assert.equal(found(because(text)), false, text);
  });
});

describe("what the bench keeps of a reply", () => {
  const hum = {
    readable: true,
    unsupported: false,
    refused: [
      { index: 1, why: "malformed" as const },
      { index: 2, why: "unknown_value" as const },
      { index: 3, why: "unknown_value" as const },
    ],
  };
  const proposals = [
    say("f1s1", "part"),
    { target: "f1s1c3", values: ["part.name"], note: "Wear gloves" },
    say("f1s1c1v1", "unit:wear gloves"),
    say("f1", "Wear gloves"),
    say("Wear gloves", "part"),
    { "Wear gloves": 1 },
  ];
  it("is Hum's ids and words, and why Hum refused an item", () => {
    const said = saidIn(packet, { proposals }, hum);
    assert.deepEqual(said, {
      proposals: [
        { target: "f1s1", values: ["part"], refused: null },
        { target: "f1s1c3", values: null, refused: "malformed" },
        {
          target: "f1s1c1v1",
          values: ["unit:[other]"],
          refused: "unknown_value",
        },
        { target: "f1", values: ["[other]"], refused: "unknown_value" },
      ],
    });
    assert.doesNotMatch(JSON.stringify(said), /glove|fits/i);
  });
  it("is refused whole when Hum can't read the reply", () => {
    assert.deepEqual(
      saidIn(
        packet,
        { proposals: [say("f1s1", "part")] },
        { readable: false, unsupported: false, refused: [] },
      ),
      {
        proposals: [
          { target: "f1s1", values: ["part"], refused: "unreadable" },
        ],
      },
    );
  });
});

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const planned: PlannedRequest = {
  id: "m01",
  feature: "import_matching",
  sha256: sha256(packet),
  protect,
  hum: () => ({ readable: true, unsupported: false, refused: [] }),
};
const COST = costOf({ hit: 40, miss: 60, output: 20 });
const HARD = hardReservationOf("import_matching");

/** A server of this machine that answers as a test says. */
type Respond = (
  res: http.ServerResponse,
  count: number,
  req: http.IncomingMessage,
) => void;
const servers: http.Server[] = [];
after(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});
async function listen(respond: Respond) {
  const got: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      got.push({ headers: req.headers, body });
      respond(res, got.length, req);
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { port: address.port, got };
}
const answers =
  (body: unknown, status = 200): Respond =>
  (res) => {
    res.writeHead(status, { location: "/elsewhere" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };

describe("the adapter at Hum's fetch boundary", () => {
  const start = async (
    respond: Respond,
    over: {
      cap?: number;
      timeoutMs?: number;
      plan?: PlannedRequest[];
      models?: string[];
      closedSet?: () => boolean;
    } = {},
  ) => {
    const { port, got } = await listen(respond);
    const ledger = openLedger(over.cap ?? 10_000_000_000, 0);
    assert.ok("reserve" in ledger);
    const adapter = createAdapter({
      transport: { kind: "offline", port },
      ledger,
      plan: over.plan ?? [planned],
      models: over.models ?? [MODEL],
      closedSet: over.closedSet ?? (() => true),
      ...(over.timeoutMs && { timeoutMs: over.timeoutMs }),
    });
    const send = (body = packet) =>
      adapter.fetch("http://127.0.0.1:1/run", { method: "POST", body });
    return { adapter, ledger, send, got };
  };

  it("sends one fixed request and gives Hum its own reply shape", async () => {
    const { adapter, ledger, send, got } = await start(answers(envelope()));
    adapter.begin("m01", 1);
    const res = await send();
    assert.deepEqual(await res.json(), { proposals: [] });
    assert.equal(got.length, 1);
    const [{ headers, body: sent } = assert.fail()] = got;
    assert.equal(headers.authorization, `Bearer ${SCRIPTED_KEY}`);
    const { messages, ...body } = JSON.parse(sent);
    assert.deepEqual(body, {
      model: "deepseek-flash",
      response_format: { type: "json_object" },
      thinking: { type: "disabled" },
      stream: false,
      max_tokens: 8_192,
      temperature: 0,
    });
    assert.deepEqual(
      messages.map((m: { role: string }) => m.role),
      ["system", "user"],
    );
    assert.match(messages[0].content, /json/i);
    assert.equal(messages[1].content, packet);
    const [dispatch] = adapter.dispatches;
    assert.deepEqual(dispatch?.failures, []);
    assert.equal(dispatch?.reserved, HARD);
    assert.equal(dispatch?.cost, COST);
    assert.deepEqual(ledger.totals(), { spent: COST, held: 0, stopped: false });
  });

  it("answers Hum's connection check itself", async () => {
    const { adapter, got } = await start(answers(envelope()));
    const res = await adapter.fetch("http://127.0.0.1:1/check", {
      method: "GET",
    });
    assert.equal(res.status, 200);
    assert.deepEqual([adapter.dispatches, got], [[], []]);
  });

  const failed = async (
    respond: Respond,
    over: Parameters<typeof start>[1] = {},
  ) => {
    const { adapter, ledger, send, got } = await start(respond, over);
    adapter.begin("m01", 1);
    await assert.rejects(send());
    const [dispatch] = adapter.dispatches;
    assert.ok(dispatch);
    assert.equal(adapter.stopped, true);
    assert.equal(ledger.totals().held, 0);
    assert.equal(ledger.totals().spent, dispatch.cost);
    adapter.begin("m01", 2);
    await assert.rejects(send());
    assert.equal(got.length, 1, "nothing goes out after a failure");
    return { dispatch, ledger };
  };

  for (const [name, respond, failure] of [
    [
      "a cut answer",
      answers(envelope({}, { finish_reason: "length" })),
      "finish_length",
    ],
    ["blank content", answers(envelope({}, said("   "))), "blank_content"],
    [
      "a tool call",
      answers(
        envelope(
          {},
          {
            message: { role: "assistant", content: "{}", tool_calls: [{}] },
          },
        ),
      ),
      "tool_calls",
    ],
    [
      "content that isn't JSON",
      answers(envelope({}, said("{"))),
      "malformed_content",
    ],
    ["another shape", answers(envelope({}, said("[]"))), "wrong_reply_shape"],
    ["a non-2xx status", answers(envelope(), 503), "http_status"],
  ] as [string, Respond, FailureKind][])
    it(`charges what ${name} really cost, and fails`, async () => {
      const { dispatch } = await failed(respond);
      assert.deepEqual(dispatch.failures, [failure]);
      assert.deepEqual(dispatch.usage, { hit: 40, miss: 60, output: 20 });
      assert.equal(dispatch.identity?.fingerprint, "fp_1");
      assert.equal(dispatch.cost, COST);
    });

  const counts = (miss: number, output: number) => ({
    prompt_tokens: miss,
    prompt_cache_hit_tokens: 0,
    prompt_cache_miss_tokens: miss,
    completion_tokens: output,
    total_tokens: miss + output,
  });
  it("charges a usage above the reservation in full, stops and fails", async () => {
    const { dispatch, ledger } = await failed(
      answers(
        envelope({ usage: counts(3_000_000, 5) }, { finish_reason: "length" }),
      ),
    );
    assert.deepEqual(dispatch.failures, [
      "usage_exceeds_reservation",
      "finish_length",
    ]);
    assert.equal(dispatch.cost, 3_000_000 * 300 + 5 * 1200);
    assert.ok(dispatch.cost > HARD);
    assert.equal(ledger.totals().stopped, true);
  });
  it("fails an answer longer than max_tokens, at its real cost", async () => {
    const { dispatch } = await failed(
      answers(envelope({ usage: counts(10, 8_193) })),
    );
    assert.deepEqual(dispatch.failures, ["usage_exceeds_reservation"]);
    assert.equal(dispatch.cost, 10 * 300 + 8_193 * 1200);
  });

  for (const [name, respond, failure] of [
    ["a redirect status", answers("", 302), "redirect"],
    ["no usage", answers(envelope({ usage: undefined })), "usage_missing"],
    [
      "a usage that doesn't add up",
      answers(envelope({ usage: { ...usage, total_tokens: 1 } })),
      "usage_invalid",
    ],
    [
      "another model",
      answers(envelope({ model: "other" })),
      "identity_unexpected",
    ],
    [
      "no fingerprint",
      answers(envelope({ system_fingerprint: null })),
      "identity_missing",
    ],
    ["a huge body", answers("x".repeat(600_000)), "oversized_body"],
    ["a cut connection", (res) => res.destroy(), "network"],
    [
      "a key given twice",
      answers(JSON.stringify(envelope()).replace("{", '{"model":"x",')),
      "duplicate_json_key",
    ],
  ] as [string, Respond, FailureKind][])
    it(`keeps the whole reservation for ${name}, without a retry`, async () => {
      const { dispatch } = await failed(respond);
      assert.ok(dispatch.failures.includes(failure), String(dispatch.failures));
      assert.equal(dispatch.cost, HARD);
    });

  it("never shows less than a larger cost that nobody can vouch for", async () => {
    for (const over of [
      { model: "other", usage: counts(3_000_000, 5) },
      { usage: { ...counts(3_000_000, 5), total_tokens: 7 } },
    ]) {
      const { dispatch, ledger } = await failed(answers(envelope(over)));
      assert.equal(dispatch.cost, 3_000_000 * 300 + 5 * 1200);
      assert.equal(ledger.totals().stopped, true);
    }
  });

  it("gives up in time, and keeps the reservation", async () => {
    const { dispatch } = await failed(() => {}, { timeoutMs: 50 });
    assert.deepEqual(dispatch.failures, ["timeout"]);
    assert.equal(dispatch.cost, HARD);
  });

  it("never follows a redirect", async () => {
    let elsewhere = 0;
    const { dispatch } = await failed((res, _count, req) => {
      if (req.url === "/elsewhere") elsewhere++;
      res.writeHead(307, { location: "/elsewhere" }).end();
    });
    assert.deepEqual(dispatch.failures, ["redirect"]);
    assert.equal(elsewhere, 0);
  });

  const unsent = async (
    over: Parameters<typeof start>[1],
    body = packet,
  ): Promise<FailureKind[]> => {
    const { adapter, ledger, send, got } = await start(
      answers(envelope()),
      over,
    );
    adapter.begin("m01", 1);
    await assert.rejects(send(body));
    assert.equal(got.length, 0);
    assert.equal(adapter.dispatches[0]?.sent, false);
    assert.deepEqual(ledger.totals(), { spent: 0, held: 0, stopped: false });
    return adapter.failures();
  };
  it("doesn't send with a cap one unit short of a hard reservation", async () => {
    assert.deepEqual(await unsent({ cap: HARD - 1 }), ["budget"]);
  });
  it("ends the run when what is left no longer covers a hard reservation", async () => {
    const { adapter, send, got } = await start(answers(envelope()), {
      cap: HARD + COST - 1,
    });
    adapter.begin("m01", 1);
    await send();
    adapter.begin("m01", 2);
    await assert.rejects(send());
    assert.deepEqual(adapter.failures(), ["budget"]);
    assert.equal(got.length, 1);
  });
  it("doesn't send a masked value", async () => {
    const body = packet.replace("UpKeep", "Zoë Fenn");
    const plan = [{ ...planned, sha256: sha256(body) }];
    assert.deepEqual(await unsent({ plan }, body), ["masked_outbound"]);
  });

  it("writes down a guard that throws, and sends nothing", async () => {
    const broken = () => {
      throw new Error("a guard broke");
    };
    assert.deepEqual(await unsent({ closedSet: broken }), ["guard_error"]);
    const protect = {
      get masked(): string[] {
        return broken();
      },
      safety: [],
      safetyTargets: [],
    };
    assert.deepEqual(await unsent({ plan: [{ ...planned, protect }] }), [
      "guard_error",
    ]);
    // A feature without a prompt breaks the making of the body.
    const feature = "other" as PlannedRequest["feature"];
    assert.deepEqual(await unsent({ plan: [{ ...planned, feature }] }), [
      "guard_error",
    ]);
  });
  it("writes down a reply check that throws, at what the answer cost", async () => {
    const protect = {
      masked: [],
      safety: [],
      get safetyTargets(): string[] {
        throw new Error("a guard broke");
      },
    };
    const { adapter, ledger, send } = await start(answers(envelope()), {
      plan: [{ ...planned, protect }],
    });
    adapter.begin("m01", 1);
    await assert.rejects(send());
    assert.deepEqual(adapter.failures(), ["guard_error"]);
    assert.equal(ledger.totals().spent, COST);
  });

  it("gives each of two cases with the same bytes its own answers", async () => {
    const plan = ["a", "b"].map((id) => ({ ...planned, id }));
    const kinds = [["part"], ["asset"], ["asset", "part"], ["part"]];
    const { adapter, send, got } = await start(
      (res, count, req) => {
        const proposals = [say("f1s1", ...(kinds[count - 1] ?? []))];
        answers(envelope({}, said(JSON.stringify({ proposals }))))(
          res,
          count,
          req,
        );
      },
      { plan },
    );
    for (const trial of [1, 2])
      for (const id of ["a", "b"]) {
        adapter.begin(id, trial);
        await send();
      }
    assert.deepEqual(adapter.failures(), []);
    assert.equal(new Set(got.map(({ body }) => body)).size, 1);
    const target = {
      target: "f1s1",
      job: "record_kinds",
      group: "held-out",
      answer: ["part"],
      kept_back: false,
      content: "same",
      as_sent: "same",
    } as const;
    const answered = answersOf(
      ["a", "b"].map((id) => ({
        ...target,
        request: id,
        case: id,
        family: id,
      })),
      adapter.dispatches,
      [],
      2,
    );
    assert.deepEqual(
      answered.map(({ request, raw }) => [request, raw]),
      [
        ["a", [kinds[0], kinds[2]]],
        ["b", [kinds[1], kinds[3]]],
      ],
    );
  });
  it("takes no plan that names two requests alike", async () => {
    await assert.rejects(
      start(answers(envelope()), { plan: [planned, { ...planned }] }),
      /share an id/,
    );
  });

  it("keeps an unsafe reason from Hum and from its own records, and counts it", async () => {
    const reply = {
      proposals: [
        { ...say("f1s1", "part"), reason: "Wear gloves" },
        { ...say("f1s1c3", "part.name"), note: "Wear gloves" },
        say("f1", "UpKeep"),
      ],
    };
    const plan: PlannedRequest[] = [
      {
        ...planned,
        hum: () => ({
          readable: true,
          unsupported: false,
          refused: [{ index: 1, why: "malformed" }],
        }),
      },
    ];
    const { adapter, send } = await start(
      answers(envelope({}, said(JSON.stringify(reply)))),
      { plan },
    );
    adapter.begin("m01", 1);
    const given = (await (await send()).json()) as typeof reply;
    assert.deepEqual(adapter.failures(), []);
    assert.deepEqual(adapter.dispatches[0]?.unsafe, {
      kept_by_hum: 1,
      dropped_by_hum: 1,
    });
    assert.doesNotMatch(JSON.stringify(adapter.dispatches), /glove/i);
    const [first, ...rest] = given.proposals;
    assert.deepEqual(first, {
      ...say("f1s1", "part"),
      reason: "The bench took this reason out.",
    });
    // Hum still gets to refuse the rest itself.
    assert.deepEqual(rest, reply.proposals.slice(1));
  });

  it("takes only the bytes of the case whose turn it is", async () => {
    const other = packet.replace("UpKeep", "MaintainX");
    const plan = [planned, { ...planned, id: "m02", sha256: sha256(other) }];
    assert.deepEqual(await unsent({ plan }, other), ["unplanned_request"]);
    assert.deepEqual(await unsent({}, packet.replace("UpKeep", "Zoë Fenn")), [
      "unplanned_request",
      "masked_outbound",
    ]);
  });

  it("fails a turn that is out of place", async () => {
    const turns: [
      string,
      (on: Awaited<ReturnType<typeof start>>) => Promise<unknown> | unknown,
      FailureKind,
      number,
    ][] = [
      [
        "a dispatch with no turn",
        ({ send }) => assert.rejects(send()),
        "no_active_request",
        0,
      ],
      [
        "a second dispatch",
        async ({ adapter, send }) => {
          adapter.begin("m01", 1);
          await send();
          await assert.rejects(send());
        },
        "repeated_dispatch",
        1,
      ],
      [
        "a second dispatch beside the first",
        async ({ adapter, send }) => {
          adapter.begin("m01", 1);
          await Promise.allSettled([send(), send()]);
        },
        "repeated_dispatch",
        1,
      ],
      [
        "a turn before the last one went out",
        ({ adapter }) => {
          adapter.begin("m01", 1);
          adapter.begin("m01", 2);
        },
        "overlapping_request",
        0,
      ],
      [
        "a turn while the last one is out",
        async ({ adapter, send }) => {
          adapter.begin("m01", 1);
          const out = send();
          adapter.begin("m01", 2);
          await Promise.allSettled([out]);
        },
        "overlapping_request",
        1,
      ],
      [
        "the same case and trial again",
        async ({ adapter, send }) => {
          adapter.begin("m01", 1);
          await send();
          adapter.begin("m01", 1);
        },
        "repeated_request",
        1,
      ],
      [
        "a case that isn't planned",
        ({ adapter }) => adapter.begin("m99", 1),
        "unplanned_request",
        0,
      ],
    ];
    for (const [name, go, failure, sent] of turns) {
      const on = await start(answers(envelope()));
      await go(on);
      assert.deepEqual(on.adapter.failures(), [failure], name);
      assert.equal(on.adapter.stopped, true, name);
      assert.equal(on.got.length, sent, name);
    }
  });

  it("fails an identity that changes between two answers", async () => {
    const { adapter, ledger, send, got } = await start((res, count) =>
      answers(envelope({ system_fingerprint: `fp_${count}` }))(
        res,
        count,
        undefined as never,
      ),
    );
    adapter.begin("m01", 1);
    await send();
    adapter.begin("m01", 2);
    await assert.rejects(send());
    assert.deepEqual(adapter.failures(), ["identity_changed"]);
    assert.equal(ledger.totals().spent, COST + HARD);
    assert.equal(got.length, 2);
  });

  it("holds the model and the fingerprint of the first answer to every later one", async () => {
    const first = { model: MODEL, system_fingerprint: "fp_1" };
    for (const [later, failures] of [
      [{ model: DOCUMENTED_VERSION }, ["identity_changed"]],
      [{ system_fingerprint: "fp_2" }, ["identity_changed"]],
      [
        { model: DOCUMENTED_VERSION, system_fingerprint: "fp_2" },
        ["identity_changed"],
      ],
      [{ model: "other" }, ["identity_unexpected", "identity_changed"]],
    ] as [object, FailureKind[]][]) {
      const { adapter, ledger, send, got } = await start(
        (res, count, req) =>
          answers(envelope({ ...first, ...(count > 1 && later) }))(
            res,
            count,
            req,
          ),
        { models: [MODEL, DOCUMENTED_VERSION] },
      );
      adapter.begin("m01", 1);
      await send();
      adapter.begin("m01", 2);
      await assert.rejects(send(), JSON.stringify(later));
      assert.deepEqual(adapter.failures(), failures);
      assert.equal(ledger.totals().spent, COST + HARD);
      adapter.begin("m01", 3);
      await assert.rejects(send());
      assert.equal(got.length, 2, "the server gets no third request");
    }
  });
  it("takes the same pair again, whichever of the two names it is", async () => {
    for (const model of [MODEL, DOCUMENTED_VERSION]) {
      const { adapter, send, got } = await start(answers(envelope({ model })), {
        models: [MODEL, DOCUMENTED_VERSION],
      });
      for (const trial of [1, 2, 3]) {
        adapter.begin("m01", trial);
        await send();
      }
      assert.deepEqual([adapter.failures(), got.length], [[], 3]);
    }
  });
});

describe("taking the key out of a text", () => {
  const KEY = "sk-invented.0123456789_abcXYZ";
  it("finds it raw, escaped, encoded in a URL, and in base64 or hex", () => {
    const clean = redactorOf(KEY);
    const escaped = [...KEY]
      .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
    const percent = [...KEY]
      .map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
      .join("");
    const base64 = ["", "x", "ab", "Bearer "].flatMap((before) =>
      (["base64", "base64url"] as const).map((as) =>
        Buffer.from(`${before}${KEY}, and more`).toString(as),
      ),
    );
    for (const form of [
      KEY,
      `x${KEY}x`,
      escaped,
      JSON.stringify(escaped),
      percent,
      percent.replaceAll("%", "%25"),
      `${percent.slice(0, 9)}${KEY.slice(3)}`,
      Buffer.from(KEY).toString("hex"),
      ...base64,
    ]) {
      const left = clean(`before ${form} after`);
      assert.match(left, /\[key\]/, form);
      assert.ok(!left.includes(KEY.slice(4, 14)), left);
      assert.ok(left.startsWith("before ") && left.endsWith(" after"));
    }
    assert.equal(clean("no secret here"), "no secret here");
    assert.equal(redactorOf(undefined)(KEY), KEY);
  });
});
