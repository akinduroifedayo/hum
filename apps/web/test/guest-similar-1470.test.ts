import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { SimilarFix } from "@hum/session";
import { guestCopy } from "../src/guest-copy.ts";
import { partsCopy } from "../src/parts-copy.ts";
import {
  button,
  type Drawn,
  deep,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { fakeTab } from "./fake-tab.ts";

fakeTab();
const { holdDraft } = await import("../src/unsaved-draft.ts");
const { GuestShell } = await import("../src/guest/GuestShell.tsx");

const A = "a0000000-0000-4000-8000-00000000000a";
const B = "b0000000-0000-4000-8000-00000000000b";
const NOT_THEIRS = "c0000000-0000-4000-8000-00000000000c";
const SITE = "50000000-0000-4000-8000-000000000001";
const at = (id: string) => `/?work-order=${id}&site=${SITE}`;
let saved = () => {};
const typed = () => {
  saved = holdDraft("close-out");
};
const land = () => new Promise((done) => setImmediate(done));

/** A guest's web on `tab`: A and B are assigned to them, nothing else is. */
function guestOn(
  tab: ReturnType<typeof fakeTab>,
  asset: string | null = "c14",
  fixes: SimilarFix[] = [],
) {
  const asked: string[] = [];
  /** What the server answers next: `fails` for any order, `count` on A and B. */
  const server: { fails?: Props; count?: Props; held?: (() => void)[] } = {};
  /** With `held` set, an answer is fixed when asked and lands when called. */
  const arrives = async <T>(answer: T): Promise<T> => {
    const { held } = server;
    if (held) await new Promise<void>((go) => held.push(go));
    return answer;
  };
  const read = (id: string) =>
    !server.fails && (id === A || id === B)
      ? {
          ok: true,
          value: {
            work_order: {
              id,
              site_id: SITE,
              asset_id: asset,
              code: id === A ? "WO-0008" : "WO-0007",
              title: "Belt slips",
              status: "scheduled",
              description: null,
            },
            media: [],
            time: [],
            holds: [],
            late_closeout: [],
            closeout: null,
            assigned_bin_count: server.count,
          },
        }
      : { ok: false, error: server.fails ?? { error: "not_found" } };
  const props = {
    session: {
      guest: { ends_on: "2027-01-15" },
      person: { id: "g1", name: "Noor Haddad", email: "noor@example.test" },
      sites: [{ id: SITE, code: "D02", name: "Plant", time_zone: "UTC" }],
      rolesAt: {},
      currentSiteCode: "D02",
    },
    personId: "g1",
    guests: {
      work: async () => ({ ok: true, value: { work_orders: [] } }),
      closeOutSetting: async () => ({ ok: false }),
    },
    works: {
      detail: (id: string) => arrives(read(id)),
      move: (id: string) => arrives(read(id)),
      similarFixes: async (id: string) => {
        asked.push(id);
        return { ok: true, value: fixes };
      },
      similarFixSummary: async () => ({
        ok: true,
        value: {
          ai_on: true,
          ready: true,
          summary: {
            text: "The same cause was recorded on 2 of 2 work orders.",
            written_at: "2026-08-20T07:58:00.000Z",
            fixes,
          },
        },
      }),
    },
    onSignOut: () => {},
  };
  let page = mount(GuestShell as Drawn["type"], props);
  const drawn = (name: string) =>
    elements(page.tree()).find((e) => nameOf(e) === name);
  return {
    asked,
    server,
    tree: () => page.tree(),
    today: (id: string) => one(page.tree(), "Today").props.onOpen(id),
    dock: (to: string) => one(page.tree(), "GuestDock").props.onPage(to),
    back: () => one(page.tree(), "Work").props.onBack(),
    go: (delta: number) => tab.go(delta),
    reload: () => {
      unmountAll();
      page = mount(GuestShell as Drawn["type"], props);
    },
    get shown() {
      return drawn("Work")?.props.id ?? drawn("Today")?.type ?? "account";
    },
    get order() {
      return drawn("Work")?.props.id ?? null;
    },
    /** The open work order's own page, once it has been read. */
    async work() {
      const { type, props } = one(page.tree(), "Work");
      const work = mount(type, props);
      work.tree();
      await land();
      return work.tree();
    },
    /** The open work order's own page, kept so a test can press on it. */
    async opened(online = true) {
      const { type, props } = one(page.tree(), "Work");
      const work = mount(type, { ...props, online });
      work.tree();
      await land();
      work.tree();
      /** Its `Retry`, drawn, with the connection as it is now. */
      const retry = () => {
        const { type, props } = one(work.tree(), "Retry");
        const failed = one(mount(type, props).tree(), "LoadFailed");
        const view = mount(failed.type, failed.props);
        view.tree();
        return {
          tryAgain: () =>
            elements(view.tree()).find((e) => nameOf(e) === "TryAgain"),
          async reconnect() {
            work.update({ ...one(page.tree(), "Work").props, online: true });
            work.tree();
            view.update({ ...failed.props, offline: false });
            view.tree();
            await land();
          },
        };
      };
      return {
        retry,
        tree: () => work.tree(),
        names: () => elements(work.tree()).map(nameOf),
      };
    },
    leaving() {
      return drawn("LeaveDialog")?.props ?? null;
    },
    async follow(id: string) {
      one(await this.work(), "SimilarFixes").props.onOpen(id);
      page.tree();
    },
  };
}

describe("Similar past fixes on a guest's work order", () => {
  afterEach(unmountAll);

  it("comes straight after Time worked, and looks up the assigned order", async () => {
    const guest = guestOn(fakeTab());
    guest.today(A);
    const tree = await guest.work();
    const parts = elements(tree).filter(
      (e) => nameOf(e) === "section" || nameOf(e) === "SimilarFixes",
    );
    const panel = parts.findIndex((e) => nameOf(e) === "SimilarFixes");
    assert.equal(parts[panel - 1]?.props["aria-labelledby"], `${A}-time`);
    const { type, props } = parts[panel] as Drawn;
    mount(type, props).tree();
    assert.deepEqual(guest.asked, [A]);
    assert.equal(props.siteId, SITE);
  });

  it("sits beside the estimated cost, which a guest can't edit", async () => {
    const guest = guestOn(fakeTab());
    guest.today(A);
    const drawn = elements(await guest.work());
    assert.ok(drawn.some((e) => e.props.children === "Estimated cost"));
    assert.ok(drawn.some((e) => nameOf(e) === "SimilarFixes"));
    assert.ok(!drawn.some((e) => e.props.children === "Edit estimate"));
  });

  it("speaks of the asset or the place, never a type it wasn't given", async () => {
    for (const [asset, kind] of [
      ["c14", "asset"],
      [null, "location"],
    ] as const) {
      const guest = guestOn(fakeTab(), asset);
      guest.today(A);
      const { scope } = one(await guest.work(), "SimilarFixes").props as Props;
      assert.deepEqual(scope, { kind });
    }
  });

  it("looks nothing up for a work order not assigned to them", async () => {
    const guest = guestOn(fakeTab({ start: at(NOT_THEIRS) }));
    assert.equal(guest.order, NOT_THEIRS);
    const drawn = elements(await guest.work()).map(nameOf);
    assert.ok(!drawn.includes("SimilarFixes"));
    assert.ok(!drawn.includes("header"));
    assert.deepEqual(guest.asked, []);
  });
});

describe("a guest's link to a work order", () => {
  afterEach(unmountAll);
  const COUNT = {
    id: "d0000000-0000-4000-8000-00000000000d",
    bin_id: "e0000000-0000-4000-8000-00000000000e",
    part_name: "Guard bolt",
    storeroom_name: "Store",
    bin_name: "Shelf 3",
    balance_version: 0,
    state: "ready",
  };
  const SERVER_ERROR = { error: "server_error", status: 500 };

  it("says only that it can't be opened when it isn't theirs, with one way on", async () => {
    const work = await guestOn(fakeTab({ start: at(NOT_THEIRS) })).opened();
    assert.deepEqual(work.names(), ["WorkRefused"]);
    const { type, props } = one(work.tree(), "WorkRefused");
    const drawn = deep(type as (props: never) => unknown, props);
    const said = drawn
      .map((e) => e.props.children)
      .filter((child) => typeof child === "string");
    assert.deepEqual(said, [
      "You can’t open this work order",
      "It may not be assigned to you, or the link may be wrong.",
      "Back to Today",
    ]);
    assert.equal(drawn.filter((e) => e.type === "button").length, 1);
    const all = JSON.stringify(drawn.map((e) => e.props));
    for (const id of [NOT_THEIRS, SITE]) assert.ok(!all.includes(id));
  });

  it("Back to Today on the refusal opens Today, and nothing leads back to the link", async () => {
    const tab = fakeTab({ start: at(NOT_THEIRS) });
    const guest = guestOn(tab);
    const work = await guest.opened();
    assert.deepEqual(tab.urls, [">/"], "plain once it is refused");
    const { type, props } = one(work.tree(), "WorkRefused");
    button(mount(type, props).tree(), "Back to Today").props.onClick();
    assert.equal(guest.order, null);
    assert.deepEqual(tab.urls, [">/"]);
    guest.reload();
    assert.equal(guest.order, null);
    assert.ok(one(guest.tree(), "Today"));
  });

  it("Back and Forward pass a refused link without opening it again", async () => {
    const tab = fakeTab();
    const guest = guestOn(tab);
    guest.today(A);
    await guest.follow(NOT_THEIRS);
    await guest.opened();
    assert.deepEqual(tab.urls, [at(A), ">/"]);
    guest.go(-1);
    assert.equal(guest.order, A);
    guest.go(1);
    assert.equal(guest.order, null);
  });

  it("offline with nothing loaded has no button, and loads on reconnect", async () => {
    for (const [id, shows] of [
      [A, "SimilarFixes"],
      [NOT_THEIRS, "WorkRefused"],
    ] as const) {
      const guest = guestOn(fakeTab({ start: at(id) }));
      guest.server.fails = { error: "no_connection" };
      const work = await guest.opened(false);
      const retry = work.retry();
      assert.equal(retry.tryAgain(), undefined);
      delete guest.server.fails;
      await retry.reconnect();
      assert.ok(work.names().includes(shows), shows);
      assert.ok(!work.names().includes("Retry"));
    }
  });

  it("a server error keeps Try again and the address, and recovers", async () => {
    const tab = fakeTab({ start: at(A) });
    const guest = guestOn(tab);
    guest.server.fails = SERVER_ERROR;
    const work = await guest.opened();
    assert.ok(!work.names().includes("WorkRefused"));
    assert.deepEqual(tab.urls, [`>${at(A)}`]);
    const again = work.retry().tryAgain();
    delete guest.server.fails;
    again?.props.onClick();
    await land();
    assert.ok(work.names().includes("SimilarFixes"));
  });

  it("access lost before a bin count opens is the refusal; a server error isn't", async () => {
    for (const [fails, shows] of [
      [{ error: "not_found" }, "WorkRefused"],
      [SERVER_ERROR, "Retry"],
    ] as const) {
      const tab = fakeTab({ start: at(A) });
      const guest = guestOn(tab);
      guest.server.count = COUNT;
      const work = await guest.opened();
      guest.server.fails = fails;
      button(work.tree(), partsCopy.binCount.action).props.onClick();
      await land();
      assert.ok(work.names().includes(shows), shows);
      assert.ok(!work.names().includes("BinCountDialog"));
      assert.deepEqual(tab.urls, [shows === "Retry" ? `>${at(A)}` : ">/"]);
    }
  });

  describe("when answers arrive out of order", () => {
    const NOT_FOUND = { error: "not_found" };
    type Guest = ReturnType<typeof guestOn>;
    type Work = Awaited<ReturnType<Guest["opened"]>>;
    /** Each press asks once; `lands(n)` delivers the nth answer asked for. */
    const holding = (guest: Guest) => {
      const held: (() => void)[] = [];
      guest.server.held = held;
      return async (n: number) => {
        const go = held[n];
        assert.ok(go, `answer ${n} was asked for`);
        go();
        await land();
      };
    };
    const failed = async () => {
      const tab = fakeTab({ start: at(A) });
      const guest = guestOn(tab);
      guest.server.fails = SERVER_ERROR;
      const work = await guest.opened();
      const { tryAgain } = work.retry();
      const lands = holding(guest);
      const ask = (fails?: Props) => {
        guest.server.fails = fails;
        tryAgain()?.props.onClick();
      };
      return { tab, work, lands, ask };
    };
    const counting = async () => {
      const tab = fakeTab({ start: at(A) });
      const guest = guestOn(tab);
      guest.server.count = COUNT;
      const work = await guest.opened();
      const lands = holding(guest);
      const count = (fails?: Props) => {
        guest.server.fails = fails;
        button(work.tree(), partsCopy.binCount.action).props.onClick();
      };
      return { tab, guest, work, lands, count };
    };
    const staysRefused = (work: Work, tab: ReturnType<typeof fakeTab>) => {
      assert.deepEqual(work.names(), ["WorkRefused"]);
      assert.deepEqual(tab.urls, [">/"]);
    };

    it("an older success leaves a newer refusal alone", async () => {
      const { tab, work, lands, ask } = await failed();
      ask();
      ask(NOT_FOUND);
      await lands(1);
      staysRefused(work, tab);
      await lands(0);
      staysRefused(work, tab);
    });

    it("an older refusal leaves a newer success and its address alone", async () => {
      const { tab, work, lands, ask } = await failed();
      ask(NOT_FOUND);
      ask();
      await lands(1);
      await lands(0);
      assert.ok(work.names().includes("SimilarFixes"));
      assert.deepEqual(tab.urls, [`>${at(A)}`]);
    });

    it("asked in order, the last answer shows", async () => {
      const { work, lands, ask } = await failed();
      ask(NOT_FOUND);
      ask();
      await lands(0);
      assert.ok(work.names().includes("Retry"), "still waiting on the newest");
      await lands(1);
      assert.ok(work.names().includes("SimilarFixes"));
    });

    it("an older Count bin answer opens no form over a refusal", async () => {
      const { tab, work, lands, count } = await counting();
      count();
      count(NOT_FOUND);
      await lands(1);
      staysRefused(work, tab);
      await lands(0);
      staysRefused(work, tab);
    });

    it("the current Count bin answer opens the form", async () => {
      const { work, lands, count } = await counting();
      count();
      await lands(0);
      assert.ok(work.names().includes("BinCountDialog"));
    });

    it("an older Start work answer can't undo a refusal, nor can the read after it", async () => {
      const { tab, guest, work, lands, count } = await counting();
      button(work.tree(), guestCopy.start).props.onClick();
      count(NOT_FOUND);
      await lands(1);
      staysRefused(work, tab);
      guest.server.fails = SERVER_ERROR;
      await lands(0);
      staysRefused(work, tab);
      await lands(2);
      staysRefused(work, tab);
    });

    it("a saved Start work isn't undone by a read asked before it", async () => {
      const { guest, work, lands, count } = await counting();
      count(NOT_FOUND);
      delete guest.server.fails;
      button(work.tree(), guestCopy.start).props.onClick();
      await lands(1);
      await lands(0);
      assert.ok(work.names().includes("SimilarFixes"));
    });
  });

  it("opens an assigned order and keeps its address", async () => {
    const tab = fakeTab({ start: at(A) });
    const work = await guestOn(tab).opened();
    assert.ok(work.names().includes("SimilarFixes"));
    assert.deepEqual(tab.urls, [`>${at(A)}`]);
  });
});

describe("where focus lands on a guest's Today", () => {
  type Node = { isConnected: boolean };
  let body: Node;
  let heading: Node;
  let page: EventTarget & { activeElement: Node };
  const drawnOn = (start?: string) => {
    body = { isConnected: true };
    heading = Object.assign(
      { isConnected: true },
      {
        closest: () => null,
        hasAttribute: () => true,
        focus: () => {
          page.activeElement = heading;
        },
      },
    );
    page = Object.assign(new EventTarget(), {
      body,
      activeElement: body,
      querySelectorAll: () => [heading],
    });
    Object.assign(globalThis, { document: page });
    const guest = guestOn(fakeTab({ start }));
    guest.tree();
    return guest;
  };
  afterEach(() => {
    unmountAll();
    Reflect.deleteProperty(globalThis, "document");
  });

  it("stays where it was on first load", () => {
    drawnOn();
    assert.equal(page.activeElement, body);
  });

  for (const [from, start] of [
    ["a refused link", at(NOT_THEIRS)],
    ["an assigned order", at(A)],
  ] as const)
    it(`goes to the heading after Back from ${from}`, () => {
      const guest = drawnOn(start);
      assert.equal(page.activeElement, body);
      guest.back();
      guest.tree();
      assert.equal(page.activeElement, heading);
    });

  it("goes to the heading after Back from a request email's refusal", () => {
    const guest = drawnOn(`/?notification=${A}&record=request`);
    one(guest.tree(), "RequestRefused").props.onBack();
    guest.tree();
    assert.equal(page.activeElement, heading);
  });

  it("stays on the dock's button when that opened Today", () => {
    const guest = drawnOn(at(A));
    const dock = { isConnected: true };
    page.activeElement = dock;
    guest.dock("today");
    guest.tree();
    assert.equal(page.activeElement, dock);
  });
});

describe("a guest's address", () => {
  afterEach(() => {
    saved();
    unmountAll();
  });
  const followed = async () => {
    const tab = fakeTab();
    const guest = guestOn(tab);
    guest.today(A);
    guest.tree();
    assert.deepEqual(tab.urls, [">/"]);
    await guest.follow(B);
    return { tab, guest };
  };

  it("follows the link: reload reopens it, and Back returns, before and after", async () => {
    const { tab, guest } = await followed();
    assert.equal(guest.order, B);
    assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
    guest.go(-1);
    assert.equal(guest.order, A);
    guest.go(1);
    guest.reload();
    assert.equal(guest.order, B);
    guest.go(-1);
    assert.equal(guest.order, A);
    assert.deepEqual(tab.urls, [`>${at(A)}`, at(B)]);
  });

  it("asks before a link drops an unsaved close-out: Stay keeps it, Discard opens the fix", async () => {
    const tab = fakeTab();
    const guest = guestOn(tab);
    guest.today(A);
    typed();
    await guest.follow(B);
    assert.match(guest.leaving()?.intro, /close-out/i);
    assert.equal(guest.order, A);
    guest.leaving()?.onStay();
    assert.equal(guest.leaving(), null);
    assert.equal(guest.order, A);
    assert.deepEqual(tab.urls, [">/"]);
    await guest.follow(B);
    guest.leaving()?.onLeave();
    assert.equal(guest.leaving(), null);
    assert.equal(guest.order, B);
    assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
  });

  it("asks the same before the AI lines' From link, whose address is the list link's", async () => {
    const tab = fakeTab();
    const guest = guestOn(tab, "c14", [
      {
        id: B,
        code: "WO-0007",
        problem: "Belt slips",
        cause: "Worn belt",
        remedy: null,
        parts: [],
        worked_ms: 0,
        completed_at: "2026-08-12T10:00:00.000Z",
        other_asset: null,
      },
    ]);
    guest.today(A);
    typed();
    const press = async () => {
      const panel = one(await guest.work(), "SimilarFixes");
      const drawn = mount(panel.type, panel.props);
      drawn.tree();
      await land();
      const summary = one(drawn.tree(), "SimilarSummary");
      const lines = mount(summary.type, summary.props);
      lines.tree();
      await land();
      const from = one(lines.tree(), "a");
      const listed = one(drawn.tree(), "a");
      assert.equal(from.props.href, at(B));
      assert.equal(from.props.href, listed.props.href);
      from.props.onClick({ button: 0, preventDefault: () => {} });
      guest.tree();
    };
    await press();
    assert.match(guest.leaving()?.intro, /close-out/i);
    guest.leaving()?.onStay();
    assert.equal(guest.leaving(), null);
    assert.equal(guest.order, A);
    assert.deepEqual(tab.urls, [">/"]);
    await press();
    saved();
    guest.leaving()?.onLeave();
    assert.equal(guest.order, B);
    assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
    guest.go(-1);
    assert.equal(guest.leaving(), null);
    assert.equal(guest.order, A);
  });

  for (const [how, leave] of [
    ["the page's Back", (g) => g.back()],
    ["the dock's Today", (g) => g.dock("today")],
    ["Your account", (g) => g.dock("account")],
  ] as [string, (g: ReturnType<typeof guestOn>) => void][])
    it(`is plain again after ${how}, and Back reopens the source`, async () => {
      const { tab, guest } = await followed();
      leave(guest);
      assert.equal(guest.order, null);
      assert.deepEqual(tab.urls, [at(A), ">/"]);
      guest.go(-1);
      assert.equal(guest.order, A);
      guest.go(1);
      assert.equal(guest.order, null);
    });
});

describe("Back and Forward over a guest's unsaved close-out", () => {
  afterEach(() => {
    saved();
    unmountAll();
  });
  /** Entries A, B and A again, with the tab on `index` and typing on it. */
  const typedOn = async (index: number, options = {}) => {
    const tab = fakeTab(options);
    const guest = guestOn(tab);
    guest.today(A);
    guest.tree();
    await guest.follow(B);
    await guest.follow(A);
    guest.go(index - 2);
    guest.tree();
    typed();
    return { tab, guest };
  };
  const discard = (guest: ReturnType<typeof guestOn>) => {
    saved();
    guest.leaving()?.onLeave();
    guest.tree();
  };

  for (const [press, from, to] of [
    ["Forward", 0, 1],
    ["Back", 2, 1],
  ] as const) {
    it(`Keep editing after ${press} goes back to the entry left, once`, async () => {
      const { tab, guest } = await typedOn(from);
      const { pops, urls } = tab;
      guest.go(to - from);
      assert.equal(guest.order, A);
      assert.match(guest.leaving()?.intro, /close-out/i);
      guest.leaving()?.onStay();
      await land();
      assert.equal(guest.leaving(), null, "its own way back asks nothing");
      assert.equal(guest.order, A);
      assert.deepEqual(tab.urls, urls);
      assert.equal(tab.pops, pops + 2, "the press, then one move back");
      guest.go(to - from);
      assert.ok(guest.leaving(), "the next press asks again");
    });

    it(`Discard after ${press} shows the entry landed on and moves nothing`, async () => {
      const { tab, guest } = await typedOn(from);
      guest.go(to - from);
      const { pops, urls } = tab;
      discard(guest);
      await land();
      assert.equal(guest.leaving(), null);
      assert.equal(guest.order, B);
      assert.deepEqual([tab.pops, tab.urls], [pops, urls]);
      guest.go(from - to);
      assert.equal(guest.leaving(), null);
      assert.equal(guest.order, A, "a later press is a move of its own");
    });
  }

  for (const [press, from, to] of [
    ["Forward", 0, 1],
    ["Back", 2, 1],
  ] as const)
    it(`${press} asks before it drops an unsent comment`, async () => {
      const { tab, guest } = await typedOn(from);
      saved();
      const { type, props } = one(await guest.work(), "GuestCommentActivity");
      const activity = mount(type, props);
      const write = (typed: boolean) => {
        one(activity.tree(), "CommentComposer").props.onDraftChange?.(typed);
        activity.tree();
      };
      write(true);
      guest.go(to - from);
      assert.equal(guest.order, A);
      assert.match(guest.leaving()?.intro, /typed on this work order/i);
      guest.leaving()?.onStay();
      await land();
      assert.equal(guest.order, A);
      assert.equal(tab.urls[from], `>${at(A)}`);
      write(false);
      guest.go(to - from);
      assert.equal(guest.leaving(), null, "a sent comment asks nothing");
      assert.equal(guest.order, B);
    });

  it("Discard after two presses shows the last entry landed on", async () => {
    const tab = fakeTab();
    const guest = guestOn(tab);
    guest.today(B);
    guest.tree();
    await guest.follow(A);
    await guest.follow(B);
    await guest.follow(NOT_THEIRS);
    guest.go(-2);
    guest.tree();
    typed();
    guest.go(1);
    guest.go(1);
    discard(guest);
    assert.equal(guest.order, NOT_THEIRS);
    assert.equal(tab.urls[3], `>${at(NOT_THEIRS)}`);
  });

  it("pressing back to the entry left closes the question and keeps the typing", async () => {
    const { guest } = await typedOn(0);
    guest.go(1);
    assert.ok(guest.leaving());
    guest.go(-1);
    assert.equal(guest.leaving(), null);
    assert.equal(guest.order, A);
  });

  it("asks about the press alone when a link was already asking", async () => {
    const { tab, guest } = await typedOn(0);
    await guest.follow(B);
    guest.go(1);
    guest.leaving()?.onStay();
    await land();
    assert.equal(guest.leaving(), null);
    assert.deepEqual(tab.urls, [`>${at(A)}`, at(B), at(A)]);
  });

  it("without the Navigation API, Keep editing keeps the page and its address", async () => {
    const { tab, guest } = await typedOn(0, { navigation: false });
    guest.go(1);
    guest.leaving()?.onStay();
    await land();
    assert.equal(guest.order, A);
    assert.equal(tab.urls[1], `>${at(A)}`);
    guest.go(-1);
    assert.equal(guest.leaving(), null, "the same work order loses nothing");
    guest.go(2);
    assert.equal(guest.order, A);
  });
});
