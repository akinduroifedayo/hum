import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, describe, it } from "node:test";
import {
  partsPanelKey,
  REVIEW_HOLD_MS,
  type ReservationEditor,
  type ReservationSource,
} from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import { id } from "../../../packages/session/test/reservation-fixture.ts";
import {
  HELD,
  shortageHum,
} from "../../../packages/session/test/shortage-hum.ts";
import { observeWrites } from "../src/api-call.ts";
import { createPartsApi } from "../src/parts-api.ts";
import { barTapHandlers, guardBarTap } from "../src/shell/parts-bar.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  portals,
  unmountAll,
} from "./drive-component.ts";
import { InView } from "./lagging-screen.ts";

const { PartsRequired, useLiveReservations } = await import(
  "../src/work-orders/PartsRequired.tsx"
);
/** A review can't be confirmed until it has been up for 600 ms. */
const clock = heldClock();
after(clock.restore);
// Here it is painted at once.
globalThis.requestAnimationFrame ??= (painted) => {
  painted(0);
  return 0;
};
globalThis.cancelAnimationFrame ??= () => {};
globalThis.IntersectionObserver ??= InView;
afterEach(unmountAll);

/** The page's root, which every rule for a toast hangs from. */
const shell = { nodeType: 1 };

/** All the page needs of an element here. */
const nodeOf = () =>
  Object.assign(new EventTarget(), {
    open: true,
    focus() {},
    setAttribute() {},
    style: {},
  });

/** The parts panel over the real client and hook, as the page wires them. */
function panel(hum: ReturnType<typeof shortageHum>, mayMove = true) {
  const client = createPartsApi(observeWrites(hum.fetch)).reservations;
  assert.ok(client);
  const now = {
    online: true,
    person: "priya",
    site: id(2),
    order: id(1),
    may: mayMove,
    read: true,
    status: "ready" as string,
    /** The close-out is open, which puts the parts away. */
    closingOut: false,
  };
  const orders = hum.host.source.accessibleOrders;
  const may = (action: string) =>
    action === "readSiteRecords" ? now.read : now.may;
  const live = mount(
    () =>
      useLiveReservations(
        client,
        now.read ? now.order : undefined,
        now.site,
        now.person,
        now.online,
        orders,
        undefined,
        now.may && now.status === "ready",
      ),
    {},
  );
  const props = (): Props => {
    const source = live.tree() as ReservationSource;
    const order = {
      ...hum.host.order,
      id: now.order,
      site_id: now.site,
      status: now.status,
    };
    return { ...hum.host, order, may, online: now.online, source };
  };
  Object.assign(document, {
    querySelector: (what: string) => (what === ".shell" ? shell : null),
  });
  let drawnPanel: { key: string; on: ReturnType<typeof mount> } | undefined;
  /** As the page draws it: by its key, and only with the parts in view. */
  const draw = () => {
    const next = props();
    const key =
      next.source && !now.closingOut
        ? partsPanelKey(next.order, next.source)
        : null;
    if (drawnPanel?.key !== key) {
      drawnPanel?.on.unmount();
      drawnPanel =
        key === null
          ? undefined
          : { key, on: mount(PartsRequired as Drawn["type"], next) };
    }
    drawnPanel?.on.update(next);
    return drawnPanel ? elements(drawnPanel.on.tree()) : [];
  };
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      live.update({});
      draw();
      await new Promise((done) => setImmediate(done));
    }
  };
  const sheet = () =>
    draw().find((e) => nameOf(e) === "ReservationDialog")?.props;
  return {
    now,
    draw,
    /** Where on the page the sheet is drawn, for each one there is. */
    places: () => {
      const sheets = (drawn: Drawn[]) =>
        drawn.filter((e) => nameOf(e) === "ReservationDialog").length;
      const all = sheets(draw());
      const moved = portals(drawnPanel?.on.tree()).filter((p) =>
        sheets(p.drawn),
      );
      return [
        ...moved.map(({ into }) =>
          into === shell
            ? "page root"
            : into === document.body
              ? "body"
              : "elsewhere",
        ),
        ...Array(all - moved.length).fill("in the job"),
      ];
    },
    settle,
    sheet,
    editor: () => sheet()?.editor as ReservationEditor | undefined,
    open: () => {
      const table = draw().find((e) => nameOf(e) === "PartsTable");
      assert.ok(table, "the parts are listed");
      return table.props;
    },
    /** Presses the sheet's main button with a key, whichever button it is. */
    press: async () => {
      const props = sheet();
      assert.ok(props, "the review sheet is open");
      const dialog = mount(sheetType(draw()), props, nodeOf);
      dialog.tree();
      clock.pass(REVIEW_HOLD_MS);
      const drawn = elements(dialog.tree());
      const main = drawn.find((e) =>
        e.props.className?.includes?.("hum-btn--primary"),
      );
      if (main?.props.type === "button") main.props.onClick({ detail: 0 });
      else
        drawn
          .find((e) => e.type === "form")
          ?.props.onSubmit({ preventDefault() {} });
      await settle();
    },
    cancel: () => {
      const cancel = elements(mount(sheetType(draw()), sheet() ?? {}).tree())
        .filter((e) => e.type === "button")
        .find((e) => e.props.children === "Cancel");
      assert.ok(cancel && !cancel.props.disabled);
      assert.ok(!cancel.props["aria-disabled"], "Cancel can be pressed");
      cancel.props.onClick();
    },
    words: () => {
      const props = sheet();
      if (!props) return "";
      return elements(mount(sheetType(draw()), props).tree())
        .flatMap((e) => [e.props.children].flat(4))
        .filter((c) => typeof c === "string")
        .join(" | ");
    },
  };
}
const sheetType = (drawn: Drawn[]) => {
  const found = drawn.find((e) => nameOf(e) === "ReservationDialog");
  assert.ok(found);
  return found.type;
};

async function sent(
  need: number,
  answer: "lost" | "hangs" | "never sent",
  drop = true,
) {
  const hum = shortageHum(need);
  const page = panel(hum);
  await page.settle();
  page.open().onFill(id(6));
  page.editor()?.select(HELD);
  await page.press();
  hum.at.answer = answer;
  await page.press();
  if (drop) {
    page.now.online = false;
    await page.settle();
    page.now.online = true;
    await page.settle();
  }
  return { hum, page };
}

// The job's sections change order when it closes. A browser drops a <dialog> it
// has to move out of its top layer: still open, but no longer over the page.
describe("where the sheet is drawn (#1766)", () => {
  // The page's styles keep a notice clear of its buttons, and they reach only
  // what is in the page's root.
  for (const kind of ["Fill shortage", "Move reservation"])
    it(`draws ${kind} in the page's root, or the body where there is none`, async () => {
      const page = panel(shortageHum());
      await page.settle();
      if (kind === "Fill shortage") page.open().onFill(id(6));
      else page.open().onMove(id(4));
      assert.deepEqual(page.places(), ["page root"]);
      Object.assign(document, { querySelector: () => null });
      assert.deepEqual(page.places(), ["body"]);
    });

  for (const status of ["complete", "closed", "cancelled"])
    it(`stays out of the job's sections when the job is ${status}`, async () => {
      const { page } = await sent(1, "lost", false);
      assert.deepEqual(page.places(), ["page root"]);
      const { editor } = page.sheet() ?? {};
      page.now.online = false;
      await page.settle();
      page.now.status = status;
      page.now.online = true;
      await page.settle();
      assert.deepEqual(page.places(), ["page root"]);
      assert.equal(page.sheet()?.editor.id, editor?.id);
      await page.press();
      assert.deepEqual(page.places(), [], "and leaves nothing behind");
    });
});

describe("a fill whose answer was lost, after a reconnect (#1704)", () => {
  for (const [need, left] of [
    [1, "none"],
    [2, "part"],
  ] as const)
    for (const answer of ["lost", "hangs"] as const)
      it(`keeps the same fill to check, with ${left} of the shortage left (answer ${answer})`, async () => {
        const { hum, page } = await sent(need, answer);
        assert.deepEqual([hum.at.pump, hum.at.vent], [1, 0]);
        const editor = page.editor();
        assert.equal(editor?.uncertain, true);
        assert.equal(editor?.id, hum.fills()[0]?.body?.fill_id);
        assert.match(page.words(), /WO-2 · Repair vent/);
        assert.match(page.words(), /Check outcome/);
        await page.press();
        assert.equal(page.sheet(), undefined, "a saved fill closes the sheet");
        assert.ok(
          page.draw().some((e) => e.props.role === "status"),
          "and says so",
        );
        assert.equal(hum.fills().length, 1, "the fill was sent once");
        assert.equal(
          hum.checks().at(-1)?.body?.fill_id,
          hum.fills()[0]?.body?.fill_id,
        );
      });

  it("keeps it when the check itself is cut off, or pressed before the reload", async () => {
    const { hum, page } = await sent(1, "lost");
    const fill = page.editor()?.id;
    hum.at.checkHangs = true;
    await page.press();
    assert.equal(page.editor()?.busy, true);
    page.now.online = false;
    await page.settle();
    hum.at.checkHangs = false;
    page.now.online = true;
    // Still the old load, whose requests all end unanswered.
    assert.equal(page.editor()?.host.source.current(), false);
    await page.press();
    assert.equal(page.editor()?.id, fill);
    assert.equal(page.editor()?.uncertain, true);
    await page.press();
    assert.equal(page.sheet(), undefined);
    assert.equal(hum.fills().length, 1);
  });

  it("asks for a new review when the fill never arrived", async () => {
    const { hum, page } = await sent(1, "never sent");
    assert.equal(page.editor()?.uncertain, true);
    await page.press();
    assert.deepEqual([hum.at.pump, hum.at.vent], [0, 1]);
    assert.equal(page.editor()?.uncertain, false);
    assert.equal(page.editor()?.review, null);
    assert.equal(page.editor()?.choice, HELD);
    assert.notEqual(page.editor()?.id, hum.fills()[0]?.body?.fill_id);
  });

  for (const change of ["person", "site", "order"] as const)
    it(`shows nothing of it to another ${change}`, async () => {
      const { hum, page } = await sent(1, "lost");
      assert.ok(page.sheet());
      page.now[change] = change === "person" ? "omar" : id(9);
      await page.settle();
      assert.equal(page.sheet(), undefined);
      assert.equal(hum.fills().length, 1);
    });
});

it("puts a part's worded buttons under its counts on a narrow page (#1704)", () => {
  const css = readFileSync(
    new URL("../src/work-orders.css", import.meta.url),
    "utf8",
  );
  const narrow = css.slice(css.indexOf("each count named in place"));
  assert.match(
    narrow,
    /\.nq-part-actions:has\(> \.hum-btn\) \{\s+grid-row: 4;\s+grid-column: 1 \/ -1;/,
  );
});

it("cuts a long job name inside its picker, with the words read aloud (#1704)", () => {
  const picker = readFileSync(
    new URL("../src/ui/select.tsx", import.meta.url),
    "utf8",
  );
  // The hidden copy is placed from the nearest `relative` box around it.
  assert.match(picker, /value: "relative min-w-0 flex-1 truncate /);
});

it("links to the job a saved fill took from in Hum's link style (#1704)", async () => {
  const { page } = await sent(1, "lost");
  await page.press();
  const link = page
    .draw()
    .find((e) => e.type === "button" && /WO-2/.test(JSON.stringify(e.props)));
  assert.equal(link?.props.className, "nq-link");
});

describe("the look-up of who can give a part (#1704)", () => {
  it("fails on its own: the parts stay, and trying again asks only for it", async () => {
    const hum = shortageHum();
    hum.at.sourcesDown = true;
    const page = panel(hum);
    await page.settle();
    assert.equal(page.open().rows[0].quantities.at(-1).value, 1);
    assert.equal(page.open().rows[0].fill, null);
    const note = () => page.draw().find((e) => e.props.role === "alert");
    assert.match(JSON.stringify(note()?.props), /which work orders can give/);
    const again = () => page.draw().find((e) => nameOf(e) === "TryAgain");
    again()?.props.onClick();
    await page.settle();
    assert.ok(note(), "a second failure still says so");
    hum.at.sourcesDown = false;
    again()?.props.onClick();
    await page.settle();
    assert.equal(note(), undefined);
    assert.equal(page.open().rows[0].fill, "Fill shortage of Filter");
    page.open().onFill(id(6));
    page.editor()?.select(HELD);
    await page.press();
    await page.press();
    assert.deepEqual([hum.at.pump, hum.at.vent], [1, 0]);
  });

  it("is never made for someone who can't fill a shortage", async () => {
    const hum = shortageHum();
    hum.at.sourcesDown = true;
    const page = panel(hum, false);
    await page.settle();
    assert.equal(page.open().rows.length, 1);
    assert.equal(hum.lookups().length, 0);
    assert.ok(!page.draw().some((e) => e.props.role === "alert"));
  });
});

describe("two tries at once to see who can give a part (#1704)", () => {
  const twice = async () => {
    const hum = shortageHum();
    hum.at.sourcesDown = true;
    const page = panel(hum);
    await page.settle();
    hum.at.held = [];
    const again = () => page.draw().find((e) => nameOf(e) === "TryAgain");
    again()?.props.onClick();
    again()?.props.onClick();
    await page.settle();
    const [first, second] = hum.at.held;
    assert.ok(first && second, "both asked");
    const shown = () => ({
      fill: !!page.open().rows[0].fill,
      failed: page.draw().some((e) => e.props.role === "alert"),
    });
    return { hum, page, first, second, shown };
  };
  for (const [last, stale, want] of [
    ["found", "down", { fill: true, failed: false }],
    ["down", "found", { fill: false, failed: true }],
    ["none", "found", { fill: false, failed: false }],
  ] as const)
    for (const order of ["after", "before"] as const)
      it(`shows the last one's answer (${last}), with the first (${stale}) ${order} it`, async () => {
        const { page, first, second, shown } = await twice();
        if (order === "before") first(stale);
        else second(last);
        await page.settle();
        if (order === "before") second(last);
        else first(stale);
        await page.settle();
        assert.deepEqual(shown(), want);
      });

  for (const change of ["person", "site", "order"] as const)
    it(`gives another ${change} nothing of an answer still out`, async () => {
      const { hum, page, second } = await twice();
      page.now[change] = change === "person" ? "omar" : id(9);
      await page.settle();
      const before = JSON.stringify(page.draw().map((e) => nameOf(e)));
      second("found");
      await page.settle();
      assert.equal(JSON.stringify(page.draw().map((e) => nameOf(e))), before);
      assert.equal(hum.fills().length, 0);
    });

  it("doesn't let an answer from before a refresh replace the refreshed one", async () => {
    const { hum, page, second, shown } = await twice();
    hum.at.held = null;
    hum.at.sourcesDown = false;
    page.now.online = false;
    await page.settle();
    page.now.online = true;
    await page.settle();
    assert.deepEqual(shown(), { fill: true, failed: false });
    second("down");
    await page.settle();
    assert.deepEqual(shown(), { fill: true, failed: false });
  });
});

describe("while the connection is down after a fill was sent (#1704)", () => {
  for (const answer of ["lost", "hangs"] as const)
    it(`keeps the sheet, says why it waits, and checks the same fill after (${answer})`, async () => {
      const { hum, page } = await sent(1, answer, false);
      const fill = hum.fills()[0]?.body?.fill_id;
      page.now.online = false;
      await page.settle();
      assert.ok(page.sheet(), "the sheet stays through the outage");
      assert.equal(page.sheet()?.waiting, true);
      assert.match(page.words(), /Check outcome/);
      assert.match(page.words(), /once you’re connected/);
      await page.press();
      assert.equal(hum.previews().length + hum.fills().length, 2);
      page.now.online = true;
      await page.settle();
      assert.equal(page.sheet()?.waiting, false);
      await page.press();
      assert.equal(page.sheet(), undefined);
      assert.equal(hum.fills().length, 1);
      assert.equal(hum.checks().at(-1)?.body?.fill_id, fill);
    });

  it("can be put away while it waits, and is back with the connection", async () => {
    const { page } = await sent(1, "lost", false);
    page.now.online = false;
    await page.settle();
    page.cancel();
    await page.settle();
    assert.equal(page.sheet(), undefined);
    page.now.online = true;
    await page.settle();
    assert.match(page.words(), /Check outcome/);
  });

  for (const change of ["person", "site", "order"] as const)
    it(`shows nothing of it to another ${change}`, async () => {
      const { page } = await sent(1, "lost", false);
      page.now.online = false;
      await page.settle();
      assert.ok(page.sheet());
      page.now[change] = change === "person" ? "omar" : id(9);
      await page.settle();
      assert.equal(page.sheet(), undefined);
    });

  it("stays when the person may no longer move reservations (#1766)", async () => {
    const { page } = await sent(1, "lost", false);
    page.now.online = false;
    await page.settle();
    page.now.may = false;
    await page.settle();
    assert.match(page.words(), /once you’re connected/);
  });

  it("doesn't keep a sheet that sent nothing", async () => {
    const hum = shortageHum();
    const page = panel(hum);
    await page.settle();
    page.open().onFill(id(6));
    page.now.online = false;
    await page.settle();
    assert.equal(page.sheet(), undefined);
  });
});

// #1766. Once a change is sent, the page has one change until Hum says what came
// of it, whichever way its sheet went.
for (const kind of ["fill", "move"] as const)
  describe(`a ${kind} still in doubt, with its sheet away (#1766)`, () => {
    const inDoubt = async (
      answer: "lost" | "never sent" | "refused" = "lost",
    ) => {
      const hum = shortageHum(2);
      // The pump repair holds one of the two it needs, so it can do either.
      hum.at.pump = 1;
      const answerRead = hum.fetch;
      let read: ((path: string) => Promise<Response> | undefined) | undefined;
      let failure = 0;
      hum.fetch = async (url, init) =>
        failure && !init?.body
          ? Response.json(
              { error: failure === 404 ? "not_found" : "internal" },
              { status: failure },
            )
          : ((!init?.body ? read?.(String(url)) : undefined) ??
            answerRead(url, init));
      const page = panel(hum);
      await page.settle();
      if (kind === "fill") page.open().onFill(id(6));
      else page.open().onMove(id(4));
      page.editor()?.select(kind === "fill" ? HELD : id(3));
      await page.press();
      if (answer === "refused") hum.at.saveRefused = true;
      else hum.at.answer = answer;
      await page.press();
      assert.equal(page.editor()?.inDoubt, answer !== "refused");
      const sent = hum.posts().at(-1)?.id;
      hum.at.answer = "arrives";
      return {
        hum,
        page,
        sent,
        intercept: (next: typeof read) => {
          read = next;
        },
        failReads: (status: number) => {
          failure = status;
        },
      };
    };
    /** Everything on the page that opens a sheet about these parts. */
    const openers = (page: ReturnType<typeof panel>) => [
      () => page.open().onFill(id(6)),
      () => page.open().onMove(id(4)),
      () => {
        const reserve = page
          .draw()
          .find(
            (e) =>
              e.type === "button" &&
              [e.props.children].flat().includes("Reserve part"),
          );
        assert.ok(reserve, "Reserve part is there");
        reserve.props.onClick();
      },
    ];

    const reminder =
      "Hum couldn’t confirm the reservation change. It may still apply. Stay on this screen without reloading or closing Hum. When you’re back online, choose Check outcome in the window that reopens.";
    const panelWords = (page: ReturnType<typeof panel>) =>
      page
        .draw()
        .flatMap((e) => e.props.children)
        .filter((v) => typeof v === "string")
        .join(" ");

    const deferredResponse = () => {
      let resolve!: (response: Response) => void;
      const promise = new Promise<Response>((done) => {
        resolve = done;
      });
      return { promise, resolve };
    };

    // Premise under test: a catalog refusal always reaches the access check,
    // even when the reservation or kit read fails first or never finishes.
    for (const sibling of ["part-reservations", "part-kit"]) {
      for (const mode of [
        "stalled",
        "failed first",
        "failed last",
        "unmounted",
        "replaced",
      ]) {
        it(`settles a delayed catalog refusal with ${sibling} ${mode}`, async () => {
          const { hum, page, intercept } = await inDoubt("never sent");
          const posts = hum.posts();
          page.now.online = false;
          await page.settle();
          page.cancel();
          await page.settle();
          assert.ok(panelWords(page).includes(reminder));
          page.now.closingOut = mode === "unmounted";
          await page.settle();

          const catalog = deferredResponse();
          const other = deferredResponse();
          const failed = () =>
            Response.json({ error: "internal" }, { status: 500 });
          const seen = new Set<string>();
          intercept((path) => {
            seen.add(path);
            if (path.endsWith("/parts")) return catalog.promise;
            if (path.endsWith(`/${sibling}`)) return other.promise;
          });
          page.now.online = true;
          await page.settle();
          assert.ok(seen.has(`/api/sites/${id(2)}/parts`));
          assert.ok(seen.has(`/api/work-orders/${id(1)}/${sibling}`));
          if (mode === "failed first" || mode === "replaced") {
            other.resolve(failed());
            await page.settle();
            // Kit failures alone normally leave the rest of the panel usable.
            if (sibling === "part-reservations")
              assert.match(panelWords(page), /Couldn’t load required parts/);
          }
          if (mode === "replaced") {
            intercept(undefined);
            page.now.online = false;
            await page.settle();
            page.now.online = true;
            await page.settle();
            assert.ok(page.sheet());
          }
          catalog.resolve(
            Response.json({ error: "not_found" }, { status: 404 }),
          );
          await page.settle();
          if (mode === "failed last") {
            other.resolve(failed());
            await page.settle();
          }
          if (mode === "replaced") {
            assert.ok(page.sheet());
          } else {
            page.now.online = false;
            await page.settle();
            page.now.closingOut = false;
            await page.settle();
            const revived = panelWords(page).includes(reminder);
            intercept(undefined);
            page.now.online = true;
            await page.settle();
            assert.deepEqual(
              { revived, reopened: !!page.sheet() },
              { revived: false, reopened: false },
            );
          }
          assert.deepEqual(hum.posts(), posts);
        });
      }
    }

    for (const status of [404, 500]) {
      it(`handles a ${status} on reconnect before the page learns of any role change`, async () => {
        const { hum, page, failReads } = await inDoubt("never sent");
        const posts = hum.posts();
        page.now.online = false;
        await page.settle();
        page.cancel();
        await page.settle();
        assert.ok(panelWords(page).includes(reminder));

        failReads(status);
        page.now.online = true;
        await page.settle();
        assert.match(panelWords(page), /Couldn’t load required parts/);
        page.now.online = false;
        await page.settle();
        assert.equal(panelWords(page).includes(reminder), status === 500);

        failReads(0);
        page.now.online = true;
        await page.settle();
        assert.equal(!!page.sheet(), status === 500);
        assert.deepEqual(hum.posts(), posts);
      });
    }

    it("leaves ordinary offline parts alone", async () => {
      const page = panel(shortageHum());
      await page.settle();
      page.now.online = false;
      await page.settle();
      assert.ok(!panelWords(page).includes(reminder));
    });

    for (const change of ["person", "site", "order", "read"] as const)
      it(`clears the offline reminder on a change of ${change}`, async () => {
        const { hum, page } = await inDoubt();
        const asked = hum.posts().length;
        page.now.online = false;
        await page.settle();
        page.cancel();
        await page.settle();
        assert.ok(panelWords(page).includes(reminder));
        if (change === "read") page.now.read = false;
        else page.now[change] = change === "person" ? "omar" : id(9);
        await page.settle();
        assert.ok(!panelWords(page).includes(reminder));
        assert.equal(hum.posts().length, asked);
      });

    it("waits for the connection put away, and comes back as itself", async () => {
      const { hum, page, sent } = await inDoubt();
      const asked = hum.posts().length;
      page.now.online = false;
      await page.settle();
      assert.match(page.words(), /once you’re connected/);
      assert.ok(!panelWords(page).includes(reminder));
      page.cancel();
      await page.settle();
      assert.equal(page.sheet(), undefined);
      const icon = page.draw().find((e) => e.props.id === "alert");
      assert.equal(icon?.props.size, 16);
      assert.equal(icon?.props.stroke, 2);
      const offline = panelWords(page);
      assert.ok(offline.includes(reminder), offline);
      assert.ok(
        offline.indexOf("Offline · Last synced parts") >= 0 &&
          offline.indexOf("Offline · Last synced parts") <
            offline.indexOf(reminder),
      );
      page.open().onFill(id(6));
      await page.settle();
      assert.match(page.words(), /Check outcome/, "no other sheet opens");
      assert.ok(!panelWords(page).includes(reminder));
      page.cancel();
      await page.settle();
      assert.ok(panelWords(page).includes(reminder));
      page.now.online = true;
      await page.settle();
      assert.ok(!panelWords(page).includes(reminder));
      assert.equal(hum.posts().length, asked);
      await page.press();
      assert.ok(!panelWords(page).includes(reminder));
      assert.equal(page.sheet(), undefined, "it was saved");
      assert.deepEqual(hum.posts().slice(asked), [
        { step: "resolve", id: sent },
      ]);
    });

    it("stays at Check outcome when Hum can't say, and nothing else opens", async () => {
      for (const why of ["checkRefused", "noCheckRoute"] as const) {
        const { hum, page, sent } = await inDoubt(
          kind === "move" ? "never sent" : "lost",
        );
        const asked = hum.posts().length;
        hum.at[why] = true;
        for (let n = 0; n < 2; n++) {
          await page.press();
          assert.equal(page.editor()?.inDoubt, true);
          assert.match(page.words(), /Check outcome/);
          assert.match(page.words(), /Check the previous change/);
          assert.throws(() => page.cancel(), /Cancel can be pressed/);
        }
        for (const [n] of openers(page).entries()) {
          openers(page)[n]?.();
          await page.settle();
          assert.equal(page.editor()?.inDoubt, true, `button ${n}`);
        }
        assert.ok(!page.draw().some((e) => e.props.role === "status"));
        hum.at[why] = false;
        await page.press();
        assert.equal(!!page.sheet(), kind === "move");
        assert.deepEqual(
          hum.posts().slice(asked),
          Array(3).fill({ step: "resolve", id: sent }),
        );
      }
    });

    if (kind === "move")
      it("is known to be saved from an older Hum, which shows it moved", async () => {
        const { hum, page } = await inDoubt();
        hum.at.noCheckRoute = true;
        await page.press();
        assert.equal(page.sheet(), undefined);
        assert.ok(page.draw().some((e) => e.props.role === "status"));
      });

    for (const [name, change] of [
      ["their role goes", { may: false }],
      ["the job closes", { status: "closed" }],
      ["the job is cancelled", { status: "cancelled" }],
    ] as const) {
      it(`stays when ${name}, and says it was saved`, async () => {
        const { hum, page, sent } = await inDoubt();
        const asked = hum.posts().length;
        Object.assign(page.now, change);
        await page.settle();
        assert.match(page.words(), /Check outcome/);
        await page.press();
        assert.equal(page.sheet(), undefined);
        assert.ok(page.draw().some((e) => e.props.role === "status"));
        assert.deepEqual(hum.posts().slice(asked), [
          { step: "resolve", id: sent },
        ]);
      });

      it(`stays when ${name}, and says so when it wasn't saved`, async () => {
        const { hum, page, sent } = await inDoubt("never sent");
        Object.assign(page.now, change);
        await page.settle();
        await page.press();
        assert.ok(hum.at.retired.has(sent), "a late copy is refused");
        for (let n = 0; n < 2; n++) {
          assert.match(page.words(), /Refresh and review again/);
          assert.doesNotMatch(page.words(), /Check outcome|connected/);
          await page.press();
        }
        page.cancel();
        await page.settle();
        assert.equal(page.sheet(), undefined);
        assert.ok(!page.draw().some((e) => e.props.role === "status"));
      });
    }

    it("guards press onset even if dispatch waits until after 500 ms", async () => {
      const { page } = await inDoubt();
      await page.press();
      const start = performance.now();
      clock.pass(900);
      const bar = { contains: () => true };
      const send = (type: string, ms: number, detail = 1) => {
        let stopped = false;
        guardBarTap({
          type,
          detail,
          currentTarget: bar,
          timeStamp: start + ms,
          preventDefault() {},
          stopPropagation() {
            stopped = true;
          },
        } as unknown as Parameters<typeof guardBarTap>[0]);
        return stopped;
      };
      for (const type of ["pointerdown", "touchstart", "mousedown"]) {
        assert.ok(send(type, 481), type);
        assert.equal(send("click", 900, 0), false, "keyboard");
        if (type !== "mousedown") assert.ok(send("mousedown", 900));
        assert.ok(send("click", 900));
        assert.equal(send("pointerdown", 500), false);
        assert.equal(send("click", 901), false);
      }
    });

    it("forgets a put-away change after losing and regaining site read access offline", async () => {
      const { page } = await inDoubt();
      page.now.online = false;
      await page.settle();
      page.cancel();
      await page.settle();
      assert.ok(panelWords(page).includes(reminder));
      page.now.read = false;
      await page.settle();
      page.now.read = true;
      await page.settle();
      assert.ok(!panelWords(page).includes(reminder));
      page.now.online = true;
      await page.settle();
      assert.equal(page.sheet(), undefined);
    });

    it("isolates a late panel write after site read access returns offline", async () => {
      const { page } = await inDoubt();
      const old = page.editor();
      const retained = old?.host.source.kept;
      assert.ok(old && retained);
      page.now.online = false;
      await page.settle();
      page.cancel();
      await page.settle();
      page.now.closingOut = true;
      page.now.read = false;
      await page.settle();
      retained.current = old;
      page.now.read = true;
      await page.settle();
      page.now.closingOut = false;
      await page.settle();
      assert.ok(!panelWords(page).includes(reminder));
      assert.equal(page.sheet(), undefined);
    });

    it("does not carry refreshed stock to another job on the same revision", async () => {
      const { page, hum } = await inDoubt("refused");
      const editor = page.editor();
      assert.ok(editor?.refreshed);
      const host = editor.host;
      const order = { ...hum.host.order, id: id(9) };
      assert.equal(
        editor.readyFor({
          ...host,
          order,
          source: { ...host.source, orderId: order.id },
        }),
        false,
      );
    });
    it("keeps refreshed stock on the reviewed job only", async () => {
      const { page } = await inDoubt("refused");
      const editor = page.editor();
      assert.ok(editor);
      editor.select("");
      assert.match(page.words(), /Stock refreshed/);
      page.now.order = id(9);
      await page.settle();
      assert.doesNotMatch(page.words(), /Stock refreshed/);
    });

    // Attack the Premise: “Each down event is a fresh physical press.”
    for (const pointer of [true, false])
      it(`rejects the whole compatibility mouse sequence ${pointer ? "with" : "without"} pointerdown`, async () => {
        const { page } = await inDoubt();
        await page.press();
        const bar = { contains: (target: unknown) => target === bar };
        const send = (
          type: string,
          detail = 0,
          target: object = bar,
          touch?: boolean,
        ) => {
          let stopped = false;
          const capture = Object.entries(barTapHandlers).find(
            ([key]) => key.toLowerCase() === `on${type}capture`,
          )?.[1];
          capture?.({
            type,
            detail,
            target,
            currentTarget: bar,
            nativeEvent: {
              sourceCapabilities:
                touch === undefined ? null : { firesTouchEvents: touch },
            },
            preventDefault() {},
            stopPropagation() {
              stopped = true;
            },
          } as unknown as Parameters<typeof guardBarTap>[0]);
          return stopped;
        };
        clock.pass(499);
        if (pointer) assert.ok(send("pointerdown"));
        assert.ok(send("touchstart"));
        clock.pass(2);
        if (pointer) send("pointerup");
        send("touchend");
        assert.equal(
          send("click", 0),
          false,
          "keyboard and assistive activation",
        );
        assert.equal(send("mousedown", 1, {}), false, "portal");
        const more = send("mousedown", 1);
        send("mouseup", 1);
        const assets = send("click", 1);
        assert.deepEqual(
          [more, assets],
          [true, true],
          "More on down and Assets on click",
        );
        assert.equal(send("pointerdown"), false);
        assert.equal(send("mousedown", 1), false);
        assert.equal(send("click", 1), false);
        assert.equal(send("touchstart"), false);
        assert.equal(send("mousedown", 1, bar, true), false);
        assert.equal(send("click", 1), false);
      });

    it("releases cancelled touches and accepts a fresh mouse or touch at 500 ms", async () => {
      const { page } = await inDoubt();
      await page.press();
      const bar = { contains: () => true };
      const fire = (type: string, mouse = false) => {
        let stopped = false;
        guardBarTap({
          type,
          detail: 1,
          currentTarget: bar,
          nativeEvent: {
            sourceCapabilities: mouse ? { firesTouchEvents: false } : null,
          },
          preventDefault() {},
          stopPropagation() {
            stopped = true;
          },
        } as unknown as Parameters<typeof guardBarTap>[0]);
        return stopped;
      };
      assert.ok(fire("touchstart"));
      fire("touchcancel");
      clock.pass(500);
      assert.equal(fire("mousedown"), false);
      assert.equal(fire("click"), false);
      assert.equal(fire("touchstart"), false);
      assert.equal(fire("mousedown", true), false);
    });

    it("ignores bottom bar taps for 500 ms only after a saved sheet closes", async () => {
      const { page } = await inDoubt();
      const bar = { contains: () => true };
      const blocked = (detail = 1, inside = true, type = "click") => {
        let stopped = false;
        guardBarTap({
          detail,
          type,
          currentTarget: inside ? bar : { contains: () => false },
          preventDefault() {},
          stopPropagation() {
            stopped = true;
          },
        } as unknown as Parameters<typeof guardBarTap>[0]);
        return stopped;
      };
      assert.equal(blocked(), false);
      await page.press();
      assert.equal(page.sheet(), undefined);
      assert.equal(blocked(), true);
      assert.equal(blocked(0), false, "keyboard");
      assert.equal(blocked(1, false), false, "portal");
      clock.pass(10);
      // React Aria opens More on press start. Pointer and touch starts have detail zero.
      for (const type of ["pointerdown", "mousedown", "touchstart"])
        assert.equal(blocked(0, true, type), true, type);
      assert.equal(blocked(0), false, "keyboard activation");
      clock.pass(489);
      assert.equal(blocked(), true);
      assert.equal(blocked(0, true, "pointerdown"), true);
      clock.pass(1);
      assert.equal(blocked(), true, "release of a tap begun during the guard");
      assert.equal(blocked(0, true, "pointerdown"), false);
      assert.equal(blocked(), false);
    });

    it("refused for the sender's role, is settled before it shows Refresh or a review", async () => {
      const { hum, page, sent } = await inDoubt("refused");
      assert.ok(hum.at.retired.has(sent));
      assert.equal(page.editor()?.inDoubt, false);
      assert.match(page.words(), /Stock refreshed. Review the/);
      await page.press();
      assert.ok(page.editor()?.review);
      assert.match(page.words(), /Stock refreshed. Review the/);
      assert.deepEqual([hum.at.pump, hum.at.vent], [1, 1]);
    });

    it("goes with the site, and nothing of it is there after", async () => {
      const { hum, page } = await inDoubt();
      const asked = hum.posts().length;
      page.now.read = false;
      await page.settle();
      assert.equal(page.draw().length, 0);
      page.now.read = true;
      await page.settle();
      assert.equal(page.sheet(), undefined);
      assert.equal(hum.posts().length, asked);
    });

    it("put away offline, outlives the job's close-out being open", async () => {
      const { hum, page, sent } = await inDoubt();
      const asked = hum.posts().length;
      page.now.online = false;
      await page.settle();
      page.cancel();
      page.now.closingOut = true;
      await page.settle();
      page.now.closingOut = false;
      await page.settle();
      assert.equal(page.sheet(), undefined, "still away while offline");
      page.now.online = true;
      await page.settle();
      assert.match(page.words(), /Check outcome/);
      assert.equal(hum.posts().length, asked, "nothing is asked by itself");
      await page.press();
      assert.equal(page.sheet(), undefined);
      assert.deepEqual(hum.posts().slice(asked), [
        { step: "resolve", id: sent },
      ]);
    });

    it("isn't there after the job is left and opened again", async () => {
      const { page } = await inDoubt();
      page.now.order = id(9);
      await page.settle();
      page.now.order = id(1);
      await page.settle();
      assert.equal(page.sheet(), undefined);
    });

    it("isn't there for the next person, who can start their own", async () => {
      const { hum, page } = await inDoubt();
      hum.at.checkRefused = true;
      await page.press();
      page.now.person = "omar";
      await page.settle();
      page.open().onFill(id(6));
      await page.settle();
      assert.equal(page.editor()?.inDoubt, false);
      assert.equal(page.editor()?.choice, "");
      assert.doesNotMatch(page.words(), /Check outcome/);
    });
  });
