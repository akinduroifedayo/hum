import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { act, useCallback, useEffect, useState } from "react";
import { holdDraft } from "../src/unsaved-draft.ts";
import { useArrowFollow } from "../src/work-orders/useArrowFollow.ts";
import { useChecklist } from "../src/work-orders/useChecklist.ts";
import type { WorkOrdersApi } from "../src/work-orders-api.ts";
import { mount, page } from "./client-root.ts";

const rows = Array.from({ length: 16 }, (_, at) => `row${at}`);
const after = <T>(ms: number, answer: T) =>
  new Promise<T>((done) => setTimeout(() => done(answer), ms));

/**
 * The list and record as the page wires them, with record reads that take
 * `answers` ms and checklist reads that take `checklists` ms.
 */
async function open(
  answers: number,
  { cached = ["row0"], checklists = answers, reachable = true } = {},
) {
  const seen = { shown: [] as string[], reads: 0, busiest: 0, checklists: 0 };
  const at = {
    row: 0,
    record: "row0",
    blank: false,
    checklist: "",
    waiting: false,
    held: false,
  };
  let reading = 0;
  let arrows = {} as ReturnType<typeof useArrowFollow>;
  const api = {
    checklist: (id: string) => {
      seen.checklists++;
      return after(
        checklists,
        reachable ? { ok: true, value: { id } } : { ok: false },
      );
    },
  } as unknown as WorkOrdersApi;
  const Page = () => {
    const [selected, setSelected] = useState("row0");
    const [details, setDetails] = useState(new Set(cached));
    const checklist = useChecklist(api, selected, true);
    const { read: readChecklist } = checklist;
    const read = useCallback(
      async (id: string) => {
        seen.reads++;
        seen.busiest = Math.max(seen.busiest, ++reading);
        const detail = after(answers, null).then(() =>
          setDetails((was) => new Set(was).add(id)),
        );
        await Promise.all([detail, readChecklist(id)]);
        reading--;
      },
      [readChecklist],
    );
    arrows = useArrowFollow({
      selected,
      has: (id) => details.has(id) && checklist.has(id),
      read,
      onShow: setSelected,
    });
    const { loadedAhead } = arrows;
    useEffect(() => {
      seen.shown.push(selected);
      if (!loadedAhead(selected)) void read(selected);
    }, [selected, read, loadedAhead]);
    at.record = selected;
    at.waiting = arrows.waiting;
    at.held = arrows.held;
    at.checklist = checklist.load.kind;
    at.blank = !details.has(selected) || checklist.load.kind === "loading";
    return null;
  };
  const root = await mount(Page);
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10)
      await act(async () => mock.timers.tick(10));
  };
  await pass(Math.max(answers, checklists));
  seen.reads = 0;
  seen.busiest = 0;
  seen.checklists = 0;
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
    click: (id: string) => act(async () => arrows.open(id)),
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
    const list = await open(5, { cached: rows });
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

  it("brings each record up with its checklist, asked for once", async () => {
    const list = await open(20, { checklists: 90 });
    const { blank } = await hold(list, 15);
    assert.equal(list.at.held, true);
    assert.ok(list.seen.shown.length >= 3, `showed ${list.seen.shown}`);
    assert.equal(blank, false);
    await list.up();
    await list.pass(400);
    assert.equal(list.at.held, false);
    assert.equal(list.at.record, "row15");
    assert.equal(list.at.checklist, "loaded");
    assert.equal(list.seen.checklists, list.seen.shown.length - 1);
    await list.close();
  });

  it("goes on when a checklist can't be read", async () => {
    const list = await open(20, { reachable: false });
    await hold(list, 15);
    assert.ok(list.seen.shown.length >= 3, `showed ${list.seen.shown}`);
    assert.equal(list.at.checklist, "failed");
    await list.up();
    await list.close();
  });

  it("shows the record 150 ms after a click even while its checklist is on the way", async () => {
    const list = await open(20, { checklists: 900 });
    await list.click("row7");
    await list.pass(140);
    assert.equal(list.at.record, "row0");
    await list.pass(20);
    assert.equal(list.at.record, "row7");
    assert.equal(list.at.checklist, "loading");
    await list.pass(900);
    assert.equal(list.at.checklist, "loaded");
    assert.equal(list.seen.checklists, 1);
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
