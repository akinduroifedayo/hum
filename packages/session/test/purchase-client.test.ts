import assert from "node:assert/strict";
import test from "node:test";
import {
  purchaseCopy as copy,
  type PurchaseClient,
  purchaseBasis,
  purchaseFixture,
  purchasePackLine,
  purchaseProjectionText,
} from "../src/purchase-client.ts";

test("order basis distinguishes by-unit pricing from a missing or unknown pack count", () => {
  const split = { packs: null, pack_size: 4, whole_pack_only: false };
  assert.equal(purchaseBasis(split), "By the unit · 4 per pack");
  assert.equal(purchasePackLine({ ...split, pack_size: 1 }), "By the unit");
  const packed = { ...split, whole_pack_only: true };
  assert.equal(purchasePackLine(packed), "Packs Unavailable");
  assert.equal(purchaseBasis({ ...packed, packs: 2 }), "2 × 4");
  assert.equal(purchasePackLine({ ...packed, packs: 2 }), "Packs 2");
});

test("purchase projection only omits excess when the quote has no maximum", () => {
  const projection = { projected_available: 10, excess_over_maximum: 10 };
  const projected = `${copy.projected} · 10`;
  assert.equal(purchaseProjectionText(projection, null), projected);
  assert.equal(
    purchaseProjectionText({ ...projection, excess_over_maximum: 4 }, 6),
    `${projected} / ${copy.excess} · 4`,
  );
  assert.equal(
    purchaseProjectionText(projection, 0),
    `${projected} / ${copy.excess} · 10`,
  );
  assert.equal(
    purchaseProjectionText(
      { ...projection, excess_over_maximum: 0 },
      undefined,
    ),
    `${projected} / ${copy.excess} · 0`,
  );
});

function current(f: PurchaseClient) {
  const row = f.rows[0];
  assert.ok(row);
  return row;
}
test("fixture suggestion counts a pack once and rejection restores the shortage", () => {
  const f = purchaseFixture(false);
  const d = f.draft();
  assert.equal(d.units, "8");
  const q = f.preview(d);
  assert.ok(q);
  assert.deepEqual(
    [
      q.terms.stock_units,
      q.terms.total_cost,
      q.terms.unit_price,
      q.terms.expected_date,
      q.projected,
      q.excess,
    ],
    [12, "60.00", "5.00", "2026-12-19", 19, 4],
  );
  assert.equal(f.rows.length, 0);
  assert.equal(f.submit(d), "PR-031");
  assert.deepEqual(
    [f.demand.pending, f.demand.remaining, f.onOrder],
    [12, 0, 0],
  );
  assert.deepEqual(current(f).jobs, [{ work_order_id: "WO-1024", units: 8 }]);
  assert.deepEqual(f.actions(current(f)), []);
  f.as("Manager");
  assert.deepEqual(f.inbox, ["PR-031"]);
  assert.ok(f.act(current(f), "reject"));
  assert.equal(f.demand.remaining, 8);
  assert.deepEqual(f.inbox, []);
  f.as("Storekeeper");
  assert.deepEqual(f.actions(current(f)), []);
});
test("PO-048 compares the approved price to the new vendor, then records dispatch once", () => {
  const f = purchaseFixture();
  const row = current(f);
  assert.equal(row.orderId, "PO-048");
  assert.equal(row.approved?.terms.total_cost, "60.00");
  assert.equal(row.quote.terms.total_cost, "72.00");
  assert.equal(row.quote.terms.packs, 2);
  const [edit] = row.history;
  assert.equal(edit?.action, copy.edited);
  assert.deepEqual(edit.termsChange, {
    before: row.approved,
    after: row.quote,
  });
  assert.equal(row.requestStatus, "approved");
  assert.equal(row.status, "pending");
  assert.deepEqual(f.inbox, [row.id]);
  assert.ok(f.act(row, "approve"));
  assert.equal(f.onOrder, 0);
  assert.ok(!f.act(row, "reject"));
  assert.equal(f.notice, copy.stale);
  f.as("Storekeeper");
  const order = current(f);
  f.online = false;
  assert.equal(f.act(order, "dispatch"), false);
  f.online = true;
  assert.ok(f.act(order, "dispatch"));
  assert.ok(!f.act(order, "dispatch"));
  assert.equal(f.onOrder, 12);
  assert.equal(f.demand.pending, 0);
  assert.deepEqual(f.actions(current(f)), []);
  assert.equal(current(f).history.length, 6);
});
test("unchanged order inherits approval, date-only changes retain it, increases reopen review", () => {
  const f = purchaseFixture(false);
  f.submit(f.draft());
  f.as("Manager");
  assert.ok(f.act(current(f), "approve"));
  f.as("Storekeeper");
  assert.ok(f.act(current(f), "create"));
  assert.equal(current(f).status, "approved");
  const edit = (date: string, units: string) =>
    f.act(current(f), "edit", { ...f.draft(current(f)), date, units });
  assert.ok(!edit("2026-02-30", "12"));
  assert.ok(!edit("2026-12-20", "13"));
  assert.ok(edit("2026-12-20", "12"));
  assert.equal(current(f).status, "approved");
  assert.ok(edit("2026-12-20", "24"));
  assert.ok(edit("2026-12-19", "12"));
  assert.equal(current(f).status, "pending");
  assert.ok(!f.act(current(f), "dispatch"));
});
test("pending editors and requester stay excluded after another edit", () => {
  const f = purchaseFixture();
  f.as("Storekeeper");
  for (const actor of ["Casey", "Lee"]) {
    f.actor = actor;
    assert.ok(
      f.act(current(f), "edit", {
        ...f.draft(current(f)),
        units: actor === "Lee" ? "24" : "18",
      }),
    );
  }
  f.as("Manager");
  assert.equal(f.blocked(current(f)), copy.conflict);
  assert.deepEqual(f.actions(current(f)), []);
  f.actor = "Dana";
  assert.deepEqual(f.actions(current(f)), []);
  f.escalate();
  assert.deepEqual(f.inbox, ["PR-031"]);
});
test("only site Admin sets ceilings, escalation covers original and resulting totals", () => {
  const f = purchaseFixture(false);
  assert.ok(!f.configure("65", "Morgan"));
  f.as("Admin");
  assert.ok(!f.configure("-1", "Morgan"));
  assert.ok(!f.configure("65", "Unknown"));
  assert.ok(f.configure("65", "Morgan"));
  f.as("Storekeeper");
  f.submit(f.draft());
  f.as("Manager");
  assert.ok(f.act(current(f), "approve"));
  f.as("Storekeeper");
  assert.ok(f.act(current(f), "create"));
  assert.ok(
    f.act(current(f), "edit", { ...f.draft(current(f)), offer: "river-box" }),
  );
  f.as("Manager");
  assert.equal(f.blocked(current(f)), copy.over);
  assert.ok(!f.act(current(f), "approve"));
  assert.deepEqual(f.inbox, []);
  f.escalate();
  assert.deepEqual(f.inbox, ["PR-031"]);
  assert.ok(f.act(current(f), "approve"));
  f.as("Storekeeper");
  assert.ok(f.act(current(f), "dispatch"));
});
test("invalid job allocations, unavailable offers and offline submissions leave no records", () => {
  const f = purchaseFixture(false);
  for (const patch of [
    { jobUnits: "9" },
    { units: "-1" },
    { units: "1e2" },
    { offer: "unknown" },
    { jobUnits: "2.5" },
  ])
    assert.equal(f.submit({ ...f.draft(), ...patch }), null);
  f.online = false;
  assert.equal(f.submit(f.draft()), null);
  assert.deepEqual(f.rows, []);
});

test("offline order comments stay with their author until reconnect and history is restricted", () => {
  const f = purchaseFixture();
  const order = current(f);
  f.online = false;
  assert.ok(f.comment(order, "First"));
  assert.ok(f.comment(order, "Second"));
  assert.ok(f.comments(order).every((c) => c.queued));
  f.as("Storekeeper");
  assert.equal(f.comments(order).length, 0);
  f.online = true;
  assert.equal(f.comments(order).length, 0);
  f.as("Manager");
  assert.deepEqual(
    f.comments(order).map((c) => c.body),
    ["First", "Second"],
  );
  assert.ok(f.comment(order, "Updated", "1"));
  assert.deepEqual(f.comments(order)[0]?.previous, ["First"]);
  f.as("Storekeeper");
  assert.equal(f.withdraw(order, "1"), false);
  assert.equal(f.comment(order, "Other", "1"), false);
  assert.deepEqual(f.comments(order)[0]?.previous, []);
  f.as("Manager");
  assert.ok(f.withdraw(order, "1"));
  assert.deepEqual(f.comments(order)[0]?.previous, ["First", "Updated"]);
  f.as("Storekeeper");
  assert.equal(f.comments(order)[0]?.body, "");
  assert.deepEqual(f.comments(order)[0]?.previous, []);
});
test("comment edit window begins at receipt and a late edit never overwrites the original", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = purchaseFixture();
  const row = current(f);
  f.online = false;
  assert.ok(f.comment(row, "Check lead time"));
  const created = f.comments(row)[0]?.at;
  t.mock.timers.tick(20 * 60_000);
  f.online = true;
  assert.equal(f.comments(row)[0]?.at, created);
  assert.ok(f.comment(row, "Confirmed", "1"));
  t.mock.timers.tick(15 * 60_000);
  assert.equal(f.comment(row, "Late", "1"), false);
  assert.equal(f.notice, copy.late);
  assert.equal(f.comments(row)[0]?.body, "Confirmed");
  assert.ok(f.comment(row, "Late"));
  assert.equal(f.comments(row).length, 2);
});

test("escalation never sends another manager's queued comments", () => {
  const f = purchaseFixture();
  const row = current(f);
  f.online = false;
  assert.ok(f.comment(row, "Casey only"));
  f.escalate();
  f.online = true;
  assert.deepEqual(f.comments(row), []);
  f.escalate();
  assert.deepEqual(f.comments(row), []);
  f.as("Manager");
  assert.equal(f.comments(row)[0]?.queued, false);
});
test("lost fixture replies lock writes and are never retried automatically", async () => {
  const { purchaseWrites } = await import("../src/purchase-writes.ts");
  const client = purchaseFixture(false);
  let count = 0;
  const writes = purchaseWrites(client, {
    siteId: "example",
    binId: "bin",
    jobId: "job",
    offerIds: new Map([["north-box", "offer"]]),
    async request() {
      count++;
      throw new Error("lost reply");
    },
  });
  const d = client.draft();
  await Promise.all([writes.submit(d), writes.submit(d)]);
  assert.equal(count, 1);
  assert.equal(client.online, false);
  assert.deepEqual(client.rows, []);
  assert.equal(client.notice, copy.sendAgain);
});

test("offline edits stay private, retain history and offer late corrections only to the author", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = purchaseFixture(),
    row = current(f);
  assert.ok(f.comment(row, "Original"));
  f.online = false;
  assert.ok(f.comment(row, "First", "1"));
  assert.ok(f.comment(row, "Second", "1"));
  assert.equal(f.comments(row)[0]?.queued, true);
  f.as("Storekeeper");
  f.online = true;
  assert.equal(f.comments(row)[0]?.body, "Original");
  f.as("Manager");
  assert.deepEqual(f.comments(row)[0]?.previous, ["Original", "First"]);
  f.online = false;
  assert.ok(f.comment(row, "Late", "1"));
  t.mock.timers.tick(15 * 60_000);
  f.online = true;
  assert.equal(f.comments(row)[0]?.body, "Second");
  assert.equal(f.comments(row)[0]?.refusedEdit, "Late");
  f.as("Storekeeper");
  assert.equal(f.comments(row)[0]?.refusedEdit, undefined);
  f.resolveEdit(row, "1", false);
  f.as("Manager");
  f.resolveEdit(row, "1", true);
  assert.equal(f.comments(row)[1]?.body, "Late");
  assert.equal(f.comments(row)[0]?.refusedEdit, undefined);
});
