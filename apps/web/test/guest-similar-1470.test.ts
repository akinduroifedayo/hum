import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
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
const { holdDraft, unsavedDraft } = await import("../src/unsaved-draft.ts");
const { GuestShell } = await import("../src/guest/GuestShell.tsx");

const A = "a0000000-0000-4000-8000-00000000000a";
const B = "b0000000-0000-4000-8000-00000000000b";
const NOT_THEIRS = "c0000000-0000-4000-8000-00000000000c";
const SITE = "50000000-0000-4000-8000-000000000001";
const at = (id: string) => `/?work-order=${id}&site=${SITE}`;
const land = () => new Promise((done) => setImmediate(done));

/** A guest's web on `tab`: A and B are assigned to them, nothing else is. */
function guestOn(
  tab: ReturnType<typeof fakeTab>,
  asset: string | null = "c14",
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
            closeout: null,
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
        return { ok: true, value: [] };
      },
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
    /** Presses a fix's link with a close-out typed and not saved. */
    async followDirty(id: string) {
      const { type, props } = one(page.tree(), "Work");
      const work = mount(type, props);
      work.tree();
      await land();
      const release = holdDraft("close-out");
      const ask = () => {
        one(work.tree(), "SimilarFixes").props.onOpen(id);
        return one(work.tree(), "LeaveDialog").props;
      };
      const asking = () =>
        elements(work.tree()).some((e) => nameOf(e) === "LeaveDialog");
      return { ask, asking, release };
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
  afterEach(unmountAll);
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
    const { ask, asking, release } = await guest.followDirty(B);
    try {
      const first = ask();
      assert.match(first.intro, /close-out/i);
      assert.equal(guest.order, A);
      first.onStay();
      assert.equal(asking(), false);
      assert.equal(guest.order, A);
      assert.deepEqual(tab.urls, [">/"]);
      assert.equal(unsavedDraft(), "close-out");
      ask().onLeave();
      assert.equal(guest.order, B);
      assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
    } finally {
      release();
    }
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
