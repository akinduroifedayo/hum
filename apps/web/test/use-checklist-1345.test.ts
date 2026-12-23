import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act, useState } from "react";
import type { ChecklistRecord } from "../src/checklist-model.ts";
import { useChecklist } from "../src/work-orders/useChecklist.ts";
import type { WorkOrdersApi } from "../src/work-orders-api.ts";
import { mount } from "./client-root.ts";

const record = (name: string) => ({ name }) as unknown as ChecklistRecord;

/** The hook on a page showing one order, with reads answered by hand. */
async function open() {
  const asked: {
    id: string;
    answer: (name: string | null) => Promise<void>;
  }[] = [];
  const api = {
    checklist: (id: string) =>
      new Promise((done) =>
        asked.push({
          id,
          answer: (name) =>
            act(async () =>
              done(name ? { ok: true, value: record(name) } : { ok: false }),
            ),
        }),
      ),
  } as unknown as WorkOrdersApi;
  let checklist = {} as ReturnType<typeof useChecklist>;
  let show = (_id: string) => {};
  let connect = (_online: boolean) => {};
  const root = await mount(() => {
    const [id, setId] = useState("a");
    const [online, setOnline] = useState(true);
    show = setId;
    connect = setOnline;
    checklist = useChecklist(api, id, online);
    return null;
  });
  const shown = () => {
    const { load } = checklist;
    return load.kind === "loading"
      ? "loading"
      : `${load.kind} ${(load.record as { name?: string } | null)?.name}`;
  };
  return {
    asked,
    shown,
    read: (id: string) => act(async () => void checklist.read(id)),
    write: (name: string) =>
      act(async () => checklist.settle({ ok: true, value: record(name) })),
    show: (id: string) => act(async () => show(id)),
    connect: (online: boolean) => act(async () => connect(online)),
    close: () => act(async () => root.unmount()),
  };
}

describe("the open job's checklist (#1345)", () => {
  it("is there at once for a job read before it opened", async () => {
    const page = await open();
    await page.read("a");
    await page.asked[0]?.answer("a1");
    await page.read("b");
    await page.asked[1]?.answer("b1");
    assert.equal(page.shown(), "loaded a1");
    await page.show("b");
    assert.equal(page.shown(), "loaded b1");
    assert.equal(page.asked.length, 2);
    await page.close();
  });

  it("keeps a saved answer when an older read comes back after it", async () => {
    const page = await open();
    await page.read("a");
    await page.asked[0]?.answer("a1");
    await page.read("a");
    await page.write("a2");
    await page.asked[1]?.answer("a1");
    assert.equal(page.shown(), "loaded a2");
    await page.close();
  });

  it("keeps what it had when a read fails, and asks again back online", async () => {
    const page = await open();
    await page.read("a");
    await page.asked[0]?.answer("a1");
    await page.read("a");
    await page.asked[1]?.answer(null);
    assert.equal(page.shown(), "failed a1");
    await page.connect(false);
    await page.connect(true);
    assert.equal(page.asked.length, 3);
    await page.asked[2]?.answer("a2");
    assert.equal(page.shown(), "loaded a2");
    await page.close();
  });
});
