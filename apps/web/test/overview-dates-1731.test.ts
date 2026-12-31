import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ReportPeriod } from "@hum/session/report-period";
import { useOverviewDates } from "../src/reports/overview/useOverviewDates.ts";
import type {
  OverviewChosenDates,
  OverviewLayoutSave,
} from "../src/reports/overview/useOverviewLayout.ts";
import { mount, unmountAll } from "./drive-component.ts";

afterEach(unmountAll);

const rolling: OverviewChosenDates = {
  period: { kind: "rolling", days: 30 },
  compare: true,
};
const fixed: ReportPeriod = {
  kind: "fixed",
  from: "2026-11-01",
  to: "2026-11-30",
};
const chosen: OverviewChosenDates = { period: fixed, compare: false };
const saved = { state: "saved", view: {} } as OverviewLayoutSave;
const settle = () => new Promise((done) => setImmediate(done));

function opened(answers: OverviewLayoutSave[]) {
  const sent: OverviewChosenDates[] = [];
  const props = {
    siteId: "site-1",
    online: true,
    layout: {
      settings: rolling,
      loaded: true,
      saveDates: async (dates: OverviewChosenDates) => {
        sent.push(dates);
        return answers.shift() ?? saved;
      },
    },
  };
  const page = mount(useOverviewDates as never, props);
  const now = () => page.tree() as ReturnType<typeof useOverviewDates>;
  return {
    sent,
    now,
    update: (over: Record<string, unknown>) =>
      page.update({ ...props, ...over }),
    layout: props.layout,
  };
}
const shown = ({ period, compare }: OverviewChosenDates) => ({
  period,
  compare,
});

describe("the dates a person chose on the overview", () => {
  it("shows a choice at once and saves it once", async () => {
    const { now, sent, update, layout } = opened([]);
    assert.deepEqual(shown(now()), rolling);
    now().choose(chosen);
    assert.deepEqual(shown(now()), chosen);
    assert.deepEqual(sent, [chosen]);
    await settle();
    update({ layout: { ...layout, settings: chosen } });
    assert.deepEqual(shown(now()), chosen);
    assert.equal(now().unsaved, null);
    assert.equal(sent.length, 1);
  });

  it("keeps a choice through a failed save, and saves it on Try again", async () => {
    const { now, sent } = opened([{ state: "failed", error: "server_error" }]);
    now().choose(chosen);
    now();
    await settle();
    assert.equal(now().unsaved, "failed");
    assert.deepEqual(shown(now()), chosen);
    now().retry();
    now();
    await settle();
    assert.equal(now().unsaved, null);
    assert.deepEqual(sent, [chosen, chosen]);
  });

  it("says when the save was refused, so the report checks access again", async () => {
    for (const [error, refused] of [
      ["not_found", true],
      ["role_refused", true],
      ["server_error", false],
    ] as const) {
      const { now } = opened([{ state: "failed", error }]);
      assert.equal(now().refused, false);
      now().choose(chosen);
      now();
      await settle();
      assert.equal(now().refused, refused, error);
      now().retry();
      now();
      await settle();
      assert.equal(now().refused, false);
      unmountAll();
    }
  });

  it("waits offline, then saves when the connection is back", async () => {
    const { now, sent, update } = opened([]);
    update({ online: false });
    now().choose(chosen);
    assert.equal(now().unsaved, "offline");
    assert.deepEqual(sent, []);
    update({ online: true });
    now();
    assert.deepEqual(sent, [chosen]);
  });

  it("never lets an older save take back a newer choice", async () => {
    const { now, sent } = opened([]);
    now().choose(chosen);
    now();
    const newer = { ...chosen, compare: true };
    now().choose(newer);
    assert.deepEqual(shown(now()), newer);
    await settle();
    assert.deepEqual(sent, [chosen, newer]);
  });

  it("keeps one site's choice out of another", () => {
    const { now, update } = opened([]);
    update({ online: false });
    now().choose(chosen);
    update({ online: false, siteId: "site-2" });
    assert.deepEqual(shown(now()), rolling);
    assert.equal(now().unsaved, null);
  });

  it("keeps a newer choice when an older layout save finishes and the newer write fails", async () => {
    const { now, sent } = opened([{ state: "failed", error: "server_error" }]);
    const settleLayout = now().settling();
    now().choose(chosen);
    now();
    settleLayout();
    assert.deepEqual(shown(now()), chosen);
    await settle();
    assert.deepEqual(shown(now()), chosen);
    assert.equal(now().unsaved, "failed");
    now().retry();
    now();
    await settle();
    assert.deepEqual(sent, [chosen, chosen]);
    assert.equal(now().unsaved, null);
  });

  it("keeps the last of several choices whatever order their saves end in", async () => {
    const newer = { ...chosen, compare: true };
    const { now } = opened([
      { state: "failed", error: "server_error" },
      saved,
      { state: "failed", error: "server_error" },
    ]);
    now().choose(chosen);
    now();
    const settleLayout = now().settling();
    now().choose(newer);
    now();
    // The same dates again, after others: the layout save held the first of them.
    now().choose({ ...chosen });
    now();
    settleLayout();
    await settle();
    assert.deepEqual(shown(now()), chosen);
    assert.equal(now().unsaved, "failed");
  });

  it("settles the choice the layout was saved with", () => {
    const { now, update } = opened([]);
    update({ online: false });
    now().choose(chosen);
    now().settling()();
    assert.deepEqual(shown(now()), rolling);
    assert.equal(now().unsaved, null);
  });

  it("tries a refused choice again once the layout can be read again", async () => {
    const { now, sent, update, layout } = opened([
      { state: "failed", error: "not_found" },
    ]);
    now().choose(chosen);
    now();
    await settle();
    assert.equal(now().refused, true);
    update({ layout: { ...layout, loaded: false } });
    now();
    assert.deepEqual(shown(now()), chosen);
    assert.equal(sent.length, 1);
    update({ layout });
    now();
    await settle();
    assert.deepEqual(sent, [chosen, chosen]);
    assert.equal(now().unsaved, null);
  });
});
