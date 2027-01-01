import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ReservationEditor,
  type ReservationHost,
} from "../src/reservation-panel.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";
import { HELD } from "./shortage-hum.ts";

// Which button was pressed says what may be sent, never what the editor holds
// by then (#1704). A review once arrived before the phone drew it, and a second
// press on `Review change` saved it. So every step is tried in every state.

type Kind = "fill" | "move" | "reserve";
type Answer = "saved" | "stale" | "unknown";

/** An editor over a source that notes each thing asked of it. */
function setup(kind: Kind) {
  const base = reservationFixture();
  const asked: string[] = [];
  const next: { commit: Answer; outcome: Answer; current: boolean } = {
    commit: "saved",
    outcome: "unknown",
    current: true,
  };
  const { preview } = base.source;
  const line = (of: string, job: string, held: number) => ({
    id: of,
    work_order_id: job,
    part_bin_id: id(5),
    requested: 1,
    picked: 0,
    reserved: held,
    shortage: 1 - held,
  });
  const jobs = (from: number, to: number) => ({
    work_orders: [
      { id: id(3), readiness: [], reservations: [line(HELD, id(3), from)] },
      { id: id(1), readiness: [], reservations: [line(id(4), id(1), to)] },
    ],
  });
  const writes = {
    commit: async () => {
      asked.push("write");
      return next.commit;
    },
    outcome: async () => {
      asked.push("check");
      return next.outcome;
    },
  };
  const host: ReservationHost = {
    ...base,
    source: {
      ...base.source,
      ...writes,
      ...(kind === "fill" && { lines: [line(id(4), id(1), 0)] }),
      current: () => next.current,
      preview: async (command) => {
        asked.push("preview");
        return preview(command);
      },
      refreshReview: async () => {
        asked.push("refresh");
      },
      fills: {
        ...writes,
        failed: false,
        reread: async () => assert.fail("not asked here"),
        sources: [
          {
            demand_id: id(4),
            source_id: HELD,
            part_bin_id: id(5),
            reserved: 1,
            quantity: 1,
            work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
          },
        ],
        preview: async () => {
          asked.push("preview");
          return {
            ...jobs(0, 1),
            before: jobs(1, 0),
            review_token: "a".repeat(64),
          };
        },
      },
    },
  };
  const editor = new ReservationEditor(
    host,
    kind === "move" ? id(4) : null,
    kind === "fill" ? id(6) : null,
  );
  const pick = () =>
    editor.select({ fill: HELD, move: id(3), reserve: id(5) }[kind]);
  pick();
  if (kind === "reserve") editor.quantity = "1";
  return { editor, asked, next, pick };
}
type At = ReturnType<typeof setup>;

const press = {
  review: ({ editor }: At) => editor.reviewChange(),
  confirm: ({ editor }: At) => editor.confirmReview(editor.review),
  check: ({ editor }: At) => editor.checkOutcome(),
  refresh: ({ editor }: At) => editor.refreshReview(),
  reserve: ({ editor }: At) => editor.reserveNow(),
};
type Step = keyof typeof press;
const write = (at: At) =>
  at.editor.kind === "reserve" ? press.reserve(at) : press.confirm(at);

/** How to reach each state, and the only steps that ask for anything in it. */
const states: Record<
  string,
  {
    reach: (at: At) => Promise<unknown>;
    may: (kind: Kind) => Partial<Record<Step, string[]>>;
  }
> = {
  chosen: {
    reach: async () => {},
    may: (kind) =>
      kind === "reserve" ? { reserve: ["write"] } : { review: ["preview"] },
  },
  reviewed: {
    reach: (at) => press.review(at),
    may: (kind) =>
      kind === "reserve" ? { reserve: ["write"] } : { confirm: ["write"] },
  },
  "out of date": {
    reach: async (at) => {
      await press.review(at);
      at.next.commit = "stale";
      await write(at);
      at.next.commit = "saved";
    },
    may: (kind) => (kind === "reserve" ? {} : { refresh: ["refresh"] }),
  },
  "not known to be saved": {
    reach: async (at) => {
      await press.review(at);
      at.next.commit = "unknown";
      await write(at);
      at.next.commit = "saved";
    },
    may: () => ({ check: ["check"] }),
  },
  "checked and not saved": {
    reach: async (at) => {
      await press.review(at);
      at.next.commit = "unknown";
      await write(at);
      at.next.commit = "saved";
      at.next.outcome = "stale";
      await press.check(at);
    },
    may: (kind) => (kind === "reserve" ? {} : { refresh: ["refresh"] }),
  },
  saved: {
    reach: async (at) => {
      await press.review(at);
      await write(at);
    },
    may: () => ({}),
  },
  left: {
    reach: async (at) => {
      await press.review(at);
      at.editor.close();
    },
    may: () => ({}),
  },
};

for (const kind of ["fill", "move", "reserve"] as const)
  describe(`each step of ${kind} (#1704)`, () => {
    for (const [name, { reach, may }] of Object.entries(states))
      for (const step of Object.keys(press) as Step[])
        it(`${step} when ${name}`, async () => {
          const at = setup(kind);
          await reach(at);
          at.asked.length = 0;
          await press[step](at);
          assert.deepEqual(at.asked, may(kind)[step] ?? []);
        });

    it("sends nothing from a source that was replaced", async () => {
      const at = setup(kind);
      await press.review(at);
      at.asked.length = 0;
      at.next.current = false;
      await write(at);
      assert.ok(!at.asked.includes("write"));
    });
  });

for (const kind of ["fill", "move"] as const)
  describe(`the review ${kind} confirms (#1704)`, () => {
    it("is the one on the button, not another with the same figures", async () => {
      const at = setup(kind);
      await press.review(at);
      const old = at.editor.review;
      at.pick();
      await at.editor.confirmReview(old);
      await press.review(at);
      assert.deepEqual(at.editor.review, old);
      assert.notEqual(at.editor.review, old);
      await at.editor.confirmReview(old);
      await at.editor.confirmReview(null);
      assert.deepEqual(at.asked, ["preview", "preview"]);
      const [saved, twice] = await Promise.all([
        press.confirm(at),
        press.confirm(at),
      ]);
      assert.ok(saved);
      assert.equal(twice, undefined);
      assert.deepEqual(at.asked, ["preview", "preview", "write"]);
    });

    it("is written only while the job may still give the part", async () => {
      const at = setup(kind);
      await press.review(at);
      await at.editor.confirmReview(at.editor.review, () => false);
      assert.deepEqual(at.asked, ["preview"]);
      assert.ok(await press.confirm(at));
    });
  });
