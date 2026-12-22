import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CITED_WAIT_MS } from "../src/ask/session.ts";
import type {
  JobWait,
  JobWaitEnd,
  useJobWait,
} from "../src/shell/use-job-wait.ts";
import { mount, type World } from "./render-bar.ts";

type Job = { id: string; fromToday?: true };
type Waiting = ReturnType<typeof useJobWait<Job>>;

const phone: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
};
const job: Job = { id: "7", fromToday: true };

function home() {
  const now: { scope: string | null; place: string | null; online: boolean } = {
    scope: "manager at site 1",
    place: "home",
    online: true,
  };
  const phoneHas = new Set<string>();
  const happened: string[] = [];
  const opened: Job[] = [];
  const ends: JobWait<Job>[] = [];
  const hooks: Waiting[] = [];
  const probe = mount(
    phone,
    "../test/job-wait-probe.tsx",
    "JobWaitProbe",
    { CITED_WAIT_MS },
    ["shell/use-job-wait.ts"],
  );
  const show = (change: Partial<typeof now> = {}): Waiting => {
    Object.assign(now, change);
    probe.show(() => ({
      options: {
        ...now,
        holds: (id: string) => phoneHas.has(id),
        onFetch: () => happened.push("fetch"),
        onWait: () => happened.push("wait"),
        onOpen: (open: Job) => {
          happened.push("open");
          opened.push(open);
        },
        onEnd: (why: JobWaitEnd, wait: JobWait<Job>) => {
          happened.push(why);
          ends.push(wait);
        },
      },
      seen: (hook: Waiting) => hooks.push(hook),
    }));
    const hook = hooks.at(-1);
    assert.ok(hook);
    return hook;
  };
  show();
  return { show, phoneHas, happened, opened, ends, unmount: probe.unmount };
}

describe("a job Home lists", () => {
  it("opens at once when this phone holds it, even offline", () => {
    const { show, phoneHas, happened, opened } = home();
    phoneHas.add("7");
    show({ online: false }).ask(job, "home");
    assert.deepEqual(happened, ["open"]);
    assert.deepEqual(opened, [job]);
  });

  it("is synced, waited for, and opens once with Home as its return", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, phoneHas, happened, opened } = home();
    show().ask(job, "home");
    show();
    assert.deepEqual(happened, ["fetch", "wait"]);
    phoneHas.add("7");
    show();
    show();
    test.mock.timers.tick(CITED_WAIT_MS);
    assert.deepEqual(happened, ["fetch", "wait", "open"]);
    assert.deepEqual(opened, [job]);
  });

  it("says when it is late, doesn't open by surprise, and can be tried again", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, phoneHas, happened, opened, ends } = home();
    show().ask(job, "home");
    show();
    test.mock.timers.tick(CITED_WAIT_MS);
    assert.deepEqual(happened, ["fetch", "wait", "late"]);
    phoneHas.add("7");
    show();
    assert.deepEqual(opened, []);
    const [late] = ends;
    assert.ok(late);
    show().retry(late);
    assert.deepEqual(opened, [job]);
  });

  it("says so offline, before or during the wait, and tries again once back", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, happened, ends } = home();
    const stale = show({ online: false });
    stale.ask(job, "home");
    assert.deepEqual(happened, ["fetch", "offline"]);
    show({ online: true });
    const [offline] = ends;
    assert.ok(offline);
    stale.retry(offline);
    show();
    assert.deepEqual(happened.slice(2), ["fetch", "wait"]);
    show({ online: false });
    assert.deepEqual(happened.slice(4), ["offline"]);
  });

  for (const [change, scope] of [
    ["another site", "manager at site 2"],
    ["another role", "viewer at site 1"],
    ["lost access", null],
  ] as const)
    it(`never opens after ${change}, and says why`, (test) => {
      test.mock.timers.enable({ apis: ["setTimeout"] });
      const { show, phoneHas, happened, opened, ends } = home();
      show().ask(job, "home");
      show();
      phoneHas.add("7");
      show({ scope });
      assert.deepEqual(happened, ["fetch", "wait", "access"]);
      const [ended] = ends;
      assert.ok(ended);
      show().retry(ended);
      show();
      test.mock.timers.tick(CITED_WAIT_MS);
      assert.deepEqual(happened.slice(3), ["access"]);
      assert.deepEqual(opened, []);
    });

  it("doesn't open or wait while this phone can't show the site's jobs", () => {
    const { show, phoneHas, happened, opened } = home();
    phoneHas.add("7");
    show({ scope: null }).ask(job, "home");
    show();
    assert.deepEqual(happened, ["fetch", "late"]);
    assert.deepEqual(opened, []);
  });

  for (const [change, place] of [
    ["another tab", "work"],
    ["something over Home", null],
  ] as const)
    it(`doesn't open over ${change}`, (test) => {
      test.mock.timers.enable({ apis: ["setTimeout"] });
      const { show, phoneHas, happened, opened } = home();
      show().ask(job, "home");
      show();
      phoneHas.add("7");
      show({ place });
      show({ place: "home" });
      test.mock.timers.tick(CITED_WAIT_MS);
      assert.deepEqual(happened, ["fetch", "wait", "left"]);
      assert.deepEqual(opened, []);
    });

  it("waits from the purchase it closed, not from the cover that was there", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, phoneHas, opened } = home();
    show({ place: null }).ask(job, "home");
    show({ place: "home" });
    phoneHas.add("7");
    show();
    assert.deepEqual(opened, [job]);
  });

  it("follows only the last job tapped", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, phoneHas, opened } = home();
    show().ask({ id: "6" }, "home");
    show().ask(job, "home");
    show();
    phoneHas.add("6");
    show();
    assert.deepEqual(opened, []);
    phoneHas.add("7");
    show();
    assert.deepEqual(opened, [job]);
  });

  it("stops when the shell goes away", (test) => {
    test.mock.timers.enable({ apis: ["setTimeout"] });
    const { show, happened, unmount } = home();
    show().ask(job, "home");
    show();
    unmount();
    test.mock.timers.tick(CITED_WAIT_MS);
    assert.deepEqual(happened, ["fetch", "wait"]);
  });
});
