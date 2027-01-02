import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { CostPageAnswer } from "@hum/session/cost-page";
import {
  answerOf,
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
  answer: (body: object, status?: number) => void;
  /** Answers the session check, which has no body. */
  check: (labour?: string, status?: number) => void;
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
        check: (labour, status = 204) =>
          resolve(
            new Response(null, {
              status,
              headers: labour === undefined ? {} : { "x-hum-labour": labour },
            }),
          ),
        answer: (body, status = 200) =>
          resolve(Response.json(body, { status })),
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
    async answers(n: number, body: object, status?: number) {
      now();
      const read = asked[n];
      assert.ok(read, `read ${n} was never asked`);
      read.answer(body, status);
      for (let i = 0; i < 4; i++) await sleep(2);
      return now();
    },
    /** Answers the nth question, a session check. */
    async checked(n: number, labour?: string, status?: number) {
      now();
      const check = asked[n];
      assert.ok(check && isCheck(check), `${n} is no session check`);
      check.check(labour, status);
      for (let i = 0; i < 4; i++) await sleep(2);
      return now();
    },
    /** The next session check, answered at once. */
    async check(labour?: string, status?: number) {
      now();
      void checkNow();
      return this.checked(asked.length - 1, labour, status);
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
    await tab.answers(0, open());
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().choose({ compare: false });
    await tab.answers(2, closed());
    await tab.answers(1, open());
    assert.deepEqual(files, []);
    await tab.answers(asked.length - 1, closed());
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
        assert.equal(asked.length, before + 1, "it asks once more");
        assert.ok(tab.now().shown, "the page keeps its figures");
        await tab.answers(before, closed());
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
        assert.ok(told.shown, "the figures it may see stay");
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
      await tab.answers(0, was());
      press(tab.now(), () => {}).onClick();
      await tab.answers(1, now());
      await tab.answers(2, now());
      // Given back while Hum answers these two, and taken away again.
      const files: unknown[] = [];
      press(tab.now(), (file) => files.push(file)).onClick();
      tab.now().retry();
      tab.now();
      press(tab.now(), () => {}).onClick();
      await tab.answers(5, now());
      assert.equal(asked.length, 6);
      const told = await tab.answers(4, was());
      assert.ok(told.shown);
      assert.doesNotMatch(JSON.stringify(told.shown.value), seen);
      await tab.answers(3, was());
      assert.deepEqual(files, []);
      await tab.answers(6, now());
      const then = await tab.answers(7, now());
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
    assert.equal(asked.length, 1 + 3 + 3 + 1);
  });

  it("says the page didn't load when every try came from before", async () => {
    const tab = await knownClosed();
    tab.now().choose({ compare: false });
    tab.now();
    for (let n = 0; n < 3; n++) {
      const old = asked.length - 1;
      void createWorkOrdersApi().timeCategories(SITE);
      await tab.answers(old + 1, setting(false));
      await tab.answers(old, open());
    }
    const end = tab.now();
    assert.equal(asked.length, 1 + 3 + 3);
    assert.ok(end.failed);
    assert.equal(hasLabour(end), false);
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
    await tab.answers(0, open());
    void checkNow();
    tab.now().retry();
    await tab.answers(2, closed());
    await tab.answers(3, closed());
    const late = await tab.checked(1, "cost");
    assert.equal(late.shown?.value.withheld, "labour");
    assert.equal(reads(), 3);
  });

  it("stops a Cost read and a file that were on their way", async () => {
    const tab = opened();
    await tab.answers(0, open());
    const files: unknown[] = [];
    press(tab.now(), (file) => files.push(file)).onClick();
    tab.now().retry();
    tab.now();
    await tab.check("none");
    assert.equal(asked.length, 5, "the page reads again");
    await tab.answers(1, open());
    assert.equal(hasLabour(await tab.answers(2, open())), false);
    assert.deepEqual(files, []);
    await tab.answers(5, closed());
    assert.match(await textOf(files), /Excluding labour/);
    assert.doesNotMatch(await textOf(files), /Dana Reyes|5,400/);
    await tab.answers(4, closed());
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
      [open, "none", "not_found"],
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
        labour === "none" ? /Dana Reyes/ : /states_missing_rates|worked_ms/,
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
