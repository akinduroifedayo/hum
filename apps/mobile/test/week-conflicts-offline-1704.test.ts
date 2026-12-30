import assert from "node:assert/strict";
import { it } from "node:test";
import * as session from "@hum/session";
import { mount } from "./render-bar.ts";

const clear = session.weekConflictsAnswerOf({
  time: [],
  parts: [],
  work_orders: [],
  people: [],
});
type Answer = { kind: "ok"; value: typeof clear } | { kind: "failed" };
const good: Answer = { kind: "ok", value: clear };

for (const lost of ["fails before", "is cut off by"] as const)
  it(`an empty week whose next check ${lost} going offline still says so (#1704)`, async () => {
    assert.ok(clear);
    const asked: ((value: Answer) => void)[] = [];
    const api = {
      conflicts: () => new Promise<Answer>((answer) => asked.push(answer)),
    };
    const now = { online: true, revision: 1 };
    const tree = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "../test/week-conflicts-parent-1704.tsx",
      "ConflictsParent",
      {
        ...session,
        TextButton: "Press",
        AppState: { addEventListener: () => ({ remove: () => {} }) },
      },
      ["work-orders/useWeekConflicts.ts"],
    );
    const note = () => {
      const frames = tree.show(() => ({
        api: now.online ? api : null,
        weekStart: "2027-01-04",
        revision: now.revision,
      }));
      const said = frames.at(-1)?.parts.map((p) => p.props.label);
      for (const frame of frames) frame.root.freeRecursive();
      return said?.find(Boolean);
    };
    const answer = async (value: Answer) => {
      note();
      asked.at(-1)?.(value);
      await new Promise((done) => setImmediate(done));
      return note();
    };
    try {
      assert.equal(await answer(good), "checked");
      now.revision++;
      if (lost === "fails before")
        assert.equal(await answer({ kind: "failed" }), "failed");
      else assert.equal(note(), "checked", "a check under way says nothing");
      now.online = false;
      assert.equal(note(), "offline");
      now.online = true;
      assert.equal(await answer(good), "checked");
      now.online = false;
      assert.equal(note(), "checked", "a finished check stands offline");
    } finally {
      tree.unmount();
    }
  });
