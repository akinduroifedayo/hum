import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator, untranslatedWords } from "../src/index.ts";
import { forReader } from "../src/server.ts";

const t = createTranslator({ "demo.title": "QR labels" } as const);
const later = () => new Promise((done) => setTimeout(done, 5));

test("forReader keeps each reader's language across awaits", async () => {
  const [pseudoTitle, englishTitle] = await Promise.all([
    forReader("pseudo", async () => {
      await later();
      return t("demo.title");
    }),
    forReader("en", async () => {
      await later();
      return t("demo.title");
    }),
  ]);
  assert.deepEqual(untranslatedWords(pseudoTitle), []);
  assert.notEqual(pseudoTitle, "QR labels");
  assert.equal(englishTitle, "QR labels");
  assert.equal(t("demo.title"), "QR labels");
});

test("a perLanguage table follows the reader's language", async () => {
  const { perLanguage } = await import("../src/index.ts");
  const labels = perLanguage(() => ({ title: t("demo.title") }));
  const list = perLanguage(() => [t("demo.title")]);
  assert.equal(labels.title, "QR labels");
  const marked = forReader("pseudo", () => [
    labels.title,
    list[0],
    Object.values(labels)[0],
    list.map((x) => x)[0],
    list.length,
    "title" in labels,
  ]);
  assert.deepEqual(untranslatedWords(String(marked[0])), []);
  assert.equal(marked[0], marked[1]);
  assert.equal(marked[0], marked[2]);
  assert.equal(marked[0], marked[3]);
  assert.equal(marked[4], 1);
  assert.equal(marked[5], true);
  assert.deepEqual(Object.keys(labels), ["title"]);
  assert.equal(JSON.stringify(labels), '{"title":"QR labels"}');
});
