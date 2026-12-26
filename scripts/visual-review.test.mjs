import assert from "node:assert/strict";
import test from "node:test";
import { checkReview } from "./visual-review.mjs";

const head = "a".repeat(40);
const pass = `Visual review | Web | PASS | ${head} | GPT-6.3 Astra | https://example.org/screens | https://example.org/video`;
const ios = pass
  .replace("Web", "iOS")
  .replace("GPT-6.3 Astra", "Claude Opus 5.6");

test("keeps the before and after first and accepts distinct platform reviews", () => {
  checkReview(
    ["![Before](image)", pass, ios, pass.replace("Web", "Android")].join(
      "\r\n",
    ),
    head,
  );
  checkReview("Visual review | None | Index-only migration", head);
});
test("a missing, stale, duplicate or incomplete review blocks shipping", () => {
  for (const body of [
    null,
    "Visual review | None | concrete reason",
    "Visual review | None | PENDING",
    `<!--\n${pass}\n-->`,
    `~~~md\n${pass}\n~~~`,
    `    ${pass}`,
    `${pass}\n- Visual review | iOS | FAIL`,
    `${pass}\nvisual review| iOS | FAIL`,
    "",
    "Visual review | None | ",
    "Visual review | None | TODO",
    `${pass}\n${pass}`,
    `${pass}\nVisual review | None | docs`,
    `${pass}\n${ios.replace("PASS", "BLOCKED")}`,
    pass.replace("PASS", "FAIL"),
    pass.replace(head, "b".repeat(40)),
    pass.replace("GPT-6.3 Astra", "Other"),
    pass.replace("https://example.org/screens", ""),
    pass.replace("/video", "/screens"),
    pass.split(" | ").slice(0, -1).join(" | "),
  ]) {
    assert.throws(() => checkReview(body, head), Error, String(body));
  }
});
