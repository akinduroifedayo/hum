import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  creditedWords,
  nameByOf,
  titleByOf,
  titleFromRequest,
  wordsByText,
} from "../src/index.ts";

const LINE = { agent_name: "Line Watch", kind: "integration" } as const;

describe("whose words these are (#1475)", () => {
  it("writes the kind and name after the words, and a person's unchanged", () => {
    assert.equal(wordsByText(LINE), "by Integration Line Watch");
    assert.equal(
      creditedWords("Bearing is hot", LINE),
      "Bearing is hot · by Integration Line Watch",
    );
    assert.equal(creditedWords("Bearing is hot", undefined), "Bearing is hot");
  });

  it("cuts the words and never the name", () => {
    const title = titleFromRequest("Vibration on the outfeed ".repeat(8));
    const said = creditedWords(title, LINE, 50);
    assert.equal(said.length, 50);
    assert.ok(said.endsWith("… · by Integration Line Watch"), said);
    const longer = { ...LINE, agent_name: "Line Watch ".repeat(8).trim() };
    assert.ok(creditedWords(title, longer, 50).endsWith(longer.agent_name));
    assert.equal(creditedWords("a".repeat(60), undefined, 50).length, 50);
  });

  it("reads nothing from an older server or an answer that isn't a program", () => {
    for (const by of [
      undefined,
      null,
      "Line Watch",
      { agent_name: "Line Watch" },
      { ...LINE, kind: "person" },
    ]) {
      assert.deepEqual(titleByOf({ title_by: by }), {});
      assert.deepEqual(nameByOf({ name_by: by }), {});
    }
    assert.deepEqual(titleByOf({ title_by: { ...LINE, extra: 1 } }), {
      title_by: LINE,
    });
  });
});
