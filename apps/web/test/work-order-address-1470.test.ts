import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { useState } from "react";
import { screenOf } from "../src/activity-return.ts";
import * as links from "../src/links.ts";
import { clearAddress } from "../src/order-address.ts";
import { useActivityHistory } from "../src/shell/activity-history.ts";
import { type Mounted, mount, unmountAll } from "./drive-component.ts";
import { fakeTab } from "./fake-tab.ts";

const A = "a0000000-0000-4000-8000-00000000000a";
const B = "b0000000-0000-4000-8000-00000000000b";
const C = "c0000000-0000-4000-8000-00000000000c";
const SITE = "50000000-0000-4000-8000-000000000001";
const SITE_2 = "50000000-0000-4000-8000-000000000002";
const at = (id: string, site = SITE) => `/?work-order=${id}&site=${site}`;

describe("a work order's address", () => {
  it("reads back what it wrote, ids only, in lower case", () => {
    const address = links.workOrderAddress(SITE, A);
    assert.equal(address, at(A));
    const { search } = new URL(address, "https://hum.example.test");
    assert.deepEqual(links.workOrderLink(search), { id: A, siteId: SITE });
    assert.deepEqual(links.workOrderLink(search.replace(A, A.toUpperCase())), {
      id: A,
      siteId: SITE,
    });
    assert.equal(links.emailLink(search), null);
  });

  it("refuses anything but two whole ids", () => {
    for (const search of [
      "",
      `?work-order=${A}`,
      `?site=${SITE}`,
      `?work-order=${A}x&site=${SITE}`,
      `?work-order=${A}&site=../api`,
      `?work-order=../people&site=${SITE}`,
      `?work-order=WO-1012&site=${SITE}`,
    ])
      assert.equal(links.workOrderLink(search), null, search);
  });
});

/** Shell as far as the tab's history goes: one site, one page, one record. */
function shellOn(tab: ReturnType<typeof fakeTab>) {
  let guarded = false;
  let answer: { discard: () => void; stay: () => void } | null = null;
  let dialogs = 0;
  let now: {
    page: string;
    order: string | null;
    site: string;
    show: (page: string, order?: string | null, site?: string) => void;
    history: ReturnType<typeof useActivityHistory>;
  };
  function Shell() {
    const [state, set] = useState(() => ({
      page: "home",
      order: null as string | null,
      site: SITE,
    }));
    const show = (
      page: string,
      order: string | null = null,
      site = state.site,
    ) => set({ page, order, site });
    /** Every way in by id: the address says which site it is at. */
    const open = (id: string) =>
      show(
        "work-orders",
        id,
        links.workOrderLink(window.location.search)?.siteId,
      );
    const history = useActivityHistory({
      siteId: state.site,
      guarded: () => guarded,
      ask: (go, stay) => {
        dialogs += 1;
        const close = () => {
          answer = null;
        };
        answer = {
          discard: () => {
            close();
            guarded = false;
            go();
          },
          stay: () => {
            close();
            stay();
          },
        };
        return close;
      },
      showSource: ({ recordId }) => show("work-orders", recordId),
      showScreen: (shows) => {
        const screen = screenOf(shows);
        if (screen?.kind === "work_order") {
          if (screen.id) open(screen.id);
          else show("work-orders");
        } else if (screen?.kind === "page") show(screen.page);
      },
      showRequest: () => show("request"),
      onRequest: () => state.page === "request",
      shows:
        state.page === "work-orders"
          ? `work_order:${state.order ?? ""}`
          : state.page === "request"
            ? "request:r1"
            : state.page,
      settling: false,
      order: state.order && links.workOrderAddress(state.site, state.order),
    });
    now = { ...state, show, history };
    return null;
  }
  let page: Mounted;
  const load = () => {
    page = mount(Shell, {});
    // Leaving a request keeps its scroll, read from the page.
    Object.assign(document, { querySelector: () => null });
    page.tree();
    const link = links.workOrderLink(window.location.search);
    if (link && [SITE, SITE_2].includes(link.siteId))
      now.show("work-orders", link.id, link.siteId);
    else if (link) {
      clearAddress();
      now.show("work-orders", link.id, now.site);
    }
    page.tree();
  };
  load();
  const then = (act: () => void) => () => {
    act();
    page.tree();
  };
  return {
    list: (id: string | null) =>
      then(() => now.show("work-orders", id, now.site))(),
    page: (name: string) => then(() => now.show(name, null, now.site))(),
    site: (site: string) => then(() => now.show("work-orders", null, site))(),
    /** A plain click on a fix's code, from the record on screen. */
    follow: (id: string) =>
      then(() => {
        const from = now.order as string;
        now.history.openedScreens(`work_order:${from}`, `work_order:${id}`, {
          source: links.workOrderAddress(now.site, from),
          destination: links.workOrderAddress(now.site, id),
        });
        now.show("work-orders", id, now.site);
      })(),
    /** A request opened from the Activity of the record on screen. */
    request: then(() => {
      const source = {
        table: "work_order",
        recordId: now.order as string,
        label: "WO-1012",
      } as const;
      now.history.opened(
        { requestId: "r1", source } as Parameters<typeof now.history.opened>[0],
        {
          kind: null,
          anchor: { kind: "entry", requestId: "r1", entryId: "e1" },
          offset: 0,
          scrollTop: 0,
        },
      );
      now.show("request");
    }),
    back: then(() => tab.go(-1)),
    forward: then(() => tab.go(1)),
    reload: () => {
      unmountAll();
      load();
    },
    type: () => {
      guarded = true;
    },
    discard: then(() => answer?.discard()),
    keep: async () => {
      answer?.stay();
      await new Promise((done) => setImmediate(done));
      page.tree();
    },
    get shown() {
      return now.order ?? now.page;
    },
    get at() {
      return now.site;
    },
    get dialogs() {
      return dialogs;
    },
  };
}

for (const navigation of [true, false])
  describe(`the address follows the record ${navigation ? "with" : "without"} the Navigation API`, () => {
    afterEach(unmountAll);
    const start = () => {
      const tab = fakeTab({ navigation });
      const shell = shellOn(tab);
      shell.list(A);
      assert.deepEqual(tab.urls, [">/"], "opening from the list adds nothing");
      shell.follow(B);
      return { tab, shell };
    };

    it("names the source on its entry and the target on one new entry", () => {
      const { tab, shell } = start();
      assert.equal(shell.shown, B);
      assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
    });

    it("goes Back to the source and Forward again", () => {
      const { tab, shell } = start();
      shell.back();
      assert.equal(shell.shown, A);
      assert.deepEqual(tab.urls, [`>${at(A)}`, at(B)]);
      shell.forward();
      assert.equal(shell.shown, B);
    });

    it("reopens what is showing on reload, and Back still returns to the source", () => {
      const { tab, shell } = start();
      shell.reload();
      assert.equal(shell.shown, B);
      assert.deepEqual(tab.urls, [at(A), `>${at(B)}`]);
      shell.back();
      assert.equal(shell.shown, A);
      shell.reload();
      assert.equal(shell.shown, A);
      shell.forward();
      assert.equal(shell.shown, B);
    });

    it("follows a second link, and steps Back through both", () => {
      const { tab, shell } = start();
      shell.follow(C);
      assert.deepEqual(tab.urls, [at(A), at(B), `>${at(C)}`]);
      shell.reload();
      shell.back();
      assert.equal(shell.shown, B);
      shell.back();
      assert.equal(shell.shown, A);
    });

    for (const [where, leave] of [
      ["Home", (s) => s.page("home")],
      ["the list", (s) => s.list(null)],
      ["another record from the list", (s) => s.list(C)],
      ["another page", (s) => s.page("parts")],
      ["another site", (s) => s.site(SITE_2)],
    ] as [string, (s: ReturnType<typeof shellOn>) => void][])
      for (const reloaded of [false, true])
        it(`is plain again on ${where}${reloaded ? ", after a reload" : ""}, with no extra entry`, () => {
          const { tab, shell } = start();
          if (reloaded) shell.reload();
          leave(shell);
          assert.deepEqual(tab.urls, [at(A), ">/"]);
          shell.back();
          assert.equal(shell.shown, A);
          assert.equal(shell.at, SITE);
          assert.deepEqual(tab.urls, [`>${at(A)}`, "/"]);
        });

    it("asks before Back leaves typing, after a reload too; Discard shows where the tab is", () => {
      for (const reloaded of [false, true]) {
        const { tab, shell } = start();
        if (reloaded) shell.reload();
        shell.type();
        shell.back();
        assert.equal(shell.dialogs, 1);
        assert.equal(shell.shown, B, "nothing shows before the answer");
        assert.deepEqual(tab.urls, [`>${at(A)}`, at(B)]);
        shell.discard();
        assert.equal(shell.shown, A);
        assert.deepEqual(tab.urls, [`>${at(A)}`, at(B)], "Hum moves nothing");
      }
    });

    it("Keep editing stays on the record, and the address names it", async () => {
      for (const reloaded of [false, true]) {
        const { tab, shell } = start();
        if (reloaded) shell.reload();
        shell.type();
        shell.back();
        await shell.keep();
        assert.equal(shell.shown, B);
        assert.equal(
          tab.urls.find((url) => url.startsWith(">")),
          `>${at(B)}`,
        );
        shell.page("home");
        assert.ok(tab.urls.includes(">/"), "it clears once the reader leaves");
      }
    });
  });

describe("a page opened after Back", () => {
  afterEach(unmountAll);

  it("gets the one entry Going back adds, with a plain address", () => {
    const tab = fakeTab();
    const shell = shellOn(tab);
    shell.list(A);
    shell.follow(B);
    shell.back();
    shell.page("home");
    assert.deepEqual(tab.urls, [at(A), ">/"]);
    shell.back();
    assert.equal(shell.shown, A);
  });
});

describe("a request opened from Activity on an addressed record", () => {
  afterEach(unmountAll);

  it("has a plain address, and Back returns to the record and its address", () => {
    const tab = fakeTab();
    const shell = shellOn(tab);
    shell.list(A);
    shell.follow(B);
    shell.request();
    assert.equal(shell.shown, "request");
    assert.deepEqual(tab.urls, [at(A), at(B), ">/"]);
    shell.back();
    assert.equal(shell.shown, B);
    assert.deepEqual(tab.urls, [at(A), `>${at(B)}`, "/"]);
  });
});

describe("an address nobody asked Hum for", () => {
  afterEach(unmountAll);

  it("is plain once Hum can't use it: not two ids, or a site the person has no access to", () => {
    for (const start of [
      "/?work-order=nope&site=x",
      at(A, "80000000-0000-4000-8000-000000000008"),
    ]) {
      const tab = fakeTab({ start });
      const shell = shellOn(tab);
      assert.deepEqual(tab.urls, [">/"], start);
      shell.page("parts");
      assert.deepEqual(tab.urls, [">/"], start);
      unmountAll();
    }
  });

  it("opens an address at another site there", () => {
    const tab = fakeTab({ start: at(B, SITE_2) });
    const shell = shellOn(tab);
    assert.equal(shell.shown, B);
    assert.equal(shell.at, SITE_2);
    assert.deepEqual(tab.urls, [`>${at(B, SITE_2)}`]);
  });
});
