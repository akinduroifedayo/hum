import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import * as session from "@hum/session";
import { requestRefusal } from "../src/inbox/copy.ts";
import { requestSuggestionsApi } from "../src/requests/api.ts";
import type { RequestsInbox } from "../src/requests/model.ts";
import type { PhoneRequests } from "../src/requests/RequestsSection.tsx";
import type { useSuggestions } from "../src/requests/useSuggestions.ts";
import { type Look, platforms } from "./draw-part.ts";
import { at, heard, tap, typeIn } from "./phone-requests-1358-draw.ts";
import {
  NOW,
  orders,
  request,
  suggested,
  suggestion,
} from "./phone-requests-1358-samples.ts";
import { type Drawn, h, mount } from "./render-bar.ts";

// A phone that holds Hum's suggestions for waiting requests while an Admin
// withdraws them (#1800): the shipped hook, its API, the list and the open
// request. Only Hum is a stand-in. Invented data.

const [ONE, TWO] = [request(1).id, request(2).id];
const HUMS = suggestion(1, { related_request_id: TWO });

/** A signed-in Planner's phone with one suggestion, and the screens over it. */
function phone(t: TestContext, look: Look = {}) {
  const hum = {
    on: true,
    status: 200,
    hold: false,
    reads: [] as string[],
  };
  const held: (() => void)[] = [];
  const fetch = async (url: string) => {
    const id = /requests\/([^/]+)\/suggestion$/.exec(url)?.[1] ?? "";
    hum.reads.push(id);
    const { on, status } = hum;
    if (hum.hold) await new Promise<void>((go) => held.push(go));
    return status === 200
      ? Response.json({ suggestion: on && id === ONE ? HUMS : null })
      : Response.json({ error: "not_found" }, { status });
  };
  let moved: (state: string) => void = () => {};
  const decided: [string, Record<string, unknown>][] = [];
  const base = suggested();
  const now = { online: true, syncedAt: 1 as number | null };
  let shown: PhoneRequests["suggestions"] = {};
  const screen = mount(
    {
      platform: "ios",
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
      mayBeEmpty: true,
    },
    // Any part that draws what it holds.
    "approvals/ApprovalScreen.tsx",
    "Pair",
    {
      ...session,
      requestSuggestionsApi: (server: string) =>
        requestSuggestionsApi(server, { fetch }),
      AppState: {
        addEventListener: (_: string, listener: typeof moved) => {
          moved = listener;
          return { remove() {} };
        },
      },
    },
    ["requests/useSuggestions.ts"],
  );
  t.after(() => screen.unmount());
  const sheet = at("RequestsSection.tsx", "RequestSheet", look);
  const section = at("RequestsSection.tsx", "RequestsSection", look);
  const requests = (): PhoneRequests => ({
    ...base,
    suggestions: shown,
    decide: (id, decision) => decided.push([id, { ...decision }]),
  });
  let changed = false;
  let open = {} as Drawn;
  const draw = async () => {
    for (let turn = 0; turn < 4; turn += 1) {
      screen.show((named) => ({
        children: h(() => {
          shown = (named("useSuggestions") as typeof useSuggestions)(
            "https://hum.test",
            "token",
            "s1",
            base.data as RequestsInbox,
            now.online,
            now.syncedAt,
          );
          return null;
        }),
      }));
      await new Promise((resolve) => setImmediate(resolve));
    }
    open = sheet({
      row: base.data.rows[0],
      requests: requests(),
      now: NOW,
      onChanged: (is: boolean) => {
        changed = is;
      },
      onDone: () => {},
      onOpenOrder: () => {},
    });
  };
  return {
    hum,
    decided,
    draw,
    async sync() {
      now.syncedAt = (now.syncedAt ?? 0) + 1;
      await draw();
    },
    async online(online: boolean) {
      now.online = online;
      await draw();
    },
    async app(...states: string[]) {
      for (const state of states) moved(state);
      await draw();
    },
    async release() {
      for (const go of held.splice(0)) go();
      await draw();
    },
    async tap(label: string) {
      tap(open, label);
      await draw();
    },
    async type(label: string, text: string) {
      typeIn(open, label, text);
      await draw();
    },
    sheet: () => heard(open).join("\n"),
    list: () =>
      heard(
        section({ requests: requests(), now: NOW, onOpen: () => {} }),
      ).filter((line) => line.startsWith("[")),
    changed: () => changed,
    /** The option a screen reader says is chosen. */
    chosen: () => heard(open).filter((line) => line.endsWith(" chosen")),
  };
}
const SUGGESTED = /Hum.s suggestion|The noise gets louder under load/;
const PRIORITY = /Priority \d · Crit/;
const APPROVE = "Approve into work order";
const MERGE = "Merge into a work order";
const CREATE = "Approve and create work order";
const pick = (urgency: "high" | "low") =>
  `${session.urgencyLabels[urgency]}, ${session.urgencyLines[urgency]}`;
const high = `[${pick("high")}] chosen`;
const match = new RegExp(`${orders[0]?.code}.*chosen`);

describe("request triage on a phone while suggestions are withdrawn", () => {
  for (const platform of platforms)
    it(`drops one it downloaded before Requests was opened, with the next sync (${platform})`, async (t) => {
      const on = phone(t, { platform });
      await on.draw();
      assert.deepEqual(on.hum.reads.sort(), [ONE, TWO].sort());
      assert.match(on.list().join("\n"), /High/);
      on.hum.on = false;
      await on.app("background", "active");
      await on.sync();
      assert.doesNotMatch(on.list().join("\n"), /High|Likely/);
      assert.doesNotMatch(on.sheet(), SUGGESTED);
      await on.tap(APPROVE);
      assert.ok(!on.chosen().includes(high));
      assert.doesNotMatch(on.sheet(), PRIORITY);
    });

  it("empties an urgency nobody picked in the open form, and keeps what was typed", async (t) => {
    const on = phone(t);
    await on.draw();
    await on.tap(APPROVE);
    assert.ok(on.chosen().includes(high));
    assert.match(on.sheet(), PRIORITY);
    assert.equal(on.changed(), false);
    on.hum.on = false;
    await on.sync();
    assert.ok(!on.chosen().includes(high));
    assert.doesNotMatch(on.sheet(), PRIORITY);
    assert.equal(on.changed(), false, "a withdrawal is nobody's change");
    await on.tap(CREATE);
    assert.equal(on.decided.length, 0);
    assert.match(on.sheet(), /Pick an urgency to approve/);
    await on.type("Title", "Check the drive end");
    await on.tap(pick("low"));
    await on.tap(CREATE);
    const [, sent] = on.decided.at(-1) ?? assert.fail();
    assert.deepEqual(
      [sent.title, sent.urgency, "suggestion_id" in sent],
      ["Check the drive end", "low", false],
    );
  });

  it("keeps the same urgency when the person tapped it, and says it was theirs", async (t) => {
    const on = phone(t);
    await on.draw();
    await on.tap(APPROVE);
    await on.tap(pick("high"));
    await on.tap(CREATE);
    on.hum.on = false;
    await on.sync();
    assert.ok(on.chosen().includes(high));
    await on.tap(CREATE);
    assert.deepEqual(
      on.decided.map(([, sent]) => [
        sent.urgency,
        sent.suggestion_id,
        sent.own_choice,
      ]),
      [
        ["high", HUMS.id, true],
        ["high", undefined, undefined],
      ],
    );
  });

  it("empties a target and a related request only Hum suggested, and keeps the person's", async (t) => {
    const on = phone(t);
    await on.draw();
    await on.tap(MERGE);
    assert.match(on.chosen().join("\n"), match);
    const also = /\[(Also merge[^\]]*)\]/.exec(on.sheet())?.[1];
    assert.ok(also);
    await on.tap(also);
    on.hum.on = false;
    await on.sync();
    assert.doesNotMatch(on.chosen().join("\n"), match);
    assert.doesNotMatch(on.sheet(), /Also merge/);

    const own = phone(t);
    await own.draw();
    await own.tap(MERGE);
    const row = /\[([^\]]*WO-1042[^\]]*)\] chosen/.exec(own.sheet())?.[1];
    assert.ok(row);
    await own.tap(row);
    own.hum.on = false;
    await own.sync();
    assert.match(own.chosen().join("\n"), /WO-1042/);
    await own.tap("Merge into WO-1042");
    assert.deepEqual(own.decided, [
      [ONE, { kind: "merge", work_order_id: orders[0]?.id }],
    ]);
  });

  it("fills in nothing with no connection, or back in view, until Hum has answered", async (t) => {
    const on = phone(t);
    await on.draw();
    await on.tap(APPROVE);
    await on.online(false);
    assert.ok(!on.chosen().includes(high));
    await on.online(true);
    assert.ok(on.chosen().includes(high), "it is still given");
    on.hum.hold = true;
    await on.app("inactive", "active");
    assert.ok(on.chosen().includes(high), "a glance away isn't leaving");
    await on.app("background", "active");
    assert.ok(!on.chosen().includes(high));
    await on.release();
    assert.ok(on.chosen().includes(high));
  });

  it("isn't brought back by an answer from before, and returns with AI beside the person's choice", async (t) => {
    const on = phone(t);
    await on.draw();
    await on.tap(APPROVE);
    on.hum.hold = true;
    await on.sync();
    on.hum.on = false;
    await on.app("background", "active");
    await on.release();
    await on.release();
    assert.ok(!on.chosen().includes(high));
    await on.tap(pick("low"));
    on.hum.hold = false;
    on.hum.on = true;
    await on.sync();
    assert.match(on.sheet(), SUGGESTED);
    assert.ok(on.chosen().includes(`[${pick("low")}] chosen`));
  });

  it("checks a saved suggestion and retries one empty read with each sync", async (t) => {
    const on = phone(t);
    await on.draw();
    on.hum.reads.length = 0;
    await on.sync();
    assert.deepEqual(on.hum.reads.splice(0), [ONE, TWO]);
    const read = requestSuggestionsApi("https://hum.test", {
      fetch: async () => Response.json({ error: "not_found" }, { status: 404 }),
    });
    assert.deepEqual(await read("token", "s1", ONE), {
      kind: "refused",
      error: "not_found",
    });
  });

  it("starts with none while AI is off", async (t) => {
    const on = phone(t);
    on.hum.on = false;
    await on.draw();
    assert.doesNotMatch(on.sheet(), SUGGESTED);
  });

  it("says what to pick when Hum kept a queued default for the person", () => {
    const why = (detail: string) =>
      requestRefusal({ reason: "invalid", detail } as never);
    assert.equal(why("urgency_invalid"), "Pick an urgency to approve.");
    assert.equal(
      why("work_order_id_invalid"),
      "Pick the work order to merge into.",
    );
  });

  it("explains a refused joint merge without assuming either request was decided", () => {
    assert.equal(
      requestRefusal({
        reason: "invalid",
        detail: "related_request_unavailable",
      } as never),
      "You can’t merge the two requests together. Decide again on this request.",
    );
  });
});
