import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { createCaller } from "../src/api-call.ts";
import { purchaseProblem } from "../src/purchase-stock-alert.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  type Props,
} from "./drive-component.ts";

const { PurchasesNotLoaded } = await import("../src/LivePurchases.tsx");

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
    assert.equal(t("web.purchases.loadFailed"), "Couldn’t load purchases");
    assert.equal(
      t("web.purchases.moreFailed"),
      "Couldn’t load more purchases.",
    );
    assert.equal(t("web.purchases.recordFailed"), "This purchase didn’t load.");
    assert.match(
      live,
      /missing === "refused" \? t\("web\.report-combined\.problem\.gone"\)/,
    );
    assert.match(live, /<PurchasesNotLoaded problem=\{failed\}/);
  });

  /** What the list's place says, and how often it was asked to try again. */
  const notLoaded = (problem: "failed" | "refused") => {
    let tries = 0;
    const tree = mount(
      PurchasesNotLoaded as Drawn["type"],
      {
        problem,
        onRetry: () => tries++,
      } as Props,
    ).tree();
    const texts = elements(tree)
      .filter((element) => ["h2", "p"].includes(String(element.type)))
      .map((element) => element.props.children);
    button(tree, "Try again").props.onClick();
    assert.equal(tries, 1);
    assert.equal(one(tree, "div").props.role, "alert");
    return texts;
  };

  it("asks for a second try when the list fails", () => {
    assert.deepEqual(notLoaded("failed"), [
      "Couldn’t load purchases",
      "Check your connection and try again.",
    ]);
  });

  it("says who can help when the list is refused, not to check a connection", () => {
    assert.deepEqual(notLoaded("refused"), [
      "These records aren’t available to you. Ask an Admin for access.",
    ]);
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
