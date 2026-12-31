import assert from "node:assert/strict";
import { it } from "node:test";
import type { SimilarFixSummary } from "@hum/session";
import {
  followSummary,
  type SummaryShown,
  summaryShelf,
} from "../src/work-orders/similar-summary.ts";

const WO = "a0000000-0000-4000-8000-00000000000a";

/** Access to a manual can end while a phone has no signal, so it keeps none. */
it("keeps the lines for no signal, and nothing of the manual behind them", async () => {
  const files = new Map<string, Map<string, string>>();
  const shelf = summaryShelf((name) => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      getItemSync: (key) => data.get(key) ?? null,
      setItemSync: (key, value) => data.set(key, value),
      clearSync: () => data.clear(),
    };
  });
  const scope = {
    server: "http://hum.test",
    personId: "p",
    siteId: "s",
    access: "a",
  };
  const text = "The same part was used on 2 of 2 work orders.";
  const value: SimilarFixSummary = {
    ai_on: true,
    ready: true,
    same_problem: {
      work_order_id: "b0000000-0000-4000-8000-000000000001",
      code: "WO-1011",
      problem: "Leaking",
      remedy: "Replaced",
      parts: [],
      manual_page: {
        document_id: "d0000000-0000-4000-8000-000000000001",
        version_id: "e0000000-0000-4000-8000-000000000001",
        title: "Pump service manual",
        number: 1,
        page: 42,
        names: "part",
      },
    },
    summary: {
      text,
      written_at: "2026-08-20T07:58:00.000Z",
      claims: [
        {
          about: "same_part",
          text,
          work_order_ids: ["b0000000-0000-4000-8000-000000000001"],
          manual_page: {
            document_id: "d0000000-0000-4000-8000-000000000001",
            version_id: "e0000000-0000-4000-8000-000000000001",
            title: "Pump service manual",
            number: 1,
            page: 42,
          },
        },
      ],
      counted: [],
      fixes: [],
    },
  };
  const shown = await new Promise<SummaryShown>((show) =>
    followSummary({
      summaries: {
        api: {
          read: async () => ({ kind: "ok", value }),
          write: async () => assert.fail("already written"),
        },
        open: () => shelf.open(scope),
      },
      id: WO,
      list: "[]",
      copy: () => "copy",
      show,
    }),
  );
  assert.deepEqual(shown, { text, written_at: value.summary?.written_at });
  assert.equal(shelf.open(scope).read(WO, "copy")?.text, text);
  const stored = [...files.values()]
    .flatMap((data) => [...data.values()])
    .join();
  assert.match(stored, /same part/);
  assert.doesNotMatch(stored, /manual|same_problem|WO-1011|d0000000|e0000000/i);
});
