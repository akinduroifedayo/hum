import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { SimilarFix, SimilarFixSummary } from "@hum/session";
import { SUMMARY_WAIT_MS, writtenLine } from "../src/similar-fixes-model.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import {
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { SimilarFixes, SimilarSummary } = await import(
  "../src/work-orders/SimilarFixes.tsx"
);

const SITE = "50000000-0000-4000-8000-000000000001";
const OPEN = "a0000000-0000-4000-8000-00000000000a";
const fix = (n: number, over: Partial<SimilarFix> = {}): SimilarFix => ({
  id: `b0000000-0000-4000-8000-00000000000${n}`,
  code: `WO-101${n}`,
  problem: "Belt slips",
  cause: "Worn belt",
  remedy: "Belt replaced",
  parts: [],
  worked_ms: 40 * 60_000,
  completed_at: "2026-08-12T10:00:00.000Z",
  other_asset: null,
  ...over,
});
const FIXES = [fix(1), fix(2)];
const TEXT =
  "The same cause was recorded on 2 of 2 work orders. Work usually took about 40 min.";
const AT = "2026-08-20T07:58:00.000Z";
const written = (fixes = FIXES, text = TEXT): SimilarFixSummary => ({
  ai_on: true,
  ready: true,
  // As the server sends it: equal to the list on screen, never the same object.
  summary: {
    text,
    written_at: AT,
    claims: [],
    counted: fixes.map(({ id }) => id),
    fixes: structuredClone(fixes),
  },
});
const OFF: SimilarFixSummary = { ai_on: false, ready: false, summary: null };
const UNWRITTEN: SimilarFixSummary = {
  ai_on: true,
  ready: true,
  summary: null,
};
const DOWN = { ok: false, error: { error: "no_connection" } };

const land = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function open() {
  type Asked = {
    call: string;
    id: string;
    answer: (r: unknown) => Promise<void>;
  };
  const asked: Asked[] = [];
  const opened: string[] = [];
  const ask = (call: string) => (id: string) =>
    new Promise((done) =>
      asked.push({
        call,
        id,
        answer: (result) => {
          const answer = result as SimilarFixSummary;
          done("ready" in answer ? { ok: true, value: answer } : result);
          return land();
        },
      }),
    );
  const props: Props = {
    api: {
      similarFixSummary: ask("read"),
      writeSimilarFixSummary: ask("write"),
    },
    workOrderId: OPEN,
    siteId: SITE,
    fixes: FIXES,
    timeZone: "UTC",
    onOpen: (id: string) => opened.push(id),
  };
  const lines = mount(SimilarSummary as (props: Props) => unknown, props);
  lines.tree();
  const names = () => elements(lines.tree()).map(nameOf);
  return {
    asked,
    opened,
    props,
    lines,
    bars: () => names().filter((name) => name === "span").length,
    text: () =>
      elements(lines.tree())
        .find((e) => nameOf(e) === "p")
        ?.props.children.at(-1) ?? null,
    answer: (at: number, result: unknown) => asked[at]?.answer(result),
  };
}

describe("the AI lines over similar past fixes", () => {
  beforeEach(() =>
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse(AT) }),
  );
  afterEach(() => {
    unmountAll();
    mock.timers.reset();
  });

  it("sit on top of a list that is already there, and only on one with fixes", async () => {
    for (const fixes of [FIXES, []]) {
      const panel = mount(SimilarFixes as (props: Props) => unknown, {
        api: { similarFixes: async () => ({ ok: true, value: fixes }) },
        workOrderId: OPEN,
        siteId: SITE,
        scope: { kind: "asset" },
        timeZone: "UTC",
        online: true,
        onOpen: () => {},
      });
      panel.tree();
      await land();
      const drawn = elements(panel.tree()).map(nameOf);
      assert.equal(drawn.filter((name) => name === "li").length, fixes.length);
      assert.equal(drawn.includes("SimilarSummary"), fixes.length > 0);
      if (fixes.length)
        assert.ok(drawn.indexOf("SimilarSummary") < drawn.indexOf("ul"));
    }
  });

  it("read AI, then the words, then each listed code as a link and when", async () => {
    const { answer, asked, bars, lines, opened } = open();
    await answer(0, written());
    assert.equal(asked.length, 1);
    assert.equal(bars(), 1);
    const drawn = elements(lines.tree());
    assert.deepEqual(drawn.map(nameOf), [
      "div",
      "p",
      "AiMark",
      "div",
      "span",
      "a",
      "a",
      "time",
    ]);
    assert.equal(one(lines.tree(), "AiMark").props.children, "AI");
    assert.equal(drawn[1]?.props.children.at(-1), TEXT);
    assert.equal(drawn[4]?.props.children, "From");
    const links = drawn.filter((e) => nameOf(e) === "a");
    assert.deepEqual(
      links.map(({ props }) => [props.children, props.href]),
      FIXES.map(({ code, id }) => [code, `/?work-order=${id}&site=${SITE}`]),
    );
    assert.equal(
      one(lines.tree(), "time").props.children,
      "Written today, 07:58",
    );
    links[1]?.props.onClick({ button: 0, preventDefault: () => {} });
    assert.deepEqual(opened, [FIXES[1]?.id]);
  });

  it("hold their place with two bars only while Hum writes", async () => {
    const { answer, asked, bars, lines, text } = open();
    assert.equal(lines.tree(), null);
    await answer(0, UNWRITTEN);
    assert.equal(bars(), 2);
    assert.deepEqual(
      asked.map(({ call }) => call),
      ["read", "write"],
    );
    await answer(1, written());
    assert.equal(text(), TEXT);
  });

  it("give up after three seconds, and a late answer changes nothing", async () => {
    const { answer, bars, lines } = open();
    mock.timers.tick(1000);
    await answer(0, UNWRITTEN);
    mock.timers.tick(SUMMARY_WAIT_MS - 1001);
    assert.equal(bars(), 2);
    mock.timers.tick(1);
    assert.equal(lines.tree(), null);
    await answer(1, written());
    assert.equal(lines.tree(), null);
  });

  for (const [why, answers] of [
    ["AI is off", [OFF]],
    ["Hum can't be reached", [DOWN]],
    ["the AI gives nothing", [UNWRITTEN, UNWRITTEN]],
    ["the AI is switched off meanwhile", [UNWRITTEN, OFF]],
    ["the connection drops meanwhile", [UNWRITTEN, DOWN]],
    ["they are of a list with other work", [written([fix(1)])]],
    [
      "they are of the same work as it read before",
      [written([fix(1), fix(2, { cause: "Pulley out of line" })])],
    ],
  ] as const)
    it(`leave no trace when ${why}`, async () => {
      const { answer, asked, lines } = open();
      for (const [at, result] of answers.entries()) await answer(at, result);
      assert.equal(lines.tree(), null);
      assert.equal(asked.length, answers.length);
    });

  for (const [what, over] of [
    ["work order", { workOrderId: "c", fixes: [fix(3)] }],
    ["list", { fixes: [fix(3)] }],
    ["session", { api: null, fixes: [fix(3)] }],
  ] as const)
    it(`of another ${what} never show, on time or late`, async () => {
      const { answer, asked, lines, props, text } = open();
      await answer(0, UNWRITTEN);
      const api = "api" in over ? { ...props.api } : props.api;
      lines.update({ ...props, ...over, api });
      assert.equal(lines.tree(), null);
      await answer(1, written());
      assert.equal(lines.tree(), null);
      await answer(2, written([fix(3)], "Its own words."));
      assert.equal(text(), "Its own words.");
      assert.equal(asked.length, 3);
    });

  it("go at once when the list under them is replaced", async () => {
    const { answer, lines, props, text } = open();
    await answer(0, written());
    assert.equal(text(), TEXT);
    lines.update({ ...props, fixes: [fix(3)] });
    assert.equal(lines.tree(), null);
  });

  it("say the day once it isn't today, at the site", () => {
    const later = new Date("2026-08-21T12:00:00.000Z");
    assert.equal(
      writtenLine(AT, "America/Chicago", later),
      "Written 20 Aug 2026, 02:58",
    );
  });
});

it("reads and writes at the list's own address, and refuses what it can't read", async () => {
  const seen: string[] = [];
  const api = (body: unknown) =>
    createWorkOrdersApi(async (path, init) => {
      seen.push(`${init?.method} ${path}`);
      return Response.json(body);
    });
  assert.deepEqual(await api(written()).similarFixSummary(OPEN), {
    ok: true,
    value: written(),
  });
  await api(OFF).writeSimilarFixSummary(OPEN);
  const path = `/api/work-orders/${OPEN}/similar-fixes/summary`;
  assert.deepEqual(seen, [`GET ${path}`, `POST ${path}`]);
  const nothing = { ai_on: true, ready: false, summary: null };
  assert.deepEqual(await api(nothing).similarFixSummary(OPEN), {
    ok: true,
    value: nothing,
  });
  const { summary } = written();
  for (const odd of [
    { ...written(), summary: { text: 1, written_at: AT, fixes: [] } },
    { ready: true, summary },
    { ready: false, summary: null },
    { ai_on: "yes", ready: false, summary: null },
    { ai_on: false, ready: true, summary: null },
    { ai_on: false, ready: false, summary },
    { ai_on: true, ready: false, summary },
  ])
    assert.equal(
      (await api(odd).similarFixSummary(OPEN)).ok,
      false,
      JSON.stringify(odd),
    );
});
