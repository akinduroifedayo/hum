import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import {
  type DraftFixture,
  GOOD_ANSWER,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";
import { gatedAi, neverLate, setAi } from "./late-ai-race.ts";
import { count, noCloseOutRequired } from "./sync-harness.ts";

// A close-out draft whose answer comes back after AI was switched off (#1800).
// Close waits for a draft being written, so a late one must end, not hang.

describe("a close-out draft", () => {
  let f: DraftFixture;
  let ai: ReturnType<typeof gatedAi>;
  let drafts: ReturnType<typeof createCloseOutDrafts>;
  const set = (change: Parameters<typeof setAi>[3]) =>
    setAi(f.h.appPool, f.h.admin, f.site.id, change);

  before(async () => {
    f = await setUpDrafts();
    // Hum's own try on each recording fails, so the one asked for here counts.
    f.reply.next = "unreachable";
    // So that only a draft could hold Close.
    await noCloseOutRequired(f.h.pool, f.site.id);
  });
  after(() => f?.h.close());
  beforeEach(async () => {
    ai = gatedAi(f.h.appPool);
    ai.reply = () => GOOD_ANSWER;
    drafts = createCloseOutDrafts({ pool: f.h.appPool, gateway: ai.gateway });
    await set({ mode: "on" });
  });

  const recorded = async () => {
    const wo = await f.inProgress();
    await f.record(wo);
    return wo;
  };
  const typedWords = (text: string) => ({ key: "other", text });
  const drafted = async (wo: string) => {
    await drafts.retry(f.id("Dana"), wo);
    await drafts.idle();
    return f.draftOf(wo);
  };

  it("is never late, and nothing of it is kept", async () => {
    await neverLate({
      ai,
      feature: "structured_close_out",
      set,
      ask: async () => drafted(await recorded()),
      given: (draft: { state: string } | null) => draft?.state === "ready",
      kept: () =>
        count(
          f.h.pool,
          "SELECT count(*) AS n FROM closeout_draft WHERE proposal IS NOT NULL OR transcript IS NOT NULL",
        ),
    });
  });

  it("that is withheld doesn't hold the work: it closes by hand, and a fresh ask works", async () => {
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      const wo = await recorded();
      ai.at(moment, () => set({ mode: "off" }));
      const draft = await drafted(wo);
      assert.deepEqual(
        [draft?.state, draft?.failed_reason],
        ["failed", "ai_off"],
      );
      const typed = await f.call(
        "Dana",
        "PATCH",
        `/api/work-orders/${wo}/close-out`,
        {
          problem: typedWords("leaking"),
          cause: typedWords("wear"),
          remedy: typedWords("replaced"),
        },
      );
      assert.equal(typed.status, 200, JSON.stringify(typed.body));
      const done = await f.call(
        "Dana",
        "POST",
        `/api/work-orders/${wo}/complete`,
        {
          from: "in_progress",
        },
      );
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(done.body.closeout?.cause?.text, "wear", "what Dana typed");
      const closed = await f.call(
        "Supervisor",
        "POST",
        `/api/work-orders/${wo}/close`,
        { from: "complete" },
      );
      assert.equal(closed.status, 200, JSON.stringify(closed.body));
      await set({ mode: "on" });
    }
    const wo = await recorded();
    ai.at("afterHeaders", async () => {
      await set({ mode: "off" });
      await set({ mode: "on" });
    });
    assert.equal((await drafted(wo))?.state, "failed");
    assert.equal((await drafted(wo))?.state, "ready");
  });

  it("from before AI went off is hidden from its reader too, holds nothing, and can still be set aside", async () => {
    const wo = await recorded();
    assert.equal((await drafted(wo))?.state, "ready");
    await set({ mode: "off" });
    assert.equal(await f.draftOf(wo), null);
    assert.equal(
      await count(
        f.h.pool,
        "SELECT count(*) AS n FROM closeout_draft WHERE id = $1 AND state = 'ready'",
        [wo],
      ),
      1,
      "kept",
    );
    // A phone that held it may have "Dismiss and type instead" queued: that is
    // the person's own decision, and it takes nothing from the draft.
    const dismissed = await f.call(
      "Dana",
      "POST",
      `/api/work-orders/${wo}/close-out/draft/dismiss`,
      {},
    );
    assert.equal(dismissed.status, 200, JSON.stringify(dismissed.body));
  });
});
