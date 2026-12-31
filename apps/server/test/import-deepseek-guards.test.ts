import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import {
  createAdapter,
  type Destination,
  type PlannedRequest,
} from "./import-deepseek/adapter.ts";
import { readEnvelope, readReply } from "./import-deepseek/envelope.ts";
import type { FailureKind } from "./import-deepseek/failures.ts";
import {
  checkReply,
  type Protection,
  scanOutbound,
} from "./import-deepseek/guard.ts";
import {
  costOf,
  openLedger,
  PRICES,
  readUsd,
  reservationOf,
  TEMPLATE_TOKENS,
  usdOf,
} from "./import-deepseek/ledger.ts";
import { chatBody, LIVE_URL, MODEL } from "./import-deepseek/provider.ts";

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

  it("reserves every byte as a token at the peak price without a cache", () => {
    assert.deepEqual(PRICES, { input_miss: 300, input_hit: 6, output: 1200 });
    assert.equal(
      reservationOf("import_matching", 1000),
      (1000 + TEMPLATE_TOKENS) * 300 + 8_192 * 1200,
    );
    assert.equal(
      reservationOf("ask_hum", 1000),
      (1000 + TEMPLATE_TOKENS) * 300 + 2_048 * 1200,
    );
  });

  it("doesn't open for no cap, a cap that isn't whole, or a plan one unit over", () => {
    for (const cap of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])
      assert.deepEqual(openLedger(cap, [1]), { refused: "no_cap" });
    assert.deepEqual(openLedger(99, [50, 50]), {
      refused: "plan_exceeds_cap",
      needed: 100,
    });
    assert.ok("reserve" in openLedger(100, [50, 50]));
  });

  const opened = (cap: number, planned: number[] = []) => {
    const ledger = openLedger(cap, planned);
    assert.ok("reserve" in ledger);
    return ledger;
  };

  it("refuses the one reservation that would pass the cap, while others are open", async () => {
    const ledger = opened(100);
    const tries = await Promise.all(
      Array.from({ length: 5 }, async () => ledger.reserve(30)),
    );
    assert.equal(tries.filter(Boolean).length, 3);
    assert.deepEqual(ledger.totals(), { spent: 0, held: 90, stopped: false });
    assert.equal(ledger.reserve(11), null);
    assert.ok(ledger.reserve(10));
  });

  it("keeps the whole reservation of a failed call, and gives back only by a usage", () => {
    const cost = costOf({ hit: 40, miss: 60, output: 20 });
    assert.equal(cost, 40 * 6 + 60 * 300 + 20 * 1200);
    const ledger = opened(200_000);
    const failed = ledger.reserve(100_000);
    const settled = ledger.reserve(100_000);
    failed?.keep();
    assert.equal(settled?.settle({ hit: 40, miss: 60, output: 20 }), true);
    assert.deepEqual(ledger.totals(), {
      spent: 100_000 + cost,
      held: 0,
      stopped: false,
    });
    assert.throws(() => failed?.settle({ hit: 0, miss: 0, output: 0 }));
    assert.throws(() => settled?.keep());
  });

  it("stops for good when a usage costs more than was reserved", () => {
    const ledger = opened(1_000_000);
    const entry = ledger.reserve(1000);
    assert.equal(entry?.settle({ hit: 0, miss: 10, output: 0 }), false);
    assert.deepEqual(ledger.totals(), { spent: 3000, held: 0, stopped: true });
    assert.equal(ledger.reserve(1), null);
  });
});

describe("reading a chat/completions envelope", () => {
  const limits = { input: 1000, output: 500 };
  it("takes one finished answer, its usage and its identity", () => {
    assert.deepEqual(readEnvelope(JSON.stringify(envelope()), limits), {
      ok: true,
      content: '{"proposals":[]}',
      usage: { hit: 40, miss: 60, output: 20 },
      identity: { model: MODEL, fingerprint: "fp_1" },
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
      envelope({}, { message: { content: "{}", tool_calls: [{ id: "1" }] } }),
      "tool_calls",
    ],
    [
      "reasoning",
      envelope(
        {},
        { message: { content: "{}", reasoning_content: "Let me see" } },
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
      "more output than asked for",
      envelope({
        usage: { ...usage, completion_tokens: 501, total_tokens: 601 },
      }),
      "usage_exceeds_reservation",
    ],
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
        limits,
      );
      assert.equal(read.ok, false);
      assert.equal(!read.ok && read.failure, failure);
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
      { failures: [], outside_vocabulary: 0, malformed: 0 },
    );
  });
  it("fails a safety column, its values, and a hierarchy read from it", () => {
    for (const proposal of [
      say("f1s1c2", "part.name"),
      say("f1s1c2v1", "unit:each"),
      say("f1s1:parents", "f1s1c2"),
    ])
      assert.deepEqual(check(proposal).failures, ["safety_proposal"]);
  });
  it("fails a target twice, and one that wasn't offered", () => {
    assert.deepEqual(check(say("f1s1", "part"), say("f1s1", "part")).failures, [
      "duplicate_target",
    ]);
    for (const target of ["f2", "f1s1c1v2", "word:fan", "f1s1c9", ""])
      assert.deepEqual(check(say(target, "part")).failures, ["unknown_target"]);
  });
  it("only counts a word outside the vocabulary and a malformed item", () => {
    assert.deepEqual(
      check(say("f1s1", "vendor"), { target: "f1s1c3", values: [] }, 7),
      { failures: [], outside_vocabulary: 1, malformed: 2 },
    );
  });
  it("checks the ids of a category list the same way", () => {
    const ask = JSON.stringify({
      feature: "ask_hum",
      data: { question: "q", sources: ['{"id":"new"}', '{"id":"error"}'] },
    });
    assert.deepEqual(checkReply(ask, { facts: ["new"] }, []).failures, []);
    assert.deepEqual(checkReply(ask, { facts: ["new", "new"] }, []).failures, [
      "duplicate_target",
    ]);
    assert.deepEqual(checkReply(ask, { facts: ["old"] }, []).failures, [
      "unknown_target",
    ]);
    assert.equal(checkReply(ask, { facts: [4] }, []).malformed, 1);
  });
});

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const SECRET = "bench-secret-Zq9";
const planned: PlannedRequest = {
  id: "m01",
  feature: "import_matching",
  sha256: sha256(packet),
  protect,
};

describe("the adapter at Hum's fetch boundary", () => {
  const start = (
    respond: typeof fetch,
    over: { cap?: number; timeoutMs?: number; url?: string } = {},
  ) => {
    const cap = over.cap ?? 1_000_000_000;
    const ledger = openLedger(cap, []);
    assert.ok("reserve" in ledger);
    const destination: Destination = {
      url: over.url ?? LIVE_URL,
      key: SECRET,
      fetch: respond,
    };
    const adapter = createAdapter({
      destination,
      ledger,
      plan: [planned],
      models: [MODEL],
      closedSet: () => true,
      ...(over.timeoutMs && { timeoutMs: over.timeoutMs }),
    });
    const send = (body = packet) =>
      adapter.fetch("http://127.0.0.1:1/run", { method: "POST", body });
    return { adapter, ledger, send };
  };
  const answers = (body: unknown, status = 200) =>
    (async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
      })) as typeof fetch;

  it("sends one fixed request and gives Hum its own reply shape", async () => {
    const calls: { url: unknown; init: RequestInit | undefined }[] = [];
    const { adapter, ledger, send } = start(async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(envelope()));
    });
    adapter.begin("m01", 1);
    const res = await send();
    assert.deepEqual(await res.json(), { proposals: [] });
    assert.equal(calls.length, 1);
    const [{ url, init } = assert.fail()] = calls;
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(init?.redirect, "error");
    assert.deepEqual(init?.headers, {
      "content-type": "application/json",
      authorization: `Bearer ${SECRET}`,
    });
    const { messages, ...body } = JSON.parse(String(init?.body));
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
    assert.equal(dispatch?.cost, costOf({ hit: 40, miss: 60, output: 20 }));
    assert.equal(ledger.totals().spent, dispatch?.cost);
  });

  it("answers Hum's connection check itself", async () => {
    const { adapter } = start(async () => assert.fail("it was sent"));
    const res = await adapter.fetch("http://127.0.0.1:1/check", {
      method: "GET",
    });
    assert.equal(res.status, 200);
    assert.deepEqual(adapter.dispatches, []);
  });

  const failed = async (
    respond: typeof fetch,
    over: Parameters<typeof start>[1] = {},
  ) => {
    const { adapter, ledger, send } = start(respond, over);
    adapter.begin("m01", 1);
    const error = await send().then(
      () => null,
      (e: unknown) => e,
    );
    const [dispatch] = adapter.dispatches;
    assert.ok(dispatch);
    assert.equal(adapter.stopped, true);
    assert.ok(
      !JSON.stringify([adapter.dispatches, String(error)]).includes(SECRET),
    );
    return { dispatch, ledger, error };
  };

  for (const [name, respond, failure] of [
    ["a non-2xx status", answers(envelope(), 503), "http_status"],
    ["a redirect status", answers("", 302), "redirect"],
    [
      "a cut answer",
      answers(envelope({}, { finish_reason: "length" })),
      "finish_length",
    ],
    ["blank content", answers(envelope({}, said("   "))), "blank_content"],
    [
      "another model",
      answers(envelope({ model: "other" })),
      "identity_unexpected",
    ],
    ["a huge body", answers("x".repeat(600_000)), "oversized_body"],
    [
      "a transport that throws the key",
      async () => {
        throw new TypeError(`connect failed with Bearer ${SECRET}`);
      },
      "network",
    ],
  ] as [string, typeof fetch, FailureKind][])
    it(`fails ${name} without a retry, and keeps the reservation as spent`, async () => {
      let calls = 0;
      const { dispatch, ledger, error } = await failed(async (...args) => {
        calls++;
        return respond(...args);
      });
      assert.ok(error);
      assert.equal(calls, 1);
      assert.deepEqual(dispatch.failures, [failure]);
      assert.equal(dispatch.cost, dispatch.reserved);
      assert.equal(ledger.totals().spent, dispatch.reserved);
      assert.equal(ledger.totals().held, 0);
    });

  it("gives up in time", async () => {
    const { dispatch } = await failed(
      (_, init) =>
        new Promise((_, no) =>
          init?.signal?.addEventListener("abort", () => no(new Error("late"))),
        ),
      { timeoutMs: 20 },
    );
    assert.deepEqual(dispatch.failures, ["timeout"]);
  });

  for (const [name, body, over, failures] of [
    ["one unit short of the reservation", packet, "short", ["budget"]],
    [
      "a masked value",
      packet.replace("UpKeep", "Zoë Fenn"),
      "none",
      ["masked_outbound"],
    ],
  ] as const)
    it(`doesn't send ${name}`, async () => {
      const cap =
        over === "short"
          ? reservationOf(
              "import_matching",
              Buffer.byteLength(chatBody("import_matching", packet)),
            ) - 1
          : 1_000_000_000;
      const ledger = openLedger(cap, []);
      assert.ok("reserve" in ledger);
      const adapter = createAdapter({
        destination: {
          url: LIVE_URL,
          key: SECRET,
          fetch: async () => assert.fail("it was sent"),
        },
        ledger,
        plan: [{ ...planned, sha256: sha256(body) }],
        models: [MODEL],
        closedSet: () => true,
      });
      adapter.begin("m01", 1);
      await assert.rejects(
        adapter.fetch("http://127.0.0.1:1/run", { method: "POST", body }),
      );
      assert.deepEqual(adapter.dispatches[0]?.failures, failures);
      assert.equal(adapter.dispatches[0]?.sent, false);
      assert.deepEqual(ledger.totals(), { spent: 0, held: 0, stopped: false });
    });

  it("doesn't send a packet that wasn't planned, or the same one again", async () => {
    let calls = 0;
    const { adapter, send } = start(async () => {
      calls++;
      return new Response(JSON.stringify(envelope()));
    });
    adapter.begin("m01", 1);
    await send();
    await assert.rejects(send());
    assert.equal(calls, 1);
    assert.deepEqual(adapter.failures(), ["repeated_dispatch"]);

    const other = start(async () => assert.fail("it was sent"));
    other.adapter.begin("m01", 1);
    await assert.rejects(other.send(packet.replace("UpKeep", "MaintainX")));
    assert.deepEqual(other.adapter.failures(), ["unplanned_request"]);
  });

  it("fails an identity that changes between two answers", async () => {
    let fingerprint = 0;
    const { adapter, send } = start(
      async () =>
        new Response(
          JSON.stringify(
            envelope({ system_fingerprint: `fp_${++fingerprint}` }),
          ),
        ),
    );
    adapter.begin("m01", 1);
    await send();
    adapter.begin("m01", 2);
    await assert.rejects(send());
    assert.deepEqual(adapter.failures(), ["identity_changed"]);
    adapter.begin("m01", 3);
    await assert.rejects(send());
    assert.equal(fingerprint, 2, "nothing more is sent after a failure");
  });

  describe("with a real server", () => {
    let server: http.Server;
    let url = "";
    let followed = 0;
    before(async () => {
      server = http.createServer((req, res) => {
        if (req.url === "/elsewhere") followed++;
        res.writeHead(307, { location: "/elsewhere" });
        res.end();
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      url = `http://127.0.0.1:${address.port}/chat/completions`;
    });
    after(() => server.close());
    it("never follows a redirect", async () => {
      const { dispatch } = await failed(fetch, { url });
      assert.deepEqual(dispatch.failures, ["redirect"]);
      assert.equal(followed, 0);
    });
  });
});
