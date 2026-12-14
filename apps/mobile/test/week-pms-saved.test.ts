import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WeekPm } from "@hum/session";
import { storeFileName } from "../src/sync/person-store.ts";
import {
  type WeekPmsFile,
  weekPmsFileName,
  weekPmsShelf,
} from "../src/work-orders/week-pms-saved.ts";

// The week's PM answer kept on the phone (#533, offline decision): per
// person, site and week, read back only for its own scope, gone on sign-out.

const SERVER = "https://hum.example.test";
const W51 = "2026-12-14";
const W52 = "2026-12-21";

const pm = (id: string): WeekPm => ({
  work_order_id: id,
  asset_id: "asset-pump-7",
  due_this_week: true,
  due_on: "2026-12-16",
  due_reading: null,
  forecast: null,
  governing: "time",
  day: "2026-12-16",
  window: {
    kind: "days",
    from: "2026-12-14",
    through: "2026-12-18",
    forecast: false,
    opened: false,
  },
  no_forecast: null,
  group_key: null,
});

function phone() {
  const files = new Map<string, Map<string, string>>();
  const open = (name: string): WeekPmsFile => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      get: (key) => data.get(key) ?? null,
      set: (key, value) => void data.set(key, value),
      clear: () => data.clear(),
    };
  };
  return { files, shelf: weekPmsShelf(open) };
}

const me = { server: SERVER, personId: "p-ana", siteId: "site-north" };

describe("saved week answers (#533)", () => {
  it("reads back each week's answer with when it loaded", () => {
    const { shelf } = phone();
    const cache = shelf.cache(me);
    cache.save(W51, [pm("wo-1")], 1000);
    cache.save(W52, [pm("wo-2")], 2000);
    assert.deepEqual(cache.read(W51), { pms: [pm("wo-1")], savedAt: 1000 });
    assert.deepEqual(cache.read(W52), { pms: [pm("wo-2")], savedAt: 2000 });
    assert.equal(cache.read("2026-12-28"), null);
  });

  it("replaces a week's answer with the next one", () => {
    const { shelf } = phone();
    shelf.cache(me).save(W51, [pm("wo-1")], 1000);
    shelf.cache(me).save(W51, [pm("wo-2")], 3000);
    assert.deepEqual(shelf.cache(me).read(W51), {
      pms: [pm("wo-2")],
      savedAt: 3000,
    });
  });

  it("never shows another person's or site's answer", () => {
    const { shelf, files } = phone();
    shelf.cache(me).save(W51, [pm("wo-1")], 1000);
    assert.equal(shelf.cache({ ...me, siteId: "site-south" }).read(W51), null);
    assert.equal(shelf.cache({ ...me, personId: "p-ben" }).read(W51), null);
    // An entry copied into another person's file still won't read there.
    const mine = files.get(weekPmsFileName(SERVER, "p-ana"));
    const entry = mine?.get(`week-pms:site-north:${W51}`) as string;
    const ben = { ...me, personId: "p-ben" };
    const bens = new Map([[`week-pms:site-north:${W51}`, entry]]);
    files.set(weekPmsFileName(SERVER, "p-ben"), bens);
    assert.equal(shelf.cache(ben).read(W51), null);
    // Nor one moved to another week's key.
    mine?.set(`week-pms:site-north:${W52}`, entry);
    assert.equal(shelf.cache(me).read(W52), null);
  });

  it("reads a corrupt or malformed entry as none", () => {
    const { shelf, files } = phone();
    shelf.cache(me).save(W51, [pm("wo-1")], 1000);
    const file = files.get(weekPmsFileName(SERVER, "p-ana"));
    file?.set(`week-pms:site-north:${W51}`, "{not json");
    assert.equal(shelf.cache(me).read(W51), null);
    file?.set(
      `week-pms:site-north:${W51}`,
      JSON.stringify({
        ...me,
        weekStart: W51,
        savedAt: 1000,
        value: { pms: [{ work_order_id: "wo-1" }] },
      }),
    );
    assert.equal(shelf.cache(me).read(W51), null);
    file?.set(
      `week-pms:site-north:${W51}`,
      JSON.stringify({ ...me, weekStart: W51, value: { pms: [] } }),
    );
    assert.equal(shelf.cache(me).read(W51), null);
  });

  it("clears one person's answers on sign-out, and saves nothing after", () => {
    const { shelf } = phone();
    const cache = shelf.cache(me);
    const ben = shelf.cache({ ...me, personId: "p-ben" });
    cache.save(W51, [pm("wo-1")], 1000);
    ben.save(W51, [pm("wo-2")], 1000);
    shelf.clear(SERVER, "p-ana");
    assert.equal(cache.read(W51), null);
    // A late answer for the signed-out person never comes back.
    cache.save(W51, [pm("wo-1")], 2000);
    assert.equal(shelf.cache(me).read(W51), null);
    assert.deepEqual(ben.read(W51)?.pms, [pm("wo-2")]);
    // Signing in again saves as usual.
    shelf.cache(me).save(W51, [pm("wo-3")], 3000);
    assert.deepEqual(shelf.cache(me).read(W51)?.pms, [pm("wo-3")]);
  });

  it("keeps the answers in their own file, never the sync store's", () => {
    const name = weekPmsFileName(SERVER, "p-ana");
    assert.notEqual(name, storeFileName(SERVER, "p-ana"));
    assert.notEqual(name, weekPmsFileName(SERVER, "p-ben"));
    assert.match(name, /^hum-weekpms-[0-9a-f]{8}-p-ana\.db$/);
  });

  it("keeps working when the file won't open", () => {
    const shelf = weekPmsShelf(() => null);
    shelf.cache(me).save(W51, [pm("wo-1")], 1000);
    assert.equal(shelf.cache(me).read(W51), null);
    shelf.clear(SERVER, "p-ana");
  });
});
