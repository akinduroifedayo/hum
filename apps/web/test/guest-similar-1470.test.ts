import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { SimilarFix } from "@hum/session";
import {
  type Drawn,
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
  problem: () => { key: string; text: string } | null = () => null,
) {
  const asked: string[] = [];
  const detail = async (id: string) =>
    id === A || id === B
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
            closeout: { problem: problem() },
          },
        }
      : { ok: false, error: { error: "not_found" } };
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
      detail,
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

  it("looks again when the recorded problem changes, and not for Other's words (#1694)", async () => {
    let problem: { key: string; text: string } | null = null;
    const guest = guestOn(fakeTab(), "c14", [], () => problem);
    guest.today(A);
    const panel = async () =>
      (one(await guest.work(), "SimilarFixes") as Drawn & { key: unknown }).key;
    const none = await panel();
    problem = { key: "leaking", text: "Leaking" };
    const leaking = await panel();
    assert.notEqual(leaking, none);
    problem = { key: "leaking", text: "Seal leak" };
    assert.equal(await panel(), leaking);
    problem = { key: "other", text: "Seal leak" };
    assert.equal(await panel(), none);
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

  it("shows the load failure for a work order not assigned to them, and looks nothing up", async () => {
    const guest = guestOn(fakeTab({ start: at(NOT_THEIRS) }));
    assert.equal(guest.order, NOT_THEIRS);
    const drawn = elements(await guest.work()).map(nameOf);
    assert.ok(drawn.includes("Retry"));
    assert.ok(!drawn.includes("SimilarFixes"));
    assert.ok(!drawn.includes("header"));
    assert.deepEqual(guest.asked, []);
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
