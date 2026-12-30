import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { purchaseCopy as w } from "@hum/session";
import { recordTarget, rowTarget } from "../src/inbox/notifications.ts";
import { phonePurchases } from "../src/parts/purchase-order-api.ts";
import { purchaseTargetOf } from "../src/parts/purchase-target.ts";
import { platforms } from "./draw-part.ts";
import {
  notice,
  press,
  preview,
  request,
  settle,
} from "./phone-purchases-1357-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";

// What an automation rule suggested, from the Inbox to the request form
// (#1502). apps/server/test/automation-purchase-phone-1502.test.ts runs it
// against Hum itself.

const RUN = "run-1";
const suggested = {
  id: RUN,
  site_id: "site-1",
  part_id: "part-1",
  units: 7,
  suggested_by: { rule: "Seal kits", author: "Priya Sample" },
  request_id: null as string | null,
};
const row = {
  record_table: "automation_rule_run",
  record_id: RUN,
  code: "P-0045",
  title: "Mechanical seal, 45 mm",
  comment_id: null,
};

it("a suggestion's notice opens in the purchases window, and other records where they did", () => {
  const target = rowTarget(row, () => assert.fail("it is read from Hum"));
  assert.deepEqual(target, {
    kind: "open",
    table: "automation_rule_run",
    id: RUN,
    code: "P-0045",
    name: "Mechanical seal, 45 mm",
  });
  assert.deepEqual(
    recordTarget({ table: "automation_rule_run", id: RUN }, [], () => false)
      .kind,
    "open",
  );
  for (const [table, kind] of [
    ["automation_rule_run", "suggestion"],
    ["part_stock_alert", "stockAlert"],
    ["purchase_request", "request"],
    ["purchase_order", "order"],
    ["purchase_allocated_order", "allocation"],
  ] as const)
    assert.deepEqual(purchaseTargetOf({ table, id: "a" }), { kind, id: "a" });
  assert.deepEqual(
    purchaseTargetOf({ table: "purchase_order", id: "a", commentId: "c" }),
    { kind: "order", id: "a", commentId: "c" },
  );
  for (const table of ["automation_rule", "work_order", "asset", "pm"])
    assert.equal(purchaseTargetOf({ table, id: "a" }), null);
  // The rule itself opens on its own page, not in this window (#1760).
  assert.deepEqual(
    rowTarget({ ...row, record_table: "automation_rule" }, () => false),
    { ...target, table: "automation_rule" },
  );
});

it("takes only the suggestion it asked for, at the site it asked", async () => {
  let answer: object = suggested;
  let status = 200;
  const asked: string[] = [];
  const api = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async (url, init) => {
      asked.push(`${init.method} ${new URL(url).pathname}`);
      return Response.json({ suggestion: answer }, { status });
    },
  });
  const read = () =>
    api.suggestion("site-1", RUN, new AbortController().signal);
  assert.deepEqual(await read(), { kind: "ok", value: suggested });
  assert.deepEqual(asked, [
    `GET /api/sites/site-1/purchase-suggestions/${RUN}`,
  ]);
  for (const wrong of [{ site_id: "site-2" }, { id: "run-2" }]) {
    answer = { ...suggested, ...wrong };
    assert.deepEqual(await read(), { kind: "unreachable" });
  }
  status = 404;
  assert.equal((await read()).kind, "refused");
});

for (const platform of platforms)
  describe(`${platform}: a rule's suggestion that didn't go through`, () => {
    /** The window over these answers to reading the suggestion, in turn. */
    const opened = (...reads: object[]) => {
      const sent: { operation_id?: string }[] = [];
      let read = 0;
      const shown = notice(
        {
          suggestion: async () => reads[read++] ?? assert.fail("read again"),
          preview,
          submit: async (_: string, body: object) => {
            sent.push(body);
            return { kind: "refused", error: "unavailable" };
          },
          record: async () => ({ kind: "ok", value: request() }),
        },
        { kind: "suggestion", id: RUN },
      )(platform);
      const lines = async (...steps: ReturnType<typeof press>[]) => {
        await settle(shown);
        for (const step of steps) {
          step(shown);
          await settle(shown);
        }
        return heard(shown.drawn);
      };
      return { lines, sent, reads: () => read };
    };
    const ok = (over: object = {}) => ({
      kind: "ok",
      value: { ...suggested, ...over },
    });
    const choose = [press("Main store"), press("Example Seal Supply")];

    it("says it didn't load, and reads it again when asked", async () => {
      const at = opened({ kind: "unreachable" }, ok());
      const failed = await at.lines();
      assert.ok(failed.includes("This purchase didn’t load."), String(failed));
      assert.ok(!failed.includes(w.denied));
      assert.equal(at.reads(), 1);
      const lines = await at.lines(press(w.retry));
      assert.ok(lines.includes(`${w.units} = 7`), lines.join(" | "));
      assert.deepEqual(at.sent, []);
    });

    it("keeps the form after a refusal while the match is still open", async () => {
      // The second read gets no answer, which says nothing about the match.
      const at = opened(ok(), { kind: "unreachable" });
      const lines = await at.lines(...choose, press(w.submit));
      assert.ok(
        lines.includes(
          "This change didn’t go through. Check what you entered and try again.",
        ),
        lines.join(" | "),
      );
      assert.ok(lines.includes("[Main store, A1] chosen"), lines.join(" | "));
      assert.equal(at.reads(), 2);
      assert.deepEqual(
        at.sent.map((body) => body.operation_id),
        [RUN],
      );
    });

    it("goes to the request someone else submitted first", async () => {
      const at = opened(ok(), ok({ request_id: "request-1" }));
      const lines = await at.lines(...choose, press(w.submit));
      assert.ok(lines.includes("PR-0012"), lines.join(" | "));
      assert.ok(!lines.some((line) => line.startsWith(`[${w.submit}]`)));
      assert.equal(at.sent.length, 1);
    });
  });
