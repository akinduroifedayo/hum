import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { MachineFeedView, MachineSignalView } from "@hum/session";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { createMachineFeedsDesk } = await import("../src/machine-feeds-desk.ts");
const { TurnAsk } = await import("../src/machine-feeds/MachineFeedsPage.tsx");

// #1735: once Hum refuses to turn a changed feed on or off, the dialog shows
// the feed as it is now and only closes. A late press can't approve it.

const signal = {
  id: "s1",
  name: "m304.temp",
  asset_id: "a1",
  asset_code: "AST-0001",
  asset_name: "Drive Motor M-304",
  meaning: "condition",
  measures: "Bearing temperature",
  unit: "°C",
  words: [],
  mapping: 1,
  approved: false,
  last_good: null,
} as unknown as MachineSignalView;
const testing = {
  id: "f1",
  name: "Line 3 gateway",
  version: 1,
  state: "testing",
  state_since: "2026-12-30T10:00:00Z",
  state_by: null,
  sender: { id: "p1", name: "Gateway key", keys: [], problem: null },
  signals: [signal],
} as MachineFeedView;
const on: MachineFeedView = {
  ...testing,
  state: "on",
  signals: [{ ...signal, approved: true }],
};
/** The same feed after another Admin gave its signal another unit. */
const inFahrenheit = (feed: MachineFeedView): MachineFeedView => ({
  ...feed,
  version: feed.version + 1,
  signals: [{ ...signal, unit: "°F", mapping: 3, approved: false }],
});

const cases: ["on" | "off", string, MachineFeedView][] = [
  ["on", "Turn on", testing],
  ["on", "Turn on changes", inFahrenheit(on)],
  ["off", "Turn off", on],
];

const settle = () => new Promise((done) => setTimeout(done, 5));

/** Hum with one feed, which another Admin changes. */
async function hum(first: MachineFeedView) {
  const held = { feed: first };
  const sent: unknown[] = [];
  const turn = (state: "on" | "off") => async (_id: string, seen: unknown) => {
    sent.push(seen);
    const { version, signals } = held.feed;
    const same =
      state === "off"
        ? seen === version
        : JSON.stringify(seen) ===
          JSON.stringify({
            version,
            signals: signals.map(({ id, mapping }) => ({ id, mapping })),
          });
    if (!same) return { ok: false, error: { error: "changed" } } as const;
    held.feed = { ...held.feed, state };
    return { ok: true, value: held.feed } as const;
  };
  const desk = createMachineFeedsDesk({
    api: {
      list: async () => ({ ok: true, value: [held.feed] }),
      turnOn: turn("on"),
      turnOff: turn("off"),
    } as never,
    onRefused: () => {},
    onGone: () => {},
  });
  await desk.load();
  return { held, sent, desk };
}

/** The dialog as the page opens it on what it has read. */
function open(server: Awaited<ReturnType<typeof hum>>, to: "on" | "off") {
  const said: string[] = [];
  const focused: string[] = [];
  const asks = mount(TurnAsk as unknown as Drawn["type"], {
    to,
    feed: server.desk.get().feeds[0],
    site: { name: "Dallas Plant 02", time_zone: "America/Chicago" },
    desk: server.desk,
    busy: false,
    online: true,
    onClose: () => {},
    onSaved: (message: string) => said.push(message),
  });
  const first = asks.tree() as Drawn;
  const ask = mount(first.type, first.props, (element) => ({
    focus: () => focused.push(element.type === "button" ? "Close" : "notice"),
  }));
  const modal = () => {
    ask.update((asks.tree() as Drawn).props);
    return one(ask.tree(), "Modal").props;
  };
  return {
    said,
    focused,
    modal,
    /** Whatever presses it: a button, a key or the browser. */
    async submit() {
      modal().onSubmit({ preventDefault() {}, stopPropagation() {} });
      await settle();
    },
    buttons: () =>
      elements(modal().actions).flatMap(({ type, props }) =>
        typeof type === "function"
          ? [props.label]
          : type === "button"
            ? [props.children]
            : [],
      ),
  };
}

describe("a feed that changed while its turn on or off was open", () => {
  afterEach(unmountAll);

  for (const [to, name, feed] of cases)
    it(`only closes, and sends nothing more: ${name}`, async () => {
      const server = await hum(feed);
      const dialog = open(server, to);
      assert.equal(dialog.buttons().length, 2);
      const theirs = {
        ...inFahrenheit(feed),
        signals: [{ ...signal, unit: "in/s", mapping: 4, approved: false }],
      };
      server.held.feed = theirs;
      await dialog.submit();
      assert.equal(server.sent.length, 1);
      assert.deepEqual(dialog.buttons(), ["Close"]);
      const { title, body } = dialog.modal();
      assert.equal(title, "Line 3 gateway has changed");
      assert.match(JSON.stringify(body), /close this, check the setup/);
      assert.match(JSON.stringify(body), /Bearing temperature, in\/s/);
      assert.deepEqual(dialog.focused, ["notice"]);
      for (let press = 0; press < 10; press++) await dialog.submit();
      assert.equal(server.sent.length, 1);
      assert.equal(server.held.feed, theirs);
      assert.deepEqual(dialog.said, []);

      // Opened again on purpose, it asks for the feed as it is now.
      const again = open(server, to);
      assert.equal(again.buttons().length, 2);
      await again.submit();
      assert.deepEqual(
        server.sent[1],
        to === "off"
          ? theirs.version
          : { version: theirs.version, signals: [{ id: "s1", mapping: 4 }] },
      );
      assert.equal(server.held.feed.state, to);
      assert.equal(again.said.length, 1);
    });
});
