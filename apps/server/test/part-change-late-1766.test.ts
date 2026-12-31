import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  ReservationEditor,
  type ReservationHost,
  type ReservationRequest,
  type ReservationSource,
  reservationClient,
  type WorkOrderDetail,
} from "@hum/session";
import { lockPartReservations } from "../src/part-reservation-store.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1766. A Fill or Move whose request is still on its way when the person asks
// after it. The sheet, the client, Hum and PostgreSQL are the real ones; only
// when the request arrives is the test's own.

interface Line {
  id: string;
  requested: number;
  reserved: number;
  shortage: number;
}
type Kind = "fill" | "move";
type Answer = { status: number; json: Record<string, unknown> };

describe("a part change that arrives late (#1766)", () => {
  let h: SyncHarness;
  let planner: string;
  let other: string;
  let viewer: string;
  let siteId: string;
  let place: string;
  let seals = 0;
  const tokens = new Map<string, string>();

  async function send(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> {
    const response = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      json: (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >,
    };
  }
  async function api<T>(method: string, path: string, body?: unknown) {
    const { status, json } = await send(planner, method, path, body);
    assert.ok(status < 300, `${method} ${path}: ${status}`);
    return json as T;
  }
  const job = async (title: string) =>
    (
      await api<WorkOrderDetail>("POST", `/api/sites/${siteId}/work-orders`, {
        asset_id: null,
        location_id: place,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      })
    ).work_order;
  const parts = (order: string) =>
    `/api/work-orders/${order}/part-reservations`;
  const reserve = async (order: string, part_bin_id: string) => {
    const reservation_id = randomUUID();
    await api("POST", parts(order), {
      kind: "reserve_part",
      reservation_id,
      part_bin_id,
      quantity: 1,
    });
    return reservation_id;
  };

  /** Standby holds the one seal. For a fill, the pump already asks for one. */
  async function scene(kind: Kind) {
    const name = `Example seal ${++seals}`;
    const { part, shelf } = await withActor(h.pool, h.admin, async (tx) => {
      const store = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name,
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: store.id,
        name: "A01",
      });
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id = $1",
        [siteId],
      );
      const part = await createRecord(tx, "part", {
        site_id: siteId,
        organisation_id: rows[0].organisation_id,
        name,
        code: `SEAL-${seals}`,
        stock_unit: "each",
      });
      const shelf = await createRecord(tx, "part_bin", {
        site_id: siteId,
        storeroom_id: store.id,
        bin_id: bin.id,
        part_id: part.id,
        on_hand: 1,
      });
      return { part: part.id, shelf: shelf.id };
    });
    const standby = await job("Example standby service");
    const pump = await job("Example pump repair");
    const source_id = await reserve(standby.id, shelf);
    if (kind === "fill") await reserve(pump.id, shelf);
    /** A fill is made from the job that is short; a move from the one that holds. */
    const [here, there] = kind === "fill" ? [pump, standby] : [standby, pump];

    const cover = async (order: string) =>
      (
        await api<{ reservations: Line[] }>("GET", parts(order))
      ).reservations.map((l) => [l.requested, l.reserved, l.shortage]);
    const met = async (order: string) => {
      const { rows } = await h.pool.query(
        "SELECT parts_kitted_stock_met AS met FROM work_order WHERE id = $1",
        [order],
      );
      return rows[0].met;
    };
    const stock = async () => ({
      standby: await cover(standby.id),
      pump: await cover(pump.id),
      enough: [await met(standby.id), await met(pump.id)],
      bin: (
        await h.pool.query(
          "SELECT on_hand::float8, reserved::float8 FROM part_bin WHERE id = $1",
          [shelf],
        )
      ).rows[0],
      changes: Number(
        (
          await h.pool.query(
            kind === "fill"
              ? "SELECT count(*) AS n FROM work_order_part_fill WHERE work_order_id = $1"
              : "SELECT count(*) AS n FROM work_order_part_reservation WHERE work_order_id = $1 AND moved_from_id IS NOT NULL",
            [pump.id],
          )
        ).rows[0].n,
      ),
    });
    const before = await stock();
    const applied = {
      standby: [[1, 0, 1]],
      pump: [[1, 1, 0]],
      enough: [false, true],
      bin: { on_hand: 1, reserved: 1 },
      changes: 1,
    };

    /** Requests held on their way, each delivered when the test says. */
    const inTransit: {
      body: Record<string, unknown>;
      deliver: () => Promise<Answer>;
    }[] = [];
    const net = { hold: true, down: false, who: planner };
    const sent: { path: string; body: Record<string, unknown> }[] = [];
    const request: ReservationRequest = async (path, _signal, raw) => {
      const body = raw as unknown as Record<string, unknown> | undefined;
      if (body) sent.push({ path, body });
      if (net.down) throw Error("no connection");
      const write = body && !/\/(preview|resolve)$/.test(path);
      if (write && net.hold) {
        const who = net.who;
        inTransit.push({ body, deliver: () => send(who, "POST", path, body) });
        throw Error("no answer");
      }
      const { status, json } = await send(
        net.who,
        body ? "POST" : "GET",
        path,
        body,
      );
      if (status >= 500) throw Error("server");
      return status < 300 ? json : null;
    };
    const load = reservationClient(request, randomUUID);
    /** What a stock reload gives the page: a new source, with a new revision. */
    const open = async (): Promise<ReservationHost> => {
      const source: ReservationSource = {
        ...(await load(
          siteId,
          here.id,
          new AbortController().signal,
          () => {},
          planner,
          true,
        )),
        viewerId: planner,
        accessibleOrders: [here, there],
      };
      return {
        order: here,
        source,
        online: true,
        may: () => true,
        open: () => {},
      } as ReservationHost;
    };
    /** The sheet as opened from the page, with the other job picked. */
    const sheet = async () => {
      const editor = new ReservationEditor(
        await open(),
        kind === "move" ? source_id : null,
        kind === "fill" ? part : null,
      );
      editor.select(kind === "fill" ? source_id : there.id);
      return editor;
    };
    /** Reads the parts again, as the page does after a refusal or a sync. */
    const reload = async (editor: ReservationEditor) => {
      const next = editor.recover(await open());
      assert.ok(next, "the sheet stays");
      return next;
    };
    const review = async (editor: ReservationEditor) => {
      await editor.reviewChange();
      assert.ok(editor.review, "a review shows");
    };
    /** Reviewed and confirmed, and the request is on its way. */
    const inDoubt = async () => {
      const editor = await sheet();
      await review(editor);
      assert.equal(await editor.confirmReview(editor.review), undefined);
      assert.equal(told(editor), "Check outcome");
      const first = inTransit[0];
      assert.ok(first);
      net.hold = false;
      return { editor, first };
    };
    /** Check outcome, then the page's own reload. */
    const checked = async (editor: ReservationEditor) => {
      assert.equal(await editor.checkOutcome(), undefined);
      assert.equal(told(editor), "Refresh", "Hum says it wasn't saved");
      const next = await reload(editor);
      assert.notEqual(next.id, editor.id, "a new change has a new ID");
      return next;
    };
    return {
      ...{ here, there, standby, pump, shelf, source_id, part },
      ...{ before, applied, stock, net, sent, inTransit },
      ...{ open, sheet, reload, review, inDoubt, checked },
    };
  }

  /** What the sheet's button says, which is what the person was last told. */
  function told(editor: ReservationEditor) {
    return {
      refresh: "Refresh",
      check: "Check outcome",
      reserve: "Reserve",
      review: "Review",
    }[editor.step];
  }
  /** `Cancel`, which works only when nothing sent is in doubt. */
  function cancel(editor: ReservationEditor) {
    assert.ok(!editor.busy && !editor.uncertain, "Cancel works");
    editor.close();
  }
  /** Sends that wait on the site's lock, let go in the order they came. */
  async function inOrder<T>(sends: (() => Promise<T>)[]): Promise<T[]> {
    const gate = await h.pool.connect();
    const going: Promise<T>[] = [];
    try {
      await gate.query("BEGIN");
      await lockPartReservations({ client: gate, actor: h.admin }, siteId);
      for (const send of sends) {
        going.push(send());
        for (let n = 0; ; n++) {
          const { rows } = await gate.query(
            `SELECT count(*)::int AS n FROM pg_locks w JOIN pg_locks own
               USING (locktype, classid, objid, objsubid)
             WHERE own.pid = pg_backend_pid() AND own.granted
               AND w.locktype = 'advisory' AND NOT w.granted`,
          );
          if (rows[0].n >= going.length) break;
          assert.ok(n < 500, "it never waited");
          await new Promise((r) => setTimeout(r, 5));
        }
      }
    } finally {
      await gate.query("ROLLBACK");
      gate.release();
    }
    return Promise.all(going);
  }

  before(async () => {
    h = await startSyncHarness();
    planner = await h.person("Example Planner");
    other = await h.person("Example Second Planner");
    viewer = await h.person("Example Viewer");
    const site = await h.createSite(
      "Example Assembly",
      [planner, other],
      ["Planner"],
    );
    siteId = site.id;
    place = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: siteId,
        person_id: viewer,
        roles: ["Viewer"],
      });
      return (
        await createRecord(tx, "location", {
          site_id: siteId,
          name: "Example Line",
        })
      ).id;
    });
    for (const who of [planner, other, viewer, h.admin])
      tokens.set(who, (await h.signIn(who)).token);
    // Reserved counts as kitted, so readiness follows each change here.
    const kitting = await send(
      h.admin,
      "PUT",
      `/api/sites/${siteId}/part-kitting`,
      { allow_reserved_as_kitted: true },
    );
    assert.equal(kitting.status, 200, JSON.stringify(kitting.json));
  });
  after(() => h.close());

  for (const kind of ["fill", "move"] as const)
    describe(kind, () => {
      it("a: checked, cancelled, then delivered: nothing changes", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        cancel(await s.checked(editor));
        const late = await first.deliver();
        assert.deepEqual(await s.stock(), s.before);
        assert.equal(late.status, 409);
      });

      it("b: checked, reviewed again, cancelled, then delivered: nothing changes", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const second = await s.checked(editor);
        await s.review(second);
        cancel(second);
        const late = await first.deliver();
        assert.deepEqual(await s.stock(), s.before);
        assert.equal(late.status, 409);
      });

      it("c: the second is saved, then the first delivered: one change, the second's", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const second = await s.checked(editor);
        await s.review(second);
        assert.ok(await second.confirmReview(second.review), "saved");
        const late = await first.deliver();
        assert.deepEqual(await s.stock(), s.applied);
        assert.equal(late.status, 409);
      });

      it("c: the first is delivered, then the second saved: one change, the second's", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const second = await s.checked(editor);
        await s.review(second);
        const late = await first.deliver();
        assert.deepEqual(await s.stock(), s.before);
        assert.equal(late.status, 409);
        assert.ok(await second.confirmReview(second.review), "saved");
        assert.deepEqual(await s.stock(), s.applied);
      });

      it("d: delivered before the check: it says saved", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        assert.equal((await first.deliver()).status, 200);
        assert.ok(await editor.checkOutcome(), "saved");
        assert.deepEqual(await s.stock(), s.applied);
      });

      it("d: delivered while the check holds the lock: nothing changes", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const [, late] = await inOrder<unknown>([
          () => editor.checkOutcome(),
          () => first.deliver(),
        ]);
        assert.equal(told(editor), "Refresh");
        assert.deepEqual(await s.stock(), s.before);
        assert.equal((late as Answer).status, 409);
      });

      it("d: checked while the delivery holds the lock: it says saved", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const [late, saved] = await inOrder<unknown>([
          () => first.deliver(),
          () => editor.checkOutcome(),
        ]);
        assert.equal((late as Answer).status, 200);
        assert.ok(saved, "saved");
        assert.deepEqual(await s.stock(), s.applied);
      });

      it("stays refused when the figures change and come back", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        cancel(await s.checked(editor));
        const order = (on_order: number) =>
          withActor(h.pool, h.admin, (tx) =>
            updateRecord(tx, "part_bin", s.shelf, { on_order }),
          );
        await order(3);
        assert.equal((await first.deliver()).status, 409);
        await order(0);
        assert.equal((await first.deliver()).status, 409);
        assert.deepEqual(await s.stock(), s.before);
      });

      it("refused at first, it can't be saved by another copy once the figures return", async () => {
        const s = await scene(kind);
        s.net.hold = false;
        const editor = await s.sheet();
        await s.review(editor);
        const order = (on_order: number) =>
          withActor(h.pool, h.admin, (tx) =>
            updateRecord(tx, "part_bin", s.shelf, { on_order }),
          );
        await order(3);
        assert.equal(await editor.confirmReview(editor.review), undefined);
        assert.equal(told(editor), "Refresh");
        await order(0);
        const copy = s.sent.find((c) => c.body.review_token);
        assert.ok(copy);
        const late = await send(planner, "POST", copy.path, copy.body);
        assert.deepEqual(await s.stock(), s.before);
        assert.equal(late.status, 409);
      });

      it("e: a stock reload keeps the same change to check, whatever the parts say now", async () => {
        const s = await scene(kind);
        const { editor, first } = await s.inDoubt();
        const moved = await s.reload(editor);
        assert.equal(told(moved), "Check outcome");
        assert.equal(moved.id, editor.id);
        assert.equal((await first.deliver()).status, 200);
        // The shortage it filled, or the hold it moved, is gone from this load.
        const again = await s.reload(moved);
        assert.equal(told(again), "Check outcome");
        assert.ok(await again.checkOutcome(), "saved");
        assert.deepEqual(await s.stock(), s.applied);
      });

      for (const way of ["signed out", "restarted"] as const)
        it(`e: ${way} with it in doubt: nothing was said, and it changes stock once at most`, async () => {
          const s = await scene(kind);
          const { editor, first } = await s.inDoubt();
          assert.equal(told(editor), "Check outcome", "the last thing said");
          if (way === "signed out") {
            const out = await send(planner, "POST", "/api/auth/sign-out", {});
            const late = await first.deliver();
            tokens.set(planner, (await h.signIn(planner)).token);
            assert.ok(out.status < 300, `signed out: ${out.status}`);
            assert.equal(late.status, 401);
            assert.deepEqual(await s.stock(), s.before);
          } else {
            assert.equal((await first.deliver()).status, 200);
            assert.deepEqual(await s.stock(), s.applied);
          }
        });
    });
});
