import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { createCaller } from "../src/api-call.ts";
import { purchaseProblem } from "../src/purchase-stock-alert.ts";

// The page can't mount without a DOM, so its wiring is read from the source.
const live = readFileSync(
  new URL("../src/LivePurchases.tsx", import.meta.url),
  "utf8",
).replace(/\s+/g, " ");

const problemOf = async (answer: () => Promise<Response>) => {
  const result = await createCaller(answer, () => null)(
    "/purchases",
    { method: "GET" },
    (body) => body,
  );
  assert.ok(!result.ok);
  return purchaseProblem(result.error);
};
const status = (code: number) => async () =>
  new Response("{}", { status: code });

describe("Purchases that don't load (#1353)", () => {
  it("tells a refusal from a load that failed", async () => {
    for (const code of [401, 403, 404])
      assert.equal(await problemOf(status(code)), "refused", String(code));
    for (const code of [408, 429, 500, 503])
      assert.equal(await problemOf(status(code)), "failed", String(code));
    const offline = async () => {
      throw new TypeError("no connection");
    };
    assert.equal(await problemOf(offline), "failed");
  });

  it("says what didn't load in one sentence", () => {
    assert.equal(t("web.purchases.loadFailed"), "Purchases didn’t load.");
    assert.equal(t("web.purchases.moreFailed"), "More purchases didn’t load.");
    assert.equal(t("web.purchases.recordFailed"), "This purchase didn’t load.");
    for (const problem of ["failed", "missing"])
      assert.match(live, new RegExp(`${problem} === "refused" \\? w\\.denied`));
  });

  it("keeps the rows when the next page fails, and drops them on a refusal", () => {
    assert.match(
      live,
      /if \(problem === "failed"\) \{ setMoreFailed\(true\); return; \} setQueue\(undefined\);/,
    );
  });

  it("never shows another purchase in place of the one that didn't load", () => {
    assert.match(live, /const row = missing \? undefined :/);
    assert.match(live, /"none" && !missing && online/);
  });
});
