import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { AuditAnswer, AuditApi } from "../src/audit/api.ts";
import {
  AuditMemory,
  type AuditScope,
  auditMemory,
} from "../src/audit/memory.ts";
import { filterKey, type Trail } from "../src/audit/model.ts";
import { type Pages, useAuditPages } from "../src/audit/pages.ts";
import type { AuditFilter, AuditPage } from "../src/audit/types.ts";
import { running } from "./activity-unavailable-rig.ts";

// What Hum said about a record is kept in the order it was asked, apart from
// the entries the phone holds (#1701): leaving the page, switching site or
// role and making room for other entries don't end a refusal, and nothing
// asked for before it is used again. Invented data.

const A: AuditScope = {
  server: "https://hum.example.test",
  personId: "p-1",
  siteId: "s1",
  access: "-|Manager",
};
const B = { ...A, siteId: "s2" };
const TECH = { ...A, access: "-|Technician" };
const W1: AuditFilter = { table: "work_order", record: "w1" };
const W2: AuditFilter = { table: "work_order", record: "w2" };
const STATUS: AuditFilter = { ...W1, activity: "Status" };
const trail = (filter: AuditFilter) =>
  ({ key: filterKey(filter), entries: [] }) as unknown as Trail;

type Said = AuditAnswer<AuditPage>;
const page = (ids: string[], nextCursor: string | null = null) =>
  ({
    kind: "ok",
    value: {
      entries: ids.map((id) => ({ id })),
      total: ids.length,
      nextCursor,
      timeZone: "UTC",
      people: [],
      activityCounts: {},
    } as unknown as AuditPage,
  }) as Said;
const GONE: Said = { kind: "refused", error: { error: "not_found" } };
const DOWN: Said = { kind: "unreachable" };

type Given = { scope: AuditScope; filter: AuditFilter; online: boolean };
function open(first: Partial<Given> = {}, says: Said = page(["e1"])) {
  let pages!: Pages;
  let given: Given = { scope: A, filter: W1, online: true, ...first };
  let reply: (() => Promise<Said>) | null = null;
  let synced = 0;
  const api = {
    page: () => (reply ? reply() : Promise.resolve(says)),
  } as unknown as AuditApi;
  const turn = running(({ scope, filter, online }: Given) => {
    pages = useAuditPages(
      {
        api,
        scope,
        online,
        onLost() {},
        record: { unsent: () => false, onGone: () => void synced++ },
      },
      filter,
    );
  });
  return {
    say: (next: Said) => {
      reply = null;
      says = next;
    },
    /** Answers wait until the test gives them. */
    hold: () => {
      const waiting: ((said: Said) => void)[] = [];
      reply = () => new Promise((resolve) => waiting.push(resolve));
      return waiting;
    },
    async turn(next: Partial<Given> = {}) {
      given = { ...given, ...next };
      await turn(given);
    },
    async retry() {
      pages.retry();
      await turn(given);
    },
    now: () => pages,
    synced: () => synced,
    sees: () => ({
      entries: pages.trail?.entries.map((e) => e.id) ?? null,
      gone: pages.gone,
    }),
    close: () => turn.close(),
  };
}
const LOADED = { entries: ["e1"], gone: false };
const CLEARED = { entries: null, gone: true };
beforeEach(() => auditMemory.clear());

describe("what the phone remembers of a refusal", () => {
  it("survives another site and back, and never crosses to it", () => {
    const m = new AuditMemory();
    m.write(B, trail(W1), m.ask());
    assert.equal(m.refuse(A, W1, m.ask()), true);
    assert.equal(m.size, 1, "the other site's entries stay");
    assert.deepEqual(
      [A, B, A, TECH].map((scope) => m.isGone(scope, W1)),
      [true, false, true, true],
    );
    for (const other of [
      { ...A, server: "https://other.example.test" },
      { ...A, personId: "p-2" },
      B,
    ]) {
      assert.equal(m.isGone(other, W1), false);
      assert.equal(m.confirm(other, W1, m.ask()), true);
    }
    assert.equal(m.isGone(A, W1), true, "nor does its answer come back here");
  });

  it("survives making room for other entries", () => {
    const m = new AuditMemory();
    m.refuse(A, W1, m.ask());
    for (let i = 0; i < 60; i++)
      m.write(A, trail({ table: "asset", record: `a${i}` }), m.ask());
    assert.equal(m.isGone(A, W1), true);
  });

  it("goes by the order of asks, both ways", () => {
    const m = new AuditMemory();
    const [old, older] = [m.ask(), m.ask()];
    assert.equal(m.refuse(A, W1, m.ask()), true);
    assert.equal(m.confirm(A, W1, old), false);
    assert.equal(m.confirm(A, W1, m.ask()), true);
    assert.equal(m.isGone(A, W1), false);
    assert.equal(m.refuse(A, W1, older), false);
    assert.equal(m.confirm(A, W1, older), false);
    assert.equal(m.isRefused(A, W1, older), true, "for good");
    assert.equal(m.isGone(A, W1), false);
  });

  it("lets nothing from before signing out write, hold or lift anything", () => {
    const m = new AuditMemory();
    const before = [m.ask(), m.ask(), m.ask()] as const;
    m.refuse(A, W1, m.ask());
    m.clear();
    assert.equal(m.isGone(A, W1), false);
    assert.equal(m.refuse(A, W1, before[0]), false);
    assert.equal(m.confirm(A, W1, before[1]), false);
    m.write(A, trail(W1), before[2]);
    assert.equal(m.size, 0);
    assert.equal(m.isGone(A, W1), false);
  });

  it("holds over any order of asks, answers, places and room", () => {
    let seed = 1701;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const pick = <T>(of: readonly T[]) => of[random(of.length)] as T;
    const scopes = [A, B, TECH, { ...A, personId: "p-2" }];
    const place = (s: AuditScope, f: AuditFilter) =>
      `${s.personId} ${s.siteId} ${f.record}`;
    for (let run = 0; run < 1500; run++) {
      const m = new AuditMemory();
      let last = 0;
      const boundary = new Map<string, number>();
      const newest = new Map<string, number>();
      /** The ask behind each trail this phone was allowed to keep. */
      const kept = new Map<string, number>();
      const out: { scope: AuditScope; filter: AuditFilter; ask: number }[] = [];
      for (let step = 0; step < 40; step++) {
        if (random(3) === 0 || out.length === 0) {
          last = m.ask();
          out.push({
            scope: pick(scopes),
            filter: pick([W1, STATUS, W2]),
            ask: last,
          });
        } else {
          const [late] = out.splice(random(out.length), 1);
          assert.ok(late);
          const { scope, filter, ask } = late;
          const at = place(scope, filter);
          const old =
            ask <= (boundary.get(at) ?? 0) || ask < (newest.get(at) ?? 0);
          if (random(2) === 0) {
            assert.equal(m.confirm(scope, filter, ask), !old);
            if (!old) {
              newest.set(at, ask);
              m.write(scope, trail(filter), ask);
              kept.set(`${JSON.stringify(scope)} ${filterKey(filter)}`, ask);
            }
          } else {
            assert.equal(m.refuse(scope, filter, ask), !old);
            if (!old) boundary.set(at, last);
          }
        }
        if (random(60) === 0) {
          m.clear();
          for (const { scope, filter } of out)
            boundary.set(place(scope, filter), last);
          for (const s of scopes)
            for (const f of [W1, W2]) {
              boundary.delete(place(s, f));
              newest.delete(place(s, f));
            }
          for (const { scope, filter, ask } of out.splice(0)) {
            assert.equal(m.refuse(scope, filter, ask), false);
            assert.equal(m.confirm(scope, filter, ask), false);
          }
        }
        const scope = pick(scopes);
        for (const f of [W1, STATUS, W2]) {
          const at = place(scope, f);
          const held = m.read(scope, filterKey(f));
          if (held)
            assert.ok(
              (kept.get(`${JSON.stringify(scope)} ${filterKey(f)}`) ?? 0) >
                (boundary.get(at) ?? 0),
            );
          assert.equal(
            m.isGone(scope, f),
            boundary.has(at) &&
              (newest.get(at) ?? 0) <= (boundary.get(at) ?? 0),
          );
        }
      }
      for (const scope of scopes) {
        assert.equal(m.confirm(scope, W1, m.ask()), true);
        assert.equal(m.isGone(scope, W1), false);
      }
    }
  });
});

describe("a record's Activity across sites, pages and late answers", () => {
  it("is still held back after another site, until Hum confirms it", async () => {
    const a = open();
    await a.turn();
    a.say(GONE);
    await a.retry();
    assert.deepEqual(a.sees(), CLEARED);
    a.say(page(["e1"]));
    await a.turn({ scope: B });
    assert.deepEqual(a.sees(), LOADED, "the same id on another site");
    for (const reply of [DOWN, GONE]) {
      a.say(reply);
      await a.turn({ scope: A });
      assert.deepEqual(a.sees(), CLEARED);
      a.say(DOWN);
      await a.turn({ scope: B });
      assert.equal(a.sees().gone, false);
    }
    await a.turn({ scope: TECH, online: false });
    assert.deepEqual(a.sees(), CLEARED, "with other roles");
    a.say(page(["e1"]));
    await a.turn({ scope: A, online: true });
    assert.deepEqual(a.sees(), LOADED);
  });

  it("takes a refusal that lands after the site changed or the page closed", async () => {
    for (const leave of ["site", "close"] as const) {
      auditMemory.clear();
      const a = open();
      await a.turn();
      const waiting = a.hold();
      await a.retry();
      a.say(page(["b1"]));
      if (leave === "site") await a.turn({ scope: B });
      else a.close();
      const b = open({ scope: B }, page(["b1"]));
      await b.turn();
      waiting[0]?.(GONE);
      await b.turn({ online: false });
      assert.deepEqual(b.sees(), { entries: ["b1"], gone: false });
      assert.equal(a.synced(), 0, "no page to start a sync for");
      const back = open({ online: false });
      await back.turn();
      assert.deepEqual(back.sees(), CLEARED, leave);
    }
  });

  it("ignores it when a later ask was answered, on another page too", async () => {
    const a = open();
    await a.turn();
    const waiting = a.hold();
    await a.retry();
    a.close();
    const again = open();
    await again.turn();
    waiting[0]?.(GONE);
    await again.turn();
    assert.deepEqual(again.sees(), LOADED);
    await again.turn({ online: false });
    assert.deepEqual(again.sees(), LOADED);
  });

  it("uses no answer from before it: after recovery, a Kind, a site or a new page", async () => {
    for (const way of ["retry", "kind", "site", "page"] as const) {
      auditMemory.clear();
      const a = open();
      await a.turn();
      const waiting = a.hold();
      await a.retry();
      if (way === "kind") await a.turn({ filter: STATUS });
      if (way === "site") await a.turn({ scope: B });
      if (way === "page") a.close();
      const b = open({}, GONE);
      await b.turn();
      assert.deepEqual(b.sees(), CLEARED);
      b.say(DOWN);
      for (const reply of waiting) reply(page(["old"]));
      await b.turn();
      assert.deepEqual(b.sees(), CLEARED, way);
      b.say(page(["e1"]));
      await b.retry();
      assert.deepEqual(b.sees(), LOADED);
      a.say(DOWN);
      if (way !== "page") {
        await a.turn({ scope: A, filter: W1 });
        assert.notDeepEqual(a.sees().entries, ["old"]);
      }
    }
  });

  it("goes and comes back in every page open on the record", async () => {
    const a = open({ filter: STATUS });
    await a.turn();
    const b = open({}, GONE);
    await b.turn();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    b.say(page(["e1"]));
    await b.retry();
    await a.turn();
    assert.deepEqual(a.sees(), LOADED);
  });

  it("keeps an older page from before it out after recovery", async () => {
    const a = open({}, page(["e1"], "older"));
    await a.turn();
    const waiting = a.hold();
    a.now().loadOlder();
    await a.turn();
    const b = open({}, GONE);
    await b.turn();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    b.say(page(["e1"]));
    await b.retry();
    waiting[0]?.(page(["old"]));
    a.say(page(["e1"]));
    await a.turn();
    assert.deepEqual(a.sees(), LOADED);
    assert.equal(a.now().older, "idle");
  });

  it("writes and marks nothing once the person has signed out", async () => {
    for (const reply of [page(["old"]), GONE, DOWN]) {
      const a = open();
      await a.turn();
      const waiting = a.hold();
      await a.retry();
      a.close();
      auditMemory.clear();
      waiting[0]?.(reply);
      await a.turn({ online: false });
      assert.equal(auditMemory.size, 0);
      for (const personId of ["p-1", "p-2"]) {
        const next = open({ scope: { ...A, personId }, online: false });
        await next.turn();
        assert.deepEqual(next.sees(), { entries: null, gone: false });
      }
    }
  });

  it("asks again on a page left open while the session starts over", async () => {
    const a = open();
    await a.turn();
    const waiting = a.hold();
    await a.retry();
    auditMemory.clear();
    a.say(page(["new"]));
    waiting[0]?.(page(["old"]));
    await a.turn();
    assert.deepEqual(a.sees(), { entries: ["new"], gone: false });
    assert.equal(a.now().load, "answered");
  });
});
