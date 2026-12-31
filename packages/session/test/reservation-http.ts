import assert from "node:assert/strict";
import type { ReservationClient } from "../src/reservation-client.ts";
import {
  ReservationEditor,
  type ReservationHost,
} from "../src/reservation-panel.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";

export const partsBody = (host: ReservationHost) => ({
  parts: host.source.catalog.map((p) => ({
    ...p,
    scope: "local",
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    qr_token: "sample",
    totals: p.storerooms[0]?.totals,
  })),
});

export async function checkReviewedMove(
  factory: (fetchImpl: typeof fetch) => ReservationClient | undefined,
) {
  const host = reservationFixture();
  const path = (n: number) => `/api/work-orders/${id(n)}/part-reservations`;
  const posts: unknown[] = [];
  let refreshes = 0;
  let target: unknown;
  const load = factory(async (url, init) => {
    const endpoint = new URL(String(url), "https://example.invalid").pathname;
    if (endpoint.endsWith("/parts")) return Response.json(partsBody(host));
    if (!init?.body)
      return Response.json(
        endpoint === path(3) ? target : { reservations: host.source.lines },
      );
    const body = JSON.parse(String(init.body));
    if (endpoint.endsWith("/resolve"))
      return Response.json({
        outcome: JSON.stringify(target ?? null).includes(body.reservation_id)
          ? "saved"
          : "not_saved",
      });
    posts.push({ endpoint, body });
    const preview = await host.source.preview(body);
    assert.ok(preview);
    if (endpoint.endsWith("/preview"))
      return Response.json({
        ...preview,
        review_token: (posts.length === 1 ? "a" : "b").repeat(64),
      });
    if (posts.length === 2)
      return Response.json(
        { error: "part_reservation_review_required" },
        { status: 409 },
      );
    target = {
      reservations: preview.work_orders[1]?.reservations.map((r) => ({
        ...r,
        moved_from_id: id(4),
      })),
    };
    if (posts.length === 6) throw Error("lost response");
    return Response.json({
      work_orders: [
        preview.work_orders[0],
        { id: id(3), readiness: [], ...(target as object) },
      ],
    });
  });
  assert.ok(load);
  const open = async (n: number, rejected?: ReservationEditor) => {
    const live = await load(id(2), id(1), new AbortController().signal, () => {
      refreshes++;
    });
    const updated = {
      ...host,
      source: {
        ...live,
        newId: () => id(n),
        accessibleOrders: host.source.accessibleOrders,
      },
    };
    const e = rejected
      ? rejected.recover(updated)
      : new ReservationEditor(updated, id(4));
    assert.ok(e);
    if (!rejected) e.select(id(3));
    assert.equal(e.choice, id(3));
    assert.equal(Boolean(e.review), false);
    await e.reviewChange();
    assert.ok(e.review);
    assert.deepEqual(e.view?.command, e.review.command);
    return e;
  };
  const first = await open(7);
  await first.confirmReview(first.review);
  assert.equal(first.stale, true);
  assert.equal(first.review, null);
  assert.equal(refreshes, 1);
  await first.reviewChange();
  assert.equal(posts.length, 2);
  const fresh = await open(8, first);
  assert.equal(posts.length, 3);
  assert.equal(
    (await fresh.confirmReview(fresh.review))?.reservation_id,
    id(8),
  );
  const uncertain = await open(9);
  await uncertain.confirmReview(uncertain.review);
  assert.equal(uncertain.uncertain, true);
  assert.equal((await uncertain.checkOutcome())?.reservation_id, id(9));
  assert.equal(refreshes, 1);
  assert.deepEqual(
    posts,
    [7, 8, 9].flatMap((n) => {
      const body = {
        kind: "move_part_reservation",
        reservation_id: id(n),
        quantity: 1,
        source_id: id(4),
        destination_work_order_id: id(3),
      };
      return [
        { endpoint: `${path(1)}/preview`, body },
        {
          endpoint: path(1),
          body: { ...body, review_token: (n === 7 ? "a" : "b").repeat(64) },
        },
      ];
    }),
  );
}
