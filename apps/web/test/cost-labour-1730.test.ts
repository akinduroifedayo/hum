import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { type CostPageAnswer, costPage } from "@hum/session/cost-page";
import {
  answerOf,
  blind,
  PUMP,
  withoutLabour,
} from "../../../packages/session/test/cost-page-fixture.ts";
import {
  type CostReportRead,
  useCostReport,
} from "../src/reports/cost/useCostReport.ts";
import { askSessionStatus } from "../src/session-check.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { elements, mount, unmountAll } from "./drive-component.ts";

const { CostReport } = await import("../src/reports/cost/CostReport.tsx");

// An Admin closes labour cost at a site while a Supervisor there has Cost open
// (#1730). Their role stays, so only what Hum answers can tell the tab.

const SITE = "0c000000-0000-4000-8000-000000000001";
const OTHER = "0c000000-0000-4000-8000-000000000002";
type Asked = {
  url: string;
  init?: RequestInit;
  answer: (body: object, status?: number, stamp?: string) => void;
  /** Answers the session check, which has no body. */
  check: (labour?: string, status?: number, stamp?: string) => void;
};
let asked: Asked[] = [];
const fetched = globalThis.fetch;
let page: EventTarget & { visibilityState?: string };
let screen: EventTarget;

beforeEach(() => {
  asked = [];
  globalThis.fetch = ((url: string, init?: RequestInit) =>
    new Promise((resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
      asked.push({
        url: String(url),
        init,
        check: (labour, status = 204, stamp) =>
          resolve(
            new Response(null, {
              status,
              headers: {
                ...(labour !== undefined && { "x-hum-labour": labour }),
                ...(stamp !== undefined && { "x-hum-cost-access": stamp }),
              },
            }),
          ),
        answer: (body, status = 200, stamp) =>
          resolve(
            Response.json(body, {
              status,
              headers:
                stamp === undefined ? {} : { "x-hum-cost-access": stamp },
            }),
          ),
      });
    })) as typeof fetch;
  page = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  screen = new EventTarget();
  Object.assign(globalThis, { document: page, window: screen });
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = fetched;
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "window");
});

const onSignedOut = () => {};

/** The Cost page in the shell, for one reader. */
function opened(over: Record<string, unknown> = {}) {
  let cost: CostReportRead | undefined;
  let given: Record<string, unknown> = {
    siteId: SITE,
    accessKey: "supervisor",
    seesLabour: false,
    active: true,
    online: true,
    ...over,
  };
  const shell = mount((at) => {
    cost = useCostReport({
      may: true,
      siteId: at.siteId,
      accessKey: at.accessKey,
      seesLabour: at.seesLabour,
      active: at.active,
      online: at.online,
      opening: null,
      onSignedOut,
    });
    return null;
  }, given);
  const now = () => {
    shell.tree();
    assert.ok(cost);
    return cost;
  };
  return {
    now,
    set(next: Record<string, unknown>) {
      given = { ...given, ...next };
      shell.update(given);
      return now();
    },
    /** Answers the nth read Hum was asked for. */
    async answers(n: number, body: object, status?: number, stamp?: string) {
      now();
      const read = asked[n];
      assert.ok(read, `read ${n} was never asked`);
      read.answer(body, status, stamp);
      for (let i = 0; i < 4; i++) await sleep(2);
      return now();
    },
    /** Answers the nth question, a session check. */
    async checked(n: number, labour?: string, status?: number, stamp?: string) {
      now();
      const check = asked[n];
      assert.ok(check && isCheck(check), `${n} is no session check`);
      check.check(labour, status, stamp);
      for (let i = 0; i < 4; i++) await sleep(2);
      return now();
    },
    /** The next session check, answered at once. */
    async check(labour?: string, status?: number, stamp?: string) {
      now();
      void checkNow();
      return this.checked(asked.length - 1, labour, status, stamp);
    },
  };
}
/** Home's read of the site's own setting; its answer is `asked`'s latest. */
const setting = (labour_cost_open: boolean) => ({
  labour_cost_open,
  version: 2,
  categories: [
    {
      key: "normal",
      name: "Normal",
      multiplier: "1",
      retired_at: null,
      retired_by: null,
    },
  ],
  name_keys: {},
});
/** What someone who sees labour, but not which hours have no rate, is given. */
const open = () =>
  JSON.parse(
    JSON.stringify(answerOf(), (key, value) =>
      key === "states_missing_rates" || key === "worked_ms" ? undefined : value,
    ),
  ) as CostPageAnswer;
const closed = () => withoutLabour();
/** The check `AuthApp` makes every 5 s, as `observeSession` asks for it. */
const checkNow = (signal = new AbortController().signal) =>
  askSessionStatus(signal);
const isCheck = ({ url }: Asked) => url.startsWith("/api/session/status");
/** What an Admin is given: labour, and which hours have no rate. */
const all = () => JSON.parse(JSON.stringify(answerOf())) as CostPageAnswer;
const hasLabour = ({ shown }: CostReportRead) =>
  shown !== null && JSON.stringify(shown.value).includes("Dana Reyes");

const press = (report: CostReportRead, onExport: (file: unknown) => void) => {
  const drawn = mount(CostReport as never, {
    report,
    siteName: "Example Plant",
    timeZone: "America/Chicago",
    views: null,
    onExport,
  });
  const button = elements(drawn.tree()).find(
    ({ type, props }) =>
      type === "button" && /hum-btn--secondary/.test(props.className),
  );
  assert.ok(button);
  return button.props;
};
const textOf = async (files: unknown[]) =>
  (files as { blob: Blob }[])[0]?.blob.text() ?? "";

describe("Cost on web once an Admin closes labour cost", () => {
  it("drops every figure, charge and filter, and keeps none for other dates", async () => {
    const tab = opened();
    assert.ok(hasLabour(await tab.answers(0, open())));
    tab.now().choose({ asset: PUMP.id, open: { by: "asset", key: PUMP.id } });
    tab.now().choose({ period: { kind: "rolling", days: 84 } });
    // The new dates' answer is the first to leave labour out.
    const told = await tab.answers(1, closed());
    assert.equal(hasLabour(told), false);
    assert.deepEqual(
      [told.place.asset, told.place.open, told.place.period],
      [null, null, { kind: "rolling", days: 84 }],
    );
    assert.equal(asked.length, 3, "and it reads again");
    assert.equal(
      (await tab.answers(2, closed())).shown?.value.withheld,
      "labour",
    );

    // Back to dates read while labour was open: never that answer, even unread.
    tab.now().choose({ period: { kind: "rolling", days: 28 } });
    assert.equal(hasLabour(tab.now()), false);
    assert.equal(hasLabour(tab.set({ online: false })), false);
    assert.equal(hasLabour(tab.set({ active: false })), false);
    assert.equal(hasLabour(tab.set({ active: true, siteId: OTHER })), false);
    assert.equal(hasLabour(tab.set({ siteId: SITE, online: true })), false);
    assert.equal(
      hasLabour(await tab.answers(asked.length - 1, { error: "no" }, 500)),
      false,
    );
  });

  it("never takes labour from a read that began before it knew", async () => {
    const tab = opened();
    await tab.answers(0, open());
    tab.now().retry();
    tab.now();
    tab.now().choose({ compare: false });
    await tab.answers(2, closed());
    await tab.answers(3, closed());
    assert.equal(hasLabour(await tab.answers(1, open())), false);
    tab.now().choose({ compare: true });
    assert.equal(hasLabour(tab.now()), false);
  });

  it("reads again once labour is given back, and shows only that answer", async () => {
    const tab = opened();
    await tab.answers(0, open());
    tab.now().retry();
    await tab.answers(1, closed());
    await tab.answers(2, closed());
    tab.now().retry();
    const told = await tab.answers(3, open());
    assert.equal(told.shown, null);
    assert.ok(hasLabour(await tab.answers(4, open())));
  });

  it("asks again when the tab is looked at, and when it is back online", async () => {
    const tab = opened();
    await tab.answers(0, open());
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    tab.now();
    assert.equal(asked.length, 1);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    // A browser tells of one return twice.
    screen.dispatchEvent(new Event("focus"));
    tab.now();
    assert.equal(asked.length, 2);
    assert.ok(hasLabour(tab.now()), "nothing blinks while it asks");
    assert.equal(hasLabour(await tab.answers(1, closed())), false);
    await tab.answers(2, closed());
    tab.set({ online: false });
    tab.set({ online: true });
    assert.equal(asked.length, 4);
    tab.set({ active: false });
    page.dispatchEvent(new Event("visibilitychange"));
    tab.now();
    assert.equal(asked.length, 4, "not from another page");
  });

  it("knows from Home's read of the site's own setting", async () => {
    const tab = opened();
    await tab.answers(0, open());
    tab.set({ active: false });
    const api = createWorkOrdersApi();
    const first = api.timeCategories(SITE);
    await tab.answers(1, setting(true));
    assert.equal((await first).ok, true);
    assert.ok(hasLabour(tab.now()), "still open");
    void api.timeCategories(OTHER);
    await tab.answers(2, setting(false));
    assert.ok(hasLabour(tab.now()), "another site's");
    void api.timeCategories(SITE);
    assert.equal(hasLabour(await tab.answers(3, setting(false))), false);
    assert.equal(hasLabour(tab.set({ active: true })), false);

    // A Manager's labour never depended on it.
    const manager = opened({ accessKey: "manager", seesLabour: true });
    manager.now();
    await manager.answers(asked.length - 1, open());
    void api.timeCategories(SITE);
    await manager.answers(asked.length - 1, setting(false));
    assert.ok(hasLabour(manager.now()));
  });
});

describe("Cost's file on web", () => {
  it("is made from what Hum answers as it is saved, never from what was on screen", async () => {
    const tab = opened();
    await tab.answers(0, open());
    const files: unknown[] = [];
    const button = press(tab.now(), (file) => files.push(file));
    button.onClick();
    assert.deepEqual(files, [], "not before Hum answers");
    await tab.answers(1, closed());
    assert.equal(files.length, 1);
    assert.match(await textOf(files), /Excluding labour/);
    assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
    assert.equal(hasLabour(tab.now()), false, "and the page knows too");
  });

  it("asks once more when labour closed while Hum was answering", async () => {
    const tab = opened();
    await tab.answers(0, open(), 200, "s1");
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().choose({ compare: false });
    await tab.answers(2, closed(), 200, "s2");
    await tab.answers(1, open(), 200, "s1");
    assert.deepEqual(files, []);
    await tab.answers(asked.length - 1, closed(), 200, "s2");
    assert.equal(files.length, 1);
    assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
  });

  it("is not made when Hum can't say, or another reader or site opened meanwhile", async () => {
    for (const [status, over] of [
      [500, {}],
      [404, {}],
      [200, { siteId: OTHER }],
      [200, { accessKey: "technician" }],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened();
      await tab.answers(0, open());
      const files: unknown[] = [];
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.set(over);
      await tab.answers(1, status === 200 ? open() : { error: "no" }, status);
      assert.deepEqual(files, [], `${status} ${JSON.stringify(over)}`);
    }
  });

  it("waits for a connection", async () => {
    const tab = opened();
    await tab.answers(0, open());
    const offline = tab.set({ online: false });
    assert.ok(offline.shown);
    assert.equal(press(offline, () => {}).disabled, true);
  });
});

describe("an old answer that arrives last", () => {
  type Tab = ReturnType<typeof opened>;
  /** Ways a tab is told again what it knows. Each says where its question is in `asked`. */
  const AGAIN: Record<string, (tab: Tab) => number> = {
    "the session check": (tab) => {
      tab.now();
      void checkNow();
      return asked.length - 1;
    },
    "Home's read of the setting": () => {
      void createWorkOrdersApi().timeCategories(SITE);
      return asked.length - 1;
    },
    "a Cost read": (tab) => {
      tab.now().choose({ compare: !tab.now().place.compare });
      tab.now();
      return asked.length - 1;
    },
  };
  /** Answers the nth question with "labour is closed". */
  async function said(tab: Tab, way: string, n: number) {
    if (way !== "the session check")
      return tab.answers(n, /Home/.test(way) ? setting(false) : closed());
    return tab.checked(n, "none");
  }
  /** Cost with labour closed, as this tab knows, and its figures on screen. */
  async function knownClosed() {
    const tab = opened();
    await tab.answers(0, closed());
    return tab;
  }

  for (const [way, again] of Object.entries(AGAIN))
    for (const times of [1, 3]) {
      it(`gives the file no labour after ${way} said closed ${times}x`, async () => {
        const tab = await knownClosed();
        const files: unknown[] = [];
        press(tab.now(), (file) => files.push(file)).onClick();
        const old = asked.length - 1;
        // Opened while Hum answers that, then closed again.
        for (let n = 0; n < times; n++) await said(tab, way, again(tab));
        const before = asked.length;
        await tab.answers(old, open());
        assert.deepEqual(files, [], "not from the old answer");
        // Nothing says which came last, so the page doubts its figures too.
        assert.equal(tab.now().shown, null);
        assert.equal(asked.length, before + 2, "each asks once more");
        await tab.answers(before, closed());
        await tab.answers(before + 1, closed());
        assert.ok(tab.now().shown);
        assert.equal(asked.length, before + 2);
        assert.equal(files.length, 1);
        assert.match(await textOf(files), /Excluding labour/);
        assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
        assert.equal(hasLabour(tab.now()), false);
      });

      it(`gives the page no labour after ${way} said closed ${times}x`, async () => {
        const tab = await knownClosed();
        tab.now().retry();
        tab.now();
        const old = asked.length - 1;
        for (let n = 0; n < times; n++) {
          // A Cost read for the page would replace the old one, so an export reads.
          if (way !== "a Cost read") await said(tab, way, again(tab));
          else {
            press(tab.now(), () => {}).onClick();
            await tab.answers(asked.length - 1, closed());
          }
        }
        const before = asked.length;
        const told = await tab.answers(old, open());
        assert.equal(hasLabour(told), false);
        assert.equal(told.shown, null, "nothing says which came last");
        assert.equal(asked.length, before + 1, "it asks once more");
        const then = await tab.answers(before, closed());
        assert.equal(then.shown?.value.withheld, "labour");
        assert.equal(then.failed, null);
        assert.equal(asked.length, before + 1, "and then it is done");
      });
    }

  it("never follows a newer answer after a role is taken down", async () => {
    for (const [was, now, seen] of [
      [all, open, /states_missing_rates|worked_ms/],
      [open, closed, /Dana Reyes/],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened({ accessKey: "admin", seesLabour: true });
      await tab.answers(0, was(), 200, "s1");
      press(tab.now(), () => {}).onClick();
      await tab.answers(1, now(), 200, "s2");
      await tab.answers(2, now(), 200, "s2");
      // Given back while Hum answers these two, and taken away again.
      const files: unknown[] = [];
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.now().retry();
      tab.now();
      press(tab.now(), () => {}).onClick();
      await tab.answers(5, now(), 200, "s2");
      assert.equal(asked.length, 6);
      const told = await tab.answers(4, was(), 200, "s3");
      assert.equal(told.shown, null, "what it may see changed again");
      await tab.answers(3, was(), 200, "s3");
      assert.deepEqual(files, []);
      for (let n = 6; n < asked.length; n++)
        await tab.answers(n, now(), 200, "s4");
      const then = tab.now();
      assert.equal(asked.length, 10, "two reads for each of the two changes");
      assert.ok(then.shown);
      assert.equal(files.length, 1);
      assert.doesNotMatch(JSON.stringify(then.shown?.value), seen);
    }
  });

  it("takes labour back at once from an answer asked for after the last closed one", async () => {
    const tab = await knownClosed();
    await tab.answers(
      AGAIN["Home's read of the setting"]?.(tab) ?? 0,
      setting(false),
    );
    tab.now().retry();
    tab.now();
    await tab.answers(asked.length - 1, open());
    assert.ok(hasLabour(await tab.answers(asked.length - 1, open())));
    // An old closed answer takes it away, which is safe, and the read it starts
    // gives it back.
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    const told = await tab.answers(asked.length - 1, closed());
    assert.equal(told.shown, null);
    await tab.answers(asked.length - 1, open());
    assert.ok(hasLabour(await tab.answers(asked.length - 1, open())));
  });

  it("is no reason to refuse a slow read or file while access stays as it was", async () => {
    for (const [is, answer] of [
      [true, open],
      [false, closed],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened();
      await tab.answers(0, answer());
      const files: unknown[] = [];
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.now().choose({ compare: false });
      tab.now();
      for (let n = 3; n < 9; n++) {
        void createWorkOrdersApi().timeCategories(SITE);
        const same = tab.now();
        await tab.answers(n, setting(is));
        assert.equal(tab.now().shown, same.shown, "nothing is redrawn");
      }
      await tab.answers(1, answer());
      const then = await tab.answers(2, answer());
      assert.equal(files.length, 1);
      assert.equal(then.waiting, false);
      assert.equal(hasLabour(then), is);
      assert.equal(asked.length, 9, "nothing was read twice");
    }
  });

  it("is asked for again only so often", async () => {
    const tab = await knownClosed();
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    let asks = 0;
    for (let n = asked.length - 1; asks < 20; asks++) {
      void createWorkOrdersApi().timeCategories(SITE);
      await tab.answers(asked.length - 1, setting(false));
      const before = asked.length;
      await tab.answers(n, open());
      if (asked.length === before) break;
      n = asked.length - 1;
      if (!asked[n]?.url.includes("cost-report")) break;
      // The last is the page's own read, as after any export that failed.
      if (asks === 2) break;
    }
    assert.equal(asks, 2, "three tries");
    await tab.answers(asked.length - 1, closed());
    assert.deepEqual(files, []);
    assert.equal(tab.now().shown?.value.withheld, "labour");
    // And the page's own fresh read, after the first.
    assert.equal(asked.length, 1 + 3 + 3 + 1 + 1);
  });

  it("says the page didn't load when every try came from before", async () => {
    const tab = await knownClosed();
    tab.now().choose({ compare: false });
    tab.now();
    // The first leaves the tab unsure, which starts the read that is tried.
    for (let n = 0; n < 4; n++) {
      const old = asked.length - 1;
      void createWorkOrdersApi().timeCategories(SITE);
      await tab.answers(old + 1, setting(false));
      await tab.answers(old, open());
    }
    const end = tab.now();
    assert.equal(asked.length, 1 + 4 + 4);
    assert.ok(end.failed);
    assert.equal(end.shown, null);
    // The next check says what they may see, and the page reads by itself.
    await tab.check("none");
    const then = await tab.answers(asked.length - 1, closed());
    assert.equal(then.failed, null);
    assert.equal(then.shown?.value.withheld, "labour");
  });

  it("touches nothing for another site or reader opened in between", async () => {
    for (const over of [{ siteId: OTHER }, { accessKey: "technician" }]) {
      unmountAll();
      asked = [];
      const tab = await knownClosed();
      const files: unknown[] = [];
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.set(over);
      const there = await tab.answers(2, open());
      assert.ok(hasLabour(there));
      await tab.answers(1, closed());
      assert.deepEqual(files, []);
      assert.ok(hasLabour(tab.now()));
      assert.equal(asked.length, 3);
    }
  });
});

describe("the session check while Cost is on screen", () => {
  const reads = () => asked.filter((one) => !isCheck(one)).length;

  it("takes labour off an idle tab, and it stays off when the re-read fails", async () => {
    const tab = opened();
    await tab.answers(0, open());
    tab.now().choose({ asset: PUMP.id, open: { by: "asset", key: PUMP.id } });
    const told = await tab.check("none");
    assert.equal(told.shown, null);
    assert.deepEqual([told.place.asset, told.place.open], [null, null]);
    assert.equal(reads(), 2, "and it reads again");
    const failed = await tab.answers(2, { error: "no" }, 500);
    assert.ok(failed.failed);
    assert.equal(failed.shown, null);
    for (let n = 0; n < 3; n++)
      assert.equal((await tab.check("none")).shown, null);
    assert.equal(reads(), 2);
  });

  it("does nothing for an answer it knows, however often it comes", async () => {
    for (const [labour, answer, seesLabour] of [
      ["cost", open, false],
      ["none", closed, false],
      ["missing_rates", all, true],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened({ seesLabour });
      const first = await tab.answers(0, answer());
      for (let n = 0; n < 4; n++)
        assert.equal((await tab.check(labour)).shown, first.shown);
      assert.equal(reads(), 1);
    }
  });

  it("reads again when labour is opened, and misses nothing when it was closed and opened between two checks", async () => {
    const tab = opened();
    const first = await tab.answers(0, open());
    assert.equal((await tab.check("cost")).shown, first.shown);
    await tab.check("none");
    await tab.answers(asked.length - 1, closed());
    assert.equal(tab.now().shown?.value.withheld, "labour");
    const told = await tab.check("cost");
    assert.equal(
      told.shown,
      null,
      "the old figures don't come back by themselves",
    );
    assert.ok(hasLabour(await tab.answers(asked.length - 1, open())));
    assert.equal(reads(), 3);
  });

  it("can't give labour back with an answer from before the change", async () => {
    const tab = opened();
    await tab.answers(0, open(), 200, "s1");
    void checkNow();
    tab.now().retry();
    await tab.answers(2, closed(), 200, "s2");
    await tab.answers(3, closed(), 200, "s2");
    const late = await tab.checked(1, "cost", 204, "s1");
    assert.equal(late.shown?.value.withheld, "labour");
    assert.equal(reads(), 3);
  });

  it("stops a Cost read and a file that were on their way", async () => {
    const tab = opened();
    await tab.answers(0, open(), 200, "s1");
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().retry();
    tab.now();
    await tab.check("none", 204, "s2");
    assert.equal(asked.length, 5, "the page reads again");
    await tab.answers(1, open(), 200, "s1");
    assert.equal(hasLabour(await tab.answers(2, open(), 200, "s1")), false);
    assert.deepEqual(files, []);
    await tab.answers(5, closed(), 200, "s2");
    assert.match(await textOf(files), /Excluding labour/);
    assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
    await tab.answers(4, closed(), 200, "s2");
    assert.equal(tab.now().shown?.value.withheld, "labour");
  });

  it("leaves nothing to save until the figures are read again", async () => {
    const tab = opened();
    const before = await tab.answers(0, open());
    const files: unknown[] = [];
    const old = press(before, (file) => files.push(file));
    await tab.check("none");
    // A press that was already on its way, from the figures that went.
    old.onClick();
    await tab.answers(asked.length - 1, closed());
    assert.equal(files.length, 1);
    assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
  });

  it("refuses the first read too, when it began before labour closed", async () => {
    const tab = opened();
    await tab.check("none");
    assert.equal(hasLabour(await tab.answers(0, open())), false);
    assert.equal(
      (await tab.answers(2, closed())).shown?.value.withheld,
      "labour",
    );
  });

  it("goes by a role taken away and by access that ended", async () => {
    for (const [given, labour, refused] of [
      [open, "none", null],
      [all, "cost", null],
      [open, "refused", "not_found"],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened({ accessKey: "manager", seesLabour: true });
      await tab.answers(0, given());
      assert.equal((await tab.check(labour)).shown, null);
      const then = await tab.answers(
        2,
        refused ? { error: refused } : labour === "none" ? closed() : open(),
        refused ? 404 : 200,
      );
      assert.equal(then.may, refused === null);
      assert.equal(then.shown === null, refused !== null);
      assert.doesNotMatch(
        JSON.stringify(then.shown ?? null),
        labour !== "cost" ? /Dana Reyes/ : /states_missing_rates|worked_ms/,
      );
    }
  });

  it("keeps one site's answer from another's", async () => {
    const tab = opened();
    await tab.answers(0, open());
    void checkNow();
    assert.match(asked[1]?.url ?? "", new RegExp(`site=${SITE}$`));
    tab.set({ siteId: OTHER });
    const there = await tab.answers(2, open());
    assert.ok(hasLabour(there));
    assert.equal(
      (await tab.checked(1, "none")).shown?.value,
      there.shown?.value,
    );
    assert.equal(asked.length, 3);
    void checkNow();
    assert.match(asked[3]?.url ?? "", new RegExp(`site=${OTHER}$`));
    await tab.checked(3, "cost");
    // The first site heard it all the same.
    assert.equal(tab.set({ siteId: SITE }).shown, null);
  });

  it("drops nothing for a check that failed, ran out of time or says nothing", async () => {
    const tab = opened();
    const { shown } = await tab.answers(0, open());
    for (const [labour, status] of [
      [undefined, 204],
      ["everything", 204],
      ["none", 502],
      ["none", 401],
      ["none", 200],
    ] as const)
      assert.equal(
        (await tab.check(labour, status)).shown?.value,
        shown?.value,
      );
    const gone = new AbortController();
    const answer = checkNow(gone.signal);
    gone.abort();
    await assert.rejects(answer);
    assert.equal(tab.now().shown?.value, shown?.value);
    assert.equal(tab.set({ online: false }).shown?.value, shown?.value);
    assert.equal(reads(), 1);
  });

  it("is the bare check anywhere else, as a phone's always is", async () => {
    const bare = async () => {
      void checkNow();
      const { url, init } = asked.at(-1) ?? {};
      assert.equal(url, "/api/session/status");
      assert.deepEqual(Object.keys(init ?? {}).sort(), [
        "credentials",
        "signal",
      ]);
    };
    await bare();
    const tab = opened({ active: false });
    tab.now();
    await bare();
    tab.set({ active: true });
    void checkNow();
    assert.equal(asked.at(-1)?.url, `/api/session/status?site=${SITE}`);
    tab.set({ active: false });
    await bare();
    tab.set({ active: true });
    unmountAll();
    await bare();
  });

  it("lets a slow read and a slow file through while access stays as it was", async () => {
    for (const [labour, answer] of [
      ["cost", open],
      ["none", closed],
    ] as const) {
      unmountAll();
      asked = [];
      const tab = opened();
      const files: unknown[] = [];
      // The first read is slow too: the check is the first to say anything.
      for (let n = 0; n < 3; n++) await tab.check(labour);
      assert.ok((await tab.answers(0, answer())).shown);
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.now().choose({ compare: false });
      tab.now();
      for (let n = 0; n < 4; n++) await tab.check(labour);
      await tab.answers(4, answer());
      assert.equal((await tab.answers(5, answer())).waiting, false);
      assert.equal(files.length, 1);
      assert.equal(reads(), 3);
    }
  });
});

// Labour is one part of what lets someone keep a Cost answer. The other is
// that Hum would still give it to them, so these hold whatever the labour is.
describe("access to Cost itself", () => {
  const GONE = "refused";
  const reads = () => asked.filter((one) => !isCheck(one)).length;
  const READERS = {
    "an Admin": ["missing_rates", all, true],
    "a Manager": ["cost", open, true],
    "a Supervisor, labour closed": ["none", closed, false],
    "a Supervisor, labour open": ["cost", open, false],
    "a Technician, labour closed": ["none", closed, false],
    "a Technician, labour open": ["cost", open, false],
  } as const;
  type Reader = (typeof READERS)[keyof typeof READERS];
  type Tab = ReturnType<typeof opened>;
  const LOST = ["the check", "a Cost read", "an export"] as const;

  /** Cost with a chosen asset on screen, a read and a file on their way. */
  async function busy([labour, answer, seesLabour]: Reader) {
    unmountAll();
    asked = [];
    const tab = opened({ seesLabour, accessKey: labour });
    await tab.answers(0, answer(), 200, "s1");
    await tab.check(labour, 204, "s1");
    tab.now().choose({ asset: PUMP.id, open: { by: "asset", key: PUMP.id } });
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().retry();
    tab.now();
    return { tab, files, file: 2, read: 3 };
  }
  /** Hum refuses, and the page's own read after that is refused too. */
  async function lose(tab: Tab, way: (typeof LOST)[number]) {
    if (way === "the check") await tab.check(GONE);
    else {
      if (way === "an export") press(tab.now(), () => {}).onClick();
      else tab.now().choose({ compare: !tab.now().place.compare });
      tab.now();
      await tab.answers(asked.length - 1, { error: "not_found" }, 404);
    }
    return tab.now();
  }
  /** The read the page is waiting for; an older one answers nobody. */
  const latest = () => asked.findLastIndex((one) => !isCheck(one));
  const settled = async (tab: Tab) => {
    for (let n = 4; n < asked.length; n++)
      if (!isCheck(asked[n] as Asked))
        await tab.answers(n, { error: "not_found" }, 404);
    return tab.now();
  };
  const nothing = (report: CostReportRead, files: unknown[]) => {
    assert.equal(report.shown, null);
    assert.deepEqual(files, []);
  };

  for (const [who, reader] of Object.entries(READERS))
    for (const way of LOST)
      it(`ends everything for ${who} once ${way} says it is gone`, async () => {
        const { tab, files, file, read } = await busy(reader);
        const told = await lose(tab, way);
        nothing(told, files);
        assert.equal(told.may, false, "the page says they can't see it");
        assert.deepEqual([told.place.asset, told.place.open], [null, null]);
        assert.doesNotMatch(told.address, new RegExp(PUMP.id));
        nothing(await tab.answers(file, reader[1](), 200, "s1"), files);
        nothing(await tab.answers(read, reader[1](), 200, "s1"), files);
        await settled(tab);
        const before = reads();
        for (let n = 0; n < 3; n++) {
          const again = await tab.check(GONE);
          nothing(again, files);
          assert.equal(again.may, false);
        }
        assert.equal(reads(), before, "saying it again asks for nothing");
      });

  for (const [who, reader] of Object.entries(READERS))
    for (const way of LOST)
      for (const late of ["before", "after"] as const)
        for (const order of [
          ["file", "read"],
          ["read", "file"],
        ] as const)
          it(`starts afresh for ${who}: lost by ${way}, the old ${order.join(" and ")} ${late} it is given back`, async () => {
            const { tab, files, ...old } = await busy(reader);
            const [labour, answer] = reader;
            await lose(tab, way);
            await settled(tab);
            const arrive = async () => {
              // One from the access that ended, one from the access given back.
              for (const [n, which] of order.entries()) {
                await tab.answers(old[which], answer(), 200, n ? "s2" : "s1");
                assert.equal(tab.now().shown, null);
                assert.deepEqual(files, []);
              }
            };
            if (late === "before") await arrive();
            assert.equal(tab.now().may, false);
            const told = await tab.check(labour, 204, "s2");
            assert.equal(told.may, true, "by the next check");
            assert.equal(told.shown, null);
            if (late === "after") await arrive();
            const back = await tab.answers(latest(), answer(), 200, "s2");
            assert.ok(back.shown);
            assert.equal(back.failed, null);
            assert.deepEqual([back.place.asset, back.place.open], [null, null]);
            assert.deepEqual(files, [], "a file from before stays unsaved");
            press(back, (file) => (files as unknown[]).push(file)).onClick();
            await tab.answers(asked.length - 1, answer(), 200, "s2");
            assert.equal(files.length, 1, "and a new one saves");
            const before = reads();
            const { shown } = tab.now();
            for (let n = 0; n < 3; n++)
              assert.equal((await tab.check(labour, 204, "s2")).shown, shown);
            assert.equal(reads(), before);
          });

  it("starts afresh when it was lost and given back between two checks", async () => {
    for (const reader of Object.values(READERS)) {
      const { tab, files, file, read } = await busy(reader);
      const [labour, answer] = reader;
      const told = await tab.check(labour, 204, "s2");
      assert.equal(told.shown, null);
      assert.equal(told.may, true);
      assert.equal(told.place.asset, null);
      const fresh = latest();
      assert.equal((await tab.answers(read, answer(), 200, "s1")).shown, null);
      await tab.answers(file, answer(), 200, "s1");
      assert.deepEqual(files, [], "not from the access that ended");
      const again = latest();
      assert.ok((await tab.answers(fresh, answer(), 200, "s2")).shown);
      await tab.answers(again, answer(), 200, "s2");
      assert.equal(files.length, 1, "the file is made from a new answer");
    }
  });

  it("goes by the role it is given back with", async () => {
    for (const [from, labour, answer] of [
      ["a Manager", "none", closed],
      ["an Admin", "cost", open],
      ["a Supervisor, labour closed", "cost", open],
    ] as const) {
      const { tab, files, file, read } = await busy(READERS[from]);
      await lose(tab, "the check");
      await settled(tab);
      await tab.check(labour, 204, "s2");
      await tab.answers(read, READERS[from][1](), 200, "s1");
      await tab.answers(file, READERS[from][1](), 200, "s1");
      nothing(tab.now(), files);
      const back = await tab.answers(latest(), answer(), 200, "s2");
      assert.equal(back.shown?.value.withheld === "labour", labour === "none");
      assert.doesNotMatch(JSON.stringify(back.shown), /states_missing_rates/);
    }
  });

  it("keeps no comparison from before the right to one went, and gains it with the right", async () => {
    const compared = /more in US dollars|less in US dollars/;
    for (const order of ["file first", "page first"] as const)
      for (const [labour, was, is] of [
        ["cost", all, blind],
        ["missing_rates", blind, all],
      ] as const) {
        unmountAll();
        asked = [];
        const tab = opened({ accessKey: "one", seesLabour: true });
        await tab.answers(0, was(), 200, "s1");
        tab.now().choose({ view: "change", open: { by: "all" } });
        const files: unknown[] = [];
        press(tab.now(), (file) => files.push(file)).onClick();
        tab.now().retry();
        tab.now();
        assert.equal((await tab.check(labour, 204, "s2")).shown, null);
        const fresh = latest();
        for (const n of order === "file first" ? [1, 2] : [2, 1])
          await tab.answers(n, was(), 200, "s1");
        assert.equal(tab.now().shown, null);
        assert.deepEqual(files, []);
        for (let n = fresh; n < asked.length; n++)
          await tab.answers(n, is(), 200, "s2");
        const { shown, place } = tab.now();
        assert.ok(shown);
        const seen = JSON.stringify(costPage(shown.value, place));
        assert.equal(files.length, 1);
        for (const said of [seen, await textOf(files)])
          if (is === all) assert.match(said, compared);
          else {
            assert.doesNotMatch(said, compared);
            assert.match(said, /only an Admin can see/);
          }
      }
  });

  it("is not kept refused by an old read that failed", async () => {
    const { tab, read } = await busy(READERS["a Supervisor, labour closed"]);
    await lose(tab, "the check");
    await settled(tab);
    await tab.check("none", 204, "s2");
    await tab.answers(asked.length - 1, closed(), 200, "s2");
    assert.ok(tab.now().shown);
    await tab.answers(read, { error: "not_found" }, 404);
    await tab.check("none", 204, "s2");
    const back = await tab.answers(latest(), closed(), 200, "s2");
    assert.equal(back.may, true);
    assert.ok(back.shown);
  });

  it("lets go of nothing at another site opened in between", async () => {
    const { tab, files, file, read } = await busy(
      READERS["a Supervisor, labour closed"],
    );
    void checkNow();
    const check = asked.length - 1;
    tab.set({ siteId: OTHER });
    const there = await tab.answers(asked.length - 1, closed(), 200, "t1");
    assert.ok(there.shown);
    const heard = await tab.checked(check, GONE);
    assert.equal(heard.shown?.value, there.shown?.value);
    assert.equal(heard.may, true);
    await tab.answers(file, closed(), 200, "s1");
    await tab.answers(read, closed(), 200, "s1");
    assert.deepEqual(files, []);
    assert.equal(tab.now().shown?.value, there.shown?.value);
    const home = tab.set({ siteId: SITE });
    assert.equal(home.may, false);
    assert.equal(home.shown, null);
  });

  it("is not lost to a check or a read that failed", async () => {
    const tab = opened();
    const { shown } = await tab.answers(0, closed(), 200, "s1");
    await tab.check(GONE, 502);
    await tab.check(undefined, 204);
    assert.equal(tab.now().shown, shown);
    tab.now().retry();
    tab.now();
    const failed = await tab.answers(asked.length - 1, { error: "no" }, 500);
    assert.equal(failed.may, true);
    assert.ok(failed.failed);
    assert.equal(reads(), 2);
  });

  it("asks again only so often when access keeps changing", async () => {
    const tab = opened();
    await tab.answers(0, closed(), 200, "s1");
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    for (let n = 1; n <= 3; n++) {
      const file = asked.length - 1;
      await tab.check("none", 204, `n${n}`);
      await tab.answers(asked.length - 1, closed(), 200, `n${n}`);
      await tab.answers(file, closed(), 200, "s1");
    }
    assert.deepEqual(files, []);
    assert.equal(tab.now().may, true);
  });

  it("lets slow reads and files through while access stays", async () => {
    for (const [labour, answer, seesLabour] of Object.values(READERS)) {
      unmountAll();
      asked = [];
      const tab = opened({ seesLabour });
      const files: unknown[] = [];
      for (let n = 0; n < 3; n++) await tab.check(labour, 204, "s1");
      const first = await tab.answers(0, answer(), 200, "s1");
      assert.ok(first.shown);
      press(first, (file) => files.push(file)).onClick();
      tab.now().choose({ compare: false });
      tab.now();
      for (let n = 0; n < 4; n++) await tab.check(labour, 204, "s1");
      await tab.answers(4, answer(), 200, "s1");
      assert.equal((await tab.answers(5, answer(), 200, "s1")).waiting, false);
      assert.equal(files.length, 1);
      assert.equal(reads(), 3);
    }
  });
});

// Two questions on their way at once can be answered in either order. Every
// order is tried in cost-orders-1730.test.ts; these are the ones with a name.
describe("answers that disagree", () => {
  const reads = () => asked.filter((one) => !isCheck(one)).length;
  const latest = () => asked.findLastIndex((one) => !isCheck(one));
  const CHANGES = {
    "access lost and given back": ["none", closed, "none", closed],
    "labour closed": ["cost", open, "none", closed],
    "labour opened": ["none", closed, "cost", open],
    "a role changed": ["cost", open, "cost", open],
  } as const;
  const stamped = ({ shown }: CostReportRead, n: number) =>
    shown?.value.current.definition === `answer ${n}`;
  /** An answer that says which question it was for. */
  const numbered = (answer: () => CostPageAnswer, n: number) => {
    const body = answer();
    body.current.definition = `answer ${n}`;
    return body;
  };
  /** Cost under the first access, with a file (1), a refresh (2) and a check (3) asked. */
  async function held(answer: () => CostPageAnswer) {
    unmountAll();
    asked = [];
    const tab = opened();
    await tab.answers(0, answer(), 200, "s1");
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().retry();
    tab.now();
    void checkNow();
    return { tab, files };
  }

  for (const [what, [, was, labour, is]] of Object.entries(CHANGES)) {
    it(`takes a check that answers after an older read arrived: ${what}`, async () => {
      const { tab, files } = await held(was);
      await tab.answers(2, was(), 200, "s1");
      assert.ok(tab.now().shown);
      const told = await tab.checked(3, labour, 204, "s2");
      assert.equal(told.shown, null);
      const fresh = latest();
      assert.equal(fresh, 4);
      await tab.answers(1, was(), 200, "s1");
      assert.deepEqual(files, [], "the old file isn't saved");
      const again = latest();
      assert.equal(again, 5, "it is asked for again");
      await tab.answers(fresh, numbered(is, fresh), 200, "s2");
      assert.ok(stamped(tab.now(), fresh));
      await tab.answers(again, is(), 200, "s2");
      assert.equal(files.length, 1);
      assert.equal(reads(), 5);
    });

    it(`trusts neither when an older check arrives after a newer read: ${what}`, async () => {
      const { tab, files } = await held(is);
      // Changed twice: the check was answered between, and arrives last.
      await tab.answers(2, was(), 200, "s3");
      await tab.answers(latest(), was(), 200, "s3");
      assert.ok(tab.now().shown);
      const before = reads();
      const told = await tab.checked(3, labour, 204, "s2");
      assert.equal(told.shown, null);
      assert.equal(told.may, true);
      assert.equal(reads(), before + 1, "one fresh read");
      const fresh = latest();
      await tab.answers(1, is(), 200, "s1");
      assert.deepEqual(files, []);
      await tab.answers(fresh, numbered(was, fresh), 200, "s3");
      assert.ok(stamped(tab.now(), fresh));
      await tab.answers(latest(), was(), 200, "s3");
      assert.equal(files.length, 1);
    });
  }

  it("ends files at a refusal it can't date, and recovers by itself", async () => {
    for (const first of ["refusal", "read"] as const) {
      const { tab, files } = await held(closed);
      if (first === "read") await tab.answers(2, closed(), 200, "s1");
      const told = await tab.checked(3, "refused");
      assert.equal(told.may, false);
      assert.equal(told.shown, null);
      const fresh = latest();
      await tab.answers(1, closed(), 200, "s1");
      if (first === "refusal") await tab.answers(2, closed(), 200, "s1");
      assert.equal(tab.now().may, false, "an older answer changes nothing");
      await tab.answers(latest(), closed(), 200, "s2");
      const back = await tab.answers(latest(), closed(), 200, "s2");
      assert.ok(latest() >= fresh);
      assert.equal(back.may, true);
      assert.ok(back.shown);
      assert.deepEqual(files, []);
    }
  });

  it("asks again for each of two files at once", async () => {
    const { tab, files } = await held(closed);
    press(tab.now(), (file) => files.push(file)).onClick();
    await tab.answers(2, closed(), 200, "s1");
    await tab.checked(3, "none", 204, "s2");
    await tab.answers(1, closed(), 200, "s1");
    await tab.answers(4, closed(), 200, "s1");
    assert.deepEqual(files, []);
    for (const n of [7, 6, 5]) await tab.answers(n, closed(), 200, "s2");
    assert.equal(files.length, 2);
    assert.equal(reads(), 7);
    assert.ok(tab.now().shown);
  });

  it("gives up on a file after a conflict in each of three tries", async () => {
    const { tab, files } = await held(closed);
    await tab.answers(2, closed(), 200, "s1");
    await tab.checked(3, "none", 204, "n0");
    for (let n = 1, file = 1; n <= 3; n++) {
      await tab.answers(file, closed(), 200, `n${n - 1}`);
      file = latest();
      await tab.check("none", 204, `n${n}`);
    }
    assert.deepEqual(files, []);
    await tab.answers(latest(), closed(), 200, "n3");
    assert.ok(tab.now().shown);
    assert.deepEqual(files, []);
  });

  it("takes several checks in any order without going back", async () => {
    const { tab } = await held(closed);
    void checkNow();
    void checkNow();
    await tab.checked(5, "none", 204, "s2");
    const told = await tab.checked(3, "none", 204, "s1");
    assert.equal(told.shown, null);
    await tab.answers(latest(), closed(), 200, "s2");
    const { shown } = tab.now();
    assert.ok(shown);
    const before = reads();
    await tab.checked(4, "none", 204, "s2");
    assert.equal(tab.now().shown, shown);
    assert.equal(reads(), before);
  });

  it("shows that it didn't load when the fresh read fails, never the old figures", async () => {
    const { tab } = await held(closed);
    await tab.answers(2, closed(), 200, "s3");
    await tab.answers(latest(), closed(), 200, "s3");
    await tab.checked(3, "none", 204, "s2");
    const failed = await tab.answers(latest(), { error: "no" }, 500);
    assert.ok(failed.failed);
    assert.equal(failed.may, true);
    assert.equal(failed.shown, null);
    await tab.checked(asked.push(asked[3] as Asked) - 1, "none", 204, "s3");
    assert.equal(tab.now().shown, null);
  });
});
