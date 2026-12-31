import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reservationClient } from "../src/reservation-client.ts";
import {
  type ChangeAnswer,
  type ReservationChange,
  ReservationEditor,
  type ReservationHost,
} from "../src/reservation-panel.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";
import { partsBody } from "./reservation-http.ts";
import { HELD } from "./shortage-hum.ts";

// #1766. Once a fill or move is sent, everything that asks after it asks after
// that same change, until Hum says it was saved or never can be.

type Kind = "fill" | "move";
const FIRST = "00000000-0000-4000-8000-0000000000a0";
const NEXT = "00000000-0000-4000-8000-0000000000a1";
const TOKEN = "a".repeat(64);

function page(kind: Kind) {
  const base = reservationFixture();
  const asked: ReservationChange[] = [];
  const at = {
    revision: 1,
    answer: "unknown" as ChangeAnswer,
    person: "priya",
    gone: false,
    refreshes: 0,
    ids: 0,
  };
  // The fixture's own reservation, which its preview moves.
  const [held] = base.source.lines ?? [];
  assert.ok(held);
  const line = (of: string, job: string, held: number) => ({
    id: of,
    work_order_id: job,
    part_bin_id: id(5),
    requested: 1,
    picked: 0,
    reserved: held,
    shortage: 1 - held,
  });
  const writes = {
    commit: async () => "unknown" as const,
    outcome: async (command: ReservationChange) => {
      asked.push(command);
      return at.answer;
    },
  };
  /** The page after a load: with `gone`, nothing of the change is left on it. */
  const host = (): ReservationHost => ({
    ...base,
    source: {
      ...base.source,
      ...writes,
      viewerId: at.person,
      revision: String(at.revision),
      newId: () => {
        at.ids++;
        return NEXT;
      },
      lines: at.gone ? [] : [kind === "move" ? held : line(id(4), id(1), 0)],
      accessibleOrders: at.gone ? [] : base.source.accessibleOrders,
      refresh: () => {
        at.refreshes++;
      },
      preview: async (command) => {
        const preview = await base.source.preview(command);
        return preview && { ...preview, review_token: TOKEN };
      },
      fills: {
        ...writes,
        failed: false,
        reread: async () => assert.fail("not asked here"),
        sources: at.gone
          ? []
          : [
              {
                demand_id: id(4),
                source_id: HELD,
                part_bin_id: id(5),
                reserved: 1,
                quantity: 1,
                work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
              },
            ],
        preview: async () => ({
          work_orders: [
            { id: id(3), readiness: [], reservations: [line(HELD, id(3), 0)] },
            { id: id(1), readiness: [], reservations: [line(id(4), id(1), 1)] },
          ],
          before: {
            work_orders: [
              {
                id: id(3),
                readiness: [],
                reservations: [line(HELD, id(3), 1)],
              },
              {
                id: id(1),
                readiness: [],
                reservations: [line(id(4), id(1), 0)],
              },
            ],
          },
          review_token: TOKEN,
        }),
      },
    },
  });
  const sent = async () => {
    const editor = new ReservationEditor(
      host(),
      kind === "move" ? id(4) : null,
      kind === "fill" ? id(6) : null,
      FIRST,
    );
    editor.select(kind === "fill" ? HELD : id(3));
    await editor.reviewChange();
    assert.ok(editor.review);
    await editor.confirmReview(editor.review);
    assert.ok(editor.uncertain && editor.inDoubt);
    return editor;
  };
  const reload = (editor: ReservationEditor) => {
    at.revision++;
    return editor.recover(host());
  };
  return { at, asked, sent, reload, host };
}

for (const kind of ["fill", "move"] as const)
  describe(`a ${kind} in doubt (#1766)`, () => {
    it("is one change, whatever is picked, loaded or left on the page since", async () => {
      const on = page(kind);
      const first = await on.sent();
      const { view } = first;
      await first.checkOutcome();
      const [command] = on.asked;
      assert.ok(command && Object.isFrozen(command));
      assert.equal(command.reservation_id, FIRST);
      assert.equal("review_token" in command && command.review_token, TOKEN);

      first.select("");
      first.quantity = "7";
      on.at.gone = true;
      let editor = first;
      for (let n = 0; n < 3; n++) {
        const next = on.reload(editor);
        assert.ok(next, "it moves to the new load");
        editor = next;
        // Picks set straight on it, past `select`, change nothing either.
        editor.choice = "someone else";
        editor.review = null;
        assert.equal(editor.view, view, "the same sheet");
        await editor.checkOutcome();
      }
      assert.equal(on.asked.length, 4);
      for (const again of on.asked) assert.equal(again, command);
      assert.equal(editor.otherJob, id(3));
    });

    it("starts no review, preview or save over it", async () => {
      const on = page(kind);
      const editor = await on.sent();
      const { review } = editor;
      await editor.reviewChange();
      assert.equal(await editor.confirmReview(review), undefined);
      await editor.refreshReview();
      assert.equal(editor.step, "check");
      assert.equal(on.asked.length, 0);
      assert.equal(on.at.ids, 0);
    });

    it("ends only when Hum says it was saved or never can be", async () => {
      for (const answer of ["unknown", "refused"] as const) {
        const on = page(kind);
        const editor = await on.sent();
        on.at.answer = answer;
        await editor.checkOutcome();
        assert.ok(editor.inDoubt && editor.uncertain && !editor.stale, answer);
        assert.equal(editor.refused, answer === "refused");
        assert.equal(on.at.refreshes, answer === "refused" ? 1 : 0);
        assert.equal(on.reload(editor)?.refused, answer === "refused");
      }
      const on = page(kind);
      const editor = await on.sent();
      on.at.answer = "stale";
      await editor.checkOutcome();
      assert.ok(!editor.inDoubt && editor.stale);
      const next = on.reload(editor);
      assert.ok(next && !next.inDoubt);
      assert.equal(next.id, NEXT, "a new change has a new ID");
    });

    it("never passes to another person, site or job", async () => {
      const on = page(kind);
      const editor = await on.sent();
      assert.ok(editor.awaits(on.host()));
      on.at.person = "omar";
      assert.equal(on.reload(editor), null);
      assert.ok(!editor.awaits(on.host()));
      on.at.person = "priya";
      const host = on.host();
      for (const other of [
        { ...host, source: { ...host.source, siteId: id(8) } },
        { ...host, order: { ...host.order, id: id(8) } },
      ]) {
        assert.equal(editor.recover(other), null);
        assert.ok(!editor.awaits(other));
      }
    });
  });

for (const [name, answer, moved, said] of [
  ["retires it", { outcome: "not_saved" }, false, "stale"],
  ["has it", { outcome: "saved" }, false, "saved"],
  ["is older, and shows it moved", null, true, "saved"],
  ["is older, and doesn't", null, false, "refused"],
  ["says something else", { outcome: "perhaps" }, false, "refused"],
] as const)
  it(`a move asked after on a Hum that ${name}: ${said} (#1766)`, async () => {
    const base = reservationFixture();
    const sent: string[] = [];
    const load = reservationClient(
      async (path, _signal, body) => {
        if (path.endsWith("/parts")) return partsBody(base);
        if (body) {
          sent.push(path);
          return path.endsWith("/resolve") ? answer : assert.fail(path);
        }
        return {
          reservations: !path.includes(id(3))
            ? base.source.lines
            : moved
              ? [
                  {
                    id: id(9),
                    work_order_id: id(3),
                    moved_from_id: id(4),
                    part_bin_id: id(5),
                    requested: 1,
                    reserved: 1,
                    picked: 0,
                    shortage: 0,
                  },
                ]
              : [],
        };
      },
      () => id(9),
    );
    const source = await load(
      id(2),
      id(1),
      new AbortController().signal,
      () => {},
    );
    assert.equal(
      await source.outcome({
        kind: "move_part_reservation",
        reservation_id: id(9),
        source_id: id(4),
        destination_work_order_id: id(3),
        quantity: 1,
      }),
      said,
    );
    assert.equal(sent.length, 1, "it is asked after, never sent again");
  });
