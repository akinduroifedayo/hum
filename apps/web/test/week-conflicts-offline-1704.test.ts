import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { type WeekConflicts, weekConflictsAnswerOf } from "@hum/session";
import { useWeekConflicts } from "../src/planner/useWeekConflicts.ts";
import type { WeekApi } from "../src/week-api.ts";
import { mount, unmountAll } from "./drive-component.ts";

afterEach(unmountAll);
const clear = weekConflictsAnswerOf({
  time: [],
  parts: [],
  work_orders: [],
  people: [],
});

type Answer = { ok: true; value: WeekConflicts } | { ok: false };
function week() {
  assert.ok(clear);
  const good: Answer = { ok: true, value: clear };
  const asked: ((value: Answer) => void)[] = [];
  const api = {
    conflicts: () => new Promise<Answer>((answer) => asked.push(answer)),
  } as unknown as WeekApi;
  const now = { online: true, refresh: 1 };
  const hook = mount(
    () =>
      useWeekConflicts({ api, siteId: "s", weekStart: "2027-01-04", ...now }),
    {},
  );
  const note = () => {
    hook.update({});
    return (hook.tree() as ReturnType<typeof useWeekConflicts>).note;
  };
  const answer = async (value: Answer) => {
    note();
    asked.at(-1)?.(value);
    await new Promise((done) => setImmediate(done));
    return note();
  };
  return { now, note, answer, good };
}

for (const lost of ["fails before", "is cut off by"] as const)
  it(`an empty week whose next check ${lost} going offline still says so (#1704)`, async () => {
    const page = week();
    assert.equal(await page.answer(page.good), null);
    page.now.refresh = 2;
    if (lost === "fails before")
      assert.equal(await page.answer({ ok: false }), "failed");
    else assert.equal(page.note(), null, "a check under way says nothing");
    page.now.online = false;
    page.note();
    assert.equal(page.note(), "offline");
    page.now.online = true;
    assert.equal(await page.answer(page.good), null);
    page.now.online = false;
    page.note();
    assert.equal(page.note(), null, "a finished check stands offline");
  });
