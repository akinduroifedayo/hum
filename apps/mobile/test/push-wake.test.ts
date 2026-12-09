import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PushWake } from "@hum/session";
import { PLACEHOLDER_ID, type PushRequest } from "../src/push/receive.ts";
import { receiveWake, type WakeIo, wakeOfTask } from "../src/push/wake.ts";

const WAKE = "0b6f4c1e-3a52-4d7e-9c11-5e2a7b8d9f01";
const ORDER = "a1b2c3d4-0000-4000-8000-000000000001";
const ROW = "a1b2c3d4-0000-4000-8000-0000000000aa";
const OTHER = "7d2e9a40-18c3-4b6f-a5d2-c3e4f5061728";

const WAIT = { inTime: 30, late: 60 };

function answer() {
  return {
    wake_id: WAKE,
    text: { title: "WO-0042 Conveyor 3 belt slipping", body: "Moved to Ready" },
    notification: { id: ROW, record_table: "work_order", record_id: ORDER },
  };
}

function sealedText(): string {
  return JSON.stringify({
    title: "WO-0042 Conveyor 3 belt slipping",
    body: "Assigned to you",
    notification_id: ROW,
    record_table: "work_order",
    record_id: ORDER,
  });
}

const after = <T>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

function phone(given: Partial<Pick<WakeIo, "open" | "fetch">> = {}): WakeIo & {
  posted: PushRequest[];
  fetches: number;
  account: string | null;
} {
  const posted: PushRequest[] = [];
  const io = {
    posted,
    fetches: 0,
    account: "session-a" as string | null,
    session: async () => io.account,
    open: given.open ?? (async () => null),
    fetch: async (wakeId: string) => {
      io.fetches += 1;
      return given.fetch ? given.fetch(wakeId) : null;
    },
    show: async (post: PushRequest) => {
      posted.push(post);
    },
  };
  return io;
}

const fetchWake: PushWake = { wakeId: WAKE, sealed: null };

describe("wakeOfTask", () => {
  it("reads the wake from the task's data", () => {
    assert.deepEqual(wakeOfTask({ data: { hum_wake: WAKE } }), fetchWake);
  });

  it("reads it from the data string", () => {
    assert.deepEqual(
      wakeOfTask({
        data: {
          dataString: JSON.stringify({ hum_wake: WAKE, hum_sealed: "c2Vh" }),
        },
      }),
      { wakeId: WAKE, sealed: "c2Vh" },
    );
  });

  it("ignores a tap, another app's message and a malformed wake", () => {
    assert.equal(
      wakeOfTask({ actionIdentifier: "x", data: { hum_wake: WAKE } }),
      null,
    );
    assert.equal(wakeOfTask({ data: { other: "1" } }), null);
    assert.equal(wakeOfTask({ data: { hum_wake: "not-a-wake" } }), null);
    assert.equal(wakeOfTask({ data: { dataString: "{" } }), null);
    assert.equal(wakeOfTask(null), null);
  });
});

describe("receiveWake", () => {
  it("shows fetched text with sound when it comes in time", async () => {
    const io = phone({ fetch: async () => answer() });
    await receiveWake(fetchWake, io, WAIT);
    assert.equal(io.posted.length, 1);
    assert.equal(io.posted[0]?.identifier, WAKE);
    assert.equal(
      io.posted[0]?.content.title,
      "WO-0042 Conveyor 3 belt slipping",
    );
    assert.equal(io.posted[0]?.content.sound, "default");
  });

  it("opens sealed text without asking the server", async () => {
    const io = phone({ open: async () => sealedText() });
    await receiveWake({ wakeId: WAKE, sealed: "c2VhbGVk" }, io, WAIT);
    assert.equal(io.fetches, 0);
    assert.equal(io.posted[0]?.content.body, "Assigned to you");
  });

  it("fetches when the sealed text doesn't open", async () => {
    const io = phone({
      open: async () => {
        throw new Error("bad key");
      },
      fetch: async () => answer(),
    });
    await receiveWake({ wakeId: WAKE, sealed: "c2VhbGVk" }, io, WAIT);
    assert.equal(io.fetches, 1);
    assert.equal(io.posted[0]?.content.body, "Moved to Ready");
  });

  it("posts the placeholder at once when there is no text to get", async () => {
    const io = phone({ fetch: async () => null });
    const started = Date.now();
    await receiveWake(fetchWake, io, { inTime: 5_000, late: 15_000 });
    assert.ok(Date.now() - started < 1_000);
    assert.deepEqual(
      io.posted.map((n) => n.identifier),
      [PLACEHOLDER_ID],
    );
    assert.equal(io.posted[0]?.content.title, "Hum");
    assert.equal(io.posted[0]?.content.body, "New activity in Hum");
  });

  it("replaces the placeholder in place with late text, silently", async () => {
    const io = phone({ fetch: () => after(45, answer()) });
    await receiveWake(fetchWake, io, WAIT);
    assert.deepEqual(
      io.posted.map((p) => [p.identifier, p.content.sound]),
      [
        [PLACEHOLDER_ID, "default"],
        [PLACEHOLDER_ID, false],
      ],
    );
    assert.equal("vibrate" in (io.posted[1]?.content ?? {}), false);
    assert.deepEqual(io.posted[1]?.content.data, {
      hum_wake: WAKE,
      hum_notification: ROW,
      hum_record_table: "work_order",
      hum_record_id: ORDER,
    });
  });

  it("hands overlapping fallbacks to one native slot even before the tray reflects a post", async () => {
    const io = phone();
    // Neither show updates a fake tray. Native notify owns alert-once on this
    // shared ID, including an empty tray or a tap between these two requests.
    await Promise.all([
      receiveWake(fetchWake, io, WAIT),
      receiveWake({ wakeId: OTHER, sealed: null }, io, WAIT),
    ]);
    assert.deepEqual(
      io.posted.map((p) => [p.identifier, p.content.data.hum_wake]),
      [
        [PLACEHOLDER_ID, WAKE],
        [PLACEHOLDER_ID, OTHER],
      ],
    );
  });

  it("leaves the placeholder when the text is later still", {
    timeout: 2_000,
  }, async () => {
    // The answer comes only once the late window has closed, however slow the machine.
    let arrive = (_value: unknown) => {};
    const io = phone({
      fetch: () =>
        new Promise((resolve) => {
          arrive = resolve;
        }),
    });
    await receiveWake(fetchWake, io, WAIT);
    arrive(answer());
    await after(5, null);
    assert.equal(io.posted.length, 1);
    assert.deepEqual(
      io.posted.map((n) => n.identifier),
      [PLACEHOLDER_ID],
    );
  });

  describe("signed out while the text is on its way", () => {
    const record = (p: PushRequest) => "hum_notification" in p.content.data;

    it("posts the placeholder instead of text that arrives in time", async () => {
      const io = phone({
        fetch: async () => {
          io.account = null;
          return answer();
        },
      });
      await receiveWake(fetchWake, io, WAIT);
      assert.equal(io.posted.filter(record).length, 0);
      assert.deepEqual(
        io.posted.map((n) => n.identifier),
        [PLACEHOLDER_ID],
      );
      assert.equal(io.posted[0]?.content.body, "New activity in Hum");
      assert.equal(io.posted[0]?.content.sound, "default");
    });

    it("asks the native poster to keep an existing placeholder after sign-out", async () => {
      const io = phone({
        open: async () => {
          io.account = null;
          return sealedText();
        },
      });
      await receiveWake({ wakeId: WAKE, sealed: "c2VhbGVk" }, io, WAIT);
      assert.deepEqual(io.posted[0]?.content.data, {
        hum_wake: WAKE,
        hum_keep_placeholder: "1",
      });
      assert.equal(io.posted.filter(record).length, 0);
    });

    it("keeps the placeholder when late text arrives after sign-out", async () => {
      const io = phone({
        fetch: async () => {
          await after(45, null);
          io.account = null;
          return answer();
        },
      });
      await receiveWake(fetchWake, io, WAIT);
      assert.equal(io.posted.filter(record).length, 0);
      assert.deepEqual(
        io.posted.map((n) => n.identifier),
        [PLACEHOLDER_ID],
      );
    });

    it("posts no text when someone signed in again before it came", async () => {
      const io = phone({
        open: async () => {
          io.account = "session-b";
          return sealedText();
        },
      });
      await receiveWake({ wakeId: WAKE, sealed: "c2VhbGVk" }, io, WAIT);
      assert.equal(io.posted.filter(record).length, 0);
      assert.deepEqual(
        io.posted.map((n) => n.identifier),
        [PLACEHOLDER_ID],
      );
    });
  });
});
