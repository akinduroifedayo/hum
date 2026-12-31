import assert from "node:assert/strict";
import { it } from "node:test";
import { parseSimilarFixSummary } from "../src/index.ts";

const id = (n: number) => `b0000000-0000-4000-8000-00000000000${n}`;
const fix = {
  id: id(1),
  code: "WO-1011",
  problem: "Leaking",
  cause: null,
  remedy: "Replaced",
  parts: [{ name: "Shaft seal", quantity: 1 }],
  worked_ms: 0,
  completed_at: "2026-08-12T10:00:00.000Z",
  other_asset: null,
};
const page = {
  document_id: id(8),
  version_id: id(9),
  title: "Pump service manual",
  number: 2,
  page: 42,
};
const claim = {
  about: "same_part",
  text: "The same part was used on 2 of 2 work orders.",
  work_order_ids: [id(1), id(2)],
  manual_page: page,
};
const body = (claims: unknown) => ({
  ai_on: true,
  ready: true,
  summary: {
    text: claim.text,
    written_at: "2026-08-20T07:58:00.000Z",
    ...(claims === undefined ? {} : { claims }),
    fixes: [fix, { ...fix, id: id(2), code: "WO-1012" }],
  },
});

it("reads each sentence with its work orders and its page, or no page", () => {
  const claims = [claim, { ...claim, about: "same_remedy", manual_page: null }];
  assert.deepEqual(
    parseSimilarFixSummary(body(claims)).summary?.claims,
    claims,
  );
});

it("reads an older server's lines, which name no sources", () => {
  assert.deepEqual(parseSimilarFixSummary(body(undefined)).summary?.claims, []);
});

it("reads which work orders were counted, all of them from an older server", () => {
  const countedIn = (counted: unknown) => {
    const answer = body([claim]);
    return parseSimilarFixSummary({
      ...answer,
      summary: { ...answer.summary, counted },
    }).summary?.counted;
  };
  assert.deepEqual(countedIn([id(2)]), [id(2)]);
  assert.deepEqual(countedIn(undefined), [id(1), id(2)]);
  for (const odd of [[id(3)], "all", [7]]) assert.throws(() => countedIn(odd));
});

for (const [what, over] of [
  ["a work order that isn't listed", { work_order_ids: [id(3)] }],
  ["no work order", { work_order_ids: [] }],
  ["a fact Hum doesn't count", { about: "root_cause" }],
  ["page 0", { manual_page: { ...page, page: 0 } }],
  ["half a page", { manual_page: { ...page, page: 1.5 } }],
  ["a page of no document", { manual_page: { ...page, document_id: "x" } }],
  ["nothing said about a page", { manual_page: undefined }],
] as const)
  it(`refuses a sentence with ${what}`, () =>
    assert.throws(() => parseSimilarFixSummary(body([{ ...claim, ...over }]))));

const evidence = {
  work_order_id: id(1),
  code: "WO-1011",
  problem: "Leaking",
  remedy: "Replaced",
  parts: [{ name: "Shaft seal", quantity: 1 }],
  manual_page: { ...page, names: "part" },
};

it("reads the work order with the same problem apart from the AI's lines, written or not", () => {
  for (const answer of [
    { ai_on: true, ready: false, summary: null },
    { ai_on: true, ready: true, summary: null },
    body([claim]),
  ]) {
    const parsed = parseSimilarFixSummary({
      ...answer,
      same_problem: evidence,
    });
    assert.deepEqual(parsed.same_problem, evidence);
    assert.deepEqual(
      parsed.summary?.claims ?? [],
      answer.summary ? [claim] : [],
    );
    assert.ok(!("same_problem" in parseSimilarFixSummary(answer)));
  }
});

for (const [what, over] of [
  ["no work order", { work_order_id: null }],
  ["a page for its cause", { manual_page: { ...page, names: "cause" } }],
  ["nothing said about a page", { manual_page: undefined }],
] as const)
  it(`refuses evidence with ${what}`, () =>
    assert.throws(() =>
      parseSimilarFixSummary({
        ...body([claim]),
        same_problem: { ...evidence, ...over },
      }),
    ));

it("refuses evidence with AI off, where Hum adds none", () => {
  assert.throws(() =>
    parseSimilarFixSummary({
      ai_on: false,
      ready: false,
      summary: null,
      same_problem: evidence,
    }),
  );
});
