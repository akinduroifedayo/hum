import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  FullExport,
  FullExportContents,
  FullExportPage,
} from "@hum/session";
import {
  type AskedBy,
  createFullExportApi,
  type FullExportApi,
} from "../src/full-export-api.ts";
import {
  createFullExportWatch,
  type FullExportState,
  isStarting,
  POLL_MS,
  type StartState,
} from "../src/full-export-watch.ts";

// When Settings › Full export asks Hum, and which answers count (#1466): two
// Admins' browsers against one invented server, on a clock the test moves.

const counts = (audit: number): FullExportContents => ({
  people: 9,
  assets: 7,
  work: 8,
  pms: 0,
  parts: 0,
  files: 0,
  audit,
});
const ADA = { id: "ada", name: "Ada Admin" };
const BEA = { id: "bea", name: "Bea Second" };

function world() {
  let now = 0;
  let nextTimer = 1;
  const waiting = new Map<number, { at: number; run: () => void }>();
  const timers = {
    set: (run: () => void, ms: number) => {
      waiting.set(nextTimer, { at: now + ms, run });
      return nextTimer++;
    },
    clear: (timer: unknown) => {
      waiting.delete(timer as number);
    },
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  /** Lets `ms` pass, timer by timer. */
  async function pass(ms: number) {
    const end = now + ms;
    await settle();
    for (;;) {
      const due = [...waiting]
        .filter(([, { at }]) => at <= end)
        .sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
      if (!due) break;
      waiting.delete(due[0]);
      now = due[1].at;
      due[1].run();
      await settle();
    }
    now = end;
  }

  const hum = {
    latest: null as FullExport | null,
    earlier: [] as FullExport[],
    audit: 100,
    begin(by: { id: string; name: string }) {
      if (hum.latest) hum.earlier = [hum.latest, ...hum.earlier];
      hum.latest = {
        id: `export-${hum.earlier.length + 1}`,
        state: "building",
        started_at: new Date(
          Date.parse("2026-12-24T08:40:00Z") + hum.earlier.length * 60_000,
        ).toISOString(),
        started_by: by,
        snapshot_at: "2026-12-24T08:40:00Z",
        contents: counts(hum.audit),
        step: null,
        progress: 0,
        finished_at: null,
        failure: null,
        needed_bytes: null,
        byte_size: null,
        expires_at: null,
        file_deleted_at: null,
      };
    },
    become(state: FullExport["state"]) {
      assert.ok(hum.latest);
      hum.latest = { ...hum.latest, state };
      hum.audit++;
    },
    /** Hum's own rule: one starts only if `after` is still the newest. */
    receive(by: { id: string; name: string }, after: string | null) {
      if (
        hum.latest?.state !== "building" &&
        after === (hum.latest?.id ?? null)
      )
        hum.begin(by);
      return hum.page();
    },
    made: () => hum.earlier.length + (hum.latest ? 1 : 0),
    page: (): FullExportPage => ({
      organisation: "Example Foods Ltd",
      emails: false,
      latest: hum.latest,
      earlier: hum.earlier.filter(({ state }) => state !== "failed"),
      last_minutes: null,
    }),
  };

  type Call = {
    what: "page" | "contents" | "start";
    by: AskedBy;
    from: number;
    to: number | null;
  };
  function browser(person: { id: string; name: string }) {
    const calls: Call[] = [];
    /** How long each kind of answer takes, and what goes wrong. */
    const link = {
      page: 20,
      contents: 20,
      start: 20,
      fails: null as null | keyof typeof FAILURES,
      /** What becomes of a start: `late` ones wait in `held`. */
      starts: "answered" as "answered" | "late" | keyof typeof FAILURES,
    };
    const held: (() => void)[] = [];
    const failing = { contents: false };
    const told: string[] = [];
    // The answer is settled when the request reaches Hum, then takes its time.
    function answer<T>(what: Call["what"], by: AskedBy, make: () => T) {
      const call: Call = { what, by, from: now, to: null };
      calls.push(call);
      const starts = what === "start" ? link.starts : "answered";
      const late = starts === "late";
      const fails = late
        ? "no_connection"
        : starts !== "answered"
          ? starts
          : what === "contents" && failing.contents
            ? "no_connection"
            : link.fails;
      if (late) held.push(make);
      // A start whose answer is lost has reached Hum all the same.
      const reaches =
        !fails || (what === "start" && !late && !REFUSALS.has(fails));
      const value = reaches && !link.fails ? make() : null;
      return new Promise<{ ok: true; value: T } | { ok: false; error: never }>(
        (resolve) => {
          timers.set(() => {
            call.to = now;
            resolve(
              fails
                ? { ok: false, error: FAILURES[fails] as never }
                : { ok: true, value: value as T },
            );
          }, link[what]);
        },
      );
    }
    const api: FullExportApi = {
      page: (by) => answer("page", by, hum.page),
      contents: (by) => answer("contents", by, () => counts(hum.audit)),
      start: (_site, after) =>
        answer("start", "person", () => hum.receive(person, after)),
    };
    const watch = createFullExportWatch({
      api,
      personId: person.id,
      timers,
      tell: {
        toast: ({ text }) => told.push(text),
        signedOut: () => told.push("signed out"),
        refused: () => told.push("refused"),
      },
    });
    /** Every step the start went through. */
    const steps: StartState[] = [];
    watch.subscribe(() => {
      const { start } = watch.snapshot();
      if (start !== (steps.at(-1) ?? "idle")) steps.push(start);
    });
    watch.set({ enabled: true, online: true });
    return {
      watch,
      calls,
      steps,
      held,
      link,
      failing,
      told,
      /** What the panel is about: null while it must offer nothing. */
      shows(): FullExport["state"] | "none" | null {
        const { settled, page } = watch.snapshot() as FullExportState;
        return settled && page ? (page.latest?.state ?? "none") : null;
      },
      reads: (what: Call["what"] = "page") =>
        calls.filter((call) => call.what === what),
    };
  }
  return { pass, hum, browser, now: () => now };
}

const FAILURES = {
  no_connection: { error: "no_connection" },
  unavailable: { error: "server_error", status: 503 },
  unreadable: { error: "server_error", status: 202 },
  bad_request: { error: "bad_request" },
  not_found: { error: "not_found" },
  signed_out: { error: "server_error", status: 401 },
};
const REFUSALS = new Set(["bad_request", "not_found", "signed_out"]);

function neverTwoAtOnce(calls: { from: number; to: number | null }[]) {
  for (const [index, call] of calls.entries()) {
    const before = calls[index - 1];
    if (before)
      assert.ok(
        before.to !== null && before.to <= call.from,
        `read ${index + 1} began before read ${index} ended`,
      );
  }
}

describe("two Admins see one export", () => {
  it("shows one who comes back what the other started meanwhile, to its end", async () => {
    const { pass, hum, browser } = world();
    const a = browser(ADA);
    const b = browser(BEA);
    a.watch.enter();
    const leave = b.watch.enter();
    await pass(100);
    assert.deepEqual([a.shows(), b.shows()], ["none", "none"]);

    leave();
    await pass(1000);
    assert.equal(await started(a, pass), true);
    b.watch.enter();
    assert.equal(b.shows(), null);
    await pass(100);
    assert.equal(b.shows(), "building");
    hum.become("ready");
    await pass(POLL_MS + 100);
    assert.deepEqual([a.shows(), b.shows()], ["ready", "ready"]);
    assert.deepEqual(a.told, ["The full export is ready"]);
    assert.deepEqual(b.told, []);
  });

  it("follows every state on a panel nobody touches", async () => {
    const { pass, hum, browser } = world();
    const a = browser(ADA);
    const b = browser(BEA);
    a.watch.enter();
    b.watch.enter();
    await pass(100);
    await started(a, pass);
    await pass(POLL_MS + 100);
    assert.equal(b.shows(), "building");
    for (const state of ["failed", "building", "ready", "expired"] as const) {
      if (state === "building") hum.begin(ADA);
      else hum.become(state);
      await pass(POLL_MS + 100);
      assert.equal(b.shows(), state);
    }
    hum.begin(ADA);
    await pass(POLL_MS + 100);
    assert.equal(b.watch.snapshot().page?.latest?.id, "export-3");
    assert.deepEqual(b.told, []);
    for (const { calls } of [a, b])
      neverTwoAtOnce(calls.filter(({ what }) => what === "page"));
  });
});

/** Starts from this browser and waits for the answer. */
async function started(
  who: ReturnType<ReturnType<typeof world>["browser"]>,
  pass: (ms: number) => Promise<void>,
) {
  const starting = who.watch.start("site-1");
  await pass(who.link.start);
  return starting;
}

describe("one read at a time", () => {
  it("lands an answer slower than the wait between reads", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.watch.enter();
    await pass(100);
    b.link.page = POLL_MS * 2;
    hum.begin(ADA);
    await pass(POLL_MS * 3 + 100);
    assert.equal(b.shows(), "building");
    hum.become("ready");
    await pass(POLL_MS * 6);
    assert.equal(b.shows(), "ready");
    neverTwoAtOnce(b.reads());
    const [last, before] = b.reads().reverse();
    assert.equal(last?.from, (before?.to ?? 0) + POLL_MS);
  });

  it("reads again after one that began before the panel opened, and waits for it", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.link.page = 500;
    await pass(600);
    // Asked about nothing under way, on a slow answer.
    b.watch.enter()();
    b.watch.enter();
    await pass(100);
    hum.begin(ADA);
    await pass(450);
    assert.equal(b.shows(), null);
    await pass(500);
    assert.equal(b.shows(), "building");
    neverTwoAtOnce(b.reads());
  });

  it("reads again after one that began before the tab came back", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.watch.enter();
    await pass(100);
    b.link.page = 500;
    await pass(POLL_MS);
    b.watch.set({ visible: false });
    hum.begin(ADA);
    b.watch.set({ visible: true });
    await pass(1100);
    assert.equal(b.shows(), "building");
    neverTwoAtOnce(b.reads());
  });
});

describe("a start outranks a read", () => {
  it("drops the answer to a read sent before it, however late", async () => {
    const { pass, browser } = world();
    const a = browser(ADA);
    a.watch.enter();
    await pass(100);
    a.link.page = 400;
    await pass(POLL_MS - 50);
    assert.equal(a.reads().at(-1)?.to, null);
    assert.equal(await started(a, pass), true);
    assert.equal(a.shows(), "building");
    await pass(500);
    assert.equal(a.shows(), "building");
    neverTwoAtOnce(a.reads());
  });

  it("sends no read until it has its answer", async () => {
    const { pass, browser } = world();
    const a = browser(ADA);
    const leave = a.watch.enter();
    await pass(100);
    a.link.start = POLL_MS * 2;
    const before = a.reads().length;
    const starting = a.watch.start("site-1");
    leave();
    a.watch.enter();
    await pass(POLL_MS * 2 - 10);
    assert.equal(a.reads().length, before);
    assert.equal(a.watch.snapshot().start, "sending");
    await pass(100);
    assert.equal(await starting, true);
    assert.equal(a.shows(), "building");
  });
});

describe("a start whose answer never came", () => {
  /** Two Admins with the panel open; Ada is about to press. */
  async function open() {
    const it = world();
    const a = it.browser(ADA);
    const b = it.browser(BEA);
    const leave = a.watch.enter();
    b.watch.enter();
    await it.pass(100);
    const press = () => void a.watch.start("site-1");
    /** No button can be pressed and nothing says it failed. */
    const waits = (step: StartState) => {
      assert.equal(a.watch.snapshot().start, step);
      assert.equal(isStarting(step), true);
    };
    return { ...it, a, b, leave, press, waits };
  }

  for (const lost of ["no_connection", "unavailable", "unreadable"] as const)
    it(`finds the export that is ready before the first read (${lost})`, async () => {
      const { pass, hum, a, b, press, waits } = await open();
      a.link.starts = lost;
      a.link.start = 60_000;
      press();
      await pass(30_000);
      hum.become("ready");
      waits("sending");
      a.link.page = 500;
      await pass(30_000);
      waits("checking");
      press();
      await pass(400);
      waits("checking");
      await pass(200);
      assert.equal(a.shows(), "ready");
      await pass(POLL_MS * 4);
      assert.deepEqual(a.steps, ["sending", "checking", "idle"]);
      assert.equal(hum.made(), 1);
      assert.equal(a.reads("start").length, 1);
      assert.deepEqual(a.told, ["The full export is ready"]);
      assert.deepEqual(b.told, []);
    });

  it("follows the export that is still being built, and tells its end once", async () => {
    const { pass, hum, a, press, waits } = await open();
    a.link.starts = "no_connection";
    press();
    waits("sending");
    await pass(30);
    waits("checking");
    await pass(30);
    assert.equal(a.shows(), "building");
    hum.become("failed");
    await pass(POLL_MS * 4);
    assert.equal(a.shows(), "failed");
    assert.deepEqual(a.steps, ["sending", "checking", "idle"]);
    assert.deepEqual(a.told, ["Couldn’t finish the full export"]);
    assert.equal(hum.made(), 1);
  });

  it("says it failed once a read finds nothing, and the retry works", async () => {
    const { pass, hum, a, press, waits } = await open();
    a.link.starts = "late";
    press();
    await pass(30);
    waits("checking");
    await pass(30);
    assert.equal(a.watch.snapshot().start, "failed");
    await pass(POLL_MS * 3);
    assert.equal(a.watch.snapshot().start, "failed");
    a.link.starts = "answered";
    press();
    await pass(30);
    assert.equal(a.shows(), "building");
    assert.deepEqual(a.steps, [
      "sending",
      "checking",
      "failed",
      "sending",
      "idle",
    ]);
    assert.equal(hum.made(), 1);
  });

  it("makes one when the first start reaches Hum after the retry, or before it", async () => {
    for (const lands of ["while built", "once ended", "before"] as const) {
      const { pass, hum, a, press } = await open();
      a.link.starts = "late";
      press();
      await pass(100);
      assert.equal(a.watch.snapshot().start, "failed");
      if (lands === "before") {
        a.held[0]?.();
        hum.become("ready");
      }
      a.link.starts = "answered";
      press();
      await pass(100);
      if (lands === "once ended") hum.become("ready");
      if (lands !== "before") a.held[0]?.();
      if (lands === "while built") hum.become("ready");
      await pass(POLL_MS * 4);
      assert.equal(a.shows(), "ready", lands);
      assert.equal(hum.made(), 1, lands);
      assert.deepEqual(a.told, ["The full export is ready"], lands);
    }
  });

  it("goes on checking through reads that fail", async () => {
    const { pass, hum, a, press, waits } = await open();
    a.link.starts = "no_connection";
    press();
    hum.become("ready");
    for (const fails of [
      "unavailable",
      "no_connection",
      "unreadable",
    ] as const) {
      a.link.fails = fails;
      await pass(POLL_MS * 2);
      waits("checking");
      assert.equal(a.watch.snapshot().failed, true);
    }
    a.link.fails = null;
    await pass(POLL_MS + 100);
    assert.equal(a.shows(), "ready");
    assert.deepEqual(a.steps, ["sending", "checking", "idle"]);
    assert.equal(hum.made(), 1);
    assert.equal(a.told.length, 1);
  });

  it("goes on through leaving the panel and coming back", async () => {
    const { pass, hum, a, leave, press, waits } = await open();
    a.link.starts = "no_connection";
    a.link.start = 1000;
    press();
    leave();
    const leaveAgain = a.watch.enter();
    waits("sending");
    a.link.fails = "unavailable";
    await pass(1100);
    waits("checking");
    leaveAgain();
    waits("checking");
    const before = a.reads().length;
    await pass(POLL_MS * 2);
    assert.ok(a.reads().length > before, "reads stopped with the panel");
    a.watch.enter();
    waits("checking");
    await pass(100);
    waits("checking");
    a.watch.enter()();
    hum.become("ready");
    a.link.fails = null;
    await pass(POLL_MS + 100);
    assert.equal(a.watch.snapshot().start, "idle");
    assert.deepEqual(a.told, ["The full export is ready"]);
    assert.equal(hum.made(), 1);
    const quiet = a.calls.length;
    await pass(POLL_MS * 4);
    assert.equal(a.calls.length, quiet);
  });

  it("pauses while hidden or offline, and reads at once on return", async () => {
    for (const [away, back] of [
      [{ visible: false }, { visible: true }],
      [{ online: false }, { online: true }],
    ] as const) {
      const { pass, hum, a, leave, press, waits } = await open();
      a.link.starts = "no_connection";
      a.link.start = 1000;
      press();
      leave();
      a.watch.set(away);
      hum.become("ready");
      const before = a.reads().length;
      await pass(POLL_MS * 5);
      waits("checking");
      assert.equal(a.reads().length, before);
      a.watch.set(back);
      await pass(30);
      assert.equal(a.watch.snapshot().page?.latest?.state, "ready");
      assert.deepEqual(a.steps, ["sending", "checking", "idle"]);
      assert.equal(a.told.length, 1);
      assert.equal(hum.made(), 1);
    }
  });

  it("shows another Admin's export it finds, and tells nothing of it", async () => {
    const { pass, hum, a, b, press, waits } = await open();
    a.link.starts = "late";
    a.link.start = 1000;
    press();
    void b.watch.start("site-1");
    await pass(100);
    hum.become("ready");
    waits("sending");
    await pass(1000);
    a.held[0]?.();
    assert.equal(a.shows(), "ready");
    assert.equal(a.watch.snapshot().page?.latest?.started_by.id, BEA.id);
    assert.deepEqual(a.steps, ["sending", "checking", "idle"]);
    assert.deepEqual(a.told, []);
    assert.equal(hum.made(), 1);
  });

  it("tells of its own export under another Admin's newer one", async () => {
    const { pass, hum, a, b, press } = await open();
    a.link.starts = "no_connection";
    a.link.start = 60_000;
    press();
    hum.become("ready");
    await pass(POLL_MS + 100);
    void b.watch.start("site-1");
    await pass(60_000);
    assert.equal(a.shows(), "building");
    assert.deepEqual(a.told, ["The full export is ready"]);
    assert.equal(hum.made(), 2);
  });

  it("takes a refusal at its word", async () => {
    for (const [starts, step, told] of [
      ["bad_request", "failed", []],
      ["signed_out", "failed", ["signed out"]],
      ["not_found", "failed", ["refused"]],
    ] as const) {
      const { pass, hum, a, press } = await open();
      a.link.starts = starts;
      press();
      await pass(20);
      assert.equal(a.watch.snapshot().start, step);
      assert.ok(!a.steps.includes("checking"));
      assert.deepEqual(a.told, told);
      assert.equal(hum.made(), 0);
    }
  });

  it("stops checking once a read is refused", async () => {
    const { pass, a, press, waits } = await open();
    a.link.starts = "no_connection";
    a.link.page = 500;
    press();
    a.link.fails = "not_found";
    await pass(100);
    waits("checking");
    await pass(500);
    assert.equal(a.watch.snapshot().start, "idle");
    assert.equal(a.watch.snapshot().page, null);
    assert.deepEqual(a.told, ["refused"]);
  });

  it("sends one request for a double click, and forgets it with the role", async () => {
    const { pass, hum, a, press, waits } = await open();
    a.link.starts = "no_connection";
    a.link.page = 500;
    press();
    press();
    await pass(100);
    press();
    waits("checking");
    assert.equal(a.reads("start").length, 1);
    assert.equal(hum.made(), 1);
    a.watch.set({ enabled: false });
    assert.equal(a.watch.snapshot().start, "idle");
    const before = a.calls.length;
    await pass(POLL_MS * 4);
    assert.equal(a.calls.length, before);
    assert.deepEqual(a.told, []);
  });
});

describe("when it can't or needn't ask", () => {
  it("keeps the last page through a failed read, and recovers by itself", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    await pass(100);
    b.link.fails = "no_connection";
    b.watch.enter();
    assert.equal(b.shows(), null);
    await pass(100);
    assert.equal(b.shows(), "none");
    assert.equal(b.watch.snapshot().failed, true);
    b.link.fails = null;
    hum.begin(ADA);
    await pass(POLL_MS);
    assert.equal(b.shows(), "building");
    assert.equal(b.watch.snapshot().failed, false);
  });

  it("pauses in a hidden tab or offline, and reads at once on return", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.watch.enter();
    await pass(100);
    for (const [away, back] of [
      [{ visible: false }, { visible: true }],
      [{ online: false }, { online: true }],
    ] as const) {
      b.watch.set(away);
      const before = b.calls.length;
      hum.begin(ADA);
      await pass(POLL_MS * 5);
      assert.equal(b.calls.length, before);
      b.watch.set(back);
      await pass(30);
      assert.equal(b.watch.snapshot().page?.latest?.id, hum.latest?.id);
      hum.become("ready");
      await pass(POLL_MS + 100);
    }
  });

  it("stops when the panel closes with nothing being built, and drops a late answer", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    const leave = b.watch.enter();
    await pass(100);
    b.link.page = 500;
    await pass(POLL_MS);
    assert.equal(b.reads().at(-1)?.to, null);
    const page = b.watch.snapshot().page;
    leave();
    const before = b.calls.length;
    hum.begin(ADA);
    await pass(POLL_MS * 5);
    assert.equal(b.calls.length, before);
    assert.equal(b.watch.snapshot().page, page);
  });

  it("forgets everything when the role is lost, and tells nothing after", async () => {
    const { pass, hum, browser } = world();
    const a = browser(ADA);
    a.watch.enter();
    await pass(100);
    await started(a, pass);
    a.link.page = 500;
    await pass(POLL_MS + 100);
    hum.become("ready");
    a.watch.set({ enabled: false });
    const before = a.calls.length;
    await pass(POLL_MS * 5);
    assert.equal(a.watch.snapshot().page, null);
    assert.equal(a.calls.length, before);

    a.watch.set({ enabled: true });
    await pass(1000);
    const starting = a.watch.start("site-1");
    a.watch.set({ enabled: false });
    await pass(1000);
    assert.equal(await starting, false);
    assert.equal(a.watch.snapshot().page, null);
    assert.deepEqual(a.told, []);
  });

  it("asks no more once Hum refuses or has signed the person out", async () => {
    for (const [fails, word] of [
      ["not_found", "refused"],
      ["signed_out", "signed out"],
    ] as const) {
      const { pass, browser } = world();
      const a = browser(ADA);
      a.watch.enter();
      await pass(100);
      a.link.fails = fails;
      await pass(POLL_MS * 5);
      assert.deepEqual(a.told, [word]);
    }
  });
});

describe("a connection that stalls", () => {
  /** Hum as the real client reaches it, with short limits and a short wait between reads. */
  async function stalling() {
    const { hum } = world();
    const link = { stalls: false, sent: [] as string[] };
    const fetchImpl: typeof fetch = (url, init) => {
      const what = `${init?.method} ${url}`;
      link.sent.push(what);
      if (link.stalls)
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        });
      if (init?.method === "POST") hum.begin(BEA);
      return Promise.resolve(
        Response.json(
          what.endsWith("/contents") ? counts(hum.audit) : hum.page(),
        ),
      );
    };
    const watch = createFullExportWatch({
      api: createFullExportApi(fetchImpl, fetchImpl, { read: 20, start: 40 }),
      personId: BEA.id,
      timers: {
        set: (run) => setTimeout(run, 5),
        clear: (timer) => clearTimeout(timer as NodeJS.Timeout),
      },
      tell: { toast() {}, signedOut() {}, refused() {} },
    });
    const until = async (what: string, done: () => boolean) => {
      for (let tries = 0; !done(); tries++) {
        assert.ok(tries < 200, `never happened: ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    watch.set({ enabled: true, online: true });
    watch.enter();
    await until("the counts", () => watch.snapshot().counted !== null);
    const end = () => watch.set({ enabled: false });
    return { hum, link, watch, end, until };
  }

  it("gives up on a read after a while, and reaches the true state by itself", async (t) => {
    const { hum, link, watch, end, until } = await stalling();
    t.after(end);
    link.stalls = true;
    const before = link.sent.length;
    await until("a stalled read", () => link.sent.length > before);
    link.stalls = false;
    hum.begin(ADA);
    await until(
      "the build on screen",
      () => watch.snapshot().page?.latest?.state === "building",
    );
  });

  it("ends a stalled start as failed only once a read has said so", async (t) => {
    const { link, watch, end, until } = await stalling();
    t.after(end);
    link.stalls = true;
    link.sent.length = 0;
    const steps: string[] = [];
    watch.subscribe(() => {
      const { start } = watch.snapshot();
      if (start !== steps.at(-1)) steps.push(start);
    });
    let ended: boolean | null = null;
    void watch.start("site-1").then((ok) => {
      ended = ok;
    });
    link.stalls = false;
    await until("the start ending", () => ended !== null);
    assert.equal(ended, false);
    await until("the read", () => watch.snapshot().start === "failed");
    assert.deepEqual(steps, ["sending", "checking", "failed"]);
    assert.deepEqual(link.sent.slice(0, 2), [
      "POST /api/full-exports",
      "GET /api/full-exports",
    ]);
  });
});

describe("the toast", () => {
  it("comes once, to the Admin who started it, wherever they are", async () => {
    for (const end of ["ready", "failed"] as const) {
      const { pass, hum, browser } = world();
      const a = browser(ADA);
      const b = browser(BEA);
      const leave = a.watch.enter();
      b.watch.enter();
      await pass(100);
      await started(a, pass);
      leave();
      await pass(POLL_MS + 100);
      hum.become(end);
      await pass(POLL_MS * 4);
      a.watch.enter();
      await pass(POLL_MS * 2);
      assert.deepEqual(a.told, [
        end === "ready"
          ? "The full export is ready"
          : "Couldn’t finish the full export",
      ]);
      assert.deepEqual(b.told, []);
    }
  });
});

describe("whose counts, and who asked for them", () => {
  it("counts Hum once for a state with no file, never with an older visit's numbers", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    const leave = b.watch.enter();
    await pass(POLL_MS * 4);
    assert.equal(b.watch.snapshot().counted?.audit, 100);
    assert.deepEqual(
      b.reads("contents").map(({ by }) => by),
      ["person"],
    );
    leave();
    hum.audit = 150;
    b.link.contents = 400;
    b.watch.enter();
    await pass(100);
    assert.equal(b.shows(), "none");
    assert.equal(b.watch.snapshot().counted, null);
    await pass(400);
    assert.equal(b.watch.snapshot().counted?.audit, 150);

    b.watch.set({ visible: false });
    hum.audit = 160;
    b.watch.set({ visible: true });
    await pass(500);
    assert.equal(b.watch.snapshot().counted?.audit, 160);
    assert.equal(b.reads("contents").at(-1)?.by, "timer");
  });

  it("asks for none while a file is built or kept, and drops one on its way", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.link.contents = POLL_MS * 2;
    b.watch.enter();
    await pass(100);
    hum.begin(ADA);
    await pass(POLL_MS * 3);
    assert.equal(b.shows(), "building");
    assert.equal(b.watch.snapshot().counted, null);
    hum.become("ready");
    await pass(POLL_MS * 3);
    assert.equal(b.reads("contents").length, 1);

    // The file expires with the panel open.
    b.link.contents = 20;
    hum.become("expired");
    await pass(POLL_MS + 100);
    assert.equal(b.shows(), "expired");
    assert.equal(b.watch.snapshot().counted?.audit, hum.audit);
    assert.equal(b.reads("contents").at(-1)?.by, "timer");
    neverTwoAtOnce(b.reads("contents"));
  });

  it("asks again for a count that failed, after the next good read", async () => {
    const { pass, hum, browser } = world();
    const b = browser(BEA);
    b.failing.contents = true;
    b.watch.enter();
    await pass(100);
    assert.equal(b.shows(), "none");
    assert.equal(b.watch.snapshot().counted, null);
    b.failing.contents = false;
    await pass(POLL_MS);
    assert.equal(b.watch.snapshot().counted?.audit, 100);
    await pass(POLL_MS * 3);
    assert.deepEqual(
      b.reads("contents").map(({ by }) => by),
      ["person", "timer"],
    );

    // One that failed isn't asked for again once a build has begun.
    b.failing.contents = true;
    b.watch.set({ visible: false });
    b.watch.set({ visible: true });
    await pass(100);
    const asked = b.reads("contents").length;
    assert.ok(asked > 2);
    hum.begin(ADA);
    await pass(POLL_MS * 4);
    assert.equal(b.shows(), "building");
    assert.equal(b.reads("contents").length, asked);
    neverTwoAtOnce(b.reads("contents"));
  });

  it("marks every read a timer made, so an open panel keeps nobody signed in", async () => {
    const { pass, browser } = world();
    const b = browser(BEA);
    b.watch.enter();
    await pass(POLL_MS * 4);
    const [first, ...rest] = b.reads().map(({ by }) => by);
    assert.equal(first, "timer");
    assert.equal(rest[0], "person");
    assert.ok(rest.length >= 4);
    assert.ok(rest.slice(1).every((by) => by === "timer"));
  });
});
