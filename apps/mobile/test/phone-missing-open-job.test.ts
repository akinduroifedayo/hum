import assert from "node:assert/strict";
import { it } from "node:test";
import { jobOn } from "./close-out-race-1725.ts";
import { platforms } from "./draw-part.ts";
import {
  me,
  ORDER,
  openStore,
  orderRow,
  pull,
  SITE,
} from "./route-phone-522-samples.ts";
import { hiddenBecause, messageCards } from "./shell-over-job-1725.ts";

for (const platform of platforms) {
  async function openedJob() {
    const store = openStore([]);
    store.beginSession("original");
    pull(store, [orderRow()]);
    const job = await jobOn(
      { store },
      ORDER,
      {
        site: { id: SITE, code: "L3", name: "Line Three" },
        person: me,
        people: [me],
        roles: ["Technician"],
        shell: true,
      },
      platform,
    );
    const checkWork = () => {
      const drawn = job.drawn();
      const row = drawn.parts.find((p) => p.props.label === "Open the job");
      assert.ok(row);
      assert.equal(hiddenBecause(drawn, row), null);
      assert.ok(
        !drawn.parts.some(
          (p) =>
            row.path.startsWith(p.path) && p.props.pointerEvents === "none",
        ),
      );
    };
    const open = () =>
      job.says().some((line) => line.includes("Line 3 weekly checks"));
    await job.press("Open the job");
    assert.ok(open());
    return { store, job, open, checkWork };
  }

  it(`${platform} keeps the open job through a restored install whose later page has it`, async () => {
    const { store, job, open } = await openedJob();
    store.beginSession("restored");
    store.applyPull({
      sites: [SITE],
      pages: [{ site_id: SITE, cursor: "part", more: true, rows: [] }],
    });
    assert.equal(store.restorePending(), true);
    await job.refresh();
    assert.ok(!open());
    assert.equal(messageCards(job.drawn()).length, 0);
    pull(store, [orderRow()]);
    assert.equal(store.restorePending(), false);
    await job.refresh();
    assert.ok(
      open(),
      "the still-existing job should remain selected after the last page",
    );
    assert.equal(messageCards(job.drawn()).length, 0);
  });

  for (const download of ["cursor reset", "restored install"])
    it(`${platform} releases Work when a ${download} omits the open job`, async () => {
      const { store, job, open, checkWork } = await openedJob();
      const restored = download === "restored install";
      if (restored) store.beginSession("restored");
      else store.startRedownload(SITE);
      store.applyPull({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: "part", more: true, rows: [] }],
      });
      await job.refresh();
      assert.equal(open(), !restored);
      if (restored) checkWork();
      assert.equal(store.restorePending(), restored);
      assert.equal(messageCards(job.drawn()).length, 0);
      pull(store, []);
      assert.equal(store.restorePending(), false);
      await job.refresh();
      assert.equal(store.record("work_order", ORDER), undefined);
      assert.ok(!open());
      checkWork();
      assert.equal(messageCards(job.drawn()).length, 1);

      pull(store, [orderRow()]);
      await job.refresh();
      assert.ok(!open());
      checkWork();
      await job.press("Open the job");
      assert.ok(open());
    });
}
