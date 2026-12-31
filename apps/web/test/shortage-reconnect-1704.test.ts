import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, describe, it } from "node:test";
import {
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
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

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
afterEach(unmountAll);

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
  };
  const orders = hum.host.source.accessibleOrders;
  const may = (action: string) => now.may || action === "readSiteRecords";
  const live = mount(
    () =>
      useLiveReservations(
        client,
        now.order,
        now.site,
        now.person,
        now.online,
        orders,
        undefined,
        mayMove,
      ),
    {},
  );
  const props = (): Props => {
    const source = live.tree() as ReservationSource;
    const order = { ...hum.host.order, id: now.order, site_id: now.site };
    return { ...hum.host, order, may, online: now.online, source };
  };
  const drawnPanel = mount(PartsRequired as Drawn["type"], props());
  const draw = () => {
    drawnPanel.update(props());
    return elements(drawnPanel.tree());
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
      const dialog = mount(sheetType(draw()), props);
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

  it("goes when the person may no longer move reservations", async () => {
    const { page } = await sent(1, "lost", false);
    page.now.online = false;
    await page.settle();
    page.now.may = false;
    await page.settle();
    assert.equal(page.sheet(), undefined);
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
    const inDoubt = async () => {
      const hum = shortageHum(2);
      // The pump repair holds one of the two it needs, so it can do either.
      hum.at.pump = 1;
      const page = panel(hum);
      await page.settle();
      if (kind === "fill") page.open().onFill(id(6));
      else page.open().onMove(id(4));
      page.editor()?.select(kind === "fill" ? HELD : id(3));
      await page.press();
      hum.at.answer = "lost";
      await page.press();
      assert.equal(page.editor()?.inDoubt, true);
      const sent = hum.posts().at(-1)?.id;
      hum.at.answer = "arrives";
      return { hum, page, sent };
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

    it("waits for the connection put away, and comes back as itself", async () => {
      const { hum, page, sent } = await inDoubt();
      const asked = hum.posts().length;
      page.now.online = false;
      await page.settle();
      assert.match(page.words(), /once you’re connected/);
      page.cancel();
      await page.settle();
      assert.equal(page.sheet(), undefined);
      page.open().onFill(id(6));
      await page.settle();
      assert.match(page.words(), /Check outcome/, "no other sheet opens");
      page.cancel();
      page.now.online = true;
      await page.settle();
      await page.press();
      assert.equal(page.sheet(), undefined, "it was saved");
      assert.deepEqual(hum.posts().slice(asked), [
        { step: "resolve", id: sent },
      ]);
    });

    it("goes when Hum won't answer, says nothing, and is what every button opens", async () => {
      const { hum, page, sent } = await inDoubt();
      const asked = hum.posts().length;
      hum.at.checkRefused = true;
      await page.press();
      assert.equal(page.sheet(), undefined, "nobody is held in the sheet");
      assert.ok(!page.draw().some((e) => e.props.role === "status"));
      for (const [n] of openers(page).entries()) {
        openers(page)[n]?.();
        await page.settle();
        assert.equal(page.editor()?.inDoubt, true, `button ${n}`);
        assert.match(page.words(), /Check outcome/);
        await page.press();
        assert.equal(page.sheet(), undefined);
      }
      hum.at.checkRefused = false;
      page.open().onFill(id(6));
      await page.press();
      assert.equal(page.sheet(), undefined);
      assert.ok(page.draw().some((e) => e.props.role === "status"));
      assert.deepEqual(
        hum.posts().slice(asked),
        Array(5).fill({ step: "resolve", id: sent }),
      );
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
