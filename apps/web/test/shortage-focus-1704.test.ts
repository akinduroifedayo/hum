import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, describe, it } from "node:test";
import type { ReservationSource } from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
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
import { whenShown } from "../src/work-orders/on-screen.ts";
import { cssRules } from "./css-rules.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { InView, laggingScreen } from "./lagging-screen.ts";

// A browser takes focus off a control the moment it is `disabled`, and leaves
// a keyboard user at the top of the page (#1704). So nothing in this sheet may
// be disabled while it holds focus. The one button that goes away is the one
// that asked for a review: focus then goes to the review, and confirming it is
// a separate press on a button of its own.

const { PartsRequired, useLiveReservations } = await import(
  "../src/work-orders/PartsRequired.tsx"
);
/** Ife's 600 ms before a new review can be confirmed (2026-12-30). */
const HOLD = 600;
const clock = heldClock();
after(clock.restore);
/** While it is an array, a review is drawn but not painted yet. */
let unpainted: (FrameRequestCallback | null)[] | null = null;
globalThis.requestAnimationFrame ??= (painted) => {
  if (unpainted) return unpainted.push(painted);
  painted(0);
  return 0;
};
globalThis.IntersectionObserver ??= InView;
globalThis.cancelAnimationFrame ??= (frame) => {
  if (unpainted && frame) unpainted[frame - 1] = null;
};
/** While it is set, this screen says when a review is shown, or doesn't. */
let screen: ReturnType<typeof laggingScreen> | null = null;
afterEach(() => {
  screen?.stop();
  screen = null;
});
/** Every frame that waits, and those they ask for. */
function paint() {
  const frames = unpainted ?? [];
  unpainted = null;
  for (const frame of frames) frame?.(0);
}
/** The next frame only. What it asks for waits for the one after. */
function oneFrame() {
  const frames = unpainted ?? [];
  unpainted = [];
  for (const frame of frames) frame?.(0);
}
afterEach(() => {
  unpainted = null;
});
afterEach(unmountAll);

/** The words on a button. Confirm keeps its own in an element to watch. */
const said = ({ props }: Drawn): string =>
  props.children?.props?.children ?? props.children;

type Control = "main" | "cancel" | "quantity";
/** What a press on a button is, as Chromium counts it. A key press is 0. */
type Press = { detail: number; began?: number | "now" };
const KEY: Press = { detail: 0, began: "now" };

/** The panel and its one open sheet, with focus on one of its controls. */
function sheet(props: () => Props) {
  let dialog: Mounted | undefined;
  // The page's focus, as a browser keeps it: a node that goes takes it along.
  const body = { is: "body", nodeType: 1 };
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
      setAttribute() {},
      style: {},
    };
    screen?.node(node);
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
      dialog?.unmount();
      dialog = undefined;
      return [];
    }
    if (dialog) dialog.update(drawn.props);
    else dialog = mount(drawn.type, drawn.props, nodeOf);
    const parts = elements(dialog.tree());
    const main = find(parts, "main");
    assert.ok(main);
    if (labels.at(-1) !== said(main)) labels.push(said(main));
    if (focus && find(parts, focus)?.props.disabled)
      lost.push(`${focus} at ${said(main)}`);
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
    clock.pass(0);
    if (how.began !== undefined) {
      const timeStamp = how.began === "now" ? performance.now() : how.began;
      if (how.detail) form.props.onPointerDownCapture?.({ timeStamp });
      else form.props.onKeyDown?.({ key: "Enter", timeStamp });
    }
    if (drawn.props.type === "submit")
      form.props.onSubmit({ preventDefault() {} });
    else drawn.props.onClick(how);
    form.props.onClick?.(how);
    form.props.onKeyUp?.({});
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
    /** Clears the choice, and draws nothing. */
    clear: () =>
      draw()
        .find((e) => nameOf(e) === "Select")
        ?.props.onChange({ target: { value: "" } }),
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
    sheetProps: () =>
      panel().find((e) => nameOf(e) === "ReservationDialog")?.props,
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
  const instead: {
    fill?: Answer;
    preview?: Answer;
    read?: Answer;
    check?: Answer;
  } = {};
  let sent = 0;
  /** A save this press sent. Refused, it is asked after in the same go (#1766). */
  let saving = false;
  const reach: typeof fetch = async (url, init) => {
    const path = new URL(String(url), "https://hum.invalid").pathname;
    if (init?.body && !(saving && path.endsWith("/resolve"))) sent++;
    if (path.endsWith("/part-shortage-fills")) saving ||= !!init?.body;
    const kind = !init?.body
      ? "read"
      : path.endsWith("/preview")
        ? "preview"
        : path.endsWith("/resolve")
          ? "check"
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
    saving = false;
    clock.pass(HOLD);
    page.pressHard();
    if (requests) unavailable(page.control("main"));
    assert.equal(sent - before, requests, `${label}: requests while busy`);
    await settle();
    assert.equal(sent - before, requests, `${label}: requests`);
    if (page.isOpen()) assert.equal(said(page.control("main")), label);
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
    unavailable(page.control("main"));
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
    assert.equal(said(page.control("main")), "Refresh");
    instead.read = undefined;
    page.press();
    await settle();
    assert.equal(said(page.control("main")), "Review change");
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
        clock.pass(HOLD);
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
    clock.pass(HOLD);
    page.press({ detail: 1, began: early });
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
      clock.pass(HOLD);
      if (reach === "refresh") {
        instead.fill = refused;
        instead.read = down;
      } else hum.at.answer = "never sent";
      page.press();
      await settle();
      assert.equal(
        said(page.control("main")),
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
      assert.equal(said(page.control("main")), "Fill shortage");
      assert.equal(page.at(), "strong");
      assert.equal(hum.fills().length, before);
      page.focus("main");
      clock.pass(HOLD);
      await enter();
      assert.equal(hum.fills().length, before + 1);
      assert.equal(hum.at.receipts.size, 1);
    });

  it("never confirms from the review button, even drawn a moment late", async () => {
    const { hum, page, settle } = await fill();
    const [drawn, form] = [page.control("main"), page.form()];
    page.pressOn(drawn, form, KEY);
    await settle();
    assert.equal(said(page.control("main")), "Fill shortage");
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
    assert.equal(said(page.control("main")), "Fill shortage");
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
    assert.equal(said(page.control("main")), "Check outcome");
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
    clock.pass(HOLD);
    page.choose(id(3));
    page.focus("main");
    const old = performance.now();
    unpainted = [];
    page.press();
    await tick();
    assert.equal(page.at(), "strong", "the new review is read first");
    page.press({ detail: 1, began: "now" });
    await tick();
    assert.equal(answers.length, 0, "it isn't on screen yet");
    paint();
    clock.pass(HOLD);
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
    assert.equal(said(page.control("main")), "Move reservation");
    assert.equal(page.control("main").props.type, "button");
    assert.equal(page.at(), "strong");
    page.submit();
    await tick();
    assert.equal(answers.length, 0);
    clock.pass(HOLD);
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

// Ife approved it on 2026-12-30: confirm stays off for 600 ms after each new
// review shows. Nothing in a press tells a tap meant for the button that was
// there from one meant for this, so time decides, and these tests hold it.
describe("the 600 ms before a review can be confirmed (#1704)", () => {
  it("requests real repaints while waiting for fallback frames and restores the label", async () => {
    await fill();
    unpainted = [];
    const label = { style: { caretColor: "blue" } } as HTMLElement;
    let starts = 0;
    const cancel = whenShown(label, () => starts++);
    oneFrame();
    assert.notEqual(label.style.caretColor, "blue");
    cancel();
    oneFrame();
    assert.equal(label.style.caretColor, "blue");
    assert.equal(starts, 0);
    whenShown(label, () => starts++);
    for (let i = 0; i < 4; i++) oneFrame();
    assert.equal(starts, 1);
    assert.equal(label.style.caretColor, "blue");
  });

  for (const reports of [false, true])
    it(`ignores queued intersections after disconnect on a reused label (reports: ${reports})`, async () => {
      await fill();
      const display = laggingScreen(100, reports);
      screen = display;
      const label = display.node({}) as unknown as HTMLElement;
      const seen: string[] = [];
      const cancel = whenShown(label, () => seen.push("old"));
      const late = display.queued();
      const paintOld = display.queuedPaint();
      cancel();
      const stop = whenShown(label, () => seen.push("new"));
      const active = display.queued();
      const paintAgain = display.queuedPaint();
      const before = display.names.slice();
      late(false);
      late(true);
      paintOld();
      cancel();
      assert.deepEqual(display.names, before);
      clock.pass(200);
      assert.deepEqual(seen, ["new"]);
      active(false);
      active(true);
      paintAgain();
      clock.pass(5000);
      assert.deepEqual(display.names, before);
      assert.deepEqual(seen, ["new"]);
      assert.equal(display.watching(), 0);
      stop();
    });

  it("comes on in one step, with no fill that fades behind its words (#1766)", () => {
    const css = readFileSync(
      new URL("../src/work-orders.css", import.meta.url),
      "utf8",
    );
    const own = cssRules(css).filter(({ selectors }) =>
      selectors.includes(".wo-kit-dialog .at-dialog-foot .hum-btn"),
    );
    assert.deepEqual(
      own.map(({ declarations }) => declarations),
      [[["transition-property", "transform, box-shadow"]]],
    );
  });
  const tick = () => new Promise((done) => setImmediate(done));
  const TAP = (): Press => ({ detail: 1, began: "now" });
  const reviewed = {
    fill: async () => {
      const { hum, page, settle, instead } = await fill();
      const review = async () => {
        page.press();
        await settle();
      };
      await review();
      return {
        page,
        settle,
        review,
        again: () => page.choose(HELD),
        reopen: () => {
          page
            .panel()
            .find((e) => nameOf(e) === "PartsTable")
            ?.props.onFill(id(6));
          page.choose(HELD);
        },
        refuse: (on: boolean) => {
          instead.fill = on ? refused : undefined;
          instead.read = on ? down : undefined;
        },
        lose: (on: boolean) => {
          instead.fill = on ? down : undefined;
        },
        delay: (gate: Promise<void> | null) => {
          instead.preview = undefined;
          if (!gate) return;
          instead.preview = async () => {
            await gate;
            instead.preview = undefined;
            return hum.fetch(
              `https://hum.invalid/api/work-orders/${id(1)}/part-shortage-fills/preview`,
              { method: "POST", body: JSON.stringify({ fill_id: "x" }) },
            );
          };
        },
        saves: () => hum.fills().length,
      };
    },
    move: async () => {
      const host = reservationFixture();
      let saves = 0;
      let refusing = false;
      let losing = false;
      let gate: Promise<void> | null = null;
      const { preview } = host.source;
      host.source.preview = async (command) => {
        await gate;
        const at = await preview(command);
        return at && { ...at, review_token: "a".repeat(64) };
      };
      host.source.commit = async () => {
        if (refusing) return "stale";
        if (losing) return "unknown";
        saves++;
        return "saved";
      };
      // Not saved, so the figures it was reviewed on are out of date.
      host.source.outcome = async () => "stale";
      let up = true;
      host.source.refresh = () => {};
      host.source.refreshReview = async () => {
        if (!up) throw Error("down");
        host.source = { ...host.source, revision: `${Math.random()}` };
      };
      const page = sheet(() => ({ ...host }));
      const settle = async () => {
        for (let i = 0; i < 6; i++) {
          page.draw();
          await tick();
        }
        page.draw();
      };
      const reopen = () => {
        page
          .panel()
          .find((e) => nameOf(e) === "PartsTable")
          ?.props.onMove(id(4));
        page.choose(id(3));
      };
      reopen();
      page.focus("main");
      const review = async () => {
        page.press();
        await settle();
      };
      await review();
      return {
        page,
        settle,
        review,
        again: () => page.choose(id(3)),
        reopen,
        refuse: (on: boolean) => {
          refusing = on;
          up = !on;
        },
        lose: (on: boolean) => {
          losing = on;
        },
        delay: (as: Promise<void> | null) => {
          gate = as;
        },
        saves: () => saves,
      };
    },
  };
  type Sheet = Awaited<ReturnType<(typeof reviewed)["fill" | "move"]>>;
  for (const [kind, label] of [
    ["fill", "Fill shortage"],
    ["move", "Move reservation"],
  ] as const)
    describe(label, () => {
      const main = (of: { page: ReturnType<typeof sheet> }) =>
        of.page.control("main");

      for (const [ms, saves] of [
        [0, false],
        [599, false],
        [600, true],
        [601, true],
      ] as const)
        it(`${ms} ms after it shows, a press ${saves ? "saves once" : "does nothing, then or later"}`, async () => {
          for (const how of [TAP(), { detail: 1 }, KEY] as Press[]) {
            const on = await reviewed[kind]();
            assert.equal(said(main(on)), label);
            clock.pass(ms);
            (saves ? available : unavailable)(main(on));
            on.page.press(how);
            await on.settle();
            assert.equal(on.saves(), saves ? 1 : 0);
            if (!saves) {
              clock.pass(2000);
              await on.settle();
              assert.equal(on.saves(), 0, "a dropped press is never replayed");
              available(main(on));
              on.page.press(how);
              await on.settle();
              assert.equal(on.saves(), 1);
            }
            assert.equal(on.page.isOpen(), false);
          }
        });

      it("checks native pointer and key onset when React handles the press late", async () => {
        for (const detail of [0, 1]) {
          const on = await reviewed[kind]();
          clock.pass(460);
          const nativeEvent = { timeStamp: performance.now() };
          clock.pass(300);
          const event = {
            key: "Enter",
            nativeEvent,
            timeStamp: performance.now(),
          };
          const form = on.page.form().props;
          if (detail) form.onPointerDownCapture(event);
          else form.onKeyDown(event);
          on.page.press({ detail });
          await on.settle();
          assert.equal(on.saves(), 0);
          on.page.press({ detail, began: "now" });
          await on.settle();
          assert.equal(on.saves(), 1);
        }
      });

      it("drops a press that starts at 599 ms and ends at 601", async () => {
        for (const detail of [1, 0]) {
          const on = await reviewed[kind]();
          clock.pass(599);
          const began = performance.now();
          clock.pass(2);
          available(main(on));
          on.page.press({ detail, began });
          await on.settle();
          assert.equal(on.saves(), 0);
          on.page.press({ detail, began: "now" });
          await on.settle();
          assert.equal(on.saves(), 1);
        }
      });

      it("needs a fresh Enter after one held across it", async () => {
        const on = await reviewed[kind]();
        clock.pass(590);
        on.page.focus("main");
        on.page.press();
        let clicks = 0;
        for (let i = 0; i < 20; i++) {
          clock.pass(30);
          let stopped = false;
          on.page.form().props.onKeyDown({
            key: "Enter",
            repeat: true,
            timeStamp: performance.now(),
            preventDefault: () => {
              stopped = true;
            },
          });
          if (!stopped) clicks++;
        }
        await on.settle();
        assert.deepEqual([clicks, on.saves()], [0, 0]);
        on.page.press();
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      it("takes a screen reader's click after a key that made no click", async () => {
        const on = await reviewed[kind]();
        clock.pass(100);
        const form = on.page.form().props;
        form.onKeyDown({ key: "Enter", timeStamp: performance.now() });
        form.onKeyUp?.({ key: "Enter" });
        form.onPointerDownCapture({ timeStamp: performance.now() });
        form.onPointerCancel?.({});
        clock.pass(HOLD);
        on.page.press({ detail: 1 });
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      it("starts again for the same review asked for at 599 ms", async () => {
        const on = await reviewed[kind]();
        clock.pass(599);
        on.again();
        await on.review();
        assert.equal(said(main(on)), label);
        for (const ms of [0, 1, 1, 597]) {
          clock.pass(ms);
          unavailable(main(on));
          on.page.press(TAP());
        }
        await on.settle();
        assert.equal(on.saves(), 0);
        clock.pass(1);
        available(main(on));
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      it("starts again after a 409 and Refresh", async () => {
        const on = await reviewed[kind]();
        clock.pass(HOLD);
        on.refuse(true);
        on.page.press();
        await on.settle();
        assert.equal(said(main(on)), "Refresh");
        available(main(on));
        on.refuse(false);
        const before = on.saves();
        await on.review();
        available(main(on));
        await on.review();
        assert.equal(said(main(on)), label);
        clock.pass(599);
        unavailable(main(on));
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), before);
        clock.pass(1);
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), before + 1);
      });

      it("starts again after a lost save and Check outcome", async () => {
        const on = await reviewed[kind]();
        clock.pass(HOLD);
        on.lose(true);
        on.page.press();
        await on.settle();
        assert.equal(said(main(on)), "Check outcome");
        on.lose(false);
        const before = on.saves();
        // Three quick presses, none counted with the last: 4 px apart.
        for (let i = 0; i < 3; i++) {
          on.page.press(TAP());
          await on.settle();
          clock.pass(150);
        }
        on.page.draw();
        assert.equal(said(main(on)), label);
        assert.equal(on.saves(), before);
        clock.pass(HOLD);
        available(main(on));
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), before + 1);
      });

      it("drops four rapid presses, whose count starts again at the fourth", async () => {
        const on = await reviewed[kind]();
        on.again();
        for (const detail of [1, 2, 3, 1]) {
          on.page.press({ detail, began: "now" });
          await on.settle();
          clock.pass(110);
        }
        assert.equal(said(main(on)), label);
        assert.equal(on.saves(), 0);
        clock.pass(HOLD);
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      for (const ms of [600, 2000])
        it(`counts from when it shows, not from the press ${ms} ms before`, async () => {
          const on = await reviewed[kind]();
          on.again();
          let answer = () => {};
          on.delay(
            new Promise((done) => {
              answer = done;
            }),
          );
          unpainted = [];
          await on.review();
          clock.pass(ms);
          on.delay(null);
          answer();
          await on.settle();
          assert.equal(said(main(on)), label);
          clock.pass(1000);
          unavailable(main(on));
          paint();
          clock.pass(599);
          unavailable(main(on));
          on.page.press(TAP());
          await on.settle();
          assert.equal(on.saves(), 0);
          clock.pass(1);
          on.page.press(TAP());
          await on.settle();
          assert.equal(on.saves(), 1);
        });

      it("starts at the fourth frame, not the second, which can come before the first is seen (#1766)", async () => {
        const on = await reviewed[kind]();
        clock.pass(599);
        on.again();
        unpainted = [];
        await on.review();
        // Slow to the first, then three in a burst.
        clock.pass(500);
        for (const _ of [1, 2, 3]) oneFrame();
        clock.pass(1000);
        unavailable(main(on));
        oneFrame();
        assert.equal(unpainted.length, 0);
        clock.pass(599);
        unavailable(main(on));
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), 0);
        clock.pass(1);
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      describe("on a screen that runs behind the page (#1766)", () => {
        const up = () => screen as NonNullable<typeof screen>;
        /** A new review is up, on this screen. */
        const lagging = async (
          behind: number,
          reports = true,
          dated = true,
        ) => {
          const on = await reviewed[kind]();
          on.again();
          screen = laggingScreen(behind, reports, dated);
          await on.review();
          return on;
        };
        /** To `ms` after this review was really shown. */
        const until = (ms: number) => {
          for (let i = 0; i < 4000 && Number.isNaN(up().shownAt()); i++)
            clock.pass(1);
          assert.ok(!Number.isNaN(up().shownAt()), "it was shown");
          clock.pass(up().shownAt() + ms - performance.now());
        };
        /** Off to 599 ms after it was shown, then one save from two presses. */
        const holds = async (on: Sheet) => {
          until(0);
          for (const ms of [1, 299, 599]) {
            until(ms);
            unavailable(main(on));
            on.page.press(TAP());
            await on.settle();
          }
          assert.equal(on.saves(), 0);
          clock.pass(1);
          available(main(on));
          on.page.press(TAP());
          on.page.press(TAP());
          await on.settle();
          assert.equal(on.saves(), 1);
        };

        for (const behind of [0, 50, 100, 500, 1500])
          it(`${behind} ms: refuses a press 599 ms after it was shown, takes one at 600`, async () => {
            await holds(await lagging(behind));
          });

        // Premise under test: “Two seconds without a timing entry proves the previous drawing failed.”
        for (const onlyFirst of [true, false])
          it(`accepts a late presentation at 2050 ms when ${onlyFirst ? "only the first" : "every"} drawing reports`, async () => {
            const on = await lagging(16);
            const start = performance.now();
            up().queued()(true);
            up().delayReports(2018, onlyFirst);
            clock.pass(32);
            assert.equal(up().shownAt() - start, 32);
            clock.pass(2017);
            unavailable(main(on));
            // Sample just after delivery, then after any retries and at 60 s.
            for (const ms of [2051, 4051, 6051, 60000]) {
              clock.pass(start + ms - performance.now());
              if (!main(on).props["aria-disabled"]) break;
            }
            assert.equal(performance.now() - start, 2051);
            available(main(on));
            on.page.press(TAP());
            await on.settle();
            assert.equal(on.saves(), 1);
          });

        it("keeps a pending report through an animation ending on the visible review", async () => {
          const on = await lagging(16);
          up().delayReports(2018, true);
          clock.pass(100);
          const ended = new Event("animationend");
          Object.defineProperty(ended, "target", {
            value: { contains: () => true },
          });
          document.dispatchEvent(ended);
          clock.pass(1951);
          available(main(on));
        });

        for (const change of ["tab", "review"] as const)
          it(`rejects the original late entry after changing ${change} during a retry`, async () => {
            const on = await lagging(16);
            up().delayReports(2018, true);
            clock.pass(2020);
            if (change === "tab") {
              for (const hidden of [true, false]) {
                Object.assign(document, { hidden });
                document.dispatchEvent(new Event("visibilitychange"));
              }
            } else {
              on.again();
              await on.review();
            }
            clock.pass(1000);
            unavailable(main(on));
            on.page.press(TAP());
            await on.settle();
            assert.equal(on.saves(), 0);
          });

        it("keeps the label layout intact while a delivery could still be pending", async () => {
          const on = await lagging(16);
          up().silent = true;
          const layouts = up().layouts();
          clock.pass(6000);
          assert.equal(up().layouts(), layouts);
          unavailable(main(on));
        });

        it("recovers a missing entry only from a fresh drawing", async () => {
          const on = await lagging(100);
          up().silent = true;
          clock.pass(1900);
          assert.ok(Number.isFinite(up().shownAt()));
          unavailable(main(on));
          up().silent = false;
          clock.pass(200);
          assert.equal(new Set(up().names).size, 2);
          await holds(on);
          clock.pass(10000);
          assert.equal(up().names.length, 2);
        });

        it("ignores reports from before visibility was lost and cancels pending retries on close", async () => {
          const on = await lagging(50);
          up().silent = true;
          const late = up().queuedPaint();
          clock.pass(2100);
          up().scroll(false);
          clock.pass(32);
          late();
          clock.pass(600);
          unavailable(main(on));
          up().scroll(true);
          clock.pass(32);
          late();
          clock.pass(600);
          unavailable(main(on));
          on.page.sheetProps()?.close();
          on.page.draw();
          clock.pass(10000);
          assert.equal(up().names.length, 3);
          assert.equal(up().watching(), 0);
        });

        it("bounds redraws on silent Chromium and never confirms by timeout", async () => {
          const on = await lagging(50);
          up().silent = true;
          clock.pass(60000);
          assert.equal(up().names.length, 3);
          unavailable(main(on));
          on.page.press(TAP());
          await on.settle();
          assert.equal(on.saves(), 0);
          on.page.sheetProps()?.close();
          on.page.draw();
          assert.equal(up().watching(), 0);
        });

        it("measures the four-frame estimate against a separate presentation clock", async () => {
          const on = await lagging(116, false);
          up().presentNext();
          clock.pass(680);
          assert.equal(performance.now() - up().shownAt(), 548);
          on.page.press(TAP());
          await on.settle();
          assert.equal(
            on.saves(),
            1,
            "known early acceptance without Element Timing",
          );
        });

        it("counts from the report where it doesn't say when, in an older Chromium", async () => {
          await holds(await lagging(500, true, false));
        });

        it("counts from when it was shown when a busy page hears of it late", async () => {
          const on = await lagging(100);
          clock.pass(50);
          clock.stall(400);
          await holds(on);
        });

        for (const [when, stalled] of [
          ["before it is shown", 200],
          ["as it is shown", 516],
          ["after it is shown", 700],
          ["as Confirm comes on", 1100],
        ] as const)
          it(`stays off its full time when the page stalls ${when}`, async () => {
            const on = await lagging(500);
            clock.pass(stalled);
            clock.stall(400);
            unavailable(main(on));
            const began = performance.now() - 200;
            for (const detail of [1, 0]) on.page.press({ detail, began });
            await on.settle();
            assert.equal(on.saves(), 0);
            until(599);
            if (stalled < 1100) unavailable(main(on));
            clock.pass(400);
            available(main(on));
            on.page.press(TAP());
            await on.settle();
            assert.equal(on.saves(), 1);
          });

        for (const [when, ms] of [
          ["before it was shown", 300],
          ["just after", 520],
          ["300 ms after", 830],
        ] as const)
          it(`gives a review that replaces another ${when} its own full time`, async () => {
            const on = await lagging(500);
            clock.pass(ms);
            on.again();
            await on.review();
            unavailable(main(on));
            await holds(on);
          });

        it("stays off while nothing says it was shown, and starts when something does", async () => {
          const on = await reviewed[kind]();
          on.again();
          screen = laggingScreen(50);
          up().painted = false;
          await on.review();
          clock.pass(20_000);
          unavailable(main(on));
          for (const how of [TAP(), { detail: 1 }, KEY]) on.page.press(how);
          await on.settle();
          assert.equal(on.saves(), 0);
          // Its fade from nothing ends.
          up().painted = true;
          const ended = new Event("animationend");
          Object.defineProperty(ended, "target", {
            value: { contains: () => true },
          });
          document.dispatchEvent(ended);
          await holds(on);
        });

        it("waits for Confirm to be scrolled into view", async () => {
          const on = await reviewed[kind]();
          on.again();
          screen = laggingScreen(100);
          up().scroll(false);
          await on.review();
          clock.pass(5000);
          unavailable(main(on));
          up().scroll(true);
          await holds(on);
        });

        it("waits for it to be scrolled into view where nothing is reported too", async () => {
          const on = await reviewed[kind]();
          on.again();
          screen = laggingScreen(0, false);
          up().scroll(false);
          await on.review();
          clock.pass(5000);
          unavailable(main(on));
          up().scroll(true);
          clock.pass(600);
          unavailable(main(on));
          clock.pass(100);
          available(main(on));
        });

        for (const ms of [300, 700])
          it(`needs it shown again after ${ms} ms and another tab`, async () => {
            const on = await lagging(500);
            const tab = (hidden: boolean) => {
              up().hide(hidden);
              Object.assign(document, { hidden });
              document.dispatchEvent(new Event("visibilitychange"));
            };
            clock.pass(ms);
            tab(true);
            clock.pass(ms === 300 ? 100 : 5000);
            unavailable(main(on));
            // At 300 ms the first showing is still to be reported.
            tab(false);
            await holds(on);
          });

        it("watches nothing once it is on, or closed", async () => {
          const on = await lagging(100);
          until(0);
          assert.equal(up().watching(), 0);
          on.again();
          await on.review();
          assert.equal(up().watching(), 2);
          on.page.sheetProps()?.close();
          on.page.draw();
          assert.equal(up().watching(), 0);
        });

        it("counts frames where nothing is reported, so a slow screen is missed", async () => {
          const on = await lagging(1000, false);
          for (let i = 0; i < 700; i++) {
            clock.pass(1);
            if (!main(on).props["aria-disabled"]) break;
          }
          // Safari and Firefox don't say when it was shown: it wasn't yet.
          available(main(on));
          assert.ok(Number.isNaN(up().shownAt()));
        });
      });

      it("starts nothing when closed before it is on screen (#1766)", async () => {
        const on = await reviewed[kind]();
        on.again();
        unpainted = [];
        await on.review();
        oneFrame();
        on.page.draw();
        on.page.sheetProps()?.close();
        on.page.draw();
        for (const _ of [1, 2, 3, 4]) oneFrame();
        assert.equal(unpainted.length, 0);
        clock.pass(0);
        assert.equal(clock.waiting(), 0);
      });

      it("gives a full 600 ms after the tab comes back (#1766)", async () => {
        const on = await reviewed[kind]();
        const tab = (hidden: boolean) => {
          Object.assign(document, { hidden });
          document.dispatchEvent(new Event("visibilitychange"));
        };
        clock.pass(300);
        tab(true);
        clock.pass(5000);
        unavailable(main(on));
        tab(false);
        clock.pass(599);
        unavailable(main(on));
        clock.pass(1);
        available(main(on));
        tab(true);
        tab(false);
        available(main(on));
        on.page.press(TAP());
        await on.settle();
        assert.equal(on.saves(), 1);
      });

      /** Answers come, and nothing new is drawn. */
      const answered = async () => {
        for (let i = 0; i < 6; i++) await tick();
      };
      for (const [how, press] of [
        ["a click", TAP()],
        ["Enter", KEY],
        ["a form submit", null],
      ] as const)
        it(`saves nothing from ${how} on Review change once the review is here but not drawn`, async () => {
          const on = await reviewed[kind]();
          on.again();
          const [drawn, form] = [main(on), on.page.form()];
          assert.match(said(drawn), /^Review /);
          const again = () =>
            press
              ? on.page.pressOn(drawn, form, press)
              : form.props.onSubmit({ preventDefault() {} });
          again();
          await answered();
          again();
          await answered();
          clock.pass(HOLD);
          again();
          await answered();
          assert.equal(on.saves(), 0);
          assert.equal(said(main(on)), label);
          clock.pass(HOLD);
          on.page.press(TAP());
          await on.settle();
          assert.equal(on.saves(), 1);
        });

      for (const [what, change, saves] of [
        ["the choice changed", (on: Sheet) => on.page.clear(), 0],
        ["the sheet was left", (on: Sheet) => on.page.sheetProps()?.close(), 0],
        ["it saved", (_: Sheet, press: () => void) => press(), 1],
      ] as const)
        it(`takes no press on a confirm still drawn after ${what}`, async () => {
          const on = await reviewed[kind]();
          clock.pass(HOLD);
          const [drawn, form] = [main(on), on.page.form()];
          const press = () => on.page.pressOn(drawn, form, TAP());
          change(on, press);
          await answered();
          press();
          await answered();
          await on.settle();
          assert.equal(on.saves(), saves);
        });

      it("leaves no timer behind when closed at 300 ms, and starts again", async () => {
        const on = await reviewed[kind]();
        clock.pass(300);
        on.page.draw();
        const closed = on.page.sheetProps();
        closed?.close();
        assert.equal(on.page.isOpen(), false);
        assert.equal(clock.waiting(), 0);
        on.reopen();
        await on.review();
        for (const ms of [300, 299]) {
          clock.pass(ms);
          unavailable(main(on));
        }
        clock.pass(1);
        available(main(on));
      });

      it("keeps focus where it was as it goes off and on", async () => {
        const on = await reviewed[kind]();
        assert.equal(on.page.at(), "strong");
        const warning = on.page.draw().find((e) => e.type === "strong");
        assert.equal(warning?.props["data-reservation-warning"], kind);
        assert.equal(warning?.props.tabIndex, -1);
        on.page.focus("main");
        clock.pass(HOLD);
        on.page.draw();
        assert.equal(on.page.at(), "button button");
        assert.deepEqual(on.page.lost, []);
      });
    });
});
