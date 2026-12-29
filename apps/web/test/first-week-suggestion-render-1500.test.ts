import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type FirstWeekSuggestion, firstWeekSteps } from "@hum/session";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { memoryStore } from "../src/device.ts";
import type { FirstWeekApi } from "../src/first-week-api.ts";
import { createFirstWeekStore } from "../src/home/first-week-store.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";
import { firstWeek, SITE } from "./first-week-sample.ts";

// Home's own panel, its hooks and the real suggestion call, on a server that
// answers what the test says. The counts never change here: only what Hum
// makes of the records behind them does.

const { FirstWeekPanel } = await import("../src/home/FirstWeek.tsx");

const about = (id: string, name: string): FirstWeekSuggestion => ({
  site_id: SITE,
  step: "labels",
  fact: "assets_unlabelled",
  total: 1,
  critical: 1,
  critical_assets: 1,
  assets: [{ id, code: "A-1", name }],
  sources: [{ kind: "asset", id, code: "A-1" }],
  written_at: "2026-12-21T06:58:00.000Z",
});
const BOILER = about("0193b1a0-0000-7000-8000-0000000000a1", "Boiler");
const CHILLER = about("0193b1a0-0000-7000-8000-0000000000a2", "Chiller");

const settle = () => new Promise((done) => setImmediate(done));

async function home(first: () => Response) {
  const world = { respond: first };
  const asked: { automatic: boolean; body: unknown }[] = [];
  globalThis.fetch = async (path, init) => {
    assert.equal(path, "/api/first-week/suggestion");
    asked.push({
      automatic: new Headers(init?.headers).has("x-hum-automatic-read"),
      body: init?.body,
    });
    return world.respond();
  };
  const list = firstWeek({
    done: ["data"],
    counts: { labels: { assets: 1, labelled: 0 } },
  });
  const store = createFirstWeekStore({
    api: { read: async () => ({ ok: true, value: list }) } as FirstWeekApi,
    kept: memoryStore(),
    personId: "p1",
  });
  const props = () => ({
    home: { store },
    state: store.current(),
    filled: "first_week",
    visit: { firstWeek: null, firstWeekAsked: 0 },
    context: {
      siteId: SITE,
      timeZone: "Europe/Berlin",
      online: true,
      now: new Date("2026-12-21T09:00:00Z"),
    },
  });
  const panel = mount(FirstWeekPanel as unknown as Drawn["type"], props());
  const draw = () => {
    panel.update(props());
    return panel.tree();
  };
  draw();
  store.subscribe(draw);
  const read = async () => {
    store.refresh();
    await settle();
    await settle();
  };
  await read();
  return {
    world,
    asked,
    read,
    /** The next step as Home draws it. */
    html() {
      const steps = elements(draw()).filter((each) => nameOf(each) === "Step");
      assert.equal(steps.length, firstWeekSteps.length);
      const next = steps.find((each) => each.props.next);
      assert.ok(next);
      return renderToStaticMarkup(
        createElement(next.type as string, next.props),
      );
    },
  };
}
const says = (suggestion: FirstWeekSuggestion | null) => () =>
  Response.json({ suggestion });

describe("the suggestion as Home draws it (#1500)", () => {
  const real = globalThis.fetch;
  afterEach(() => {
    unmountAll();
    globalThis.fetch = real;
  });

  it("names the new records when they make up the same counts", async () => {
    const { world, read, html, asked } = await home(says(BOILER));
    assert.match(html(), /Boiler/);
    world.respond = says(CHILLER);
    await read();
    assert.match(html(), /Chiller/);
    assert.doesNotMatch(html(), /Boiler/);
    assert.deepEqual(asked, [
      { automatic: false, body: "{}" },
      { automatic: true, body: "{}" },
    ]);
  });

  const nothing: [string, () => Response][] = [
    ["nothing to say, as with AI off", says(null)],
    ["an error", () => Response.json({ error: "x" }, { status: 500 })],
    [
      "no connection",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ];
  for (const [what, respond] of nothing)
    it(`leaves no gap after ${what}, and draws what a later read brings`, async () => {
      const { world, read, html } = await home(respond);
      assert.doesNotMatch(html(), /fw-suggestion/);
      await read();
      assert.doesNotMatch(html(), /fw-suggestion/);
      world.respond = says(BOILER);
      await read();
      assert.match(html(), /Boiler/);
      world.respond = respond;
      await read();
      assert.doesNotMatch(html(), /fw-suggestion/);
    });
});
