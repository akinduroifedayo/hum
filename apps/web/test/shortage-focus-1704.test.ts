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
// be disabled while it holds focus. The one button that goes away is the one
// that asked for a review: focus then goes to the review, and confirming it is
// a separate press on a button of its own.

const { PartsRequired, useLiveReservations } = await import(
  "../src/work-orders/PartsRequired.tsx"
);
/** While it is an array, a review is drawn but not painted yet. */
let unpainted: FrameRequestCallback[] | null = null;
globalThis.requestAnimationFrame ??= (painted) => {
  if (unpainted) unpainted.push(painted);
  else painted(0);
  return 0;
};
globalThis.cancelAnimationFrame ??= () => {};
/** Every frame that waits, and those they ask for. */
function paint() {
  const frames = unpainted ?? [];
  unpainted = null;
  for (const frame of frames) frame(0);
}
afterEach(() => {
  unpainted = null;
});
afterEach(unmountAll);

type Control = "main" | "cancel" | "quantity";
/** What a press on a button is, as Chromium counts it. A key press is 0. */
type Press = { detail: number; began?: number | "now" };
const KEY: Press = { detail: 0, began: "now" };

/** The panel and its one open sheet, with focus on one of its controls. */
function sheet(props: () => Props) {
  let dialog: Mounted | undefined;
  // The page's focus, as a browser keeps it: a node that goes takes it along.
  const body = { is: "body" };
  let active: { is: string } = body;
  const nodes = new Map<string, { is: string }>();
  const nodeOf = (element: Drawn) => {
    const { type, props } = element;
    if (type === "dialog")
      return Object.assign(new EventTarget(), { open: true });
    const is =
      type === "button" ? `button ${props.type}` : (props.id ?? String(type));
    if (type === "button" && active.is.startsWith("button "))
      if (active.is !== "button cancel" && active.is !== is) active = body;
    const node = nodes.get(is) ?? {
      is,
      focus() {
        active = node;
      },
    };
    nodes.set(is, node);
    return node;
  };
  let focus: Control | undefined;
  const parent = mount(PartsRequired as Drawn["type"], props(), nodeOf);
  Object.assign(document, { body });
  Object.defineProperty(document, "activeElement", {
    configurable: true,
    get: () => active,
  });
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
            ? e.props.className.includes("hum-btn--primary")
            : e.props.children === "Cancel"),
    );
  const draw = () => {
    const drawn = panel().find((e) => nameOf(e) === "ReservationDialog");
    if (!drawn) {
      dialog = undefined;
      return [];
    }
    if (dialog) dialog.update(drawn.props);
    else dialog = mount(drawn.type, drawn.props, nodeOf);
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
  /** Enter in a field, or on the heading or warning: only the form hears it. */
  const submit = () => form().props.onSubmit({ preventDefault() {} });
  /** Presses this drawing of the main button, whatever has come since. */
  const pressOn = (drawn: Drawn, form: Drawn, how: Press) => {
    if (how.began !== undefined) {
      const timeStamp = how.began === "now" ? performance.now() : how.began;
      if (how.detail) form.props.onPointerDownCapture?.({ timeStamp });
      else form.props.onKeyDown?.({ key: "Enter", timeStamp });
    }
    if (drawn.props.type === "submit")
      form.props.onSubmit({ preventDefault() {} });
    else drawn.props.onClick(how);
    form.props.onClick?.({});
  };
  const press = (how: Press = KEY) => pressOn(control("main"), form(), how);
  return {
    lost,
    labels,
    panel,
    draw,
    control,
    form,
    submit,
    press,
    pressOn,
    /** Where the browser's focus is. */
    at: () => {
      draw();
      return active.is;
    },
    focus: (on: Control) => {
      focus = on;
      const { type } = control(on).props;
      const is = on === "main" ? `button ${type}` : `button ${on}`;
      active = nodes.get(is) ?? { is };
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
      const [drawn, was] = [control("main"), form()];
      active = nodes.get(`button ${drawn.props.type}`) ?? active;
      pressOn(drawn, was, KEY);
      pressOn(drawn, was, KEY);
      press();
      press();
      submit();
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
  it("reads the review first, then fills once from a button of its own", async () => {
    const { hum, page, settle, sent, step } = await fill();
    available(page.control("main"));
    assert.equal(page.control("main").props.type, "submit");
    await step("Fill shortage");
    available(page.control("main"));
    assert.equal(page.control("main").props.type, "button");
    assert.equal(page.at(), "strong", "the readiness warning is read first");
    page.submit();
    await settle();
    assert.equal(sent(), 1, "Enter anywhere else confirms nothing");
    page.focus("main");
    await step("closed");
    assert.equal(page.isOpen(), false);
    assert.equal(page.at(), "required-parts");
    assert.deepEqual(page.labels, ["Review change", "Fill shortage"]);
    assert.equal(hum.fills().length, 1);
    assert.deepEqual(page.lost, []);
  });

  it("stays when a change of stock asks for a new review", async () => {
    const { hum, instead, page, step } = await fill();
    await step("Fill shortage");
    instead.fill = refused;
    await step("Review change");
    assert.equal(page.at(), "button submit");
    instead.fill = undefined;
    await step("Fill shortage");
    assert.equal(page.at(), "strong");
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

describe("confirming a review in Fill shortage (#1704)", () => {
  const cases: [string, Press, boolean][] = [
    ["Enter or Space", KEY, true],
    ["one click or tap", { detail: 1, began: "now" }, true],
    ["a click a screen reader makes", { detail: 1 }, true],
    ["the second of a double click or tap", { detail: 2, began: "now" }, false],
    ["the third of three clicks", { detail: 3, began: "now" }, false],
    ["a tap that began before it showed", { detail: 1, began: 0 }, false],
    ["a key that went down before it showed", { detail: 0, began: 0 }, false],
  ];
  for (const again of [false, true])
    for (const [name, how, fills] of cases)
      it(`${fills ? "takes" : "ignores"} ${name}${again ? ", after a stale answer" : ""}`, async () => {
        const { hum, instead, page, settle, step } = await fill();
        await step("Fill shortage");
        if (again) {
          instead.fill = refused;
          await step("Review change");
          instead.fill = undefined;
        }
        if (again) await step("Fill shortage");
        const before = hum.fills().length;
        page.press(how);
        await settle();
        assert.equal(hum.fills().length - before, fills ? 1 : 0);
        assert.equal(page.isOpen(), !fills);
        if (fills) return;
        if (!how.detail) return;
        // Nor does the browser put focus on the button for it.
        page.form().props.onPointerDownCapture({ timeStamp: how.began });
        let kept = false;
        page.control("main").props.onMouseDown({
          ...how,
          preventDefault: () => {
            kept = true;
          },
        });
        assert.equal(kept, true);
        assert.equal(page.at(), "strong");
        page.press({ detail: 1, began: "now" });
        await settle();
        assert.equal(hum.fills().length - before, 1, "a press of its own");
      });

  it("isn't confirmed by a press made after it is drawn but before it shows", async () => {
    const { hum, page, settle, step } = await fill();
    unpainted = [];
    await step("Fill shortage");
    for (const how of [
      KEY,
      { detail: 1, began: "now" } as const,
      { detail: 1 },
    ])
      page.press(how);
    await settle();
    assert.equal(hum.fills().length, 0);
    const early = performance.now();
    paint();
    page.press({ detail: 1, began: early - 1 });
    await settle();
    assert.equal(hum.fills().length, 0);
    page.press({ detail: 1, began: "now" });
    await settle();
    assert.equal(hum.fills().length, 1);
  });

  for (const [name, reach] of [
    ["Refresh", "refresh"],
    ["Check outcome that finds nothing", "check"],
    ["a reconnect", "reconnect"],
  ] as const)
    it(`takes three presses that start on ${name} no further than the review`, async () => {
      const { hum, at, instead, page, settle, step } = await fill();
      await step("Fill shortage");
      page.focus("main");
      if (reach === "refresh") {
        instead.fill = refused;
        instead.read = down;
      } else hum.at.answer = "never sent";
      page.press();
      await settle();
      assert.equal(
        page.control("main").props.children,
        reach === "refresh" ? "Refresh" : "Check outcome",
      );
      if (reach === "reconnect") {
        at.online = false;
        await settle();
        at.online = true;
        await settle();
      }
      instead.fill = instead.read = undefined;
      hum.at.answer = "arrives";
      const before = hum.fills().length;
      // Enter goes to whatever has focus, as a browser sends it.
      const enter = async () => {
        if (page.at().startsWith("button ")) page.press();
        else page.submit();
        await settle();
      };
      for (let i = 0; i < 3; i++) await enter();
      assert.equal(page.control("main").props.children, "Fill shortage");
      assert.equal(page.at(), "strong");
      assert.equal(hum.fills().length, before);
      page.focus("main");
      await enter();
      assert.equal(hum.fills().length, before + 1);
      assert.equal(hum.at.receipts.size, 1);
    });

  it("never confirms from the review button, even drawn a moment late", async () => {
    const { hum, page, settle } = await fill();
    const [drawn, form] = [page.control("main"), page.form()];
    page.pressOn(drawn, form, KEY);
    await settle();
    assert.equal(page.control("main").props.children, "Fill shortage");
    page.pressOn(drawn, form, KEY);
    await settle();
    assert.equal(hum.fills().length, 0);
    assert.equal(hum.previews().length, 1);
  });

  it("leaves focus where the person moved it while the review loaded", async () => {
    const { hum, page, settle } = await fill();
    page.press();
    page.focus("cancel");
    await settle();
    assert.equal(page.control("main").props.children, "Fill shortage");
    assert.equal(page.at(), "button cancel");
    page.submit();
    await settle();
    assert.equal(hum.fills().length, 0);
  });

  it("goes to the heading when the other job stays ready", async () => {
    const { hum, instead, page, step } = await fill();
    instead.preview = async () => {
      // The real answer, but the job that gives keeps its readiness.
      const real = await hum.fetch(
        `https://hum.invalid/api/work-orders/${id(1)}/part-shortage-fills/preview`,
        { method: "POST", body: JSON.stringify({ fill_id: "x" }) },
      );
      const body = (await real.json()) as {
        work_orders: { readiness: unknown }[];
        before: { work_orders: { readiness: unknown }[] };
      };
      const [giver, was] = [body.work_orders[0], body.before.work_orders[0]];
      assert.ok(giver && was);
      giver.readiness = was.readiness;
      return Response.json(body);
    };
    await step("Fill shortage");
    assert.equal(page.at(), "reserve-title");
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
    return { host, page, answers };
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

  it("Move: a renewed review is read, and confirmed by a press of its own", async () => {
    const { host, page, answers } = other("move");
    page.focus("main");
    page.press();
    await tick();
    assert.equal(page.at(), "strong");
    page.focus("main");
    const { preview } = host.source;
    host.source.preview = async (command) => {
      const next = await preview(command);
      const [from] = next?.work_orders ?? [];
      assert.ok(next && from);
      // What the other job keeps has changed since the first review.
      return {
        ...next,
        work_orders: next.work_orders.map((job) =>
          job === from
            ? {
                ...job,
                reservations: job.reservations.map((l) => ({
                  ...l,
                  requested: 3,
                  shortage: 2,
                })),
              }
            : job,
        ),
      };
    };
    const old = performance.now();
    unpainted = [];
    page.press();
    await tick();
    assert.equal(page.at(), "strong", "the new review is read first");
    page.press({ detail: 1, began: "now" });
    await tick();
    assert.equal(answers.length, 0, "it isn't on screen yet");
    paint();
    page.press({ detail: 1, began: old });
    await tick();
    assert.equal(answers.length, 0);
    page.press({ detail: 1, began: "now" });
    await tick();
    assert.equal(answers.length, 1);
  });

  it("Move: reads the review first, then moves once from a button of its own", async () => {
    const { page, answers } = other("move");
    page.focus("main");
    page.pressHard();
    unavailable(page.control("main"));
    await tick();
    assert.equal(page.control("main").props.children, "Move reservation");
    assert.equal(page.control("main").props.type, "button");
    assert.equal(page.at(), "strong");
    page.submit();
    await tick();
    assert.equal(answers.length, 0);
    page.pressHard();
    unavailable(page.control("main"));
    await tick();
    // The sheet closes a moment after the answer: a press then sends nothing.
    const [drawn, form] = [page.control("main"), page.form()];
    answers[0]?.("saved");
    await tick();
    page.pressOn(drawn, form, KEY);
    await tick();
    assert.equal(answers.length, 1);
    assert.equal(page.isOpen(), false);
    assert.deepEqual(page.lost, []);
  });
});
