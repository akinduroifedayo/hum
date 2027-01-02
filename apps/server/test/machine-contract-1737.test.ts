import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  DAY,
  type Event,
  event,
  type Plant,
  pause,
  startPlant,
} from "./machine-harness.ts";

/**
 * What a gateway written before feed gaps (#1737) is answered, word for word.
 * Each answer here is the one 2d8ee72 gave, on which this file passes too, and
 * version 1 of the API promises 90 days' notice before one changes. Whether
 * such an event is evidence is another question: `machine-evidence-1737.test.ts`.
 */

describe("what an existing gateway is answered", () => {
  let p: Plant;
  before(async () => {
    p = await startPlant();
  });
  after(() => p?.h.close());

  /** The fields it had from the first, without the time. */
  const told = async (feed: string, events: Event[], rest?: string) =>
    (await p.send(feed, events, rest)).map((r) => ({
      event_id: r.event_id,
      result: r.result,
      reason: r.reason,
      message: r.message,
      saved: r.received_at !== null,
      mapping: r.mapping,
      repeated: r.repeated,
    }));
  const accepted = (event_id: string, mapping: number) => ({
    event_id,
    result: "accepted",
    reason: null,
    message: null,
    saved: true,
    mapping,
    repeated: false,
  });
  const wrongUnit = (event_id: string, mapping: number, message: string) => ({
    event_id,
    result: "rejected",
    reason: "unit_wrong",
    message,
    saved: true,
    mapping,
    repeated: false,
  });
  /** What a read says of each, by its ID. */
  const read = async (feed: string, query?: string) =>
    (await p.listed(feed, query))
      .map((e) => [
        e.event_id,
        e.result,
        e.reason,
        e.read_with?.number ?? null,
        e.asset?.id ?? null,
        e.reading,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const celsius = (value = 71.5) => ({ kind: "number", value, unit: "°C" });
  const fahrenheit = (value: number) => ({ kind: "number", value, unit: "°F" });

  it("for a time before the feed was first on", async () => {
    const before = p.now() - 1000;
    await pause();
    const feed = await p.feedOn();
    const events = [
      event("a", before),
      event("b", before, { unit: "°F", value: 160 }),
      event("c", before, { quality: null }),
    ];
    const first = await told(feed.id, events);
    assert.deepEqual(first, [
      accepted("a", 1),
      wrongUnit("b", 1, "Set up in °C, sent in °F."),
      {
        ...accepted("c", 1),
        result: "held",
        reason: "quality_missing",
        message: "It didn’t say if the reading was good.",
      },
    ]);
    assert.deepEqual(
      await told(feed.id, events),
      first.map((r) => ({ ...r, repeated: true })),
    );
    assert.deepEqual(await read(feed.id), [
      ["a", "accepted", null, 1, p.motor, celsius()],
      ["b", "rejected", "unit_wrong", 1, p.motor, null],
      ["c", "held", "quality_missing", 1, p.motor, celsius()],
    ]);
    assert.deepEqual(
      (await read(feed.id, "?result=accepted")).map(([id]) => id),
      ["a"],
    );
  });

  it("for a time the feed was off", async () => {
    const on = await p.feedOn();
    const off = await p.turn(on, "off");
    await pause();
    const during = p.now();
    await pause();
    await p.turn(off, "on");
    assert.deepEqual(await told(on.id, [event("x", during)]), [
      accepted("x", 1),
    ]);
  });

  it("for a time more than 7 days ago, live and as a test", async () => {
    const feed = await p.feedOn();
    const old = p.now() - 8 * DAY;
    const events = [
      event("a", old),
      event("b", old, { unit: "°F" }),
      event("c", old, { quality: "bad" }),
    ];
    for (const rest of ["/test", ""])
      assert.deepEqual(
        (await told(feed.id, events, rest)).map((r) => [
          r.result,
          r.reason,
          r.mapping,
        ]),
        [
          ["accepted", null, 1],
          ["rejected", "unit_wrong", 1],
          ["held", "quality_bad", 1],
        ],
      );
    assert.deepEqual((await read(feed.id))[0], [
      "a",
      "accepted",
      null,
      1,
      p.motor,
      celsius(),
    ]);
  });

  it("for a time before a change of unit and machine, and while the change waited", async () => {
    const { feed, first, between, second } = await p.changed({
      asset_id: p.spare,
      unit: "°F",
    });
    const late = [
      event("a", first),
      event("b", first, { unit: "°F", value: 160 }),
      event("c", between, { unit: "°F", value: 161 }),
      event("d", between),
      event("e", second, { unit: "°F", value: 162 }),
    ];
    assert.deepEqual(await told(feed.id, late), [
      wrongUnit("a", 2, "Set up in °F, sent in °C."),
      accepted("b", 2),
      accepted("c", 2),
      wrongUnit("d", 2, "Set up in °F, sent in °C."),
      accepted("e", 2),
    ]);
    assert.deepEqual(await read(feed.id), [
      ["a", "rejected", "unit_wrong", 2, p.spare, null],
      ["b", "accepted", null, 2, p.spare, fahrenheit(160)],
      ["c", "accepted", null, 2, p.spare, fahrenheit(161)],
      ["d", "rejected", "unit_wrong", 2, p.spare, null],
      ["e", "accepted", null, 2, p.spare, fahrenheit(162)],
    ]);
  });

  it("while a change waits, and once it is turned on", async () => {
    const before = await p.feedOn();
    const [kept] = await told(before.id, [event("kept", p.now())]);
    const first = p.now();
    await pause();
    const waiting = await p.edit(before, { unit: "°F" });
    await pause();
    const refused = {
      event_id: "a",
      result: "refused",
      reason: "signal_not_approved",
      message:
        "Not saved. This signal changed, and an Admin hasn’t turned the change on yet.",
      saved: false,
      mapping: null,
      repeated: false,
    };
    for (const _ of [1, 2])
      assert.deepEqual(
        await told(before.id, [event("a", first), event("kept", 0)]),
        [
          refused,
          {
            ...refused,
            event_id: "kept",
            reason: "event_id_reused",
            message:
              "Not saved. This event_id was already sent with other values.",
          },
        ],
      );
    assert.deepEqual(
      (await read(before.id)).map(([id]) => id),
      ["kept"],
    );
    await p.turn(waiting, "on");
    // The ID is still free, for these values or for others.
    assert.deepEqual(await told(before.id, [event("a", first)]), [
      wrongUnit("a", 2, "Set up in °F, sent in °C."),
    ]);
    assert.equal(kept?.mapping, 1);
  });

  it("when a machine was retired since", async () => {
    const worn = await p.machine("M-306", "Worn Motor");
    const from = await p.changed({ asset_id: p.spare }, worn);
    await p.retire(worn);
    assert.deepEqual(await told(from.feed.id, [event("a", from.first)]), [
      accepted("a", 2),
    ]);
    const old = await p.machine("M-307", "Old Motor");
    const to = await p.changed({ asset_id: old });
    await p.retire(old);
    assert.deepEqual(
      (await told(to.feed.id, [event("b", to.first)])).map((r) => [
        r.result,
        r.reason,
        r.mapping,
      ]),
      [["rejected", "asset_unavailable", 2]],
    );
  });

  it("for a read of a feed or a machine's signals, which its key can't make", async () => {
    const feed = await p.feedOn();
    for (const path of [
      p.at(),
      p.at(`/${feed.id}`),
      p.at(`/${feed.id}/events`),
      `/api/sites/${p.home}/assets/${p.motor}/machine-signals`,
    ]) {
      const { status, body } = await p.ask<{ error: string }>(
        p.gateway(feed.id),
        "GET",
        path,
      );
      assert.deepEqual([status, body.error], [403, "person_only"], path);
    }
  });
});
