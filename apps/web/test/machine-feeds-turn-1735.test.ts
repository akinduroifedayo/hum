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
const { noToasts, sayToast, settleToasts, toastWaited } = await import(
  "../src/shell/toast-line.ts"
);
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
/** The same feed after another Admin gave its signal another unit, which leaves its version. */
const inFahrenheit = (feed: MachineFeedView): MachineFeedView => ({
  ...feed,
  signals: [{ ...signal, unit: "°F", mapping: 3, approved: false }],
});

const cases: ["on" | "off", string, MachineFeedView][] = [
  ["on", "Turn on", testing],
  ["on", "Turn on changes", inFahrenheit(on)],
  ["off", "Turn off", on],
];

const settle = () => new Promise((done) => setTimeout(done, 5));

/** Hum with one feed, which another Admin changes. */
async function hum(
  first: MachineFeedView,
  turned: (feed: MachineFeedView) => void = () => {},
) {
  const held = { feed: first, gone: false };
  const sent: unknown[] = [];
  const said: string[] = [];
  const turn = (state: "on" | "off") => async (_id: string, seen: unknown) => {
    sent.push(seen);
    // Both turns take what was seen, as the server does.
    const { version, signals } = held.feed;
    const same =
      JSON.stringify(seen) ===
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
      list: async () => ({ ok: true, value: held.gone ? [] : [held.feed] }),
      turnOn: turn("on"),
      turnOff: turn("off"),
    } as never,
    onRefused: () => {},
    notices: () => ({ notify() {}, notifyState() {} }),
    onGone: () => {},
    onTurned: (feed) => {
      said.push(`${feed.id} ${feed.state}`);
      turned(feed);
    },
  });
  await desk.load();
  return { held, sent, said, desk };
}

/** The dialog as the page opens it on what it has read. */
function open(server: Awaited<ReturnType<typeof hum>>, to: "on" | "off") {
  const focused: string[] = [];
  const asks = mount(TurnAsk as unknown as Drawn["type"], {
    to,
    feed: server.desk.get().feeds[0],
    site: { name: "Dallas Plant 02", time_zone: "America/Chicago" },
    desk: server.desk,
    busy: false,
    online: true,
    onClose: () => {},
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

  /** What another Admin can do to the signals. The feed's version stays. */
  const changes: [
    string,
    RegExp,
    (signals: MachineSignalView[]) => MachineSignalView[],
  ][] = [
    [
      "a unit",
      /Bearing temperature, in\/s/,
      ([first, ...rest]) => [
        { ...signal, ...first, unit: "in/s", mapping: 4, approved: false },
        ...rest,
      ],
    ],
    [
      "a signal added",
      /m304\.new/,
      (signals) => [...signals, { ...signal, id: "s3", name: "m304.new" }],
    ],
    ["a signal removed", /m304\.temp/, ([first]) => (first ? [first] : [])],
  ];
  for (const [to, name, feed] of cases)
    for (const [what, shown, change] of changes)
      it(`only closes, and sends nothing more: ${name}, ${what}`, async () => {
        const wind = { ...signal, id: "s2", name: "m304.wind" };
        const server = await hum({ ...feed, signals: [...feed.signals, wind] });
        const dialog = open(server, to);
        assert.equal(dialog.buttons().length, 2);
        const before = server.held.feed;
        const theirs = { ...before, signals: change(before.signals) };
        server.held.feed = theirs;
        await dialog.submit();
        assert.equal(server.sent.length, 1);
        assert.deepEqual(dialog.buttons(), ["Close"]);
        const { title, body } = dialog.modal();
        assert.equal(title, "Line 3 gateway has changed");
        assert.match(JSON.stringify(body), /close this, check the setup/);
        assert.match(JSON.stringify(body), shown);
        assert.equal(
          JSON.stringify(body).includes("m304.wind"),
          what !== "a signal removed",
        );
        assert.deepEqual(dialog.focused, ["notice"]);
        for (let press = 0; press < 10; press++) await dialog.submit();
        assert.equal(server.sent.length, 1);
        assert.equal(server.held.feed, theirs);
        assert.deepEqual(server.said, []);

        // Opened again on purpose, it asks for the feed as it is now.
        const again = open(server, to);
        assert.equal(again.buttons().length, 2);
        await again.submit();
        assert.deepEqual(server.sent[1], {
          version: before.version,
          signals: theirs.signals.map(({ id, mapping }) => ({ id, mapping })),
        });
        assert.equal(server.held.feed.state, to);
        assert.deepEqual(server.said, [`f1 ${to}`]);
      });
});

describe("what a toast says about a feed's state", () => {
  /** The desk, with the shell's messages as the page keeps them. */
  async function page(first: MachineFeedView) {
    let line = noToasts;
    const say = (text: string) => {
      line = sayToast(line, { text }, true);
    };
    const server = await hum(first, ({ id, name, state }) => {
      line = sayToast(
        line,
        { text: `${name} is ${state}.`, about: { site: "s1", id, state } },
        true,
      );
    });
    const { desk } = server;
    /** Whether the page and the messages ever disagreed. */
    const wrong: string[] = [];
    const texts = () =>
      [line.now, ...line.after].flatMap((each) => (each ? [each.text] : []));
    desk.subscribe(() => {
      const { feeds } = desk.get();
      line = settleToasts(line, "s1", (id, state) =>
        feeds.some((feed) => feed.id === id && feed.state === state),
      );
      const state = feeds[0]?.state;
      for (const text of texts())
        if (/ is o/.test(text) && text !== `Line 3 gateway is ${state}.`)
          wrong.push(`${state}: ${text}`);
    });
    const turn = async (to: "on" | "off") => {
      const [feed] = desk.get().feeds;
      assert.ok(feed);
      await desk.turn(to, feed);
    };
    const waits = () => {
      line = toastWaited(line);
    };
    return { ...server, say, texts, turn, waits, wrong };
  }

  it("is the newer state in the older one's place, when the same Admin turns it", async () => {
    const { say, texts, turn, waits, wrong } = await page(testing);
    await turn("on");
    waits();
    say("Signal saved.");
    assert.deepEqual(texts(), ["Line 3 gateway is on.", "Signal saved."]);
    await turn("off");
    assert.deepEqual(texts(), ["Line 3 gateway is off.", "Signal saved."]);
    await turn("on");
    assert.deepEqual(texts(), ["Line 3 gateway is on.", "Signal saved."]);
    assert.deepEqual(wrong, []);
  });

  it("goes when another Admin turns it off or removes it, and nothing takes its place", async () => {
    for (const now of [[{ ...on, state: "off", version: 9 }], []]) {
      const { desk, held, say, texts, turn, waits, wrong } =
        await page(testing);
      await turn("on");
      waits();
      say("Signal saved.");
      Object.assign(held, { feed: now[0], gone: now.length === 0 });
      await desk.load();
      assert.deepEqual(texts(), ["Signal saved."]);
      assert.deepEqual(wrong, []);
    }
  });
});
