import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { openStopDraft } from "@hum/session";
import { act, createElement, StrictMode, useState } from "react";
import type { Root } from "react-dom/client";
import { readStopForm, stopInForm } from "../src/stop-form.ts";
import "./drive-component.ts";

// The real useStops in real React, in StrictMode as the app runs it. The test
// answers each read itself, and looks at every render, not only the last.

const { useStops } = await import("../src/work-orders/AssetDowntime.tsx");
// After the screen, whose parts look for a whole browser once there is a window.
const { mount } = await import("./client-root.ts");

const ID = "0193b1a0-0000-7000-8000-000000000001";
const OTHER = "0193b1a0-0000-7000-8000-000000000002";
const stopFrom = (clock: string, version: number) => ({
  id: ID,
  site_id: OTHER,
  asset_id: OTHER,
  work_order_id: null,
  stopped_at: `2026-12-30T${clock}:00.000Z`,
  restarted_at: null,
  planned: "unplanned" as const,
  start_uncertain: false,
  version,
  work_order: null,
  recorded_by: null,
  reached_at: "2026-12-30T08:00:00.000Z",
});
const OLD = stopFrom("08:00", 1);
const NEW = stopFrom("07:00", 2);
const LATER = stopFrom("09:30", 3);

type Row = typeof OLD;
interface Read {
  answer: (row: Row) => Promise<void>;
  fail: () => Promise<void>;
}
interface Seen {
  start: string | null;
  hold: string | null;
  /** The restart typed at 09:00, when it is later than the start shown. */
  end: string | null;
}

let reads: Read[] = [];
let seen: Seen[] = [];
let root: Root | null = null;
const realFetch = globalThis.fetch;

/** A restart form on OLD, with 09:00 typed as its end. */
async function restartForm() {
  let set: (next: { online?: boolean; changed?: string }) => void = () => {};
  let reload = () => {};
  function Form() {
    const [input, setInput] = useState({ online: true, changed: "A" });
    set = (next) => setInput((was) => ({ ...was, ...next }));
    const now = useStops("asset", input.changed, input.online);
    reload = now.reload;
    const { stop, hold } = stopInForm({
      mode: "restart",
      opened: OLD,
      stops: Array.isArray(now.stops) ? now.stops : [],
      read: now.read,
      online: input.online,
      order: "",
      sent: null,
    });
    const draft = {
      ...openStopDraft(OLD, "UTC"),
      restartDay: "2026-12-30",
      restartTime: "09:00",
    };
    const typed = readStopForm("restart", draft, OLD, stop, "UTC");
    seen.push({
      start: stop?.stopped_at.slice(11, 16) ?? null,
      hold,
      end: typed?.restarted_at?.slice(11, 16) ?? null,
    });
    return null;
  }
  root = await mount(() =>
    createElement(StrictMode, null, createElement(Form)),
  );
  return {
    /** Changes the inputs, and gives every render since. */
    async turn(next: { online?: boolean; changed?: string }) {
      seen = [];
      await act(async () => set(next));
      return seen;
    },
    async tryAgain() {
      seen = [];
      await act(async () => reload());
      return seen;
    },
  };
}

const last = () => {
  const now = seen.at(-1);
  assert.ok(now);
  return now;
};
const newest = () => {
  const read = reads.at(-1);
  assert.ok(read);
  return read;
};
const allHeld = (renders: Seen[], hold: string) => {
  assert.ok(renders.length > 0);
  assert.deepEqual([...new Set(renders.map((each) => each.hold))], [hold]);
};

describe("a downtime form's reads of its stop (#1734)", () => {
  beforeEach(() => {
    reads = [];
    seen = [];
    globalThis.fetch = (() =>
      new Promise<Response>((done) => {
        const settle = (response: Response) =>
          act(async () => {
            done(response);
            await new Promise((then) => setImmediate(then));
          });
        reads.push({
          answer: (row) => settle(Response.json({ stops: [row] })),
          fail: () =>
            settle(Response.json({ error: "server_error" }, { status: 500 })),
        });
      })) as typeof fetch;
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = null;
    globalThis.fetch = realFetch;
  });

  /** Read once online, then offline with that read pending, then back. */
  async function reconnected() {
    const form = await restartForm();
    await newest().answer(OLD);
    assert.deepEqual(last(), { start: "08:00", hold: null, end: "09:00" });
    allHeld(await form.turn({ online: false }), "offline");
    const offline = newest();
    const back = await form.turn({ online: true });
    const fresh = newest();
    assert.notEqual(fresh, offline);
    return { form, offline, fresh, back };
  }

  it("holds Save from the first render after a reconnect until the new answer", async () => {
    const { fresh, back } = await reconnected();
    allHeld(back, "reading");
    assert.equal(last().start, "08:00", "the last stop stays on screen");
    await fresh.answer(NEW);
    assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
  });

  for (const how of ["answer", "failure"] as const) {
    const settle = (read: Read) =>
      how === "answer" ? read.answer(OLD) : read.fail();

    it(`ignores the offline read's late ${how} before the fresh one`, async () => {
      const { offline, fresh } = await reconnected();
      await settle(offline);
      assert.deepEqual(last(), {
        start: "08:00",
        hold: "reading",
        end: "09:00",
      });
      await fresh.answer(NEW);
      assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
    });

    it(`ignores the offline read's late ${how} after the fresh one`, async () => {
      const { offline, fresh } = await reconnected();
      await fresh.answer(NEW);
      await settle(offline);
      assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
    });
  }

  it("stays held when the fresh read fails, until a retry answers", async () => {
    const { form, fresh } = await reconnected();
    await fresh.fail();
    assert.equal(last().hold, "failed");
    allHeld(await form.tryAgain(), "reading");
    await newest().answer(NEW);
    assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
  });

  it("waits for the last of several quick reconnects", async () => {
    const { form } = await reconnected();
    for (let i = 0; i < 3; i++) {
      allHeld(await form.turn({ online: false }), "offline");
      allHeld(await form.turn({ online: true }), "reading");
    }
    for (const read of reads.slice(0, -1)) await read.answer(OLD);
    assert.equal(last().hold, "reading");
    await newest().answer(NEW);
    assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
  });

  it("reads again when what changed goes A, B, A", async () => {
    const form = await restartForm();
    await newest().answer(OLD);
    allHeld(await form.turn({ changed: "B" }), "reading");
    const second = newest();
    allHeld(await form.turn({ changed: "A" }), "reading");
    await second.answer(OLD);
    assert.equal(last().hold, "reading");
    await newest().answer(NEW);
    assert.deepEqual(last(), { start: "07:00", hold: null, end: "09:00" });
  });

  it("checks the typed end against a start that moved past it", async () => {
    const { fresh } = await reconnected();
    await fresh.answer(LATER);
    assert.deepEqual(last(), { start: "09:30", hold: null, end: null });
  });
});
