import assert from "node:assert/strict";
import test from "node:test";
import { partKitClient } from "../src/part-kit-client.ts";
import {
  type ReservationRequest,
  reservationClient,
} from "../src/reservation-client.ts";
import { ReservationEditor } from "../src/reservation-panel.ts";
import { kitFixture } from "./part-kit-fixture.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";

const host = reservationFixture();
const orderPath = `/api/work-orders/${id(1)}/part-reservations`;
const catalog = {
  parts: host.source.catalog.map((p) => ({
    ...p,
    scope: "local",
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    qr_token: "sample",
    totals: p.storerooms[0]?.totals,
  })),
};
const reserve = {
  kind: "reserve_part" as const,
  reservation_id: id(9),
  part_bin_id: id(5),
  quantity: 3,
};
const saved = {
  id: id(9),
  part_bin_id: id(5),
  work_order_id: id(1),
  requested: 3,
  picked: 0,
  reserved: 1,
  shortage: 2,
};
const load = (
  request: ReservationRequest,
  signal = new AbortController().signal,
) =>
  reservationClient(
    (path, s, body) =>
      path === `/api/sites/${id(2)}/parts`
        ? Promise.resolve(catalog)
        : request(path, s, body),
    () => id(9),
  )(id(2), id(1), signal, () => {});

test("move preview is readable but the HTTP adapter cannot send an unguarded move", async () => {
  const calls: string[] = [];
  const source = await load(async (path, _, body) => {
    calls.push(path);
    if (body?.kind === "move_part_reservation")
      return {
        ...(await host.source.preview(body)),
        review_token: "a".repeat(64),
      };
    return { reservations: host.source.lines };
  });
  const editor = new ReservationEditor(
    {
      ...host,
      source: { ...source, accessibleOrders: host.source.accessibleOrders },
    },
    id(4),
  );
  editor.select(id(3));
  await editor.reviewChange();
  assert.equal(editor.review?.losesReadiness, true);
  assert.ok(editor.review);
  assert.deepEqual(editor.view?.command, editor.review.command);
  const { command } = editor.review;
  assert.ok(command.kind === "move_part_reservation");
  assert.equal(await source.commit(command), "stale");
  await editor.confirmReview(editor.review);
  assert.deepEqual(calls, [orderPath, `${orderPath}/preview`]);
});
test("reserve posts requested demand and reads back the actual shortage", async () => {
  let writes = 0;
  const read = async () =>
    load(async (path, _, body) => {
      // The saved line is short, so the reload asks who could fill it (#1704).
      if (path === `/api/work-orders/${id(1)}/part-shortage-fills`) return null;
      assert.equal(path, orderPath);
      if (!body) return { reservations: writes ? [saved] : [] };
      assert.deepEqual(body, reserve);
      writes++;
      return {
        work_orders: [{ id: id(1), readiness: [], reservations: [saved] }],
      };
    });
  const source = await read();
  assert.equal(await source.commit(reserve), "saved");
  assert.equal((await read()).lines?.[0]?.shortage, 2);
  assert.equal(writes, 1);
});
test("ambiguous reserve checks the same ID without another POST", async () => {
  let writes = 0;
  const source = await load(async (_path, _signal, body) => {
    if (body) {
      writes++;
      throw Error("connection dropped");
    }
    return { reservations: writes ? [saved] : [] };
  });
  const editor = new ReservationEditor({ ...host, source }, null);
  editor.select(id(5));
  editor.quantity = "3";
  await editor.reserveNow();
  assert.ok(editor.uncertain);
  assert.deepEqual(await editor.checkOutcome(), reserve);
  assert.equal(writes, 1);
});
test("reject wrong job, broken totals, absent data and revoked session", async () => {
  for (const raw of [
    null,
    {},
    { reservations: [{ ...saved, work_order_id: id(3) }] },
    { reservations: [{ ...saved, shortage: 0 }] },
  ])
    await assert.rejects(load(async () => raw));
  const abort = new AbortController();
  const source = await load(async () => ({ reservations: [] }), abort.signal);
  abort.abort();
  assert.equal(await source.commit(reserve), "stale");
});
test("missing or malformed review tokens cannot confirm", async () => {
  for (const token of [undefined, 123, "a".repeat(63), "F".repeat(64)]) {
    let writes = 0;
    const source = await load(async (path, _, body) => {
      if (body?.kind === "move_part_reservation" && path.endsWith("/preview"))
        return { ...(await host.source.preview(body)), review_token: token };
      if (body) writes++;
      return { reservations: host.source.lines };
    });
    const editor = new ReservationEditor(
      {
        ...host,
        source: {
          ...source,
          accessibleOrders: host.source.accessibleOrders,
        },
      },
      id(4),
    );
    editor.select(id(3));
    await editor.reviewChange();
    assert.equal(editor.review, null);
    assert.equal(editor.stale, true);
    await editor.reviewChange();
    assert.equal(writes, 0);
  }
});

for (const old of ["allowed", "refused", "aborted"]) {
  test(`a replaced ${old} catalog read cannot change the new offline copy`, async () => {
    let finish!: (answer: unknown) => void;
    const delayed = new Promise<unknown>((done) => {
      finish = done;
    });
    const denied = { error: "not_found" };
    const kit = kitFixture();
    let parts: unknown = catalog;
    const client = reservationClient(
      async (path) =>
        path === orderPath ? { reservations: kit.reservations } : parts,
      () => id(9),
      partKitClient(async () => ({ value: kit })),
    );
    const read = (viewer: string, signal = new AbortController().signal) =>
      client(id(2), id(1), signal, () => {}, viewer);
    const cached = (viewer: string) => client.cached?.(id(2), id(1), viewer);
    await read("priya");
    await read("omar");
    parts = delayed;
    const controller = new AbortController();
    const prior = read("priya", controller.signal);
    if (old === "aborted") controller.abort();
    parts = old === "allowed" ? denied : catalog;
    await read("priya");
    assert.equal(!!cached("priya"), old !== "allowed");
    finish(old === "allowed" ? catalog : denied);
    assert.ok(!(await prior).lostSite);
    assert.equal(!!cached("priya"), old !== "allowed");
    assert.ok(cached("omar"));
  });
}
