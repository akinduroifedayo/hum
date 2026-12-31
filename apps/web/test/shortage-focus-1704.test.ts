import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ReservationSource } from "@hum/session";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import {
  HELD,
  shortageHum,
} from "../../../packages/session/test/shortage-hum.ts";
import { observeWrites } from "../src/api-call.ts";
import { createPartsApi } from "../src/parts-api.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// A browser takes focus off a control the moment it is `disabled`, and leaves
// a keyboard user at the top of the page (#1704). So nothing in this sheet may
// be disabled while it holds focus.

const { PartsRequired, useLiveReservations } = await import(
  "../src/work-orders/PartsRequired.tsx"
);
globalThis.requestAnimationFrame ??= () => 0;
afterEach(unmountAll);

type Control = "main" | "cancel" | "quantity";

/** The panel and its one open sheet, with focus on one of its controls. */
function sheet(props: () => Props) {
  const parent = mount(PartsRequired as Drawn["type"], props());
  let dialog: Mounted | undefined;
  let focus: Control | undefined;
  const lost: string[] = [];
  const labels: string[] = [];
  const panel = () => {
    parent.update(props());
    return elements(parent.tree());
  };
  const find = (parts: Drawn[], which: Control) =>
    parts.find((e) =>
      which === "quantity"
        ? e.type === "input"
        : e.type === "button" &&
          (which === "main"
            ? e.props.type === "submit"
            : e.props.children === "Cancel"),
    );
  const draw = () => {
    const drawn = panel().find((e) => nameOf(e) === "ReservationDialog");
    if (!drawn) {
      dialog = undefined;
      return [];
    }
    if (dialog) dialog.update(drawn.props);
    else dialog = mount(drawn.type, drawn.props);
    const parts = elements(dialog.tree());
    const main = find(parts, "main");
    assert.ok(main);
    if (labels.at(-1) !== main.props.children) labels.push(main.props.children);
    if (focus && find(parts, focus)?.props.disabled)
      lost.push(`${focus} at ${main.props.children}`);
    return parts;
  };
  const control = (which: Control) => {
    const found = find(draw(), which);
    assert.ok(found, `the sheet has its ${which}`);
    return found;
  };
  const form = () => {
    const found = draw().find((e) => e.type === "form");
    assert.ok(found);
    return found;
  };
  /** Enter, Space and a click on a submit button, and Enter in a field. */
  const press = () => form().props.onSubmit({ preventDefault() {} });
  return {
    lost,
    labels,
    panel,
    draw,
    control,
    form,
    press,
    focus: (on: Control) => {
      focus = on;
      assert.ok(!control(on).props.disabled, `${on} can take focus`);
    },
    choose: (value: string) => {
      draw()
        .find((e) => nameOf(e) === "Select")
        ?.props.onChange({ target: { value } });
      draw();
    },
    /** Presses, then presses again before and after the next drawing. */
    pressHard: () => {
      const { onSubmit } = form().props;
      onSubmit({ preventDefault() {} });
      onSubmit({ preventDefault() {} });
      press();
      press();
    },
    isOpen: () => draw().length > 0,
  };
}

/** Looks and speaks as unavailable, but can hold focus. */
function unavailable({ props }: Drawn) {
  assert.equal(props["aria-disabled"], true);
  assert.match(props.className, /\bis-locked\b/);
  assert.ok(!props.disabled);
}
function available({ props }: Drawn) {
  assert.ok(!props["aria-disabled"]);
  assert.doesNotMatch(props.className, /\bis-locked\b/);
  assert.ok(!props.disabled);
}

type Answer = () => Response | Promise<Response>;

/** Fill shortage over the real client and hook, its source chosen. */
async function fill() {
  const hum = shortageHum();
  const at = { online: true };
  /** Answers the next request of this kind in the server's place. */
  const instead: { fill?: Answer; preview?: Answer; read?: Answer } = {};
  let sent = 0;
  const reach: typeof fetch = async (url, init) => {
    const path = new URL(String(url), "https://hum.invalid").pathname;
    if (init?.body) sent++;
    const kind = !init?.body
      ? "read"
      : path.endsWith("/preview")
        ? "preview"
        : "fill";
    return instead[kind]?.() ?? hum.fetch(url, init);
  };
  const client = createPartsApi(observeWrites(reach)).reservations;
  assert.ok(client);
  const live = mount(
    () =>
      useLiveReservations(
        client,
        id(1),
        id(2),
        "priya",
        at.online,
        hum.host.source.accessibleOrders,
        undefined,
        true,
      ),
    {},
  );
  const page = sheet(() => {
    live.update({});
    return {
      ...hum.host,
      online: at.online,
      source: live.tree() as ReservationSource,
    };
  });
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      page.draw();
      await new Promise((done) => setImmediate(done));
    }
    page.draw();
  };
  await settle();
  const table = page.panel().find((e) => nameOf(e) === "PartsTable");
  table?.props.onFill(id(6));
  page.choose(HELD);
  page.focus("main");
  /** One hard press, one request, and what the button says after it. */
  const step = async (label: string, requests = 1) => {
    const before = sent;
    page.pressHard();
    if (requests) unavailable(page.control("main"));
    assert.equal(sent - before, requests, `${label}: requests while busy`);
    await settle();
    assert.equal(sent - before, requests, `${label}: requests`);
    if (page.isOpen()) assert.equal(page.control("main").props.children, label);
  };
  return { hum, at, instead, page, settle, step, sent: () => sent };
}

const refused: Answer = () =>
  Response.json({ error: "part_reservation_review_required" }, { status: 409 });
const down: Answer = () =>
  Response.json({ error: "internal" }, { status: 500 });

describe("keyboard focus in Fill shortage (#1704)", () => {
  it("stays on the button through the review and the fill, which goes once", async () => {
    const { hum, page, step } = await fill();
    available(page.control("main"));
    await step("Fill shortage");
    available(page.control("main"));
    await step("closed");
    assert.equal(page.isOpen(), false);
    assert.deepEqual(page.labels, ["Review change", "Fill shortage"]);
    assert.equal(hum.fills().length, 1);
    assert.deepEqual(page.lost, []);
  });

  it("stays when a change of stock asks for a new review", async () => {
    const { hum, instead, page, step } = await fill();
    await step("Fill shortage");
    instead.fill = refused;
    await step("Review change");
    instead.fill = undefined;
    await step("Fill shortage");
    await step("closed");
    assert.equal(hum.at.receipts.size, 1);
    assert.deepEqual(page.lost, []);
  });

  it("stays when the refreshed stock leaves nothing to take", async () => {
    const { hum, page, step } = await fill();
    await step("Fill shortage");
    hum.at.vent = 0;
    await step("Review change");
    unavailable(page.control("main"));
    await step("Review change", 0);
    assert.deepEqual(page.lost, []);
  });

  it("stays through Refresh, when the refresh fails too", async () => {
    const { instead, page, settle, step } = await fill();
    await step("Fill shortage");
    instead.fill = refused;
    instead.read = down;
    await step("Refresh");
    available(page.control("main"));
    const reads: ((as: Response) => void)[] = [];
    instead.read = () => new Promise((done) => reads.push(done));
    page.pressHard();
    const asked = reads.length;
    unavailable(page.control("main"));
    page.press();
    assert.equal(reads.length, asked, "a second press reads nothing more");
    instead.read = down;
    for (const answer of reads) answer(await down());
    await settle();
    assert.equal(page.control("main").props.children, "Refresh");
    instead.read = undefined;
    page.press();
    await settle();
    assert.equal(page.control("main").props.children, "Review change");
    available(page.control("main"));
    assert.deepEqual(page.lost, []);
  });

  it("stays when a review can't be read", async () => {
    const { instead, page, step } = await fill();
    instead.preview = () => new Response("{");
    await step("Review change");
    assert.deepEqual(page.lost, []);
  });

  for (const [name, answer] of [
    ["unreadable", () => new Response("{")],
    ["failed", down],
  ] as const)
    it(`stays through Check outcome after a ${name} answer`, async () => {
      const { instead, page, step } = await fill();
      await step("Fill shortage");
      instead.fill = answer;
      await step("Check outcome");
      available(page.control("main"));
      unavailable(page.control("cancel"));
      await step("Review change");
      assert.deepEqual(page.lost, []);
    });

  it("stays through an outage after a lost reply, and one fill has one receipt", async () => {
    const { hum, at, page, settle, step } = await fill();
    await step("Fill shortage");
    hum.at.answer = "lost";
    await step("Check outcome");
    at.online = false;
    await settle();
    unavailable(page.control("main"));
    await step("Check outcome", 0);
    at.online = true;
    await settle();
    available(page.control("main"));
    await step("closed");
    assert.equal(page.isOpen(), false);
    assert.equal(hum.fills().length, 1);
    assert.equal(hum.at.receipts.size, 1);
    assert.deepEqual(page.lost, []);
  });

  it("stays on Cancel when the connection comes back under it", async () => {
    const { hum, at, page, settle, step } = await fill();
    await step("Fill shortage");
    hum.at.answer = "lost";
    await step("Check outcome");
    at.online = false;
    await settle();
    page.focus("cancel");
    available(page.control("cancel"));
    at.online = true;
    await settle();
    unavailable(page.control("cancel"));
    page.control("cancel").props.onClick();
    assert.equal(page.isOpen(), true, "Cancel does nothing while locked");
    assert.ok(!page.draw().some((e) => nameOf(e) === "LeaveDialog"));
    assert.deepEqual(page.lost, []);
  });

  it("doesn't take a held Enter as the answer to the review it opened", async () => {
    const { page } = await fill();
    const key = (event: object) => {
      let stopped = false;
      page.form().props.onKeyDown?.({
        ...event,
        preventDefault: () => {
          stopped = true;
        },
      });
      return stopped;
    };
    assert.equal(key({ key: "Enter", repeat: true }), true);
    assert.equal(key({ key: "Enter", repeat: false }), false);
    assert.equal(key({ key: "Tab", repeat: true }), false);
  });
});

describe("keyboard focus in the sheet's other two uses (#1704)", () => {
  /** Reserve or Move over a stand-in source that waits to be answered. */
  function other(kind: "reserve" | "move") {
    const host = reservationFixture();
    const answers: ((as: "saved" | "stale" | "unknown") => void)[] = [];
    host.source.commit = () => new Promise((done) => answers.push(done));
    const page = sheet(() => ({ ...host }));
    const drawn = page.panel();
    if (kind === "move")
      drawn.find((e) => nameOf(e) === "PartsTable")?.props.onMove(id(4));
    else
      drawn
        .find(
          (e) =>
            e.type === "button" &&
            JSON.stringify(e.props.children).includes("Reserve part"),
        )
        ?.props.onClick();
    page.choose(kind === "move" ? id(3) : id(5));
    return { page, answers };
  }
  const tick = () => new Promise((done) => setImmediate(done));

  it("Reserve: Enter in the quantity keeps focus there and reserves once", async () => {
    const { page, answers } = other("reserve");
    page.control("quantity").props.onChange({ target: { value: "1" } });
    page.focus("quantity");
    page.pressHard();
    assert.equal(answers.length, 1);
    assert.equal(page.control("quantity").props.readOnly, true);
    unavailable(page.control("main"));
    answers[0]?.("unknown");
    await tick();
    assert.equal(page.control("main").props.children, "Check outcome");
    available(page.control("main"));
    assert.equal(page.control("quantity").props.readOnly, true);
    assert.deepEqual(page.lost, []);
  });

  it("Reserve: a new sheet with nothing to save keeps its button out of Tab's way", () => {
    const { page } = other("reserve");
    assert.equal(page.control("main").props.disabled, true);
  });

  it("Move: stays through the review and the move, which goes once", async () => {
    const { page, answers } = other("move");
    page.focus("main");
    page.pressHard();
    unavailable(page.control("main"));
    await tick();
    assert.equal(page.control("main").props.children, "Move reservation");
    page.pressHard();
    unavailable(page.control("main"));
    await tick();
    // The sheet closes a moment after the answer: a press then sends nothing.
    const { onSubmit } = page.form().props;
    answers[0]?.("saved");
    await tick();
    onSubmit({ preventDefault() {} });
    await tick();
    assert.equal(answers.length, 1);
    assert.equal(page.isOpen(), false);
    assert.deepEqual(page.lost, []);
  });
});
