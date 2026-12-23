import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { act, createElement, useCallback, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { holdDraft } from "../src/unsaved-draft.ts";
import type { DetailState } from "../src/work-orders-model.ts";

/** Just enough of a browser for React to run a component that draws nothing. */
class Node extends EventTarget {
  nodeType = 1;
  nodeName = "DIV";
  tagName = "DIV";
  namespaceURI = "http://www.w3.org/1999/xhtml";
  textContent = "";
  ownerDocument: unknown;
}
const page = Object.assign(new Node(), { nodeType: 9, activeElement: null });
const screen = Object.assign(new EventTarget(), {
  document: page,
  event: undefined,
  HTMLIFrameElement: class {},
});
Object.assign(globalThis, {
  window: screen,
  document: page,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { useArrowFollow } = await import("../src/work-orders/useArrowFollow.ts");

const rows = Array.from({ length: 16 }, (_, at) => `row${at}`);
const known: DetailState = { kind: "loaded" } as DetailState;

/** The list and record as the page wires them, with reads that take `answers` ms. */
async function open(answers: number, cached: readonly string[] = ["row0"]) {
  const seen = { shown: [] as string[], reads: 0, busiest: 0 };
  const at = { row: 0, record: "row0", blank: false, waiting: false };
  let reading = 0;
  let arrows = {} as ReturnType<typeof useArrowFollow>;
  const Page = () => {
    const [selected, setSelected] = useState("row0");
    const [details, setDetails] = useState<Record<string, DetailState>>(
      Object.fromEntries(cached.map((id) => [id, known])),
    );
    const loadDetail = useCallback((id: string) => {
      seen.reads++;
      seen.busiest = Math.max(seen.busiest, ++reading);
      setDetails((was) =>
        was[id] ? was : { ...was, [id]: { kind: "loading" } },
      );
      return new Promise<void>((done) =>
        setTimeout(() => {
          reading--;
          setDetails((was) => ({ ...was, [id]: known }));
          done();
        }, answers),
      );
    }, []);
    arrows = useArrowFollow({
      selected,
      details,
      loadDetail,
      onShow: setSelected,
    });
    const { loadedAhead } = arrows;
    useEffect(() => {
      seen.shown.push(selected);
      if (!loadedAhead(selected)) void loadDetail(selected);
    }, [selected, loadDetail, loadedAhead]);
    at.record = selected;
    at.waiting = arrows.waiting;
    at.blank = (details[selected]?.kind ?? "loading") === "loading";
    return null;
  };
  const root: Root = createRoot(
    Object.assign(new Node(), { ownerDocument: page }) as unknown as Element,
  );
  await act(async () => root.render(createElement(Page)));
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10)
      await act(async () => mock.timers.tick(10));
  };
  await pass(answers);
  seen.reads = 0;
  seen.busiest = 0;
  return {
    seen,
    at,
    pass,
    /** One keydown, as the key repeats while it is held. */
    down: () => act(async () => arrows.arrow(rows[++at.row] ?? "")),
    up: () =>
      act(async () => {
        page.dispatchEvent(
          Object.assign(new Event("keyup"), { key: "ArrowDown" }),
        );
      }),
    close: () => act(async () => root.unmount()),
  };
}

/** Holds Down over `count` rows at the pace a keyboard repeats. */
async function hold(list: Awaited<ReturnType<typeof open>>, count: number) {
  let blank = false;
  for (let row = 0; row < count; row++) {
    await list.down();
    for (let ms = 0; ms < 30; ms += 10) {
      await list.pass(10);
      blank ||= list.at.blank;
    }
  }
  return { blank };
}

describe("the record follows a held arrow (#1345)", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("changes the record while the key is still down, never to a blank one", async () => {
    const list = await open(40);
    const { blank } = await hold(list, 15);
    const during = [...list.seen.shown];
    assert.ok(during.length >= 3, `showed ${during}`);
    assert.equal(blank, false);
    await list.up();
    await list.pass(400);
    assert.equal(list.at.record, "row15");
    assert.equal(list.at.waiting, false);
    await list.close();
  });

  it("asks for the first row at once", async () => {
    const list = await open(40);
    await list.down();
    assert.equal(list.seen.reads, 1);
    await list.pass(50);
    assert.equal(list.at.record, "row1");
    await list.close();
  });

  it("reads one job at a time and takes the newest row next when reads are slow", async () => {
    const list = await open(400);
    const { blank } = await hold(list, 15);
    await list.pass(400);
    assert.equal(list.seen.busiest, 1);
    assert.equal(blank, false);
    assert.deepEqual(list.seen.shown, ["row0", "row1", "row14"]);
    assert.ok(list.seen.reads <= 3, `${list.seen.reads} reads`);
    await list.up();
    await list.pass(600);
    assert.equal(list.at.record, "row15");
    await list.close();
  });

  it("steps at most once in 150 ms when every job is already known", async () => {
    const list = await open(5, rows);
    await hold(list, 15);
    const steps = list.seen.shown.length - 1;
    // 15 rows at 30 ms each is 450 ms.
    assert.ok(steps >= 2 && steps <= 4, `${steps} steps`);
    assert.ok(list.seen.reads <= 4, `${list.seen.reads} reads`);
    await list.up();
    await list.pass(200);
    assert.equal(list.at.record, "row15");
    await list.close();
  });

  it("keeps the record someone is typing in, however far the ring goes", async () => {
    const list = await open(40);
    const letGo = holdDraft("record");
    await hold(list, 10);
    await list.up();
    await list.pass(400);
    assert.deepEqual(list.seen.shown, ["row0"]);
    assert.equal(list.seen.reads, 0);
    letGo();
    await list.close();
  });

  it("goes on following after the ring comes back to the record", async () => {
    const list = await open(40);
    await list.down();
    list.at.row = -1;
    await list.down();
    await list.pass(200);
    assert.equal(list.at.record, "row0");
    await list.down();
    await list.pass(200);
    assert.equal(list.at.record, "row1");
    list.at.row = 4;
    await list.down();
    await list.pass(200);
    assert.equal(list.at.record, "row5");
    await list.close();
  });
});
