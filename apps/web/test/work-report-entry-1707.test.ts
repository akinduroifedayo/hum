import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { useState } from "react";
import { openedJob, withJob } from "../src/reports/work/work-return.ts";
import { useActivityHistory } from "../src/shell/activity-history.ts";
import { type Mounted, mount, unmountAll } from "./drive-component.ts";
import { fakeTab } from "./fake-tab.ts";

// The Work report's own history entry over a whole page load: Going back
// (#768) stamps it again, and must keep what the report left in it.

const REPORT = "/?page=work-report&site=s";
const onReport = () => window.location.search.includes("work-report");
const place = { record: "a:0", top: 300 };

/** Shell as it starts: Home, until a link to the report has landed. */
function shellOn() {
  type Shown = { page: string; landing: boolean };
  let set: (next: Shown) => void = () => {};
  let history: ReturnType<typeof useActivityHistory> | undefined;
  let page: Mounted | undefined;
  const load = () => {
    page = mount(() => {
      const [state, setState] = useState<Shown>(() => ({
        page: "home",
        landing: onReport(),
      }));
      set = setState;
      history = useActivityHistory({
        siteId: "s",
        guarded: () => false,
        ask: () => () => {},
        showSource() {},
        showScreen: (shows) => setState({ page: shows, landing: false }),
        showRequest() {},
        onRequest: () => false,
        shows: state.page,
        settling: false,
        landing: state.landing,
        order: null,
      });
      return null;
    }, {});
    page.tree();
    if (onReport()) show("work-report");
  };
  const show = (page_: string) => {
    set({ page: page_, landing: false });
    page?.tree();
  };
  load();
  return {
    show,
    open: (from: string, to: string) => {
      history?.openedScreens(from, to);
      show(to);
    },
    reload: () => {
      unmountAll();
      load();
    },
    draw: () => page?.tree(),
  };
}

describe("The report's history entry (#1707, F1)", () => {
  afterEach(unmountAll);

  it("keeps the row in it when a job is opened, and over a reload", () => {
    const tab = fakeTab({ start: REPORT });
    const shell = shellOn();
    history.replaceState({ humWorkReturn: place }, "");
    shell.open("work-report", "parts");
    tab.go(-1);
    shell.draw();
    assert.deepEqual(history.state.humWorkReturn, place);
    assert.equal(tab.urls.length, 2);
    // A stamp of the page load before it can't be read. The entry gets its own.
    shell.reload();
    assert.deepEqual(history.state.humWorkReturn, place);
    assert.equal(history.state.humReturn.entry.shows, "work-report");
    assert.deepEqual(tab.urls, [`>${REPORT}`, REPORT]);
    shell.reload();
    assert.deepEqual(history.state.humWorkReturn, place);
    assert.equal(tab.urls.length, 2, "no entry is added, or lost");
  });

  it("goes with the entry when something else is shown in its place", () => {
    fakeTab({ start: REPORT });
    const shell = shellOn();
    shell.open("work-report", "parts");
    history.replaceState({ ...history.state, humWorkReturn: place }, "");
    shell.show("assets");
    assert.equal(history.state.humWorkReturn, undefined);
  });
});

describe("The entry of a job opened from the report (#1707)", () => {
  afterEach(unmountAll);
  const job = { site: "s", order: "o", reader: "s/a:planner" };

  it("still says so after Back and Forward, and over a page load", () => {
    const tab = fakeTab({ start: REPORT });
    const shell = shellOn();
    shell.open("work-report", "parts");
    history.replaceState(withJob(history.state, job), "");
    const says = () => openedJob(history.state, job);
    for (let n = 0; n < 3; n++) {
      tab.go(-1);
      shell.draw();
      assert.equal(says(), false, "the report's own entry doesn't");
      tab.go(1);
      shell.draw();
      assert.equal(says(), true);
    }
    shell.open("parts", "assets");
    tab.go(-1);
    shell.draw();
    assert.equal(says(), true, "and once something was opened from it");
  });

  it("is no way back for another job, site, reader or role", () => {
    const state = withJob({ humReturn: 1 }, job);
    assert.equal(openedJob(state, job), true);
    assert.deepEqual(withJob(null, job), { humWorkJob: job });
    for (const other of [
      { ...job, order: "p" },
      { ...job, site: "t" },
      { ...job, reader: "s/b:planner" },
      { ...job, reader: "s/a:requester" },
    ])
      assert.equal(openedJob(state, other), false);
    for (const bad of [null, 7, {}, { humWorkJob: null }, { humWorkJob: "o" }])
      assert.equal(openedJob(bad, job), false);
  });
});
