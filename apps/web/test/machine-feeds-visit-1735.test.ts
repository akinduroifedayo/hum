import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { MachineFeedView, MachineSignalView } from "@hum/session";
import { siteVisitKey } from "../src/home/site-visit.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { toastFor } = await import("../src/shell/Toast.tsx");
const {
  eachToast,
  nextToast,
  noToasts,
  sayToast,
  settleToasts,
  toastWaited,
  visitNotices,
} = await import("../src/shell/toast-line.ts");
const { createMachineFeedsDesk } = await import("../src/machine-feeds-desk.ts");
const { MachineFeedsPage } = await import(
  "../src/machine-feeds/MachineFeedsPage.tsx"
);

// #1735: two sites can each have a feed of one name, so what Machine feeds says
// at one is never shown, kept or said late at the other, or on a return.

type Session = Parameters<typeof siteVisitKey>[0];
const sites = {
  dallas: { id: "s1", name: "Dallas Plant 02", time_zone: "America/Chicago" },
  reno: { id: "s2", name: "Reno Plant 01", time_zone: "America/Los_Angeles" },
};
const signal = {
  id: "g1",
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
const line = (id: string): MachineFeedView =>
  ({
    id,
    name: "Packing line",
    version: 1,
    state: "testing",
    state_since: "2026-12-30T10:00:00Z",
    state_by: null,
    sender: { id: "p1", name: "Gateway key", keys: [], problem: null },
    signals: [signal],
  }) as MachineFeedView;

const settle = () => new Promise((done) => setTimeout(done, 5));
const real = {
  fetch: globalThis.fetch,
  window: Reflect.getOwnPropertyDescriptor(globalThis, "window"),
};

/** The shell's messages and visits, around the page itself. */
function shell() {
  // Each site's feeds, as its server holds them.
  const held: Record<string, MachineFeedView[]> = {
    s1: [line("f1")],
    s2: [line("f2")],
  };
  /** Answers held back, sent in order by `release`. */
  let late: (() => void)[] | null = null;
  const answer = (path: string, method: string) => {
    const [, site = "", id, act] =
      /sites\/(\w+)\/machine-feeds(?:\/(\w+))?(?:\/(.+))?/.exec(path) ?? [];
    const feeds = held[site] ?? [];
    const feed = feeds.find((each) => each.id === id);
    if (method === "GET") return { feeds };
    if (!feed) return null;
    if (method === "DELETE") {
      if (act) feed.signals = [];
      else held[site] = feeds.filter((each) => each !== feed);
      return act ? feed : { removed: true };
    }
    const now = {
      ...feed,
      version: feed.version + 1,
      ...(act === "turn-on" && { state: "on" as const }),
      ...(act === "turn-off" && { state: "off" as const }),
    };
    held[site] = feeds.map((each) => (each === feed ? now : each));
    return now;
  };
  Object.assign(globalThis, {
    fetch: async (path: string, { method = "GET" }: RequestInit = {}) => {
      const body = answer(path, method);
      if (late && method !== "GET")
        await new Promise<void>((done) => late?.push(done));
      return Response.json(body ?? { error: "not_found" }, {
        status: body ? 200 : 404,
      });
    },
  });
  if (!("window" in globalThis))
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        location: { origin: "http://hum.test" },
      }),
    });

  const node = { focus() {} };
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), {
      getElementById: () => node,
      querySelector: () => node,
      querySelectorAll: () => [],
    }),
  });

  let toasts = noToasts;
  let site: keyof typeof sites = "dallas";
  let roles = ["Admin"];
  const keyNow = () =>
    siteVisitKey(
      {
        sites: Object.values(sites).map((each) => ({ ...each, code: each.id })),
        currentSiteCode: sites[site].id,
        rolesAt: { [sites[site].id]: roles },
        companyRole: null,
      } as unknown as Session,
      "ada",
    );
  let visit = { access: keyNow() };
  /** Every message that was on screen or said aloud, with the site it was at. */
  const seen: string[] = [];
  const look = () => {
    const shown = toastFor(toasts.now, visit.access);
    const said = shown && `${site}: ${shown.text}`;
    if (said && seen.at(-1) !== said) seen.push(said);
  };
  const say = (message: Parameters<typeof sayToast>[1]) => {
    toasts = sayToast(toasts, message, true);
    look();
  };
  const settleStates = (
    at: string,
    still: Parameters<typeof settleToasts>[2],
  ) => {
    toasts = settleToasts(toasts, at, still);
    look();
  };
  let page: Mounted;
  const props = () => {
    const mine = visit;
    return {
      site: sites[site],
      online: true,
      compact: false,
      tray: {},
      notices: visitNotices(mine, () => visit, say),
      settleStates,
      onDirty() {},
      onMachine() {},
      onRefused() {},
    };
  };
  const draw = () => {
    page = mount(MachineFeedsPage as unknown as Drawn["type"], props());
    page.tree();
  };
  /** As the shell does once another visit is drawn. */
  const revisit = () => {
    visit = { access: keyNow() };
    look();
    toasts = eachToast(toasts, (each) => toastFor(each, visit.access));
    look();
  };
  draw();
  const tree = () => {
    page.update(props());
    return page.tree();
  };
  return {
    held,
    seen,
    say: (text: string) => say({ text }),
    texts: () =>
      [toasts.now, ...toasts.after].flatMap((each) => (each ? each.text : [])),
    waits: () => {
      toasts = toastWaited(toasts);
    },
    next: () => {
      toasts = nextToast(toasts);
      look();
    },
    async go(to: keyof typeof sites) {
      unmountAll();
      site = to;
      revisit();
      draw();
      await settle();
      tree();
      look();
    },
    async role(now: string[]) {
      roles = now;
      revisit();
      tree();
      await settle();
    },
    hold: () => {
      late = [];
    },
    async release() {
      const waiting = late ?? [];
      late = null;
      for (const send of waiting) send();
      await settle();
      look();
    },
    /** Opens the feed and a question about it, and answers yes. */
    async ask(kind: string, signal?: string) {
      await settle();
      const rows = elements(tree()).filter((e) => nameOf(e) === "FeedRow");
      if (rows.length > 0) rows[0]?.props.onOpen();
      one(tree(), "FeedHead").props.onOver({ kind, signal });
      const over = one(tree(), "FeedOver");
      let inner = mount(over.type, over.props).tree() as Drawn;
      while (nameOf(inner) !== "Modal")
        inner = mount(inner.type, inner.props).tree() as Drawn;
      (inner.props as Props).onSubmit({
        preventDefault() {},
        stopPropagation() {},
      });
      await settle();
      tree();
    },
  };
}

afterEach(() => {
  unmountAll();
  globalThis.fetch = real.fetch;
  Reflect.deleteProperty(globalThis, "document");
  if (!real.window) Reflect.deleteProperty(globalThis, "window");
});

describe("what Machine feeds says at one site", () => {
  const acts: [string, string, string?][] = [
    ["turn-on", "Packing line is on."],
    ["turn-off", "Packing line is off."],
    ["remove", "Packing line removed."],
    ["remove-signal", "m304.temp removed.", "g1"],
  ];
  for (const [kind, text, on] of acts) {
    const at = () => {
      const hum = shell();
      if (kind === "turn-off")
        hum.held.s1 = [{ ...line("f1"), state: "on" }] as MachineFeedView[];
      return hum;
    };

    it(`goes at the switch, and doesn't come back: ${text}`, async () => {
      const hum = at();
      await hum.ask(kind, on);
      assert.deepEqual(hum.texts(), [text]);
      await hum.go("reno");
      assert.deepEqual(hum.texts(), []);
      await hum.go("dallas");
      assert.deepEqual(hum.texts(), []);
      assert.deepEqual(hum.seen, [`dallas: ${text}`]);
    });

    it(`says nothing when its answer comes after the switch, or after going back: ${text}`, async () => {
      for (const there of [["reno"], ["reno", "dallas"]] as const) {
        const hum = at();
        await settle();
        hum.hold();
        await hum.ask(kind, on);
        for (const site of there) await hum.go(site);
        await hum.release();
        assert.deepEqual([hum.texts(), hum.seen], [[], []], there.join());
        unmountAll();
      }
    });

    it(`says nothing when the Admin's roles changed before its answer, and speaks again after: ${text}`, async () => {
      const hum = at();
      await settle();
      hum.hold();
      await hum.ask(kind, on);
      await hum.role(["Admin", "Planner"]);
      await hum.release();
      assert.deepEqual([hum.texts(), hum.seen], [[], []]);
      hum.held.s1 = [{ ...line("f1"), version: 9 }];
      await hum.go("reno");
      await hum.go("dallas");
      await hum.role(["Admin"]);
      await hum.ask("turn-on");
      assert.deepEqual(hum.texts(), ["Packing line is on."]);
    });
  }

  it("goes from the line too, waiting or behind another, and leaves what isn't the site's", async () => {
    const hum = shell();
    hum.say("The full export is ready");
    hum.waits();
    await hum.ask("turn-on");
    await hum.ask("remove-signal", "g1");
    assert.deepEqual(hum.texts(), [
      "The full export is ready",
      "Packing line is on.",
      "m304.temp removed.",
    ]);
    await hum.go("reno");
    assert.deepEqual(hum.texts(), ["The full export is ready"]);
    hum.next();
    assert.deepEqual(hum.texts(), []);

    const waited = shell();
    await waited.ask("turn-on");
    waited.waits();
    waited.say("The full export is ready");
    await waited.go("reno");
    assert.deepEqual(waited.texts(), ["The full export is ready"]);
    assert.deepEqual(waited.seen, [
      "dallas: Packing line is on.",
      "reno: The full export is ready",
    ]);
  });

  it("is for the visit it was taken in, not for a return with the same key", () => {
    const first = { access: "ada at Dallas" };
    let now = first;
    const said: unknown[] = [];
    const { notify, notifyState } = visitNotices(
      first,
      () => now,
      (message) => said.push(message),
    );
    notify("Saved.");
    assert.deepEqual(said, [
      { text: "Saved.", done: false, action: undefined, access: first.access },
    ]);
    now = { ...first };
    notify("Saved.");
    notifyState("On.", { site: "s1", id: "f1", state: "on" });
    assert.equal(said.length, 1);
  });

  it("drops an answer that comes once the page is left, and says a lost feed as the read that found it began", async () => {
    const said: string[] = [];
    let visit = "first";
    let feeds = [line("f1")];
    let answer = () => {};
    const slow = <T>(value: () => T) =>
      new Promise<{ ok: true; value: T }>((done) => {
        answer = () => done({ ok: true, value: value() });
      });
    const desk = createMachineFeedsDesk({
      api: {
        list: async () => ({ ok: true, value: feeds }),
        turnOn: () => slow(() => ({ ...line("f1"), state: "on" })),
      } as never,
      notices: () => {
        const mine = visit;
        const tell = (text: string) => said.push(`${mine}: ${text}`);
        return { notify: tell, notifyState: tell };
      },
      onRefused() {},
      onGone: (_, { notify }) => notify("gone"),
      onTurned: (_, { notifyState }) =>
        notifyState("on", { site: "s1", id: "f1", state: "on" }),
    });
    await desk.load();
    const turning = desk.turn("on", line("f1"));
    await settle();
    visit = "second";
    answer();
    await turning;
    assert.deepEqual(said, ["first: on"]);

    const reading = desk.load({ list: () => slow(() => feeds) });
    visit = "third";
    feeds = [];
    answer();
    await reading;
    assert.deepEqual(said, ["first: on", "second: gone"]);

    feeds = [line("f1")];
    await desk.load();
    const left = desk.turn("on", line("f1"));
    await settle();
    desk.stop();
    answer();
    await left;
    assert.equal(said.length, 2);
  });
});
