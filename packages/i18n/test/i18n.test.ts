import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createTranslator,
  currentLocale,
  inLocale,
  pseudo,
  untranslatedWords,
} from "../src/index.ts";

const t = createTranslator({
  "demo.title": "Work orders",
  "demo.greeting": "Hello, {name}",
  "demo.count": {
    one: "{count} work order at {site}",
    other: "{count} work orders at {site}",
  },
} as const);

test("a key reads its English words", () => {
  assert.equal(t("demo.title"), "Work orders");
});

test("slots fill from params", () => {
  assert.equal(t("demo.greeting", { name: "Ada" }), "Hello, Ada");
});

test("a plural picks its form from count", () => {
  assert.equal(
    t("demo.count", { count: 1, site: "North" }),
    "1 work order at North",
  );
  assert.equal(
    t("demo.count", { count: 0, site: "North" }),
    "0 work orders at North",
  );
  assert.equal(
    t("demo.count", { count: 3, site: "North" }),
    "3 work orders at North",
  );
});

test("types refuse an unknown key and missing or extra params", () => {
  // @ts-expect-error unknown key
  t("demo.nope");
  // @ts-expect-error missing params
  t("demo.greeting");
  // @ts-expect-error wrong slot name
  t("demo.greeting", { who: "Ada" });
  // @ts-expect-error a message with no slots takes no params
  t("demo.title", { name: "Ada" });
  // @ts-expect-error count is a number
  t("demo.count", { count: "1", site: "North" });
});

test("the test language marks catalog words and leaves values as given", () => {
  const marked = inLocale("pseudo", () => t("demo.greeting", { name: "Ada" }));
  assert.equal(marked, "⟦Ĥéľľó, Ada⟧");
  assert.deepEqual(untranslatedWords(marked), []);
  assert.equal(currentLocale(), "en");
});

test("untranslatedWords finds words outside a test-language message", () => {
  assert.deepEqual(untranslatedWords(`${pseudo("Work orders")} Due today`), [
    "Due",
    "today",
  ]);
  assert.deepEqual(untranslatedWords("WO-0001 · 12"), ["WO"]);
});

test("inLocale puts the language back when the render throws", () => {
  assert.throws(() =>
    inLocale("pseudo", () => {
      throw new Error("render failed");
    }),
  );
  assert.equal(currentLocale(), "en");
});
