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
  let outsider: string;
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
    outsider = await h.person("Example Outside Planner");
    await h.createSite("Example Packaging", [outsider], ["Planner"]);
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
    for (const who of [planner, other, viewer, outsider, h.admin])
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

      const resolveUrl = (path: string) => `${path}/resolve`;
      const rows = async (id: unknown) =>
        (
          await h.pool.query(
            "SELECT person_id, site_id, outcome FROM sync_change WHERE record_id = $1",
            [id],
          )
        ).rows;
      const idOf = (body: Record<string, unknown>) =>
        kind === "fill" ? body.fill_id : body.reservation_id;
      /** The change as it was sent, and where, for asking Hum directly. */
      const inTransit = async () => {
        const s = await scene(kind);
        const { first } = await s.inDoubt();
        const path = s.sent.find((c) => c.body.review_token)?.path;
        assert.ok(path);
        const ask = (who = planner, body = first.body, at = path) =>
          send(who, "POST", resolveUrl(at), body);
        return { s, first, path, ask };
      };

      it("asked twice, or twice at once, it gives one answer and keeps one row", async () => {
        const { s, first, ask } = await inTransit();
        const both = await inOrder([() => ask(), () => ask()]);
        const again = await ask();
        for (const { status, json } of [...both, again])
          assert.deepEqual([status, json], [200, { outcome: "not_saved" }]);
        assert.equal((await rows(idOf(first.body))).length, 1);
        assert.deepEqual(await s.stock(), s.before);

        const t = await inTransit();
        const sends = await inOrder([
          () => t.first.deliver(),
          () => t.first.deliver(),
        ]);
        assert.deepEqual(
          sends.map((a) => a.status),
          [200, 200],
        );
        for (let n = 0; n < 2; n++)
          assert.deepEqual((await t.ask()).json, { outcome: "saved" });
        assert.equal((await rows(idOf(t.first.body))).length, 0);
        assert.deepEqual(await t.s.stock(), t.s.applied);
      });

      for (const [name, resolvesFirst] of [
        ["the ask first", true],
        ["the save first", false],
      ] as const)
        it(`50 races, ${name}: the answer and the stock agree`, async () => {
          for (let n = 0; n < 50; n++) {
            const { s, first, ask } = await inTransit();
            const pair = [() => ask(), () => first.deliver()];
            const done = await inOrder(resolvesFirst ? pair : pair.reverse());
            const [asked, late] = resolvesFirst ? done : done.reverse();
            assert.deepEqual(asked?.json, {
              outcome: resolvesFirst ? "not_saved" : "saved",
            });
            assert.equal(late?.status, resolvesFirst ? 409 : 200);
            assert.deepEqual(
              await s.stock(),
              resolvesFirst ? s.before : s.applied,
            );
          }
        });

      it("50 races let go together: the answer and the stock agree, whoever wins", async (t) => {
        const seen = { saved: 0, not_saved: 0 };
        for (let n = 0; n < 50; n++) {
          const { s, first, ask } = await inTransit();
          const pair = [() => ask(), () => first.deliver()];
          if (n % 2) pair.reverse();
          const done = await Promise.all(pair.map((go) => go()));
          const [asked, late] = n % 2 ? done.reverse() : done;
          const outcome = asked?.json.outcome as keyof typeof seen;
          seen[outcome]++;
          assert.equal(late?.status, outcome === "saved" ? 200 : 409);
          assert.deepEqual(
            await s.stock(),
            outcome === "saved" ? s.applied : s.before,
          );
        }
        assert.equal(seen.saved + seen.not_saved, 50);
        t.diagnostic(
          `${kind}: the ask won ${seen.not_saved}, the save ${seen.saved}`,
        );
      });

      it("settles only the asker's own: another person's change still saves", async () => {
        const { s, first, ask } = await inTransit();
        assert.deepEqual((await ask(other)).json, { outcome: "not_saved" });
        assert.deepEqual(
          (await rows(idOf(first.body))).map((r) => r.person_id),
          [other],
        );
        assert.equal((await first.deliver()).status, 200);
        assert.deepEqual(await s.stock(), s.applied);
        // Saved, it still tells nobody else that the id is in use.
        assert.deepEqual((await ask(other)).json, { outcome: "not_saved" });
        assert.deepEqual((await ask()).json, { outcome: "saved" });
      });

      it("answers another site nothing, and a reader only about their own", async () => {
        const { s, first, ask } = await inTransit();
        const gone = await ask(outsider);
        assert.deepEqual([gone.status, gone.json.error], [404, "not_found"]);
        assert.equal((await rows(idOf(first.body))).length, 0);
        const theirs = { outcome: "not_saved" };
        assert.deepEqual((await ask(viewer)).json, theirs);
        assert.equal((await first.deliver()).status, 200, "it isn't theirs");
        assert.deepEqual(await s.stock(), s.applied);
        assert.deepEqual((await ask(viewer)).json, theirs, "nor told of it");
        assert.deepEqual((await ask()).json, { outcome: "saved" });
      });

      const roles = (list: string[]) =>
        withActor(h.pool, h.admin, async (tx) => {
          const { rows } = await tx.client.query(
            "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
            [siteId, planner],
          );
          await updateRecord(tx, "site_member", rows[0].id, { roles: list });
        });

      it("is settled for someone whose role went, and stays so when it is back", async () => {
        const { s, first, ask } = await inTransit();
        const kept = await inTransit();
        assert.equal((await kept.first.deliver()).status, 200);
        const third = await inTransit();
        await roles(["Viewer"]);
        try {
          const no = await first.deliver();
          assert.deepEqual([no.status, no.json.error], [403, "role_refused"]);
          assert.deepEqual((await ask()).json, { outcome: "not_saved" });
          assert.deepEqual((await kept.ask()).json, { outcome: "saved" });
          assert.deepEqual((await third.ask()).json, { outcome: "not_saved" });
        } finally {
          await roles(["Planner"]);
        }
        for (const late of [first, third.first])
          assert.equal((await late.deliver()).status, 409);
        assert.deepEqual(await s.stock(), s.before);
        assert.deepEqual(await third.s.stock(), third.s.before);
        assert.deepEqual(await kept.s.stock(), kept.s.applied);
      });

      /** What a phone queued: its own name for the change, and a new place. */
      const pushed = async (
        who: string,
        change_id: string,
        record_id: string,
      ) =>
        (
          await send(who, "POST", "/api/sync/push", {
            changes: [
              {
                change_id,
                table: "location",
                record_id,
                site_id: siteId,
                op: "create",
                fields: { name: `Example place ${change_id.slice(-6)}` },
                base: {},
                made_at: new Date().toISOString(),
              },
            ],
          })
        ).json;
      type Pushed = { receipts: { outcome: string; replayed?: boolean }[] };

      it("is no phone's change: one with the same id is answered for itself", async () => {
        const { s, first, ask } = await inTransit();
        await ask();
        const id = String(idOf(first.body));
        const { receipts: results } = (await pushed(other, id, id)) as Pushed;
        assert.equal(results[0]?.replayed, undefined);
        assert.equal(results[0]?.outcome, "applied", JSON.stringify(results));
        assert.equal((await first.deliver()).status, 409);
        assert.deepEqual(await s.stock(), s.before);
        const pull = await send(planner, "POST", "/api/sync/pull", {
          cursors: {},
        });
        assert.equal(pull.status, 200);
        assert.doesNotMatch(JSON.stringify(pull.json), /retire/);
      });

      it("can't be retired by a phone's change that takes its name", async () => {
        for (const who of [other, planner]) {
          const { s, first, ask } = await inTransit();
          const name = `part-change-retired:${
            kind === "fill"
              ? "work_order_part_fill"
              : "work_order_part_reservation"
          }:${planner}:${idOf(first.body)}`;
          const { receipts: results } = (await pushed(
            who,
            name,
            randomUUID(),
          )) as Pushed;
          assert.equal(results[0]?.outcome, "applied");
          const asked = await ask();
          assert.equal(asked.status, 404, "Hum doesn't claim it was settled");
          assert.equal((await first.deliver()).status, 200);
          assert.deepEqual(await s.stock(), s.applied);
          assert.deepEqual((await ask()).json, { outcome: "saved" });
        }
      });

      it("keeps no row for a change no save could have been", async () => {
        const { s, first, ask, path } = await inTransit();
        const lines =
          kind === "fill"
            ? ["demand_id", "source_id"]
            : ["source_id", "destination_work_order_id"];
        for (const key of lines) {
          const { status } = await ask(planner, {
            ...first.body,
            [key]: randomUUID(),
          });
          assert.equal(status, 404, key);
        }
        const elsewhere = path.replace(s.here.id, s.there.id);
        assert.equal((await ask(planner, first.body, elsewhere)).status, 404);
        assert.equal(
          (await ask(planner, { ...first.body, quantity: 0 })).status,
          400,
        );
        assert.equal((await rows(idOf(first.body))).length, 0);
      });

      it("shows no review for one that was retired", async () => {
        const { first, ask, path } = await inTransit();
        await ask();
        const { review_token: _, ...unreviewed } = first.body;
        const again = await send(
          planner,
          "POST",
          `${path}/preview`,
          unreviewed,
        );
        assert.deepEqual(
          [again.status, again.json.error],
          [409, "part_reservation_review_required"],
        );
      });

      it("leaves nothing in the audit trail, the inbox or an event", async () => {
        const { ask } = await inTransit();
        const count = async () =>
          (
            await h.pool.query(
              `SELECT (SELECT count(*)::int FROM audit_entry) AS audit,
                      (SELECT count(*)::int FROM hum_event) AS events,
                      (SELECT count(*)::int FROM sync_conflict) AS conflicts`,
            )
          ).rows[0];
        const before = await count();
        assert.equal((await ask()).status, 200);
        assert.deepEqual(await count(), before);
      });

      it("is settled even after the other job is cancelled", async () => {
        const { s, first, ask } = await inTransit();
        const status = (to: string) =>
          withActor(h.pool, h.admin, async (tx) => {
            await tx.client.query(
              "SELECT set_config('hum.reason', 'Example change', true)",
            );
            await updateRecord(tx, "work_order", s.there.id, { status: to });
          });
        await status("cancelled");
        assert.deepEqual((await ask()).json, { outcome: "not_saved" });
        assert.equal((await first.deliver()).status, 409);
        assert.equal((await s.stock()).changes, 0);
      });
    });
});
