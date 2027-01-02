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
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { elements, mount, unmountAll } from "./drive-component.ts";

const { CostReport } = await import("../src/reports/cost/CostReport.tsx");

// An Admin closes labour cost at a site while a Supervisor there has Cost open
// (#1730). Their role stays, so only what Hum answers can tell the tab.

const SITE = "0c000000-0000-4000-8000-000000000001";
const OTHER = "0c000000-0000-4000-8000-000000000002";
type Asked = { url: string; answer: (body: object, status?: number) => void };
let asked: Asked[] = [];
const fetched = globalThis.fetch;
let page: EventTarget & { visibilityState?: string };
let screen: EventTarget;

beforeEach(() => {
  asked = [];
  globalThis.fetch = ((url: string) =>
    new Promise((resolve) =>
      asked.push({
        url: String(url),
        answer: (body, status = 200) =>
          resolve(Response.json(body, { status })),
      }),
    )) as typeof fetch;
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
  };
}
/** What someone who sees labour, but not which hours have no rate, is given. */
const open = () =>
  JSON.parse(
    JSON.stringify(answerOf(), (key, value) =>
      key === "states_missing_rates" || key === "worked_ms" ? undefined : value,
    ),
  ) as CostPageAnswer;
const closed = () => withoutLabour();
const hasLabour = ({ shown }: CostReportRead) =>
  shown !== null && JSON.stringify(shown.value).includes("Dana Reyes");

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
