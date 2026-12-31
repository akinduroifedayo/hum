import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { AuditAnswer, AuditApi } from "../src/audit/api.ts";
import { auditMemory } from "../src/audit/memory.ts";
import { filterKey } from "../src/audit/model.ts";
import { type Pages, useAuditPages } from "../src/audit/pages.ts";
import type { AuditFilter, AuditPage } from "../src/audit/types.ts";
import { running } from "./activity-unavailable-rig.ts";

// A record that is no longer available takes its Activity off the phone
// (#1701): every Kind held for it goes, and it isn't put down to the
// connection. Invented data.

const scope = {
  server: "https://hum.example.test",
  personId: "p-1",
  siteId: "s1",
  access: "-|Manager",
};
const page = (ids: string[], nextCursor: string | null = null) =>
  ({
    kind: "ok",
    value: {
      entries: ids.map((id) => ({ id })),
      total: ids.length,
      nextCursor,
      timeZone: "UTC",
      people: [],
      activityCounts: { Status: ids.length },
    } as unknown as AuditPage,
  }) as AuditAnswer<AuditPage>;
const GONE: AuditAnswer<AuditPage> = {
  kind: "refused",
  error: { error: "not_found" },
};
const W1: AuditFilter = { table: "work_order", record: "w1" };
const status: AuditFilter = { ...W1, activity: "Status" };
const held = (filter: AuditFilter) =>
  auditMemory.read(scope, filterKey(filter))?.entries.map((e) => e.id) ?? null;

type Given = {
  filter: AuditFilter;
  online: boolean;
  writes: number;
  record?: { unsent: () => boolean; onGone?: () => void };
};
function open(first: Partial<Given> = {}) {
  let says: AuditAnswer<AuditPage> | (() => Promise<AuditAnswer<AuditPage>>) =
    page(["e1", "e2"]);
  const api = {
    page: async () => (typeof says === "function" ? says() : says),
  } as unknown as AuditApi;
  let pages!: Pages;
  let given: Given = {
    filter: W1,
    online: true,
    writes: 0,
    record: { unsent: () => false },
    ...first,
  };
  const turn = running(({ filter, online, writes, record }: Given) => {
    pages = useAuditPages(
      { api, scope, online, onLost() {}, record },
      filter,
      writes,
    );
  });
  return {
    say: (next: typeof says) => {
      says = next;
    },
    async turn(next: Partial<Given> = {}) {
      given = { ...given, ...next };
      await turn(given);
    },
    now: () => pages,
    sees: () => ({
      entries: pages.trail?.entries.map((e) => e.id) ?? null,
      load: pages.load,
      gone: pages.gone,
    }),
    close: () => turn.close(),
  };
}
const LOADED = { entries: ["e1", "e2"], load: "answered", gone: false };
const CLEARED = { entries: null, load: "failed", gone: true };

describe("a record's Activity once Hum says the record isn't available", () => {
  beforeEach(() => auditMemory.clear());

  it("clears it on first load, after a sync, on reconnect, for another Kind and on Try again", async () => {
    const asks: Record<string, (a: ReturnType<typeof open>) => Promise<void>> =
      {
        sync: (a) => a.turn({ writes: 1 }),
        reconnect: async (a) => {
          await a.turn({ online: false });
          await a.turn({ online: true });
        },
        kind: (a) => a.turn({ filter: status }),
        retry: async (a) => {
          a.now().retry();
          await a.turn();
        },
      };
    for (const [name, ask] of Object.entries(asks)) {
      auditMemory.clear();
      const a = open();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED, name);
      a.say(GONE);
      await ask(a);
      assert.deepEqual(a.sees(), CLEARED, name);
      assert.equal(auditMemory.size, 0, name);
    }
    const first = open();
    first.say(GONE);
    await first.turn();
    assert.deepEqual(first.sees(), CLEARED);
  });

  it("forgets every Kind held for the record, and no other record", async () => {
    const other: AuditFilter = { table: "work_order", record: "w10" };
    const a = open();
    for (const filter of [other, status, W1]) await a.turn({ filter });
    assert.deepEqual(held(status), ["e1", "e2"]);
    a.say(GONE);
    await a.turn({ writes: 1 });
    assert.equal(held(W1), null);
    assert.equal(held(status), null);
    assert.deepEqual(held(other), ["e1", "e2"]);
    await a.turn({ filter: status, online: false });
    assert.equal(a.sees().entries, null, "offline, on the other Kind");
  });

  it("clears everything when an older page finds it out", async () => {
    const a = open();
    a.say(page(["e1", "e2"], "older"));
    await a.turn();
    a.say(GONE);
    a.now().loadOlder();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    assert.equal(a.now().older, "idle");
  });

  it("keeps what loaded with no answer, and as before on any other refusal", async () => {
    const a = open();
    await a.turn();
    a.say({ kind: "unreachable" });
    await a.turn({ writes: 1 });
    assert.deepEqual(a.sees(), {
      entries: ["e1", "e2"],
      load: "unreachable",
      gone: false,
    });
    a.say({ kind: "refused", error: { error: "role_refused" } });
    await a.turn({ writes: 2 });
    assert.deepEqual(a.sees(), { entries: null, load: "failed", gone: false });
  });

  it("never calls a record Hum doesn't have yet unavailable", async () => {
    let unsent = true;
    const a = open({ record: { unsent: () => unsent } });
    a.say(GONE);
    await a.turn();
    assert.equal(a.sees().gone, false);
    // Sent while the answer was on its way: that answer was about before.
    a.say(async () => {
      unsent = false;
      return GONE;
    });
    await a.turn({ writes: 1 });
    assert.equal(a.sees().gone, false);
    a.say(page(["e1", "e2"]));
    await a.turn({ writes: 2 });
    assert.deepEqual(a.sees(), LOADED);
  });

  it("starts one sync for it, not one for each answer that sync brings", async () => {
    let syncs = 0;
    const record = { unsent: () => false, onGone: () => void syncs++ };
    const a = open({ record });
    await a.turn();
    a.say(GONE);
    for (const writes of [1, 2, 3]) {
      await a.turn({ writes });
      assert.equal(syncs, 1);
      assert.equal(a.sees().gone, true);
    }
    a.now().retry();
    await a.turn();
    assert.equal(syncs, 2, "the person asked again");
    a.say(page(["e1", "e2"]));
    await a.turn({ writes: 4 });
    assert.deepEqual(a.sees(), LOADED);
    a.say(GONE);
    await a.turn({ writes: 5 });
    assert.equal(syncs, 3, "gone again after it was back");
  });

  it("loads again when the record is back, on Try again or on opening it again", async () => {
    const a = open();
    a.say(GONE);
    await a.turn();
    a.say(page(["e1", "e2"]));
    a.now().retry();
    await a.turn();
    assert.deepEqual(a.sees(), LOADED);
    a.say(GONE);
    await a.turn({ writes: 1 });
    a.say(page(["e1", "e2"]));
    const again = open();
    await again.turn();
    assert.deepEqual(again.sees(), LOADED);
  });

  it("holds through Try again, a timeout, no connection, a 5xx and another Kind", async () => {
    const down: AuditAnswer<AuditPage>[] = [
      { kind: "unreachable" },
      { kind: "refused", error: { error: "server_error" } } as never,
    ];
    for (const answer of down) {
      auditMemory.clear();
      const a = open();
      await a.turn();
      a.say(GONE);
      await a.turn({ writes: 1 });
      a.say(answer);
      const steps: [string, () => Promise<void>][] = [
        [
          "Try again",
          async () => {
            a.now().retry();
            await a.turn();
          },
        ],
        ["a sync", () => a.turn({ writes: 2 })],
        ["another Kind", () => a.turn({ filter: status })],
        ["no connection", () => a.turn({ online: false })],
        ["All, with no connection", () => a.turn({ filter: W1 })],
        ["a connection", () => a.turn({ online: true })],
      ];
      for (const [name, step] of steps) {
        await step();
        const { entries, gone } = a.sees();
        assert.deepEqual(
          { entries, gone },
          { entries: null, gone: true },
          name,
        );
      }
      a.say(page(["e1", "e2"]));
      a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
    }
  });

  it("still knows it when the page is closed and opened before Hum answers", async () => {
    const first = open();
    await first.turn();
    first.say(GONE);
    await first.turn({ writes: 1 });
    first.close();
    const again = open({ online: false });
    await again.turn();
    assert.equal(again.sees().gone, true);
    const other = open({ filter: { table: "work_order", record: "w10" } });
    await other.turn();
    assert.deepEqual(other.sees(), LOADED, "another record");
    await again.turn({ online: true });
    assert.deepEqual(again.sees(), LOADED);
    // It goes with the scope, as the entries do.
    first.say(GONE);
    const third = open();
    third.say(GONE);
    await third.turn();
    assert.equal(third.sees().gone, true);
    auditMemory.read({ ...scope, access: "-|Technician" }, "any");
    const after = open({ online: false });
    await after.turn();
    assert.equal(after.sees().gone, false);
  });

  it("ignores an answer to an older ask, either way", async () => {
    for (const [late, now, expected] of [
      [page(["e1", "e2"]), GONE, CLEARED],
      [GONE, page(["e1", "e2"]), LOADED],
    ] as const) {
      auditMemory.clear();
      const waiting: ((answer: AuditAnswer<AuditPage>) => void)[] = [];
      const a = open();
      a.say(() => new Promise((resolve) => waiting.push(resolve)));
      await a.turn();
      await a.turn({ writes: 1 });
      assert.equal(waiting.length, 2);
      waiting[1]?.(now);
      await a.turn();
      waiting[0]?.(late);
      await a.turn();
      assert.deepEqual(a.sees(), expected);
      assert.deepEqual(held(W1), expected.entries);
    }
  });

  it("leaves the site's audit trail as it was, filtered to a record or not", async () => {
    const trail: AuditFilter = { record: "w1" };
    const a = open({ filter: trail, record: undefined });
    await a.turn();
    a.say(GONE);
    await a.turn({ writes: 1 });
    assert.deepEqual(a.sees(), { entries: null, load: "failed", gone: false });
  });
});
