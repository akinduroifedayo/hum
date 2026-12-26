import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUTOMATIC_READ_HEADER, type EvidenceCost } from "@hum/session";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import { createApprovalsApi } from "../src/approvals-api.ts";
import {
  briefSources,
  sourceName,
  writtenText,
} from "../src/approvals-model.ts";
import { similarCostText, similarFixRows } from "../src/similar-fixes-model.ts";
import { evidence, similar, written } from "./approval-items.ts";

const MISSING = "Some prices are missing, so the cost may be higher.";
const costs: [string, Partial<EvidenceCost>, string | null][] = [
  [
    "everything",
    { total: "412.00", labour: "226.00", parts: "186.00" },
    "$412 in all",
  ],
  ["cents", { total: "412.50", labour: "412.50" }, "$412.50 in all"],
  ["a true zero", { total: "0.00", parts: "0.00" }, "$0 in all"],
  ["nothing priced", {}, null],
  ["nothing priced, and time without a rate", { unpriced: ["labour"] }, null],
  [
    "a price missing, so not all of it",
    { total: "90.00", labour: "90.00", unpriced: ["parts"] },
    `$90. ${MISSING}`,
  ],
];
const noLabour: typeof costs = [
  ["parts alone", { total: "186.00", parts: "186.00" }, "$186 in parts"],
  ["parts that cost nothing", { total: "0.00", parts: "0.00" }, "$0 in parts"],
  [
    "parts and a service",
    { total: "236.00", parts: "186.00", services: "50.00" },
    "$236 excluding labour",
  ],
  [
    "another cost alone",
    { total: "50.00", other: "50.00" },
    "$50 excluding labour",
  ],
  [
    "a part with no price",
    { total: "186.00", parts: "186.00", unpriced: ["parts"] },
    `$186 in parts. ${MISSING}`,
  ],
  [
    "a service, and a part with no price",
    { total: "50.00", services: "50.00", unpriced: ["parts"] },
    `$50 excluding labour. ${MISSING}`,
  ],
  ["nothing priced", { unpriced: ["parts"] }, null],
];

describe("what similar work cost, on an approval (#1492)", () => {
  for (const [name, cost, words] of costs)
    it(`says ${words} for ${name}`, () =>
      assert.equal(similarCostText(similar("w1", cost).cost), words));
  for (const [name, cost, words] of noLabour)
    it(`says ${words} without labour for ${name}`, () => {
      const { labour: _, ...seen } = similar("w1", {
        ...cost,
        excludes_labour: true,
      }).cost;
      assert.equal(similarCostText(seen), words);
    });

  it("follows the time, and has its own label without one", () => {
    const rows = (over: { worked_ms: number | null }) =>
      similarFixRows(
        similar("w1", { total: "412.00", parts: "412.00" }, over),
        {
          kind: "asset",
        },
      ).map(({ label, value }) => `${label}: ${value}`);
    assert.deepEqual(rows({ worked_ms: 200 * 60_000 }).slice(2), [
      "Time: 3 h 20 min, $412 in all",
      "Where: This asset",
    ]);
    assert.deepEqual(rows({ worked_ms: null }).slice(2), [
      "Cost: $412 in all",
      "Where: This asset",
    ]);
  });
});

describe("where a brief was read, and when it was written", () => {
  it("names each record once, by its code or its kind", () => {
    const { brief } = written("1");
    const names = briefSources({
      ...brief,
      lines: [...brief.lines, ...brief.lines],
    });
    assert.deepEqual(names.map(sourceName), [
      "WO-a1",
      "This approval",
      "WO-w1",
    ]);
    for (const [kind, name] of [
      ["request", "The request"],
      ["pm", "The PM"],
      ["work_order", "Work order"],
    ] as const)
      assert.equal(sourceName({ kind, id: "x", code: null }), name);
  });

  it("says today at the site, or the day", () => {
    const now = new Date("2026-12-26T18:00:00.000Z");
    const at = (iso: string) => writtenText(iso, "America/Chicago", now);
    assert.equal(at("2026-12-26T13:58:00.000Z"), "Written today, 07:58");
    assert.equal(at("2026-12-26T05:58:00.000Z"), "Written Fri 25 Dec, 23:58");
  });
});

describe("asking Hum for them", () => {
  function hum(answer: unknown, status = 200) {
    const sent: [string, string | undefined, string | null, unknown][] = [];
    const api = createApprovalsApi(
      observeWrites(async (path, init) => {
        sent.push([
          String(path),
          init?.method,
          new Headers(init?.headers).get(AUTOMATIC_READ_HEADER),
          init?.body,
        ]);
        return Response.json(answer, { status });
      }),
    );
    return { api, sent };
  }

  const read = evidence("a1", {
    similar: [similar("00000000-0000-4000-8000-0000000000e1")],
  });

  it("marks a timer's reads, and a brief moves no Activity", async () => {
    const asked = hum(read);
    assert.deepEqual(await asked.api.evidence("a1", true), {
      ok: true,
      value: read,
    });
    await asked.api.evidence("a1");
    const path = "/api/work-order-approvals/a1/evidence";
    assert.deepEqual(asked.sent, [
      [path, "GET", "1", undefined],
      [path, "GET", null, undefined],
    ]);
    const before = writeSignal.current();
    const brief = hum(written("1"));
    assert.deepEqual(await brief.api.brief("a1", "1", true), {
      ok: true,
      value: written("1"),
    });
    assert.deepEqual(brief.sent, [
      [
        "/api/work-order-approvals/a1/brief",
        "POST",
        "1",
        '{"facts_version":"1"}',
      ],
    ]);
    assert.equal(writeSignal.current(), before);
  });

  it("refuses an answer it can't read", async () => {
    for (const body of [{}, { ...read, similar: [{ id: "x" }] }])
      assert.equal((await hum(body).api.evidence("a1")).ok, false);
    assert.equal(
      (
        await hum({ ai_on: true, ready: true, brief: "Approve it" }).api.brief(
          "a1",
          "1",
        )
      ).ok,
      false,
    );
  });
});
