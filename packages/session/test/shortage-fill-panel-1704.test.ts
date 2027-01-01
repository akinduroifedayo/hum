import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ReservationRequest,
  reservationClient,
} from "../src/reservation-client.ts";
import {
  ReservationEditor,
  type ReservationHost,
  reservationAccess,
  reservationOther,
  reservationRows,
} from "../src/reservation-panel.ts";
import { readinessOf } from "../src/work-order-readiness.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";
import { partsBody } from "./reservation-http.ts";

// The pump repair (1) lacks the one filter that the vent repair (3) holds.
const SHORT = id(4);
const HELD = "00000000-0000-4000-8000-0000000000a1";
const path = `/api/work-orders/${id(1)}/part-shortage-fills`;
const line = (of: string, job: string, reserved: number) => ({
  id: of,
  work_order_id: job,
  part_bin_id: id(5),
  requested: 1,
  picked: 0,
  reserved,
  shortage: 1 - reserved,
});

/** A Hum that keeps receipts, as the server does. */
function server() {
  const base = reservationFixture();
  const calls: { path: string; body?: Record<string, unknown> }[] = [];
  const at = {
    pump: 0,
    vent: 1,
    review: 0,
    receipts: new Set<unknown>(),
    lose: false,
    late: false,
  };
  const jobs = (pump: number, vent: number) => ({
    work_orders: [
      {
        id: id(3),
        readiness: readinessOf({ parts_kitted: { met: vent > 0 } }),
        reservations: [line(HELD, id(3), vent)],
      },
      {
        id: id(1),
        readiness: readinessOf({ parts_kitted: { met: pump > 0 } }),
        reservations: [line(SHORT, id(1), pump)],
      },
    ],
  });
  const token = () => String(at.review).padStart(64, "0");
  const request: ReservationRequest = async (url, _, raw) => {
    const body = raw as Record<string, unknown> | undefined;
    calls.push({ path: url, ...(body && { body }) });
    if (url.endsWith("/parts")) return partsBody(base);
    if (url.endsWith("/part-reservations"))
      return { reservations: [line(SHORT, id(1), at.pump)] };
    if (!body)
      return {
        sources:
          at.vent > 0 && at.pump === 0
            ? [
                {
                  demand_id: SHORT,
                  source_id: HELD,
                  part_bin_id: id(5),
                  reserved: 1,
                  quantity: 1,
                  work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
                },
              ]
            : [],
      };
    if (url.endsWith("/resolve"))
      return { outcome: at.receipts.has(body.fill_id) ? "saved" : "not_saved" };
    if (at.receipts.has(body.fill_id))
      return url.endsWith("/preview")
        ? { ...jobs(at.pump, at.vent), before: jobs(at.pump, at.vent) }
        : jobs(at.pump, at.vent);
    if (at.vent < 1) return null;
    if (url.endsWith("/preview"))
      return { ...jobs(1, 0), before: jobs(0, 1), review_token: token() };
    if (body.review_token !== token()) return null;
    if (at.late) throw Error("lost before it arrived");
    at.receipts.add(body.fill_id);
    at.pump = 1;
    at.vent = 0;
    if (at.lose) throw Error("lost the answer");
    return jobs(1, 0);
  };
  let made = 0;
  const load = reservationClient(
    request,
    () => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
  );
  const open = async (): Promise<ReservationHost> => ({
    ...base,
    source: {
      ...(await load(
        id(2),
        id(1),
        new AbortController().signal,
        () => {},
        undefined,
        true,
      )),
      accessibleOrders: base.source.accessibleOrders,
    },
  });
  return { at, open, posts: () => calls.filter((c) => c.body), calls };
}
const editorFor = (host: ReservationHost) => {
  const editor = new ReservationEditor(host, null, id(6));
  editor.select(HELD);
  return editor;
};
const rowOf = (host: ReservationHost) => {
  const access = reservationAccess(host);
  assert.ok(access);
  return reservationRows(access)?.[0];
};

describe("Fill shortage (#1704)", () => {
  it("is offered on a short part another job holds, to someone who may move parts", async () => {
    const hum = server();
    const host = await hum.open();
    assert.equal(rowOf(host)?.fill, "Fill shortage of Filter");
    for (const no of [
      { ...host, online: false },
      { ...host, may: (a: string) => a === "readSiteRecords" },
      { ...host, blocked: (job: string) => job === id(3) },
      { ...host, order: { ...host.order, status: "closed" as const } },
    ])
      assert.equal(rowOf(no)?.fill, null);
    hum.at.vent = 0;
    assert.equal(rowOf(await hum.open())?.fill, null);
    // With nothing short, nobody is asked who holds it.
    hum.at.pump = 1;
    const before = hum.calls.length;
    await hum.open();
    assert.ok(!hum.calls.slice(before).some((c) => c.path === path));
  });

  it("shows both jobs before and after, warns, then fills it once", async () => {
    const hum = server();
    const host = await hum.open();
    const e = editorFor(host);
    assert.equal(e.view?.title, "Fill shortage");
    assert.deepEqual(
      e.view?.options.map((o) => o.label),
      ["WO-2 · Repair vent · 1 reserved"],
    );
    assert.equal(e.view?.action, "Review change");
    await e.reviewChange();
    const view = e.view;
    assert.deepEqual(view?.details, [
      "Filter · AF-220 · Give 1 ea to this work order",
    ]);
    assert.deepEqual(
      view?.sides.map(({ id: job, heading, job: name, lines }) => [
        job,
        `${heading} ${name}`,
        ...lines,
      ]),
      [
        [
          id(3),
          "From WO-2 · Repair vent",
          "Before · Covered 1 of 1 · 0 short · Parts kitted · Met · Ready",
          "After · Covered 0 of 1 · 1 short · Parts kitted · Not met · Not ready",
        ],
        [
          id(1),
          "To WO-1 · Change filter",
          "Before · Covered 0 of 1 · 1 short · Parts kitted · Not met · Not ready",
          "After · Covered 1 of 1 · 0 short · Parts kitted · Met · Ready",
        ],
      ],
    );
    assert.equal(view?.warning, true);
    assert.match(view?.warningText ?? "", /^WO-2 will no longer be ready/);
    assert.equal(view?.action, "Fill shortage");
    assert.equal(hum.posts().length, 1, "a review writes nothing");

    const [saved, twice] = await Promise.all([
      e.confirmReview(e.review),
      e.confirmReview(e.review),
    ]);
    assert.ok(saved);
    assert.equal(twice, undefined);
    assert.equal(reservationOther(saved), id(3));
    assert.deepEqual(
      hum.posts().map((c) => c.path),
      [`${path}/preview`, path],
    );
    assert.deepEqual([hum.at.pump, hum.at.vent], [1, 0]);
  });

  it("asks for a new review when anything changed, and keeps the choice", async () => {
    const hum = server();
    const host = await hum.open();
    const e = editorFor(host);
    await e.reviewChange();
    hum.at.review++;
    assert.equal(await e.confirmReview(e.review), undefined);
    assert.equal(e.stale, true);
    assert.deepEqual(e.view?.sides, [], "the old figures are gone");
    assert.deepEqual([hum.at.pump, hum.at.vent], [0, 1]);

    const fresh = e.recover(await hum.open());
    assert.equal(fresh?.choice, HELD);
    assert.equal(fresh?.view?.action, "Review change");
    assert.match(fresh?.view?.refreshedText ?? "", /Review the change again/);
    await fresh?.reviewChange();
    assert.ok(await fresh?.confirmReview(fresh.review));
    assert.deepEqual([hum.at.pump, hum.at.vent], [1, 0]);
  });

  it("says so when the part has gone, with nothing to confirm", async () => {
    const hum = server();
    const e = editorFor(await hum.open());
    await e.reviewChange();
    hum.at.vent = 0;
    await e.confirmReview(e.review);
    const next = e.recover(await hum.open());
    assert.deepEqual(next?.view?.options, []);
    assert.match(next?.view?.details[0] ?? "", /No other open work order/);
    assert.ok(!next?.view?.command);
  });

  it("checks a lost answer without sending the fill again", async () => {
    const hum = server();
    hum.at.lose = true;
    const e = editorFor(await hum.open());
    await e.reviewChange();
    await e.confirmReview(e.review);
    assert.equal(e.uncertain, true);
    e.select("");
    assert.equal(e.choice, HELD, "a sent change can't be edited");
    assert.ok(await e.checkOutcome());
    assert.deepEqual(
      hum.posts().map((c) => c.path),
      [`${path}/preview`, path, `${path}/resolve`],
    );

    // One that never arrived goes back to a review, not to a silent resend.
    const other = server();
    other.at.late = true;
    const f = editorFor(await other.open());
    await f.reviewChange();
    await f.confirmReview(f.review);
    assert.equal(f.uncertain, true);
    assert.equal(await f.checkOutcome(), undefined);
    assert.deepEqual([f.uncertain, f.stale], [false, true]);
    assert.deepEqual([other.at.pump, other.at.vent], [0, 1]);
  });

  it("refuses a review that isn't this fill", async () => {
    for (const spoil of [
      { requested: 2, shortage: 2 },
      { reserved: 0.5, shortage: 0.5 },
      { part_bin_id: id(8) },
    ]) {
      const host = await server().open();
      const fills = host.source.fills;
      assert.ok(fills);
      const real = fills.preview;
      fills.preview = async (command) => {
        const p = await real(command);
        return (
          p && {
            ...p,
            work_orders: p.work_orders.map((j) => ({
              ...j,
              reservations: j.reservations.map((r) => ({ ...r, ...spoil })),
            })),
          }
        );
      };
      const e = editorFor(host);
      await e.reviewChange();
      assert.equal(e.stale, true);
    }
  });

  it("leaves Move reservation as it was", () => {
    const h = reservationFixture();
    const e = new ReservationEditor(h, id(4));
    assert.equal(e.view?.title, "Move reservation");
    assert.deepEqual(e.view?.sides, []);
    assert.equal(rowOf(h)?.fill, null);
  });
});
