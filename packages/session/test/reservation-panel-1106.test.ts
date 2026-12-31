import assert from "node:assert/strict";
import test from "node:test";
import {
  ReservationEditor,
  reservationAccess,
  reservationRows,
} from "../src/reservation-panel.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";

test("hide inaccessible data and suppress offline, locked or forbidden actions", () => {
  const h = reservationFixture();
  assert.equal(reservationAccess({ ...h, may: () => false }), null);
  assert.equal(
    reservationAccess({ ...h, source: { ...h.source, siteId: id(11) } }),
    null,
  );
  for (const host of [
    { ...h, online: false },
    { ...h, order: { ...h.order, status: "cancelled" as const } },
    { ...h, may: (a: string) => a === "readSiteRecords" },
  ]) {
    const access = reservationAccess(host);
    assert.ok(access);
    assert.equal(access.reserve, false);
    assert.equal(reservationRows(access)?.[0]?.allocations[0]?.move, null);
  }
});
test("shows required, held, picked and short quantities separately without counting picked as held", () => {
  const access = reservationAccess(reservationFixture());
  assert.ok(access);
  const row = reservationRows(access)?.[0];
  assert.ok(row);
  assert.equal(row.cover, "Covered 2 of 2");
  assert.deepEqual(
    row.quantities.map(({ label, value }) => [label, value]),
    [
      ["Required", 2],
      ["Held", 1],
      ["Picked", 1],
      ["Short", 0],
    ],
  );
  assert.equal(
    row.quantities.some((q) => q.warning),
    false,
  );
});

test("review all unpicked units and both jobs before one commit", async () => {
  const h = reservationFixture();
  let writes = 0;
  h.source.commit = async () => {
    writes++;
    return "saved";
  };
  const e = new ReservationEditor(h, id(4));
  assert.deepEqual(
    e.view?.options.map((o) => o.value),
    [id(3)],
  );
  e.select(id(3));
  await e.reviewChange();
  assert.equal(writes, 0);
  assert.equal(e.view?.warning, true);
  assert.match(
    e.view?.details.join(" "),
    /WO-1.*After.*1 short.*Not ready.*WO-2/,
  );
  const [first, second] = await Promise.all([
    e.confirmReview(e.review),
    e.confirmReview(e.review),
  ]);
  assert.equal(first?.quantity, 1);
  assert.equal(second, undefined);
  assert.equal(writes, 1);
});
test("stale and unavailable previews do not write", async () => {
  const h = reservationFixture();
  let writes = 0;
  h.source.commit = async () => {
    writes++;
    return "saved";
  };
  const e = new ReservationEditor(h, id(4));
  e.select(id(3));
  await e.reviewChange();
  const old = e.review;
  h.source.preview = async () => null;
  e.select(id(3));
  await e.reviewChange();
  assert.ok(e.stale);
  await e.confirmReview(old);
  assert.equal(writes, 0);
});
test("preserve demand above stock and resolve uncertain save without reposting", async () => {
  const h = reservationFixture();
  let writes = 0;
  h.source.commit = async () => {
    writes++;
    throw Error("timeout");
  };
  h.source.outcome = async () => "saved";
  const e = new ReservationEditor(h, null);
  e.select(id(5));
  e.quantity = "3";
  assert.match(e.view?.details.join(" ") ?? "", /Expected shortage · 2/);
  await e.reserveNow();
  assert.ok(e.uncertain);
  assert.equal(e.quantity, "3");
  assert.equal((await e.checkOutcome())?.reservation_id, id(9));
  assert.equal(writes, 1);
});
test("no destination, no command", () => {
  const h = reservationFixture();
  h.source.accessibleOrders = [];
  const e = new ReservationEditor(h, id(4));
  assert.match(e.view?.details.join(" ") ?? "", /No other open/);
  assert.ok(!e.view?.command);
});
test("a changed destination readiness requires another confirmation", async () => {
  const h = reservationFixture();
  const editor = new ReservationEditor(h, id(4));
  editor.select(id(3));
  let writes = 0;
  h.source.commit = async () => {
    writes++;
    return "saved";
  };
  const original = h.source.preview;
  await editor.reviewChange();
  const old = editor.review;
  h.source.preview = async (command) => {
    const result = await original(command);
    if (!result) return null;
    const source = result.work_orders.find((job) => job.id === id(1));
    if (!source) return null;
    return {
      ...result,
      work_orders: result.work_orders.map((job) =>
        job.id === id(3) ? { ...job, readiness: source.readiness } : job,
      ),
    };
  };
  editor.select(id(3));
  await editor.reviewChange();
  await editor.confirmReview(old);
  assert.equal(writes, 0);
  assert.equal(editor.review?.to.after.ready, false);
  await editor.confirmReview(editor.review);
  assert.equal(writes, 1);
});

test("a stale save discards the move review and refreshes once before another review", async () => {
  const h = reservationFixture();
  let refreshes = 0;
  let attempts = 0;
  h.source.refresh = () => {
    refreshes++;
  };
  h.source.commit = async () => {
    attempts++;
    return "stale";
  };
  const e = new ReservationEditor(h, id(4));
  e.select(id(3));
  await e.reviewChange();
  assert.ok(e.review);
  await e.confirmReview(e.review);
  assert.equal(e.review, null);
  assert.equal(e.stale, true);
  await e.reviewChange();
  assert.equal(refreshes, 1);
  assert.equal(attempts, 1);
  const updated = { ...h, source: { ...h.source, revision: "2" } };
  assert.equal(e.recover({ ...updated, online: false }), null);
  assert.equal(e.recover({ ...updated, may: () => false }), null);
  const removed = e.recover({
    ...updated,
    source: { ...updated.source, accessibleOrders: [] },
  });
  assert.equal(removed?.choice, "");
  assert.equal(removed?.view?.command, null);
  const fresh = e.recover(updated);
  assert.ok(fresh);
  assert.equal(fresh.choice, id(3));
  assert.equal(fresh.review, null);
  await fresh.reviewChange();
  assert.ok(fresh.review);
  assert.equal(attempts, 1);
});
